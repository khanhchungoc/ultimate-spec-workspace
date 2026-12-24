# High RAM Usage in VS Code: Root Cause Report and Remediation Plan

- **Version checked:** `origin/main` at `fd3a42c` (v1.0.49), 2026-12-06
- **Symptom reported:** Ultimate Spec Explorer pushes VS Code to 4–5 GB of RAM. CPU and disk not yet checked.
- **Method:** Code review of the extension and the shared UI, plus small measurements in Node.js. No live profiling inside VS Code yet (see "Confirm on your machine").

## 1. Summary

Two design choices multiply each other:

1. **Every spec tab is a separate, always-alive browser page.** Each Markdown file opened in VS Code becomes its own spec browser tab. Every tab is a separate mini-browser (a "webview"), and the extension tells VS Code to keep each one fully loaded even when its tab is hidden. Each one holds its own copy of the app, diagram engines, the file tree, change tracking and a file watcher. Ten open spec tabs means ten copies of everything.
2. **The file list reads folders that should be skipped.** The file list is meant to skip dependency and build folders (`node_modules`, `bin`, `obj`, `dist`...). The current code only skips what VS Code's own `files.exclude` setting hides, and by default that hides only `.git` and a few system files. So in a typical code repository, the file list reads tens or hundreds of thousands of library files and sends that whole list to every open tab. It does this again whenever files appear or disappear, for example during `npm install` or a build.

Together: (number of open spec tabs + the sidebar) × (one large, often rebuilt file tree each) + (baseline cost of each always-alive tab). That matches 4–5 GB in a code repository with 10–20 spec tabs open.

## 2. Root causes, ranked by likely impact

### RC1: Hidden tabs are never unloaded (high impact)

- Markdown files open in the spec browser by default (`"priority": "default"` for `*.md` in `packages/ide-ext/package.json`). Any Markdown file you open, or an AI agent opens, becomes a new spec browser tab.
- Every spec browser surface asks VS Code to keep its page fully loaded while hidden (`retainContextWhenHidden: true`):
  - Markdown editor tabs: `packages/ide-ext/src/extension.ts:1539`
  - Extra preview tabs (diagrams, images, spreadsheets): `extension.ts:678`
  - The Focus Mode tab: `extension.ts:1593`
  - The Spec Files sidebar: `packages/ide-ext/src/specFilesView.ts:234`
- Each page is a separate Chromium process. Its idle cost is roughly 80–150 MB. After it has shown Mermaid, diagram, PDF or spreadsheet previews it can reach 200–400 MB. Those code bundles are loaded only when needed, which is good, but once loaded they stay in memory while the tab lives.
- VS Code's guidance is to use this setting only when really needed, because hidden pages then keep their full memory.

**Estimated effect:** 10–15 open spec tabs alone can use about 1.5–4 GB.

### RC2: The file tree includes dependency and build folders (high impact in code repositories)

- `walkSpecTree` (`extension.ts:205`) skips only what `files.exclude` hides (`explorerExcludeFor`, `extension.ts:200`). VS Code's default `files.exclude` does not hide `node_modules`, `bin`, `obj`, `dist`, `.venv` or `target`.
- The same file already has a skip list (`SKIP_DIRS`, `extension.ts:28`) with `node_modules`, `dist`, `out`, `bin`, `obj` and others. The link-update search (`listWorkspaceFiles`) uses it, but the file tree does not. This contradicts the documented behaviour in `project-summary.md`: "except hidden, dependency and build folders such as `node_modules`, `bin`, `obj`". It is a regression and a single-source-of-truth gap.
- The whole tree is read synchronously in the extension's background process. It is then sent to each tab and to the sidebar, and each one keeps its own copy.

**Measured (Node.js, synthetic tree shaped like `node_modules`):**

| Files in tree | Size sent per tab | Memory per kept copy |
| --- | --- | --- |
| 15,000 (this repo, `node_modules` only) | 1.5 MB | about 3 MB |
| 150,000 (typical web app) | 14 MB | about 24 MB |
| 300,000 (monorepo / .NET + JS) | 29 MB | about 47 MB |

With the skip list applied, this repo's tree drops from 15,186 entries to 347.

