# 产品模型

[English](product.md) | [简体中文](product.zh-CN.md)

本文定义 CodexChatPane 当前版本的用户可见行为和数据边界。代码实现细节见 [architecture.zh-CN.md](architecture.zh-CN.md)，Codex 接入细节见 [integration.zh-CN.md](integration.zh-CN.md)。

## 1. 产品目标

CodexChatPane 解决的是本机 Codex Desktop 中 Project 和 Chat 较难同时浏览、筛选和整理的问题。它提供一个本地辅助视图，不替代 Codex Desktop，也不建立新的远端数据源。

## 2. 核心实体

| 实体 | 来源 | 含义 |
| --- | --- | --- |
| Project | Codex | Codex 中的项目身份、名称和路径 |
| Chat | Codex | 对话身份、标题、归档状态、所属 Project 和时间 |
| Folder | CodexChatPane | 本地的层级整理方式 |
| Archive | Codex | Codex 原生归档状态，不等同于本地 Folder 回收站 |

## 3. 数据所有权

- Codex 拥有 Project、Chat、归档、Codex Pin 和未读状态。
- CodexChatPane 保存本地文件夹、星标、动态规则、手动顺序、主题和窗口设置。
- 工作状态、执行时间、额度和诊断信息由 Codex 数据与事件推导，工具不改写原始事件。
- 日志解析可临时检查消息内容以提取状态和问答；完整正文只按需展示于预览/详情，不作为普通目录快照或工具配置保存。
- 精确统计按目标请求读取日志；轮次映射缓存只保留首次提问的短摘要。Σ 是短期预测，与已结算的用量、速度和费用分开，阶段状态不持久化复活。

## 4. Project 与 Chat 归类

Chat 的 Project 归类遵循以下优先级：

1. 明确的无 Project 标记。
2. Codex 全局的 Thread-Project assignment。
3. Thread 自身的 `project_id`。
4. 没有显式归属时进入合成的“无项目对话” Project。

合成 Project 只是界面占位，不写回 Codex。

全局目录设置优先读取 `.codex-global-state.sqlite` 的 `global` scope；缺少的键兼容回退到旧 `.codex-global-state.json`。当前显式空值和无项目标记仍然有效。工作目录和项目根目录均不用于推断归属，多根目录项目也一样；路径仅保留用于显示和打开文件夹。

未读、对话/项目置顶和项目顺序均读取当前全局设置；空未读、空置顶集合覆盖旧版本残留值。用量报告通过有效目录快照更新缓存中的项目标签，不重读 rollout 正文、不改请求用量；缺失、过期或来源不同的目录快照保留已知缓存归属。有效的显式无项目变更仍可清除原归属。Pane 的活动排序和本地自定义排序继续控制显示顺序。

标题同时观察 `threads.name`（空值时回退 `title`）和 `session_index.jsonl`。运行期间任一来源出现新名称即可更新，不依赖发送新消息；另一来源未变化的旧值不会撤销已观察到的重命名。首次加载遇到冲突时，按索引时间与线程时间选择。文件通知沿用现有 180 ms 刷新队列；新全局库只在目录相关设置变化时触发目录刷新。

## 5. 排序与状态

- 首次 MCP 告知弹窗首段以加粗警示色提示程序图标仅在系统托盘显示、不在任务栏显示，下方在同一弹窗说明 MCP 操作。
- 动态区和所有对话可独立选择状态或手动排序、项目布局与筛选。Projects 和 Chats 的同层分支按分支内最新的对话更新时间排列。
- Chat 状态可以包含未读、工作中、已完成、失败、被中断和无响应诊断。
- Project 和 Chat 的置顶状态来自 Codex。
- 最近动态通常由所选天数决定。右键可将对话设为“自动、加入、移出”；“动态规则”对话框汇总两组覆盖并可恢复自动。加入使用紫色实条，移出使用紫色斜纹条。
- 状态排序从待回答、需关注错误、待查看、工作中到已读。新进入某档的对话位于该档顶部，原有成员相对位置稳定。单纯点击、读标记与后台计时不推进最近输入时间。对话实际结束时，已失效的提问退出等待。
- 待回答在 Project 和 Chat 行统一显示 `?`，文字放在悬停提示。Projects 与 Chats 各自提供关闭和向上恢复按钮，互不影响；恢复后保留此前组织结构和独立展开状态。
- 顶栏应用图标打开设置，版本见 ChatPane 悬停提示。列表和搜索在左，前进后退、雷达、窗口模式和收起到托盘在右。「随 Codex 显示」在主动切入时一次贴合，并保留后续手动几何。
- 本次运行内的导航历史只记录从 Pane 既有入口成功打开的对话；连续相同目标去重，后退后新开目标替换前进分支，失败保留历史位置。普通点击、右键打开及联动偏好保持原行为；只有新增箭头会主动选中目标。对话标题 tips 前缀为实际 ID 的末四位，可见标题不变。
- 动态区和所有对话支持同项目挂载树。项目、Star 和状态可组合，计数按对话实际状态。已关闭的 Projects 或 Chats 保持关闭。完整操作见[使用说明](usage.zh-CN.md)。

