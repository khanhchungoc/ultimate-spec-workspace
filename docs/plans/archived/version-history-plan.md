# Plan: Version History (compare a spec with any earlier commit)

Status: **Implemented** (2026-12-03). Decisions 1–3 taken as recommended.
Packages: `packages/ide-ext` (Git access), `packages/ui-core` (History tab + compare mode). `packages/web` is unchanged (no Git in the browser).
Builds on: the visual diff engine (`diff/diffEngine.ts`, `diff/diffUi.ts`), the right panel tabs (Outline / Comments in `ui/app.ts`), and the `gitHistory` capability flag that already exists in `adapter.ts` (today always `false`).
Roadmap item: `project-summary.md` §3.E **Version History Drawer** (Should, Planned).

## 1. Goal

A BA opens a spec and asks: *"What did this say last week? What did the AI change since my last commit?"* Today the answer needs Git commands or VS Code's raw text diff.

Version History answers it inside the spec browser:

- A **History** tab in the right panel lists the commits that changed the open file.
- Clicking a commit shows the current file with that older version's differences marked, using the **same** green/red prose diff, row-matched table diff and Jump pill the user already knows from AI edits.
- **Exit compare** returns to the normal view. Nothing is written to disk unless the user restores a part and saves.

VS Code (and Cursor / Kiro / Antigravity) only. The browser version keeps `gitHistory: false` and shows no History tab.

## 2. Guiding rules (low maintenance)

- **Reuse the diff engine as-is.** Compare mode only swaps the "old text" the engine diffs against. No new diff code.
- **Read-only Git.** This feature only reads history (`git log`, `git show`). No commit, fetch or push here; those come later and reuse the Git helper built now.
- **One new host module, one new panel module.** `ide-ext/src/gitHistory.ts` and `ui-core/src/ui/historyPanel.ts`. `app.ts` only wires them in.
- **No new libraries.**

## 3. Behaviour

### 3.1 History tab

