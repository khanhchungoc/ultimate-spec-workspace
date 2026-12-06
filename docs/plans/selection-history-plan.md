# Plan: Selection History ("History for This Part")

Status: **Draft — Pending E2E Review** *(Implement first)*
Packages: `packages/ide-ext` (line-range Git history) and `packages/ui-core` (action bar trigger, scoped History tab, focused compare & partial restore). `packages/web` is unchanged (no local Git in browsers).
Builds on: `ide-ext/src/gitHistory.ts`, `ui-core/src/ui/historyPanel.ts`, `ui-core/src/diff/diffEngine.ts`, `ui-core/src/diff/diffUi.ts`, `ui-core/src/ui/actionBar.ts`, `ui-core/src/ui/app.ts`, `ui-core/src/adapter.ts`.

---

## 1. Goal & User Value

When reviewing a long spec, users often want to know: *"Who changed this specific paragraph, table row, or section, when did it change, and what did it say before?"*

Selection History answers this directly inside the Spec Browser for **both local-only and remote Git repositories**:

- Highlight any part of a Markdown file (prose, block, table row, or heading section) and click **See history**.
- The **History** tab lists **only** the commits that touched that specific part—showing who changed it, when, and the commit message (with a consistent `ⓘ` unclear-author disclaimer shared across Selection History, Whole-File Version History, and Comments).
- Clicking a version shows visual differences for **only that part**, with a one-click **Restore this part** that reverts just that selection without touching the rest of the file.

---

## 2. End-to-End User Flow

### 2.1 Entry Points
- **Floating action bar & right-click menu:** Add **See history** on:
  - Text selections (single or multi-block)
  - Individual blocks (paragraphs, lists, callouts, code blocks)
  - Table rows and full tables
  - Headings
- Hidden automatically when `gitHistory` is unavailable or the open file is not Markdown.

### 2.2 Selection-to-Line-Range Mapping
- Maps the user's selection to exact 1-based source line numbers (`startLine..endLine`) using existing block, table, and section line metadata:
  - **Text selection / single block / table row:** Exact `startLine..endLine` of the selected block(s) or row.
  - **Heading:** Covers the heading and its entire section down to the next same-level or higher heading (reusing `getSectionLineRange`).

### 2.3 Scoped History Tab (`Part History` Mode)
- Opens the right-hand **History** tab with a scope banner at the top:
  - e.g., `Part history · Lines 42–48` (or the heading title) + a **Show whole file** button to switch back to full-file history.
- Lists only commits that modified those lines (subject, author name, relative date with full date on hover, short hash, 50 per page + **Show more**).
- **Unclear-author disclaimer (`ⓘ`):** When authorship is approximate (e.g., squashed multi-author commit, merge commit, different committer, or bot/missing author), a subtle `ⓘ` icon appears beside the author name consistently across Whole-File History rows, Part History rows, Compare banners, and committed Comment author headers; hovering or focusing shows a plain-English explanation.
- Shows **"Changes since last commit"** at the top if the selected part currently differs from `HEAD`.
- **Never-committed part:** Shows a clear message (*"This part hasn't been committed yet."*).

### 2.4 Focused Compare & Visual Diff
- Clicking a version enters compare mode with a slim banner:
  - `Comparing part (Lines 42–48) with "<subject>" · <author> (ⓘ if unclear) · <date> · <hash>` + **Restore this part** + **Exit compare**.
- Reuses the existing visual diff engine (`diffEngine.ts` / `diffUi.ts`) to highlight differences (green additions, red removals, cell-level table diffs) **strictly on the selected part**, leaving the rest of the document untouched.

### 2.5 Safe Partial Restore
- Clicking **Restore this part** replaces **only** `startLine..endLine` in the current document with that historical version's text as an unsaved edit:
  - Rest of the file stays byte-for-byte untouched.
  - Full Undo support (`Ctrl+Z`) and `Ctrl+S` to save.
  - Guards against line-range drift if the user edited the document while comparing.

---

## 3. Technical Design & Guardrails

### 3.1 Adapter Contract (`packages/ui-core/src/adapter.ts`)
- Define one shared `AuthorUncertainty` type:
  - `{ reason: 'squashed-multi-author' | 'different-committer' | 'merge-commit' | 'unknown-or-bot'; details: string }`