## 6. 本地持久化

应用分别保存工具状态与可重建统计：

- `%CODEX_HOME%\.codex-chat-pane\settings.toml`：语言、主题、字号、窗口模式、窗口尺寸、预览开关、日志级别和 MCP 同意状态。
- 同目录下的 `folders.json`：文件夹、Project/Chat 的本地归属、星标、动态规则、顺序和折叠状态。
- `usage.sqlite`：在线额度快照、重置通知关闭标记；`usage-cache-<身份摘要>.sqlite`：自己的逐请求消费、报告、历史额度观察、用量检查点及问题轮次映射。来源/账号变化使用独立缓存，不能把本地历史估值称为账号账单。

未设置 `CODEX_HOME` 时使用 `%USERPROFILE%\.codex`；预览默认关闭。

筛选、分栏高度和部分高频界面状态保存在浏览器 `localStorage`。这些状态不会同步到 Codex。

## 7. 明确不做的事

- 不上传对话、rollout、日志或本机数据库。
- 不把本地 Folder 自动转换成 Codex Project。
- 不把合成 Project 写回 Codex。
- 不承诺兼容 Codex Desktop 的公开稳定 API 之外的所有未来版本。
- 当前不承诺 macOS 或 Linux 的窗口联动行为。
- 本地日志不能准确识别所有实时生成边界，不为 Σ 接入 OpenTelemetry、内部 IPC、流量代理、额外 app-server 或账户查询，不预测 TTFT 或未结算 Token 累计量。额度现有的只读 MCP/CLI 回退查询独立保留。

## 8. 功能文档与代码对应

| 领域 | 用户/口径文档 | 主要代码入口 |
| --- | --- | --- |
| Projects、Chats、动态区、文件夹、菜单、排序、窗口与配置 | [使用说明](usage.zh-CN.md) | `app.js` 的 `renderProjectPane`、`itemMenu`、`handleMenuAction`、`restoreWindowGeometry`；`dynamic.js` |
| 状态和待回答 | [架构](architecture.zh-CN.md) | `source.rs`、`source/questions.rs`、`source/rollout.rs`、`chatRegion` |
| 请求速度、TTFT、Σ、继承与子代理 | [对话统计](conversation-metrics.zh-CN.md) | `metrics.rs`、`metrics/latest.rs`、`source/rollout/generation.rs` |
| 额度、重置、计价、问题轮次、模型趋势 | [额度与消耗](usage-history.zh-CN.md) | `usage.js`、`usage-preload.js`、`usage/costs.rs`、`usage/ledger.rs` |
| 本地数据、Deep Link、App MCP、测试事件 | [接入](integration.zh-CN.md) | `codex_app_mcp.rs`、`lib.rs`、`source_watch.rs` |
| 缓存、并发与启动边界 | [架构](architecture.zh-CN.md) | `load_snapshot`、`metrics/analysis.rs`、`usage/context.rs` |
| 运行、验证、构建、本机部署和公开发布 | [开发交接](development.zh-CN.md) | `scripts/build-app.ps1`、`tests/`、Tauri/Cargo/package 版本字段 |

完整功能清单和统计粒度辨析见[文档总览](README.md)。功能说明采用本批交付口径；它不代表所有原生交互均已人工验收。历史基准只证明对应固定样例，验证范围和限制分别在各专题及开发文档记录。
