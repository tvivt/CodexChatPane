# CodexChatPane

[English](README.md) · 简体中文

CodexChatPane 是 Windows 上的 Codex Desktop 对话侧栏。几个项目同时在做时，可以集中查看哪些对话还在工作、哪些需要你回答、哪些已经完成。点对话标题，就能回到 Codex 继续处理。

**[下载 Windows 版](https://github.com/tvivt/CodexChatPane/releases/latest)** · [使用说明](doc/usage.zh-CN.md) · [版本记录](doc/releases/v0.9.6.md)

<img src="doc/images/guide-activity.zh-CN.png" width="390" alt="CodexChatPane 深色界面，选中的对话正在工作，行首显示已运行时间">

## 安装与启动

需要 Windows、Codex Desktop 和 WebView2 Runtime。下载便携版 EXE，先打开 Codex Desktop，再运行 CodexChatPane。Pane 会显示本机已有的项目和对话。收起窗口后，可以从 Windows 系统托盘恢复。

主界面截图中的项目名、对话标题和额度数据均为示例。下载页列出已发布的版本。

## 主要功能

### 动态区与所有对话

动态区集中显示最近几天的对话。点日历可以改范围，`3` 表示今天和前两天，`0` 表示不限天数。项目和置顶栏也可以单独设天数。工具栏可以按项目、星标或状态筛选。正在工作的对话会显示已运行多久，等你回答的对话会有问号提示。想在标题右边看模型，可以在设置里打开行尾模型显示。

对话树可以把同一项目里的对话挂成父子关系，点父对话旁的箭头就能展开或收起子对话。

想找更早的记录，点顶栏放大镜旁边的列表图标，进入「所有对话」。这个视图有自己的筛选和排序，再点一次列表图标就回到刚才的动态区。知道标题时，也可以直接用顶栏搜索。

### 项目与文件夹

Projects 适合按项目找对话。可以把相近的项目收在一个文件夹里，项目里的对话也能用文件夹整理。通过 Projects 标题旁的布局按钮，可以选择把对话展开在项目下面，或在单独的 Chats 栏查看。

<img src="doc/images/guide-folders.zh-CN.png" width="390" alt="Projects 展开后，团队资料和内部工具文件夹各自列出项目">

### 在 Pane 里管理 Codex 对话

在「设置」里开启「Codex MCP 操作」，就能在 Pane 里改名、置顶、归档、恢复对话，或把对话移到另一个项目。这些操作会更新 Codex 里的对应记录。

### 底部状态栏

选中对话后，状态栏会显示开始回复用了多久、生成速度和缓存命中率。点击这组数字可打开对话详情。`Σ` 显示当前运行中的对话和子代理的合计速度，悬停可以看各自的数据。最右边是剩余额度。

### 额度与重置通知

点击状态栏右下角的额度，可以看这一个周期用了多少、还剩多少，也能用左右箭头翻看过去的重置周期。额度重置后，Pane 会弹出通知。想继续看模型用量或趋势，点通知右下角的「详情」。

<img src="doc/images/guide-quota.zh-CN.png" width="510" alt="实际的额度重置通知，可查看周期、重置前的剩余额度和各模型用量">

### 跟随 Codex 的窗口

顶栏最小化按钮左边是窗口模式。切到「随 Codex 显示」，Pane 会贴合 Codex 的聊天列表一次。之后仍能拖动和拉伸，Codex 隐藏和重新打开时会保留你调好的位置与大小。也可以切回普通窗口，或选全局置顶。主题和字号在左上角应用图标的「设置」里调整。

## 更多资料

- [使用说明](doc/usage.zh-CN.md)
- [v0.9.6 版本记录](doc/releases/v0.9.6.md)
- [开发与构建](doc/development.zh-CN.md)
- [MIT License](LICENSE)