- Attach optional `authorUncertainty?: AuthorUncertainty` to both `GitCommitInfo` (covering Whole-File and Part History) and `CommentOrigin` (`status: 'committed'`).
- Extend `GitHistoryAccess` with:
  - `getSelectionLog(relativePath: string, opts: { startLine: number; endLine: number; skip?: number; limit?: number }): Promise<GitSelectionLogResult>`
  - Returns commits touching that range, the historical text slice for each commit, `changedSinceHead`, and `hasMore`.

### 3.2 Host Backend (`packages/ide-ext/src/gitHistory.ts`)
- Runs `git log -L <startLine>,<endLine>:<repoRelativePath>` via `execFile` (no shell), which natively tracks the line range backward across line shifts and file renames.
- Extract one shared `detectAuthorUncertainty(...)` helper used by `getLog`, `getSelectionLog`, and `getCommentOrigin` (including committer `%cn`, `%ce`, parent hashes `%P`, and `Co-authored-by` trailers `%(trailers:key=Co-authored-by,valueonly)` in all three Git log formats):
  - **Squashed / Co-authored:** Multiple `Co-authored-by:` trailers or squash-merge commit message.
  - **Different human committer:** Author differs from committer (excluding standard hosting web-UI committers like `GitHub` / `noreply@github.com`).
  - **Merge commit:** 2+ parent commits.
  - **Missing / bot author:** Empty author, `"Unknown"`, or `[bot]`.
- Parses commit metadata + reconstructs the historical text slice for each commit.
- **Guardrails:**
  - Strict 1-based integer validation (`startLine >= 1`, `endLine >= startLine`).
  - Workspace boundary checks (`resolveWorkspacePath`).
  - 10s timeout and 20 MB `maxBuffer` per command.

### 3.3 Local Git Reusability Guarantee
- Selection History uses the exact same `GitHistoryAccess` contract (`createGitHistory`) and resolves `git rev-parse --show-toplevel` from the open file's directory—with zero dependency on a remote repository.
- When **Local Git Setup** and **Publish** are added later, local-only repos get Selection History automatically with no changes, and post-publish/post-init refreshes simply call `historyPanel.reload()` (working identically in both Whole File and Part History modes).

### 3.4 Viewer UI (`packages/ui-core/src/ui/`)
- `actionBar.ts`: Add **See history** item for eligible Markdown selections/blocks/rows/headings.
- `historyPanel.ts`: Add Part History scope banner (`Part history · Lines X–Y` + **Show whole file**), `ⓘ` unclear-author disclaimer on Whole-File and Part History rows, and never-committed empty state.
- `commentsPanel.ts`: Render the same `ⓘ` unclear-author disclaimer icon + plain-English tooltip next to committed comment authors.
- `app.ts`: Extract `startLine..endLine`, wire **See history** → `historyPanel`, render focused diff + Compare banner `ⓘ` disclaimer, and perform surgical line-range restore on **Restore this part**.

---

## 4. Verification Plan

1. **Unit tests:**
   - `-L` log parser and historical slice reconstruction.
   - `authorUncertainty` detection for all 4 signals across `getLog`, `getSelectionLog`, and `getCommentOrigin` + no-false-positive normal commit.
   - `historyPanel` and `commentsPanel` rendering the `ⓘ` disclaimer tooltip consistently, plus Part History header, **Show whole file** toggle, and empty state.
   - `actionBar` **See history** visibility rules.
   - Surgical range restore + Undo.
2. **Integration tests (real temporary local Git repos):**
   - Line shifts above/below the tracked block.
   - Table row and heading section history.
   - File renames (`--follow` / `-L`).
   - Uncommitted new block (empty state).
3. **Manual VS Code E2E checks:**
   - Highlight prose, table row, and heading → **See history** → compare → **Restore this part** → Undo / Save.

---

## 5. Out of Scope (v1)

- Commit-to-commit diffing (always compares historical version vs. current).
- Non-Markdown files (diagrams, binaries, code).
- Standalone web app (`packages/web`).