### RC3: Every tab runs its own whole-workspace file watcher, so file changes cause a reload storm (high impact during installs and builds)

- Every spec tab creates its own watcher on every file in the workspace (`WATCH_GLOB = '**/*'`, `extension.ts:79`, created per tab at `extension.ts:733`). The sidebar adds one more (`specFilesView.ts:225`).
- Events are filtered only by `files.exclude`, so `node_modules` and build-output changes get through.
- Any "created" or "deleted" event makes each tab rebuild its tree after 300 ms (`packages/ui-core/src/ui/fileBrowser.ts:285-296`). Folder events send a `reload` to the tab. Each reload means: a full synchronous folder walk in the extension (repeated by each tab), the full tree sent again, and a full redraw in every tab.
- During `npm install`, `dotnet build` or a git branch switch, thousands of events reach N tabs. That produces N full tree rebuilds and transfers every few hundred milliseconds. Memory jumps by hundreds of MB and the garbage collector cannot keep up.

### RC4: The file list redraw builds rows for every file, even in closed folders (medium impact)

- `renderTree` (`fileBrowser.ts:473-480`) builds the HTML for a folder's children before checking whether the folder is closed, then throws it away. Each redraw therefore builds text for every file in the workspace. With RC2, that is 100k+ rows per redraw, per tab.
- When the filter box is used, every matching file (including `node_modules` matches) becomes a real on-screen row, with no limit.

### RC5: Some per-tab records only grow (low to medium impact, grows over a long session)

- The file-activity tracker (`packages/ui-core/src/ui/fileActivity.ts`) keeps every "created" or "deleted" path until the user sees or dismisses it. Paths under build folders are never seen, so they pile up in every tab for the whole session. Deleted files also become ghost rows in the list.
- `headingCache` (`app.ts:290`) and `fileHeadingsCache` (`fileBrowser.ts:235`) keep headings for every file ever opened, with no limit. They are small each, but they never shrink.

### RC6: Large binary previews have no size limit (spike risk)

- PDF, Word, PowerPoint and Excel files are read in full in the extension, converted to text-encoded data (one third larger), sent through the message channel, decoded, then parsed in the tab (`extension.ts:886`, and the preview modules in `packages/ui-core/src/previews/`). There is no size cap. A 100 MB PDF or a large workbook can briefly need several hundred MB to 1 GB in one tab.

### Checked and not a cause

- **Bundle loading:** Heavy viewers (Mermaid, diagram types, PDF, spreadsheet, KaTeX) load only when needed. The core bundle is about 1.8 MB.
- **"Last reviewed" copies:** Stored on disk with a cap (5,000 files, 2 MB each). The startup scan reads files one at a time and is shared between tabs for 10 seconds.
- **Diagram cleanup:** Diagram handles are destroyed on re-render and on file switch. Confirm with live profiling (step V3).

## 3. Remediation plan

### Status overview (2026-12-06)

