# CodexChatPane 本机接口

适用于 Windows 版 CodexChatPane v0.9.4，协议版本为 `1`。AI 或脚本可运行 `CodexChatPaneCli.exe`，把同一项目里已有的对话挂到指定对话下面。当前公开的动作只有 `chat.attach`。Pane 开着会刷新对话树，关着也能调用，下次打开即可看到结果。

## 快速开始

从三个对话各自的 Codex 链接取 ID。例如，`codex://threads/01a00000-1111-7222-8333-444444444444` 的 ID 是 `01a00000-1111-7222-8333-444444444444`。调用前，把示例中的 `discussion`、`issue`、`check` 分别替换成「讨论」「执行」「检查」的真实 ID。CLI 要求调用方提供 ID，目前查询对话树和解除挂载可通过 Pane 界面操作。

下面的 PowerShell 7 示例会把「执行」和「检查」挂到「讨论」下面。将 `$paneCli` 改成 CLI 的实际路径。需要从源码构建时，在仓库根目录运行 `cargo build --manifest-path src-tauri/Cargo.toml --bin CodexChatPaneCli --release --locked`，输出位于 `src-tauri/target/release/`。

```powershell
$paneCli = '.\CodexChatPaneCli.exe'
$request = @{
    version = 1
    action  = 'chat.attach'
    params  = @{ parentId = 'discussion'; chatIds = @('issue', 'check') }
}
$json = $request | ConvertTo-Json -Depth 3 -Compress
$raw = $json | & $paneCli
$exitCode = $LASTEXITCODE
$reply = $raw | ConvertFrom-Json
if ($exitCode -ne 0 -or $reply.ok -ne $true) {
    throw "Pane CLI ($exitCode) $($reply.error.code) $($reply.error.message)"
}
$reply.result
```

若使用 Windows PowerShell 5.1，自动化环境重定向管道时可能附加 UTF-8 BOM，导致合法 JSON 返回 `invalid_request`。在运行示例的 PowerShell 进程中先设置以下两行。

```powershell
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::InputEncoding
```

## 请求与回执

每次启动 CLI，向标准输入写入**一个 UTF-8 无 BOM 的 JSON 对象**并关闭输入，程序从标准输出返回一行 JSON 后退出。请求最大为 1 MiB（1,048,576 字节）。其他语言可以直接启动该程序并传入下列 JSON，无需经过 PowerShell。

```json
{"version":1,"action":"chat.attach","params":{"parentId":"discussion","chatIds":["issue","check"]}}
```

| 字段 | 取值 |
| --- | --- |
| `version` | 整数 `1`，表示接口协议版本 |
| `action` | 字符串 `"chat.attach"` |
| `params.parentId` | 目标上级对话的 ID，该对话须未归档 |
| `params.chatIds` | 要挂载的对话 ID 数组，1 至 4096 项。单个对话也用数组 |

字段名区分大小写，请仅传上述字段。每个 ID 长 1 至 128 个字符，允许英文字母、数字、连字符和下划线。目标和子对话都须是能确认属于同一实际项目的普通 Codex 对话。

首次挂载成功，退出码为 `0`。成功回执在关系写入完成后返回。

```json
{"version":1,"ok":true,"result":{"parentId":"discussion","changed":["issue","check"],"unchanged":[]}}
```

`changed` 列出直属上级发生变化的 ID，`unchanged` 列出此次请求中直属上级保持原样的 ID。重复发送上例，仍然成功，此时 `changed` 为空，`unchanged` 为 `["issue","check"]`。

## 挂载会改动什么

- **改挂已有分支。** 对话原来已有上级时，`chat.attach` 会把它移到新的直属上级下，整棵子树随行。项目、文件夹和 Codex 对话内容保持原样。
- **批量挂载。** 重复的 ID 只处理一次。同时选中祖先和后代时，仅移动最外层选中的分支，后代保留自己的直属上级。整批在一个事务中处理，任一项校验失败时，整批关系保持原样。
- **选择数据目录。** CLI 与 Pane 应使用同一份 Codex 数据。CLI 优先读取环境变量 `CODEX_HOME`，默认使用 `%USERPROFILE%\.codex`。关系保存在该目录的 `.codex-chat-pane\chat-tree.sqlite`，调用方只需读写 CLI 的输入输出。

## 失败时怎么处理

协议请求失败时，退出码为 `1`。按 `error.code` 判断原因，`error.message` 用于展示诊断。下例是将对话挂到自己或自己的后代下面时的回执。

```json
{"version":1,"ok":false,"error":{"code":"cycle","message":"A chat cannot be attached to itself or its descendant."}}
```

| `error.code` | 建议操作 |
| --- | --- |
| `invalid_request` | 检查 JSON、顶层字段和类型、1 MiB 大小限制 |
| `unsupported_version` / `unknown_action` | 使用协议版本 `1` 和动作 `chat.attach` |
| `invalid_params` | 检查 `parentId`、`chatIds` 的拼写、ID 格式和数组长度 |
| `membership_unknown` | 核对 ID 与 `CODEX_HOME`；确认对话已同步且能确定实际项目归属。原生子代理不属于本接口处理的普通对话 |
| `different_project` | 选择同一实际项目里的对话；“无项目对话”也不能作为共同项目 |
| `target_unavailable` | 选择未归档的上级 |
| `cycle` | 选择该分支之外的上级 |
| `source_unavailable` / `storage_unavailable` | 按消息检查 Codex 数据目录是否可读、Pane 关系库是否可写；若数据源刚切换或库被短暂占用，待稳定后重试同一请求 |
