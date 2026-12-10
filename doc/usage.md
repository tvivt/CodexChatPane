# User guide

English · [简体中文](usage.zh-CN.md)

The [README](../README.md) covers the main features and shows recent activity, project folders, and a quota reset notification.

## 1. Quick start

1. Get the portable EXE from the [Windows download page](https://github.com/tvivt/CodexChatPane/releases/latest). The WebView2 Runtime is required.
2. Open Codex Desktop, then run the downloaded EXE.
3. Click a chat title in Pane to open it in Codex. If you minimize Pane, restore it from the system tray.

<a id="2-main-window"></a>

## 2. Find chats and check their status

Recent activity is in the upper part of the pane. Click the question mark in the toolbar to find chats waiting for an answer. Click the working indicator to find chats still running. Their elapsed time appears on the left of each row. [See recent activity](../README.md#features).

The chat tree lets you nest one chat under another within the same project. Use the arrow beside the parent chat to expand or collapse its children.

| To | Do this |
| --- | --- |
| Change the date range | Click the calendar to pick the last few days or a fixed start and end date. `3` includes today and the previous two days. `0` shows all dates. Projects and the pinned section follow the main range by default and can each use their own. |
| Find an older chat | Click the title bar list icon to open **All chats**. It shows unarchived chats from all dates and keeps its own filters and sort order. Click again to return to recent activity. |
| Search by title | Click the magnifier and type part of the title. |
| Narrow the list to certain projects or starred chats | Use the funnel to choose projects, or right-click a project header and select **Hide project**. To show it again, select it in the funnel menu. The toolbar star keeps chat trees containing a starred chat and standalone starred chats. |
| Change the order or layout | `S` switches between status and manual order. `P` switches project groups and a flat list. |

Use the pin at the left of the toolbar to show a separate pinned section. It lists pinned chats using its own calendar. A pinned chat also appears in the lower list when it meets that list's filters.

In the lower list, a chat can bring other eligible members of its tree into view when it matches the date, star, or status filter. Each chat still contributes to the count for its own status.

## 3. Organize projects and chats

Expand a folder or project in **Projects** to find a chat. The layout button beside **Projects** switches between showing chats under each project and in a separate **Chats** section. [See project folders](../README.md#projects-and-folders).

To organize a project, open its menu and use **Project folders** to create a folder or move the project. Chats have their own folders within each project.

### Manage chats with Codex MCP

Open **Settings** from the app icon at the upper left and enable **Codex MCP actions**. Right-click a chat to find **Rename** above **Copy title**. The chat menu also offers pinning, archiving, and moving to another project. Restore archived chats from the archive list.

Click the unread count beside a project or a parent chat, then select **Mark all as read**. This applies to the chats counted by that badge.

To read a chat before opening it in Codex, enable **Conversation preview** in Settings and open the preview from the chat menu.

## 4. Read the status bar and review quota

- **Selected chat.** `12.6s · 29t/s · 99.35%` shows the time to first response, the number of tokens generated per second, and the cache hit rate. Click the numbers for chat details.
- **Combined speed.** `Σ` adds up the generation speeds of running chats and subagents. Hover over it to see their individual speeds.
- **Remaining quota.** The percentage in the lower right shows what is left in the current cycle. Click it to open the quota notice.

Use the arrows on the notice to browse cycles and see when each started, how much quota remained, and usage by model. Pane shows a notice when it detects a reset. Close it whenever you like. You can reopen it from the status bar. [See a quota notice](../README.md#quota-and-reset-notifications).

Click **Details** in the lower right of the notice to compare model usage or view trends. API costs are estimates based on usage.

## 5. Adjust the window and appearance

Use the window mode button just left of Minimize to switch between **Normal**, **Show with Codex**, and **Always on top**. Switching to **Show with Codex** fits the pane to the chat list once. You can move or resize it afterward. To fit again, switch to another mode and back.

Open **Settings** from the app icon to change the theme, language, font size, or bold text. The toolbar display menu controls date bars, stars and model labels. Model labels update when a new turn starts and Pane receives its configuration. Use the Windows system tray to quit Pane.

## 6. Back up or move to another computer

Settings has separate **Configuration** and **Database** rows, each with **Import** followed by **Export**. Configuration contains tool settings such as theme and fonts. Database exports contain folders, order, stars, chat trees, usage and quota history in portable JSON. They exclude Codex message bodies and login credentials; prepare your Codex data separately when moving computers.

Before a database import, Pane checks the current chat catalog and shows up to three missing titles plus the total. You decide whether to continue. Organization is replaced; usage and quota history is merged, keeping local values on conflicts. A database snapshot is saved before importing.
