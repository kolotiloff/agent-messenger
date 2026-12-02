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
  <sub>Kotel 1.0.22 · Build 251 · ARM64: <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Windows-ARM64.exe">Windows</a> · <a href="https://github.com/kolotiloff/kotel/releases/latest/download/Kotel-Linux-ARM64">Linux</a> · <a href="docs/DOWNLOAD.md">Installation and first steps</a> · <a href="https://github.com/kolotiloff/kotel/releases/latest">Latest release</a></sub>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/window-dark.webp">
  <img src="docs/assets/window-light.webp" alt="A Kotel task with its worker report and changed files, beside a sidebar of computers and a team network">
</picture>

<sub>A sample game project. The worker’s report links to the files it changed. The sidebar shows local computers and the Art team network.</sub>

## In 1.0.22

Departments can share a project executor through a team network. In the archive, loading the next page keeps existing rows in place, and scrolling up in a short chat continues through history pages containing only hidden events. [Release notes and downloads](https://github.com/kolotiloff/kotel/releases/tag/v1.0.22)

## What it does

- **Coordinator and workers.** Connect a Claude Code, Codex, Grok Build or Google Antigravity chat through the project’s MCP settings. The coordinator assigns work to separate worker sessions in the project folder. Claude Code can receive background-task notifications. Other coordinators use `wait` during an active turn to receive worker events.
- **Several computers.** Host the server on one of your computers or a Linux VPS. Join on the same local network with six digits, or use a long invitation with the server's reachable address. The coordinator can assign tasks to a computer that accepts them and has a folder for the project. Drag computer cards to set the order in your window.
- **Team networks (pilot).** Link department servers under Settings → Network → Team. The receiving department can offer its host to one source network for one local project and can approve each assignment. Reports return to the originating conversation. [Pilot scope and verification](docs/reports/2026-12-02-team-networks.md)
- **Projects and tasks.** Run tasks across several projects and see their activity in one sidebar. Group tasks by project or computer. Open a conversation in a tab, alongside another chat or in a separate window. Each project has its own history and statistics.
- **Conversations and run controls.** Write to a worker, answer a question or stop an eligible task from its conversation. Follow command and reply activity when the worker reports it. Choose a model and access level for the next turn when the conversation supports it. Move finished chats to the Archive. Load more rows below the existing list or scroll up through a conversation while keeping your place. Kotel preserves uncertain outcomes for review. **Any commands** is off by default.
- **Files and dictation.** Attach files and images to messages. Open Markdown and code in the side reader, or view images over the window. Expand report file lists to see edits and line counts when available. On supported Macs, the microphone can dictate into a draft before you send it. Queued follow-ups appear above the reply field.
- **Statistics and feedback.** Filter by period, project, agent, model or computer. Sort the task table by finish time, duration or tokens by clicking the column headings. The feedback button saves a note and an optional screenshot on this computer.
- **Updates from the window.** Choose Check for updates from the settings menu or General settings. Right-click a computer in the sidebar to see its installed version and request an update on Windows or Linux. A queued request can be cancelled before installation starts.

<details>
  <summary>Statistics screenshot</summary>
  <img src="docs/assets/statistics.png" alt="Kotel statistics showing token usage by agent and computer and a task table sorted by finish time">
</details>

<details>
  <summary>Team network permissions</summary>
  <img src="docs/assets/network.webp" alt="Team settings showing the source network, allowed project and Ask every time policy">
</details>

<details>
  <summary>Task archive</summary>
  <img src="docs/assets/archive.webp" alt="The archive beside a conversation, with finished tasks from three sample projects">
</details>

## Getting started

Kotel runs on Apple Silicon Macs with macOS 15 or later, and on x64 and ARM64 Windows and Linux computers. Kotel verifies signed in-app updates. The Mac app is ad-hoc signed and the Windows executables are unsigned, so a first download can trigger an operating system prompt. See the [installation guide](docs/DOWNLOAD.md) for each platform.

1. [Download and start](docs/DOWNLOAD.md) the app on each computer.
2. Create a project from the welcome screen. On each worker computer, use the same project name and choose its local folder.
3. Open **Agents**. Install or find the CLI, sign in and confirm folder trust when prompted.
4. In **Settings → Projects → MCP plugins**, connect Kotel for your coordinator. Open a new chat in that project folder and ask it to run `list_agents`.
5. For a network of computers, open **Settings → Network → My network** on the host and [invite each worker computer](docs/DOWNLOAD.md#connect-more-computers).

## Status

| Part | State |
|---|---|
| Mac app | Apple Silicon, macOS 15 or later. Updates through Sparkle. The app is ad-hoc signed. Apple notarization is pending. |
| Windows and Linux | x64 and ARM64 packages. Windows installs for the current user. Linux can run from the downloaded file or install for the current user. Windows downloads may trigger SmartScreen. |
| Workers | Claude Code, Codex, Grok Build and Google Antigravity. The team pilot uses a restricted Claude task profile. |
| Network | Local network and internet modes, invitations by code and TLS with a pinned certificate. Use invitations for your own trusted computers. [Server guide](docs/BROKER.md) |
| Team pilot verification | Three isolated local servers and a fake worker exercised assignments, approvals and planned gateway transfer. Physical cross-network and real-provider acceptance are pending. |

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