- Third tab in the right panel: **Outline · Comments · History**. Shown only when the host reports `gitHistory: true` and the open file is Markdown (`.md`). Other file types: tab hidden (the diff engine is Markdown-only). VS Code always reports `gitHistory: true`; a missing Git shows the "Git isn't available" message in the tab.
- The tab loads the list the first time it is opened for a file (not on every file open, so browsing stays fast).
- Each row: commit message (first line), author name, relative date ("3 days ago", full date on hover), short hash.
- Top row, only when the file on disk differs from the last commit: **"Changes since last commit"**. Clicking it compares with the last commit (`HEAD`). This is the most common question, so it gets its own row.
- Shows the latest **50** commits; a **Show more** button loads the next 50 (up to 1,000; Git's `--skip` does not work with `--follow`, so each page re-reads from the newest commit).
- The list is re-read each time the History tab is picked again (a commit may have happened meanwhile).
- History follows renames (a spec renamed with the file manager keeps its older history).
- Empty / error states, in plain words:
  - Not in a Git folder: "This file isn't in a Git repository, so there's no history."
  - New, never-committed file: "No saved versions yet. History appears after the first commit."
  - Git not available: "Git isn't available in VS Code, so history can't be shown."

### 3.2 Compare mode

- Clicking a commit enters compare mode. The selected row stays highlighted.
- A slim banner under the toolbar: **Comparing with** "docs: tighten validation rules" · Khanh · 3 days ago · `a1b2c3d` · **[Exit compare]**.
- The document shows the **current** text (including unsaved edits) with differences against the chosen version marked, exactly like an AI-edit diff. The Jump pill counts and steps through the changes.
- Per change, the inline buttons read **Hide** (was Accept) and **Restore** (was Reject):
  - **Hide** clears the mark for that change only. Nothing changes in the file.
  - **Restore** puts back the old version of that block or table row. The file becomes unsaved (Save dot shows); the user presses Save (`Ctrl+S`) to write it. *(Decision 2 below.)*
- Pill buttons: **Hide all** and **Restore all** (Restore all asks to confirm first: it replaces the whole file with the old version).
- Clicking another commit switches the comparison. Clicking the selected one again, the banner's **Exit compare**, or `Esc` (when no editor or dialog is open) leaves compare mode.
- Editing while comparing works as today: clicking a changed block to edit it hides that block's marks.
- If an AI agent or `git pull` changes the file while comparing, the document reloads and the diff is recomputed against the **same** chosen version.
- Opening another file, or the file being deleted, leaves compare mode.
- When compare mode ends, the normal AI-edit diff state (`lastReviewedText`) comes back as it was before.

### 3.3 Out of scope (v1)

- History of diagrams (`.html`, `.mmd`) and binary previews.
- Comparing two old commits with each other (always old vs current).
- Branch picker, blame per line, Fetch / Commit / Push.
- Browser version (no Git there).

## 4. Design

### 4.1 Adapter contract (`ui-core/src/adapter.ts`)

Add the optional `git` member already sketched in `project-summary.md` §2:

```ts
export interface GitCommitInfo {
  hash: string;          // full 40-char hash
  shortHash: string;
  subject: string;       // first line of the message
  authorName: string;
  authorDate: string;    // ISO 8601
  /** File path at this commit, workspace-relative (differs from today's path after a rename). */
  pathAtCommit: string;
}

export interface GitFileLog {
  commits: GitCommitInfo[];
  /** True when the file on disk differs from HEAD (drives the "Changes since last commit" row). */
  changedSinceHead: boolean;
  hasMore: boolean;
}

export interface StorageAdapter {
  // ...
  git?: {
    getLog(relativePath: string, opts?: { skip?: number; limit?: number }): Promise<GitFileLog>;
    getFileAtCommit(relativePath: string, hash: string): Promise<string>;
  };
}
```

`capabilities.gitHistory` is `true` in the VS Code spec browser adapter. A file outside any repository returns `{ status: 'not-repo' }` and missing Git `{ status: 'no-git' }`; the panel shows plain-language messages for both.

### 4.2 Host side (`ide-ext/src/gitHistory.ts`, new)

- Runs the `git` program directly with `execFile` (no shell), using the Git path VS Code itself uses (`vscode.git` extension → `getAPI(1).git.path`), else plain `git`. *(Decision 1.)*
- Repo root: `git rev-parse --show-toplevel` from the file's folder (works for multi-root workspaces and nested repos; `<folder-name>/path` is resolved with the existing `resolveWorkspacePath`).
- Log: `git log --follow --format=<fields separated by NUL> --name-only --skip=N -n 51 -- <file>`; asking for 51 tells us whether more exist. The `--name-only` line gives the path at each commit (rename support).
- Changed since HEAD: `git diff --quiet HEAD -- <file>` (exit code 1 = changed). Untracked file → no commits, empty state.
- File at commit: `git show <hash>:<pathAtCommit>`.
- Guards (trust boundary, the webview is less trusted than the host):
  - `hash` must match `^[0-9a-f]{7,40}$`; `pathAtCommit` must be one the log returned for this file (kept in a small per-file cache), never a free path from the webview.
  - Requested file must resolve inside an open workspace folder (existing `resolveWorkspacePath`).
  - 10 s timeout and 20 MB output limit per command; errors are reported as plain messages, never raw stderr dumps.
- Message wiring in `extension.ts`: two new cases, `gitGetLog` and `gitGetFileAtCommit`, alongside the existing `readFile` etc.; the inline webview adapter gains the matching `git` object and sets `gitHistory` from a `gitAvailable` flag passed at panel creation. The Spec Files sidebar adapter stays `gitHistory: false`.
- The log parser is a pure function (`parseGitLog(stdout)`) so it can be unit-tested without Git.

### 4.3 Viewer side

*As built:* instead of swapping `lastReviewedText`, the diff base comes from `diffBaseText(compareSession, lastReviewedText)` (`diff/compareSession.ts`), so the AI-review snapshot is never stashed or restored. User edits while comparing keep the AI-review snapshot in sync only if nothing was waiting for review (`editKeepsReviewInSync`).

**`ui-core/src/ui/historyPanel.ts` (new)** — renders the History tab: rows, relative dates, Show more, empty/error states, selected row, keyboard (Up/Down between rows, Enter to compare). Exposes `createHistoryPanel(host, { load, onSelect })` and `setSelected(hash | null)`. No knowledge of the diff engine.

**`ui-core/src/ui/app.ts` (wiring)**

- `rightPanelTab` type becomes `'outline' | 'comments' | 'history'` (also `UserSettings.rightPanelTab`); tab button added in the existing tab strip builder; arrow-key cycling already works off the button list.
- New state `compareSession: { hash; label; baseText; savedReviewedText } | null`.
  - **Enter:** fetch old text via `adapter.git.getFileAtCommit`, store `savedReviewedText = lastReviewedText`, set `lastReviewedText = baseText`, `recomputeDiffs()`, render banner. Turn **off** flash mode's 5-second auto-clear while comparing.
  - **Exit:** `lastReviewedText = savedReviewedText` (or `currentText` if the file changed meanwhile), clear banner and selected row, `recomputeDiffs()`.
  - **Restore** (reject handlers, ~lines 3296, 3318 and Restore all ~783): when `compareSession` is set, apply the mutation but **do not** call `guardedSave`; mark dirty instead.
  - **External change** (`applyDiskVersion`) and `applyDocumentMutation`: when `compareSession` is set, keep `lastReviewedText` as the commit text instead of resetting it.
  - **File switch / delete / review mode start:** exit compare first.
- Button labels Hide / Restore come from a small label switch in `diffUi.ts` (`mode: 'review' | 'compare'`), not duplicated markup.
- Styles: banner + history rows in `styles/spec-browser.css`, using existing tokens and the 22px row look of the file list.

### 4.4 Docs

- `project-summary.md` §3.E: Version History Drawer → **Completed** with the final behaviour and limits; §2 adapter list gains `git.getLog` / `git.getFileAtCommit` as built.
- README feature list: one line.

## 5. Tests

Fast tests only, per the repo's testing baseline (no E2E until a `main` PR).

| Area | Test file | What |
|---|---|---|
| Log parsing | `ide-ext/test/gitHistory.test.ts` | Normal log, rename across commits (`pathAtCommit`), message with odd characters, empty output, the 51st-row "has more" rule. |
| Input guards | same | Bad hash rejected; path not from the log rejected. |
| Real Git (one test) | same | Temp repo with 3 commits and a rename: log + `getFileAtCommit` return the right text. Skipped automatically if `git` is missing. |
| History panel | `ui-core/test/historyPanel.test.ts` | Rows, relative dates, "Changes since last commit" row, Show more, empty/error states, selection. |
| Compare session | `ui-core/test/compareSession.test.ts` (logic pulled into a tiny pure helper) | Enter/exit restores the previous review base; external change keeps the commit base; Restore marks dirty without saving. |

Existing `diffEngine.test.ts` already covers the diff itself.

## 6. Decisions needed

1. **How to talk to Git.** *Recommended:* run the `git` program directly (using VS Code's Git path). Pro: follows renames, works the same in VS Code, Cursor, Kiro and Antigravity. Con: a small amount of output parsing. *Alternative:* VS Code's built-in Git extension API. Pro: no parsing. Con: its per-file history does not follow renames, and fork editors sometimes lag behind on its API.
2. **What "Restore" does.** *Recommended:* puts the old part back as an **unsaved** change; the user presses Save. Safer when browsing old versions. *Alternative:* save to disk immediately, like Reject does for AI edits today (consistent, but one click rewrites the file).
3. **Where the list lives.** *Recommended:* a History tab in the existing right panel (no new drawer, consistent with Outline/Comments). *Alternative:* a separate left drawer as the roadmap name suggests (more code, competes with the file list).

## 7. Order

1. `gitHistory.ts` + parser tests (host only, no UI).
2. Adapter contract + `extension.ts` message cases + `gitHistory` capability.
3. `historyPanel.ts` + History tab wiring + tests.
4. Compare mode (banner, base swap, Hide/Restore labels, external-change and file-switch rules) + tests.
5. Styles, then `project-summary.md` / README updates.

One feature branch; one PR to `main` (repo has no `stg`). Rough size: ~250 lines host, ~350 lines viewer, ~250 lines tests.

## 8. Risks

- **Large `app.ts`.** Compare rules touch the same code paths as AI-edit diffs. Mitigation: all compare checks go through one `compareSession` variable and a pure helper with tests.
- **Very long histories / huge files.** Capped at 50 commits per page and 20 MB per command.
- **Git not on PATH but VS Code Git disabled.** The tab stays hidden; no error popups.
