# Pane 本机操作接口

适用于 0.10.1。运行主程序即可调用，无需 CLI。接口不加令牌，只监听本机 `127.0.0.1:18990`；本机其他程序也能调用。网页跨域请求会被拒绝。

所有请求使用 `POST http://127.0.0.1:18990/api/chat-tree`，请求类型为 `application/json`，最大 1 MiB。一次请求返回后关闭连接。

```powershell
$body = @{version=1; action='chat.tree'; params=@{}} | ConvertTo-Json -Compress
Invoke-RestMethod http://127.0.0.1:18990/api/chat-tree -Method Post -ContentType application/json -Body $body
```

| action | params | 用途 |
| --- | --- | --- |
| `chat.tree` | `{}` | 查询 `revision` 和 `parents`（子 ID 到父 ID） |
| `chat.attach` | `{"parentId":"父ID","chatIds":["子ID"]}` | 带整棵子树挂载 |
| `chat.top` | `{"chatIds":["子ID"]}` | 移到顶层，保留子树 |
| `chat.dissolve` | `{"chatIds":["父ID"],"all":false,"revision":1}` | 解散一级；`all:true` 解散全部后代 |

解散前先查询并携带当时的 `revision`，树已变化时返回 `tree_changed`，重新查询后再决定操作。其余校验、事务和存储复用图形界面的 `chat_tree::change`。同项目约束、防循环、整批失败回滚保持一致。成功保存后通知界面刷新。

业务回执为 `{"version":1,"ok":true,"result":...}` 或 `{"version":1,"ok":false,"error":{"code":"...","message":"..."}}`。调用方必须检查 `ok`；HTTP 400 表示请求格式或来源不符合要求。

数据保存至 Pane 当前数据目录的 `pane.sqlite`，不会改变 Codex 对话内容。Pane 退出后接口不可用。端口被占用时主界面仍启动，诊断日志记录接口启动失败。隔离测试实例使用 18992，生产实例使用 18990。
