# Plan: Easy Local Git Setup, Consistent Publish Flow & Selection History

Status: **Draft — Pending E2E Review**
Packages: `packages/ide-ext` (Git setup, publish, line-range history, workspace listeners) and `packages/ui-core` (setup UI, Publish modal, Selection History UI, action bar entry). `packages/web` is unchanged (no local Git in browsers).
Builds on: `ide-ext/src/gitHistory.ts`, `ui-core/src/ui/historyPanel.ts`, `ui-core/src/markdown/comments.ts`, `ui-core/src/diff/diffEngine.ts`, `ui-core/src/ui/actionBar.ts`, `ui-core/src/adapter.ts`.

---

## 1. Goals & Core Product Principle (Consistency First)

Business Analysts and developers share the same Spec Browser. To make version history effortless for non-technical users without surprising developers, the entire workflow follows one rule:

- **`Ctrl+S` / Save always does one thing everywhere:** it writes the file to disk and never quietly modifies Git's staging area.
- **One consistent Save → Publish workflow** across both local-only and remote Git repositories.
- **AI edits stay unstaged** until the user explicitly reviews and includes them in **Publish**.

---

## 2. Phase 1 — Easy Local Git Setup & Identity

**Goal:** Anyone opening a regular folder (no Git installed, or no Git repository yet) can turn on Version History and comment authorship in under 30 seconds.

### 2.1 Entry Points
- **History tab empty states:** Replace the dead-end *"Git isn't available"* (`no-git`) and *"This file isn't in a Git repository"* (`not-repo`) messages with clear action buttons: **Install Git** or **Turn on Local History**.
- **Settings panel:** Add a **Local History Setup** entry so users can also initialize or configure identity from Settings.

### 2.2 Guided Git Install (`no-git`)
- **Windows:** Offer a 1-click **Install Git** button that runs `winget install Git.Git` in a visible VS Code terminal, plus a fallback link to the official Git installer (`https://git-scm.com/download/win`) if `winget` is unavailable.
- **macOS:** Trigger Apple's Command Line Tools installer (`xcode-select --install`).
- **Linux:** Show plain instructions for the system package manager.
- Include a **Check again** button so setup continues smoothly once installation finishes.

### 2.3 Identity Setup (Name & Email)
- Prompt for **Display Name** (required) and **Email** (optional for local-only use; uses a safe local placeholder such as `<name>@local.spec` if left blank).
- Let the user choose whether to save this identity **globally** (recommended, so future folders skip this step) or **for this folder only**.
- Automatically skip this step if Git `user.name` and `user.email` are already configured.

### 2.4 Local Repository Initialization
- Run `git init` in the chosen folder.
- Create or update `.gitignore` to ignore temporary tool folders (including `.spec-review/`).
- Create an initial baseline commit (`"Initial version"`) so Version History and *"Changes since last commit"* work immediately.

### 2.5 Nested & Multi-Folder Workspace Rules
- **Always scope to the open file's own repository:** History, Comments, and Publish resolve `git rev-parse --show-toplevel` from the open file's directory—never assuming the workspace root is the repo.
- **Scan for existing child `.git` folders before `git init`:**
  - If the open file is inside an untracked subfolder (e.g., `parent/project-b/spec.md`), default to initializing `project-b/` so sibling repos stay isolated.
  - If the open file is directly in a parent folder (e.g., `parent/notes.md`) that contains existing child Git repos (e.g., `parent/project-a/`), warn the user clearly and automatically add those child repo folders (`project-a/`) to `parent/.gitignore` before the initial commit so no nested-repo conflicts occur.
  - Always confirm the target folder in a quick folder picker before running `git init`.

