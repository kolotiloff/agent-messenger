<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/kotel-heading-dark.png">
    <img src="docs/assets/kotel-heading-light.png" width="256" alt="Kotel">
  </picture>
</p>

<p align="center">
  <strong>Your coding agents, working together.</strong><br>
  One agent coordinates the work. Each worker handles its own task.
</p>

<p align="center">
  <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Mac.zip"><img src="docs/assets/download-mac.svg" alt="macOS (Apple Silicon)" height="46"></a>
  <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Windows-x64.exe"><img src="docs/assets/download-windows.svg" alt="Windows 10/11 x64" height="46"></a>
  <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Linux-x64"><img src="docs/assets/download-linux.svg" alt="Linux x64" height="46"></a>
</p>

<p align="center">
  <sub>Technical preview · ARM64: <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Windows-ARM64.exe">Windows</a> · <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Linux-ARM64">Linux</a> · <a href="docs/DOWNLOAD.md">Installation and first steps</a> · <a href="https://github.com/kolotiloff/kotel/releases/latest">Latest release</a></sub>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/window-dark.webp">
  <img src="docs/assets/window-light.webp" alt="Kotel showing three active projects in the sidebar, with Codex and Claude Code conversations side by side and a Cursor task in the project list">
</picture>

<sub>Three sample projects running in parallel. Codex and Claude Code are open side by side, with a Cursor task under Field Guide.</sub>

## What it does

- **Coordinator and workers.** Use a local Claude Code, Codex or Grok Build chat as the coordinator. The source also includes project MCP setup for Google Antigravity. The coordinator assigns work to separate worker sessions in the project folder. Claude Code can receive background-task notifications. Other coordinators use `wait` during an active turn to receive worker events.
- **Several computers.** Host the server on one of your computers or a Linux VPS. Join on the same local network with six digits, or use a long invitation with the server's reachable address. The coordinator can assign tasks to a computer that accepts them and has a folder for the project. Drag computer cards to set the order in your window.
- **Projects and tasks.** Run tasks across several projects and see their activity in one sidebar. Group tasks by project or computer. Open a conversation alongside another to follow both at once, or drag its tab into a split. Each project has its own history and statistics.
- **Conversations and run controls.** Write to a worker, answer a question or stop an eligible task from its conversation. Follow command and reply activity when the worker reports it. Choose a model and access level for the next turn when the conversation supports it. Move direct chats to the Archive when you are done with them. Kotel preserves uncertain outcomes for review. **Any commands** is off by default.
- **Files and dictation.** Attach files and images to messages. Open Markdown and code in the side reader, or view images over the window. Expand report file lists to see edits and line counts when available. On supported Macs, the microphone can dictate into a draft before you send it.
- **Statistics and feedback.** Filter by period, project, agent, model or computer. Sort the task table by finish time, duration or tokens by clicking the column headings. The feedback button saves a note and an optional screenshot on this computer.
- **Updates from the window.** Use the update arrow next to the local version in the sidebar footer. Right-click a computer in the sidebar to see its installed version and request an update on Windows or Linux. A queued request can be cancelled before installation starts.

<details>
  <summary>Statistics screenshot</summary>
  <img src="docs/assets/statistics.png" alt="Kotel statistics showing token usage by agent and computer and a task table sorted by finish time">
</details>

<details>
  <summary>Network settings screenshot</summary>
  <img src="docs/assets/network.webp" alt="Kotel Network settings showing the connection mode, server and pairing controls">
</details>

## Getting started

**Technical preview.** Kotel runs on Apple Silicon Macs with macOS 15 or later, and on x64 and ARM64 Windows and Linux computers. Kotel verifies signed in-app updates. The Mac app is ad-hoc signed and the Windows executables are unsigned, so a first download can trigger an operating system prompt. See the [installation guide](docs/DOWNLOAD.md) for each platform.

1. [Download and start](docs/DOWNLOAD.md) the app on each computer.
2. Create a project from the welcome screen. On each worker computer, use the same project name and choose its local folder.
3. Open **Agents**. Install or find the CLI, sign in and confirm folder trust when prompted.
4. In **Project → MCP plugin**, connect Kotel for your coordinator. Open a new chat in that project folder and ask it to run `list_agents`.
5. For a network of computers, open **Settings → Network → Host a server** on the host and [invite each worker computer](docs/DOWNLOAD.md#connect-more-computers).

## Status

| Part | State |
|---|---|
| Mac app | Apple Silicon, macOS 15 or later. Updates through Sparkle. The preview is ad-hoc signed and awaits Apple notarization. |
| Windows and Linux | x64 and ARM64 packages. Windows installs for the current user. Linux can run from the downloaded file or install for the current user. Windows previews may trigger SmartScreen. |
| Workers | Claude Code, Codex and Grok Build through the compatible `agent` CLI. Tests use fake CLIs only; real agents are checked in separate acceptance runs. |
| Network | Local network and internet modes, invitations by code and TLS with a pinned certificate. Use invitations for your own trusted computers. [Server guide](docs/BROKER.md) |
| In development | Full conversations for tasks assigned by another computer, coordinator handover between computers and a phone view. |

The current state and next tasks are in [HANDOFF.md](docs/HANDOFF.md) and [TASKS.md](docs/TASKS.md); the full map of documents is in [docs/README.md](docs/README.md).

## Documentation

- [Download and start](docs/DOWNLOAD.md), [Mac app](docs/MAC_APP.md), [Windows and Linux](docs/WINDOWS_LINUX.md), [updates](docs/UPDATES.md)
- [Task model: projects, tasks, workers](docs/TASK_MODEL.md)
- [Server and network of computers](docs/BROKER.md), [where to run it](docs/DEPLOYMENT.md)
- [Release plan](docs/RELEASE_PLAN.md), [decisions](docs/DECISIONS.md)
- [Building from source and the checks](docs/CLIENT.md), [CI](docs/CI.md)

## Project rules

The product is written in Go (`cmd/messenger`, `internal`), with a native Mac shell in `desktop/macos`. The packaged app runs without a Python or Node installation. Agent CLIs have their own prerequisites. The [CI guide](docs/CI.md) lists the tools used for builds and checks.

This repository is public. Keys, local profiles, queues, session IDs and their history are never uploaded here. Rules for coding agents working on the code are in [AGENTS.md](AGENTS.md).
