# Native Windows App with Built-in Chat: Plan

- **Status:** Draft, not started
- **Version checked:** `origin/main` at `cc12333` (v1.0.71), 2026-12-07
- **Goal:** Turn Ultimate Spec Explorer into a standalone Windows app. It has its own chat panel and talks to the agent runtime the user already has installed (Claude Code, later Codex CLI).
- **Delivery:** A portable `.exe` first. A Microsoft Store package (MSIX) later, from the same build.

## 1. Why this is feasible

- `packages/ui-core` is the whole UI. It never touches files directly, only through the `StorageAdapter` interface (`packages/ui-core/src/adapter.ts`).
- Today there are two thin hosts: the VS Code extension (`packages/ide-ext`) and the browser app (`packages/web`). The Windows app is a third host.
- Most file logic in `ide-ext` is plain Node code that does not need VS Code: `fileOps`, `linkRewrite`, `linkScan`, `searchText`, `gitHistory`. It can be shared.

## 2. Decisions

| Topic | Decision | Reason |
| --- | --- | --- |
| Shell | Electron | Reuses the Node file/Git code and the existing UI unchanged. Tauri would be lighter on RAM but needs the file and Git logic rewritten in Rust. |
| Agent connection | Start the installed agent CLI as a background process and read its streamed JSON output | Reuses the user's login, skills and MCP servers. The app stores no API keys. |
| First runtime | Claude Code (`claude -p --output-format stream-json`) | Most used by the target users. |
| Second runtime | Codex CLI (`codex exec --json`), behind a small adapter layer | Same chat panel, different event format. |
| Third runtime | Antigravity | Decided by the user (order: Claude, Codex, Antigravity). How to connect is not yet known; needs a short research spike before Phase 6. |
| Spec rule change | Reverse "Won't: Built-in AI Chat" in `project-summary.md`: the IDE extensions stay copy-only; the Windows app has its own chat | The old rule avoided breaking across IDEs. That does not apply to a standalone app. |
| Packaging | electron-builder: `portable` target now, `msix` target later | One build, two outputs. |

## 3. Design rules (so the Store version stays possible)

1. User data lives only in the user's AppData folder, never next to the app files. A Store install is read-only.
2. Find the agent CLI through `PATH`, plus a "choose location" setting. This works in both versions.
3. No self-update code in the app. The portable build only offers "check for updates" (opens the download page). The Store handles updates itself.
4. The existing IDE copy-to-clipboard flow (`chatBridge.ts`) stays as is for the extensions.

## 4. Phases

### Phase 0: Spec and scaffolding (about 0.5 h)

- Update `project-summary.md`: flip the "Built-in AI Chat" row, add a "Windows app" target row.
- Add the new package folder `packages/desktop` to the workspaces list.

### Phase 1: Share the Node-only logic (1–2 h)

- Move the VS Code-free modules out of `ide-ext` into a shared package. Both `ide-ext` and `desktop` import from it.
- **Done when:** existing `ide-ext` tests pass unchanged and the extension still builds.

### Phase 2: Electron shell and Windows file adapter (3–5 h)

- Main process: open folder, read/write files, file watching, Git history, move to Recycle Bin.
- A `StorageAdapter` for the app, plus settings saved in AppData.
- Load `ui-core` in the window. Reuse the same message shapes as the VS Code host where possible.
- **Done when:** the app opens a folder and works like the browser version, including move-with-link-update.

### Phase 3: Chat panel with Claude Code (4–6 h)

- New chat panel in `ui-core`, shown only when the host says it supports chat (capability flag, like `gitHistory`).
- Shows: messages, streamed replies, tool activity, and approve/deny prompts for tool use and file edits. Without approval prompts the agent hangs, so this is required.
- Session list and resume.
- Review notes and `@path:Lx-Ly` quotes go straight into the chat input instead of the clipboard.
- Agent process management: start, stop, crash recovery, working folder = open spec folder.
- **Done when:** a user can ask the agent to edit a spec, approve the change, and see the file refresh.

### Phase 4: Portable build (about 0.5 h)

- electron-builder `portable` target and an "agent location" setting.
- **Done when:** a single `.exe` runs on a clean Windows machine.

### Phase 5: Second runtime, Codex CLI (2–3 h)

- Map its event stream to the same chat panel through the adapter layer.

### Phase 6: Third runtime, Antigravity (research spike first, estimate after)

- Find out what Antigravity offers for outside programs to drive it (command line, local server, or none).
- If a stable way exists, add it as another adapter. If not, report back and decide with the user.

### Phase 7: Microsoft Store package (1–2 h build, plus review wait)

- Add the `msix` target and Store assets (icons, screenshots, description, privacy policy page).
- Submit as a "full trust" desktop app, explaining that it launches the user's installed agent CLI.
- The Store signs the package. Microsoft's review takes days and cannot be sped up.

## 5. Estimate

AI build time is 12–20 h in total, about 2–4 working days with review rounds. Phases 0–4 (a working portable app with Claude Code) are about 9–14 h.

## 6. Risks

| Risk | Mitigation |
| --- | --- |
| Cannot run or screenshot a Windows app in the Linux build container | Unit-test the logic here; the user tests on Windows and reports errors. Plan 2–3 extra rounds. |
| Agent CLIs change their streaming format | Keep parsing in one adapter file per runtime, with tests built on recorded sample streams. |
| Finding the CLI on Windows (`PATH`, `.cmd` shims) | Manual location setting plus clear error text. |
| Permission prompts missed or hung | Approve/deny UI is a Phase 3 requirement; time-out and "stop" button. |
| Electron RAM use (RAM work is already in progress, see `ram-usage-root-cause-plan.md`) | One window, no hidden-tab copies; measure after Phase 2. |
| Portable build triggers SmartScreen warning | Expected without a paid certificate; document it. Store build avoids it. |
| Store reviewers question the "full trust" access | Plain explanation in the submission. |

## 7. Out of scope

- macOS and Linux builds (the setup would allow them later).
- Running agents without an installed CLI (no built-in model access, no API keys).
- A paid code-signing certificate for the portable build.

## 8. Open questions

Decided (2026-12-07):

- Runtime order: Claude Code, then Codex CLI, then Antigravity.
- Store account: individual.

Still open:

- Should the portable build offer an optional "keep data next to the exe" mode (a true carry-on-a-USB-stick mode)? Default: no.