### 2.6 Workspace Add / Remove Folder Behavior
- Listen to `vscode.workspace.onDidChangeWorkspaceFolders` (covers both the sidebar Add/Remove buttons and VS Code's native folder picker).
- **Adding a folder:** Non-destructive. Already-tracked folders work immediately; untracked folders offer 1-click Local History setup (reusing global identity if already set).
- **Removing a folder:** Leaves `.git` and all history intact on disk. Immediately clears any cached Git status or Publish badges belonging to the removed folder, and cleanly resets any open Publish modal or History view tied to it.

### 2.7 Comment Authorship
- Reuses `getCommentOrigin` in `ide-ext/src/gitHistory.ts`.
- New comments show `<Your Name> · Draft` while uncommitted, and permanently lock in `<Your Name>` + timestamp once published.

---

## 3. Phase 2 — Consistent Publish Flow (Local & Remote Git)

**Goal:** One predictable **Save → Publish** flow for both local-only and remote Git repositories, without hidden auto-staging.

### 3.1 Pure Save & Toolbar `Publish` Button
- **`Ctrl+S` / Save:** Writes to disk only.
- **Toolbar `Publish` button:** Shown when the open file's repository has uncommitted changes, with a compact changed-file count badge.

### 3.2 Publish Modal
- Scoped to the active file's repository; the modal header shows the repository folder name (e.g., `Publish to project-a`).
- **File checklist:**
  - **Staged changes** (if any, e.g., staged by a developer in Source Control) appear pre-checked at the top.
  - **Other changed files** (saved spec edits, AI edits, new/deleted files) appear below with **Select all** and individual checkboxes. When nothing is staged yet, the currently open file is pre-checked for convenience.
- **Version note:** Text input pre-filled with a sensible default (e.g., `"Update login-spec.md"`).
- **Missing identity guard:** If the repo has no Git `user.name` / `user.email` configured, prompt for it inline before committing.
- **Local-only repo:** Primary button is **Publish Version** (creates a local commit).
- **Remote-connected repo:** Primary button is **Publish** (creates a local commit) + an optional, unchecked-by-default **Also push to remote** checkbox. If push is rejected because the remote is ahead, show a clear message asking the user to pull/sync first—never force-push.
- **Safe commit isolation:** Commit only the files checked in the dialog without clobbering unchecked files or unrelated developer work. When committing a subset while other files are already staged, commit only the selected paths cleanly (and warn clearly if partial hunk staging exists).

### 3.3 Post-Publish Refresh
- Refresh the **History** tab, clear the *"Changes since last commit"* row, update the **Publish** badge count, and refresh **Comments** from `Draft` to their committed author + date.

---

## 4. Phase 3 — Selection History ("History for This Part")

**Goal:** Let both local and remote Git users inspect, compare, and revert the history of just one paragraph, table row, or heading section.

### 4.1 Trigger & Line-Range Mapping
- Highlight any text, click a block/table row, or select a heading → choose **See history** in the floating action bar or right-click menu.
- Map the selection to its exact 1-based source line range (`startLine..endLine`) using existing block, table, and section line metadata (selecting a heading covers the entire section down to the next same-level or higher heading).

### 4.2 Line-Range History Backend
- Run Git's built-in line-range history (`git log -L <startLine>,<endLine>:<file>`) to trace only commits that touched those lines—automatically following line shifts and file renames.
- Return commit metadata (who, when, message, short hash) and the historical text slice of that part at each version.

### 4.3 Scoped History Panel UI
- Reuse the right-hand **History** tab with a scope banner at the top: e.g., `Part history · Lines 42–48` + a **Show whole file** button to return to full-file history.
- Show a clear empty state if the selected part was just added and has never been committed yet.

### 4.4 Focused Compare & Partial Restore
- Clicking a version diffs the current text of that part against the historical version using the existing visual diff engine (green/red prose diff, cell-by-cell table diff).
- Clicking **Restore this part** splices **only** that range/block into the document as an unsaved edit—leaving the rest of the file untouched, with full Undo support and `Ctrl+S` to save.

---

## 5. Architecture, Modules & Security Guardrails

### 5.1 Planned Modules
- **`packages/ui-core/src/adapter.ts`:** Extend `GitHistoryAccess` / `StorageAdapter` with optional local setup, status/publish, and line-range history methods.
- **`packages/ide-ext/src/gitSetup.ts` (new):** Git detection, guided install trigger, identity config, child-repo scan, `.gitignore` protection, `git init` + initial commit.
- **`packages/ide-ext/src/gitPublish.ts` (new):** Scoped repo status, safe subset commit, optional remote push.
- **`packages/ide-ext/src/gitHistory.ts`:** Add `getSelectionLog(fileAbs, startLine, endLine)` and historical slice extraction.
- **`packages/ide-ext/src/extension.ts`:** Wire new webview messages and `onDidChangeWorkspaceFolders` cleanup/refresh.
- **`packages/ui-core/src/ui/historyPanel.ts`:** Setup empty-state actions + Selection History scope banner.
- **`packages/ui-core/src/ui/publishModal.ts` (new):** Publish checklist modal + inline identity prompt.
- **`packages/ui-core/src/ui/actionBar.ts` & `app.ts`:** **See history** action, **Publish** toolbar button, and partial-range restore splice.

### 5.2 Security & Reliability Guardrails
- Run all Git commands via `execFile` with no shell interpolation.
- Validate all file paths against open workspace boundaries (`resolveWorkspacePath`).
- Strictly validate commit hashes (`^[0-9a-f]{7,40}$`) and 1-based line numbers (`startLine >= 1`, `endLine >= startLine`).
- Enforce command timeouts and `maxBuffer` limits; never force-push.

---

## 6. End-to-End Verification Matrix

| Scenario | Expected Result |
| :--- | :--- |
| **No Git installed** | History tab offers **Install Git** + **Check again**; completes setup once installed. |
| **Plain folder (no `.git`)** | **Turn on Local History** prompts for Name/Email, initializes repo, ignores `.spec-review/`, creates `"Initial version"`. |
| **Parent folder with child `.git` repos** | Warns user, defaults to untracked subfolder or adds child `.git` folders to parent `.gitignore`. |
| **Add / Remove workspace folder** | Added folder works immediately; removed folder clears cached status/badges without deleting `.git` on disk. |
| **Save (`Ctrl+S`) + Publish** | `Ctrl+S` saves to disk only; **Publish** commits checked files, updates History, and locks in Comment author. |
| **Remote repo Publish + Push** | Commits locally; optional push succeeds or reports pull-required cleanly if remote is ahead. |
| **Selection History** | Highlighting text/row/heading → **See history** shows scoped commits, diffs only that part, and **Restore this part** splices only that range. |

---

## 7. Out of Scope (v1)
- Standalone web app (`packages/web`) — no local Git access in browsers.
- Auto-staging on `Ctrl+S` save.
- Commit-to-commit diffing (always compares historical version vs. current).
- Branch creation, switching, or merge UI.