| Item | Status | Where |
| --- | --- | --- |
| Phase 1.1–1.3: lazy Git-ignored folders, no rows for closed folders, cached `files.exclude` matcher | **Merged** to `main` (PR #123, v1.0.50) | |
| Phase 3 Option A: unload hidden tabs, restore state, per-tab message queue | **Done on branch** `ccr-7c9e7a64-g8unx5`, not merged; waiting for a test in real VS Code, Cursor, Antigravity and Kiro (V4, V5) | Test build shared with the user |
| F1: tab return re-runs the full changes scan (new cost from Option A) | **Done on branch** `perf/ram-usage-remaining-phases` (`reviewedScanCache.ts`, updated incrementally from shared watcher) | Section 3a |
| Phase 1.4: cap the file-activity tracker | **Done on branch** `perf/ram-usage-remaining-phases` (`fileActivity.ts`: 1,000-path cap + `prune` on tree reload) | |
| Phase 2: one shared watcher and file list | **Done on branch** `perf/ram-usage-remaining-phases` (`workspaceWatcher.ts`, `extension.ts`, `specFilesView.ts`, `fileBrowser.ts`) | |
| F2: move file reading off the extension's main thread | **Done on branch** `perf/ram-usage-remaining-phases` (async `fs.promises.*` throughout `extension.ts`) | Section 3a |
| Phase 4: binary preview size cap, fewer copies, heading cache cap | **Done on branch** `perf/ram-usage-remaining-phases` (50 MB cap + Open in default app, `getAssetUrl` + `fetch` with CSP `connect-src`, 50-entry `LruCache`) | |
| F3: no automatic Home tab at startup | **Kept as-is** (user chose to keep auto-opening the Home tab at startup) | Section 3a |
| F4: trim the 0.5 MB style sheet | **Done on branch** `perf/ram-usage-remaining-phases` (removed 11 unused selectors; ~313.5 KB of the ~513 KB built CSS is inlined `.woff2` variable fonts) | Section 3a |
| Option A follow-up: unload all but the 10 most recent tabs (2026-12-23) | **Done on branch** `claude/blissful-brahmagupta-rm16w9`. Commit `7173c6f` had turned `retainContextWhenHidden` back on for every tab. VS Code cannot change that option for one open tab, so the extension replaces an older tab's page with a blank one and loads it again on return. Home and board tabs, and tabs with unsaved edits, an open editor, review notes or a version comparison, stay loaded. Measured once with a limit of 5 on Linux, VS Code 1.151.1, 12 copies of the master test spec: all webviews shared one process, which went from 648 MB to 468 MB (about 26 MB per unloaded tab, not the 80–150 MB estimated in RC1). Return to an unloaded tab: 1.5 s against 0.4 s. | `LOADED_TAB_LIMIT` in `extension.ts`, `onUnloadRequest` in `app.ts` |
| Phase 3 Option B: reuse one spec tab, browser-style "open in new tab" (also from VS Code's Explorer) | **Done on branch** `perf/ram-usage-remaining-phases` (`baSpecBrowser.reuseSingleTab` setting default `true`, plus Open in New Tab in Explorer & Spec Files sidebar) | |

**Recommended order:** F1 (into the Option A PR) → merge Option A → Phase 2 + F2 together (both change how the extension reads files) → Phase 1.4 + Phase 4 → Option B → F3, F4.

Phases are ordered by impact per effort. Each phase is a separate, shippable PR.

### Phase 1: Quick wins (low risk, about 1 day)

**Status:** 1.1–1.4 done. The user chose to keep these folders visible (as VS Code's Explorer does) and read their contents only when opened, instead of hiding them. Which folders: those Git ignores plus `search.exclude` (as VS Code's search does), so spec folders kept in Git are never affected; a name list is the fallback outside Git. On this repo the startup list went from 15,186 entries to 353 (Git call: 4 ms). 1.4 prunes missing paths on tree reload and caps tracked paths at 1,000.

| # | Change | Fixes | Notes |
| --- | --- | --- | --- |
| 1.1 | *(Done, as lazy folders: listed, read on open; Git-ignored + `search.exclude`, fallback `LAZY_DIR_NAMES`; see `makeLazyDirMatcher` in `explorerExclude.ts`.)* File tree and watcher skip dependency and build folders by default. Use one shared list (extend `SKIP_DIRS`: `node_modules`, `bin`, `obj`, `dist`, `out`, `build`, `target`, `.venv`, `venv`, `__pycache__`, `.next`, `coverage`). Keep honouring `files.exclude` on top. | RC2, RC3, RC4 | Single source of truth for `walkSpecTree`, `listWorkspaceFiles` and `hasSkippedDirSegment`. Matches the documented behaviour. Optional later: a setting to show these folders. |
| 1.2 | Drop watcher events from skipped folders before they reach any tab. | RC3 | One check in the shared event filter. |
| 1.3 | `renderTree`: build children only for open folders, or when filtering. Cap filter results (for example 500 rows plus a "refine your filter" note). | RC4 | Small change in `fileBrowser.ts`. |
| 1.4 | Prune file-activity entries for paths no longer in the tree, and cap the tracker (for example 1,000 paths). | RC5 | `fileActivity.ts`. |

**Expected result:** In code repositories, tree memory and reload storms mostly go away. Per-tab baseline cost (RC1) stays.

### Phase 2: Share work in the extension instead of per tab (medium risk, 1–2 days)

| # | Change | Fixes |
| --- | --- | --- |
| 2.1 | One shared watcher in the extension, created once. It groups events every 200–300 ms and sends one batched message to each tab. Replaces per-tab watchers at `extension.ts:733` and `specFilesView.ts:225`. | RC3 |
| 2.2 | One cached file tree in the extension, read without blocking (async) and cleared by the shared watcher. All tabs and the sidebar get the same cached result instead of each starting a new walk. | RC2, RC3 |
| 2.3 | Send batched "these paths changed" updates, so tabs only re-read the tree when a folder they display changed. | RC3 |

### Phase 3: Stop keeping hidden tabs fully loaded (higher risk, 2–4 days, needs a decision)

This is the biggest remaining saving, but it changes behaviour. When a hidden tab is unloaded, VS Code reloads it on return. The tab must then restore its state: open file, scroll position, unsaved edits, review-mode notes, open panels.

**Option A (recommended): Remove `retainContextWhenHidden` from Markdown editor tabs and preview tabs, and save tab state.**
- Use the built-in save/restore for tab state (`vscode.setState` / `getState`) for: open file, scroll position, open panels, review notes, and unsaved text (or ask VS Code to treat the tab as unsaved).
- Keep it on for the Focus Mode tab and the sidebar, since there is only one of each.
- **Pros:** Hidden tabs cost almost nothing. Memory scales with visible tabs, not open tabs.
- **Cons:** Switching back to a tab takes a short reload (about 0.3–1 s with diagrams). Restoring state must be tested carefully so no unsaved edits or review notes are lost.

**Option B: Keep tabs loaded, but open Markdown in one reused spec tab.**
- Make the spec browser the "option" editor (`"priority": "option"`), or add a setting to reuse one tab, like the existing review-mode single-tab logic.
- **Pros:** Small change. No state-restore work.
- **Cons:** Changes how users open files. Agents and users who open many specs still get many tabs if they choose "Open With".

**Option C: Both A and B behind a setting.** This is the most flexible option, and the most to test.

**Status:** Option A done. Markdown editor tabs and preview tabs no longer keep their page loaded while hidden; the Focus Mode tab and the sidebar still do. Each tab saves its state (open file, unsaved edits, review notes, scroll position, collapsed sections, raw-file toggle) through VS Code's per-tab state, and restores it when the page reloads. Side panel and drawer choices already live in the shared settings. Messages the extension sends to a hidden tab (switch file, add note, review notice, folder search, syntax colours, reviewed-copy updates) wait in a per-tab queue until the reloaded page reports it is ready. Undo and redo history is not restored. A block still being typed in is saved to the buffer when the tab is hidden. Edits inside a diagram editor that is not yet saved are not restored. Still to check inside real VS Code: step V4.

**Recommendation:** Option A for editor and preview tabs. It fixes the cause without changing how people open files. Ship it after Phases 1–2, so the gains can be measured separately.

### Phase 4: Guard rails (low risk, about 0.5 day)

| # | Change | Fixes |
| --- | --- | --- |
| 4.1 | Size cap for in-tab binary previews (for example over 50 MB: "Too large to preview" plus "Open in default app"). | RC6 |
| 4.2 | Load binary previews from a file address (`asWebviewUri` + `fetch`) instead of text-encoded data through messages, to avoid two extra copies. | RC6 |
| 4.3 | Cap the heading caches (keep the 50 most recent files). | RC5 |

## 3a. Further optimizations found after Phase 1 and Option A

These come from reading the code, not from profiling. CPU and disk use have not been measured on the user's machine yet (see section 5).

| # | Finding | Fix | Helps | Effort |
| --- | --- | --- | --- | --- |
| F1 | **With Option A, returning to a tab re-runs the "what changed since last review" scan.** Every reloaded page calls `scanReviewedCopies` (`app.ts`, `changes?.start()`), which reads every Markdown file and its reviewed copy. Results are shared for only 10 s (`SCAN_REUSE_MS` in `extension.ts`), so most tab switches pay for a full scan. Large spec workspaces get disk and CPU spikes and slower tab returns. | The extension keeps one up-to-date changed-files result, refreshed only for files the shared watcher reports as changed; a returning tab gets it at once. | Disk, CPU | about 0.5 day |
| F2 | **Blocking file access on the extension's main thread.** 13 spots in `extension.ts` use `readFileSync` / `statSync` / `readdirSync`, including the folder walk. While they run, every extension in the window waits. | Use the asynchronous versions; do it with Phase 2, which rewrites the same code paths. | CPU, responsiveness | about 1 day |
| F3 | **A Home tab opens automatically at startup** when the Spec Files sidebar is visible and no spec tab is open (`onViewVisible`). That is a full spec page loading at every VS Code start. | Open it only on the first click, or add a setting. Behaviour change: needs the user's choice. | Startup CPU, RAM | about 2 hours |
| F4 | **The page's style sheet is about 0.5 MB** (`ui-core.css`) and every tab reload parses it again, which happens more often with Option A. | Remove unused styles. | CPU (tab load) | about 0.5 day |

## 3b. Live measurements (2026-12-23)

Measured in VS Code 1.151.1 on Linux, not on the user's machine. Memory is proportional set size (PSS).

- The idle extension adds almost no memory. Small spec tabs add about 10 MB each, diagram-heavy tabs about 55 MB each.
- No leak: four rounds of opening and closing five heavy tabs did not grow. The page process fell from 333 MB to 68 MB about 20 s after the tabs closed.
- Large workspace (about 33,000 listed files, 3,000 of them specs) with about 17,000 files created in about 15 s: VS Code peaked at 870 MB without the extension and 1,430–1,880 MB with it. Most of the background process growth is short-lived data from full file-list walks.
- **Hidden tabs report `document.visibilityState` as `visible`**, because VS Code hides the frame and not the page. The hidden-tab code in `app.ts` (idle diagram sleep, skipped file-list reloads) therefore never runs there.
- **Fix, done on branch** `claude/blissful-brahmagupta-rm16w9`: the host tells each page when its tab is hidden (`onTabVisibility` in `adapter.ts`). A hidden tab skips file-list reloads and catches up when shown. Diagrams and open editors are left alone. With 7 tabs, three runs: peak 1,918 to 1,703 MB, 1,695 to 1,597 MB and 1,882 to 1,776 MB. Held page data fell only from 67 MB to 60 MB: an earlier prototype reached 30 MB because it also dropped the file list and cached diagrams.
- Rejected prototype: at most one file-list rebuild every 5 s. It did not lower the peak (1,506 MB against 1,586 MB).

## 4. Verification plan

| Step | What | When |
| --- | --- | --- |
| V1 | Unit test: `walkSpecTree` skips `node_modules`, `bin`, `obj` and the other listed folders, and still honours `files.exclude`. | Phase 1 |
| V2 | Unit test: `renderTree` does not visit children of closed folders. The file-activity tracker stays within its cap. | Phase 1 |
| V3 | Manual baseline, before and after each phase: open a real code repository with `node_modules`, open 10 spec tabs, run `npm install`, and record memory in **Help → Open Process Explorer**. | Each phase |
| V4 | Phase 3 only: switch away from and back to tabs with unsaved edits, review notes, scroll position and open panels. Nothing may be lost. | Phase 3 |
| V5 | Repeat V3 and V4 in Cursor, Antigravity and Kiro (VS Code-based editors that install the same `.vsix`): open two specs, make an unsaved edit and a review note in one, switch tabs and back, confirm nothing is lost and memory drops in each editor's Process Explorer. | Phase 3 |

## 5. Confirm on your machine (5 minutes, no code)

This tells us which cause dominates for you:

1. In VS Code, open **Help → Open Process Explorer**. On macOS, the menu is **Code → Help**.
2. Look at the memory column:
   - **Many "webview" rows of 100–400 MB each:** RC1 (too many always-alive tabs) dominates. Close spec tabs you are not using, and check whether memory drops.
   - **"extension-host" row is large (over 1 GB):** RC2 and RC3 (big file tree and watcher storm) dominate.
3. Check whether the workspace has `node_modules`, `bin`/`obj`, `dist` or `.venv` folders. If it does, expand the Spec Files sidebar and see whether they are listed. If they are, RC2 applies.
4. Temporary workaround until a fix ships: add those folders to VS Code's **Files: Exclude** setting (`files.exclude`), and keep fewer spec tabs open. Note: this also hides those folders from VS Code's own Explorer.
