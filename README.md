# CodexChatPane

English · [简体中文](README.zh-CN.md)

CodexChatPane is a chat sidebar for Codex Desktop on Windows. See which chats are running, which need an answer, and which have finished across your projects. Click a chat title to pick up where you left off in Codex.

**[Download for Windows](https://github.com/tvivt/CodexChatPane/releases/latest)** · [User guide](doc/usage.md) · [v0.10.1 notes](doc/releases/v0.10.1.md#english)

<img src="doc/images/guide-activity.zh-CN.png" width="390" alt="CodexChatPane in dark mode, with elapsed time shown beside the selected running chat">

## Get started

You need Windows, Codex Desktop, and the WebView2 Runtime. Download the portable EXE, open Codex Desktop, then run CodexChatPane. Your existing projects and chats appear in the pane. If you minimize it, reopen it from the Windows system tray.

The main screenshot uses example project names, chat titles, and quota figures. The download page lists published builds.

## Features

### Recent activity and All chats

Recent activity shows chats from the last few days. Click the calendar to change the range. `3` includes today and the previous two days, and `0` shows all dates. A project or the pinned section can have its own range. You can filter by project, star, or status. Running chats show how long they have been working, and a question mark flags a chat waiting for your answer. Use the toolbar's display options to show or hide date bars, stars, and model labels.

The chat tree lets you nest one chat under another within the same project. Use the arrow beside the parent chat to expand or collapse its children.

While Pane is running, scripts can also use its [local chat-tree HTTP API (Chinese guide)](doc/local-api.zh-CN.md) to query or change chat-tree relationships.

The **Show Side Chat** setting controls whether side chats appear in conversation lists. Hiding them does not remove their usage from statistics.

To find older chats, click the list icon beside the search button in the title bar to open **All chats**. It keeps its own filters and sort order. Click the list icon again to return to recent activity. If you remember the title, you can search directly from the title bar.

### Projects and folders

Use **Projects** to browse chats by project. You can put related projects in a folder and organize chats into folders within a project. The toolbar switches the project list between grouped and flat layouts; **Chats** remains a separate section.

<img src="doc/images/guide-folders.zh-CN.png" width="390" alt="The expanded Projects section shows projects organized into folders">

### Manage Codex chats from the pane

Enable **Codex MCP actions** in **Settings** to rename, pin, archive, restore, or move chats between projects. These actions update the corresponding chats in Codex.

### Status bar

When you select a chat, the status bar shows the time to first response, generation speed, and cache hit rate. Click the numbers to open chat details. `Σ` shows the combined generation speed of running chats and subagents. Hover over it to see individual speeds. Your remaining quota is on the far right, with a button to refresh it manually.

### Quota and reset notifications

Click the remaining quota to see Week and 5h usage and what is left. Use the arrows to review earlier cycles. Pane shows a notification when the quota resets. **Details** includes model usage, trends, and the 5h periods within a Week. The final **Reset cards** tab lists saved cards and expiry dates.

<img src="doc/images/guide-quota.zh-CN.png" width="510" alt="A quota reset notice showing the cycle, remaining quota before the reset, and usage by model">

### A window that follows Codex

The window mode button is just left of Minimize. In **Show with Codex** mode, Pane follows Codex visibility and stays fitted to its chat list. Switch to **Normal** to move or resize Pane independently. **Always on top** is also available. Open **Settings** from the app icon to change the theme or font size.

## More information

- [User guide](doc/usage.md)
- [v0.10.1 notes](doc/releases/v0.10.1.md#english)
- [Development and builds](doc/development.md)
- [MIT License](LICENSE)
