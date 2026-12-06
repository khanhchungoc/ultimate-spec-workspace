# CPU, RAM, and Disk Optimization Plan (Wave 2)

**Date:** 2026-12-06  
**Baseline:** `main` (`d1fb331`, v1.0.52 — includes PR #124: Option A hidden-tab unloading for custom editors, F1 incremental scan cache, Phase 1.4 activity cap, Phase 2 shared watcher + async tree cache, F2 async I/O, Phase 4 preview guard rails + LRU heading caches, F4 CSS cleanup, and Option B single-tab reuse).  
**Branch:** `perf/cpu-ram-disk-wave2`  
**Status:** Implemented on branch `perf/cpu-ram-disk-wave2` (all 8 items + disk-backed undo history); ready for PR/merge and live VS Code/Cursor/Antigravity/Kiro verification.

---

## 1. Summary

PR #124 solved the biggest RAM leaks and watcher storms, but a follow-up audit of both the extension host (`packages/ide-ext`) and the webview app (`packages/ui-core`) found **8 remaining high-leverage optimizations**.

**Combined expected payoff:**
- **RAM:** ~100–300+ MB less memory while coding (zero always-alive hidden webviews), ~55% lighter Spec tab and sidebar footprint, and no PDF or rename RAM spikes.
- **CPU & responsiveness:** Zero extension-host freezes during full-text search or `git ls-files`, ~55% less JavaScript/CSS parsed on every tab reload, and zero idle background watcher CPU in workspaces where Spec Explorer is not opened.
- **Disk I/O & package size:** Far fewer disk `stat`/read/write calls during builds, `git pull`, and multi-tab editing, plus ~525 KB smaller `.vsix` package.

---

## 2. Deep Dive: What Happens When a Hidden Tab Unloads (Item #1)

Under **Option A** (already live for custom editor tabs) and **Item #1** below (extending the same behavior to the main reused Spec tab and the Spec Files sidebar), VS Code destroys a tab's hidden web page to free its Chromium memory (~80–250+ MB) and reloads the page (~100–300 ms) when you click back to it.

Before unloading, the tab continuously saves a compact snapshot (`ViewState`, see `packages/ui-core/src/ui/viewState.ts`) into VS Code's per-tab state (`vscode.setState`).

### What IS restored automatically
| State | How it works when you return to the tab |
| --- | --- |
| **Open file & heading** | Reopens the exact file (or Home page) and completes any pending heading jump. |
| **Unsaved text edits** | Even if you were mid-sentence in a block, hiding the tab flushes that block into the unsaved buffer and saves both your edited text and the original disk text it started from. If the file on disk did not change while you were away, your unsaved edits come right back. If an agent or another editor changed the file on disk while you were away, nothing is silently overwritten—the conflict/outside-change view opens so you can compare and decide. |
| **Review Mode & review notes** | Restores whether Review Mode was active, every note you added (text, table, block, file, and screenshot snips), and the snip counter. |
| **Scroll position, folded sections & Raw toggle** | Restores your exact reading position (anchored to the visible block), collapsed headings, open/closed `<details>` blocks, and Raw-mode toggle—as long as the file text still matches the fingerprint saved when you left. |
| **Panels, bookmarks, expanded folders & theme** | Stored in VS Code's shared global settings, so they never depend on a tab staying loaded. |
| **Undo / Redo history (`Ctrl+Z` / `Ctrl+Y`)** | Saved asynchronously (debounced, capped at 50 steps per file) to VS Code's private extension storage folder (`context.storageUri/undo-history/`, outside your Git repo) and restored automatically when the tab reloads—zero RAM while hidden. |
| **Messages sent while hidden** | File switches, review notes, folder searches, syntax color updates, and reviewed-copy updates wait in the extension's per-tab outbox (`webviewOutbox.ts`) and replay in order as soon as the reloaded tab reports ready. |

### What does NOT survive unloading (and why)

1. **Unsaved edits inside an embedded diagram editor**
   - **What you experience:** If you open an HTML diagram's inline visual editor, drag boxes or edit labels, and switch to another tab **without clicking Save inside the diagram editor**, those in-progress visual edits are lost when the tab unloads. (Once saved to disk, the diagram is safe.)
   - **Why:** The diagram editor comes from the `ultimate-diagram` package inside a sandboxed `<iframe>`. It notifies Spec Explorer when dirty, but only sends full diagram data when Save is clicked. When VS Code destroys a hidden webview, the parent page cannot perform an asynchronous round-trip into the `<iframe>` during teardown.
   - **Future follow-up:** Once `ultimate-diagram` emits debounced draft snapshots while editing, Spec Explorer can save those drafts to `context.storageUri/diagram-drafts/` too.

---

## 3. Prioritized Optimization Items

### Tier 1 — High impact, tiny or zero trade-off

| # | Optimization | Target files | Impact | Effort | Trade-off |
| --- | --- | --- | --- | --- | --- |
| **1** | **Unload the main Spec Browser tab and Spec Files sidebar when hidden.** Remove `retainContextWhenHidden: true` from `standalonePanel` and `specFilesView`; reuse the Option A `webviewOutbox` + `ViewState` restore flow and skip posting `fileActivityBatch` while the sidebar is hidden. | `packages/ide-ext/src/extension.ts`, `packages/ide-ext/src/specFilesView.ts` | **High RAM** (~80–250+ MB freed while coding) | Small–Medium | ~100–300 ms reload when returning to the Spec tab or sidebar; undo history & unsaved diagram-editor edits do not survive unload (see Section 2). |
| **2** | **Cut tab and sidebar load size by ~55%.** (a) Lazy-load CodeMirror 6 (`codeFileView.ts`, ~700 KB / 38% of main JS) only when opening `.json`/`.yaml`/`.xml`/`.txt`/`.log` files. (b) Emit `.woff2` fonts (313.6 KB) and `pdf.worker.min.mjs` (1.8 MB) as cached local files instead of base64-inlined strings in `ui-core.css` / `pdfPreview.js` (update CSP `worker-src` as needed). (c) Build a dedicated lightweight `file-browser.js` entry bundle for the Spec Files sidebar so it stops loading the full Markdown/editor app. | `packages/ui-core/vite.config.ts`, `packages/ui-core/src/ui/app.ts`, `packages/ui-core/src/ui/linkPreview.ts`, `packages/ui-core/src/ui/codeFileView.ts`, `packages/ui-core/src/previews/pdfPreview.ts`, `packages/ide-ext/src/specFilesView.ts`, `packages/ide-ext/src/extension.ts` | **High CPU + RAM + Disk** (-55% parse per reload, -525 KB VSIX) | Medium | ~5–20 ms one-time local chunk load the first time a plain-text/code file is opened in a tab. |
| **3** | **Skip mounting the hidden in-tab file browser in VS Code + fix duplicate tree fetch.** When `capabilities.sidebarFileBrowser` is `true`, skip creating `createFileBrowser()` (and its hidden DOM, bookmarks pane, outline pane, and `ResizeObserver`), use a lightweight `createFileActivityTracker()` for the active-file pulse, and remove the double `listTree()` call in `onTreeChanged`. | `packages/ui-core/src/ui/app.ts` | **High CPU + RAM** per tab reload | Low | None. |
| **4** | **Make full-text search async, cancellable, and fast-reject non-matching files.** Convert `searchWorkspaceText` from sync `statSync`/`readFileSync` to async batched reads with `AbortSignal` cancellation per webview; reject files whose text does not contain the query before splitting lines or running heading/fence regexes; reuse the cached workspace tree instead of re-walking Git-ignored folders. | `packages/ide-ext/src/searchText.ts`, `packages/ide-ext/src/extension.ts`, `packages/ide-ext/test/searchText.test.ts` | **High CPU + responsiveness + Disk** (eliminates VS Code freezes) | Medium | Search skips Git-ignored folders (matches VS Code's built-in search). |
| **5** | **Stop unnecessary disk reads on watch events + fix PDF preview memory leak.** (a) In `bindSpecBrowserWebview`'s watch listener, skip all disk reads when `!outbox.isReady()` (hidden tabs reload on return) and stop reading every changed `.html`/`.mmd`/`.mermaid` file in every open tab when not referenced by that tab. (b) In `pdfPreview.ts`, return the handle before rendering, call `pdf.destroy()` + `page.cleanup()` on destroy, and render PDF pages lazily via `IntersectionObserver`. | `packages/ide-ext/src/extension.ts`, `packages/ui-core/src/previews/pdfPreview.ts` | **High Disk I/O + RAM** (especially multi-page PDFs and multi-tab workspaces) | Small–Medium | Fast-scrolling a large PDF briefly shows blank page placeholders while pages draw. |

---

### Tier 2 — Medium–High impact, small behavioral or setup trade-offs

| # | Optimization | Target files | Impact | Effort | Trade-off |
| --- | --- | --- | --- | --- | --- |
| **6** | **Smart lazy file watcher + async `git ls-files` + lighter startup.** (a) Replace blocking `spawnSync` in `lazyDirsFor` with async `execFile` (falling back to `LAZY_DIR_NAMES` while in flight). (b) Remove duplicate `hasSkippedDirSegment` check, move folder `stat` checks after batching (and skip `changed` folder stats), and guard `updateReviewedScanPath` with `if (!reviewedScanCache.has()) return`. (c) Start/pause the `**/*` workspace watcher and defer `watchGitMoves` / skill-install disk checks until a Spec tab or the Spec Files sidebar is actually opened. | `packages/ide-ext/src/extension.ts`, `packages/ide-ext/src/explorerExclude.ts`, `packages/ide-ext/src/diagramSkillInstaller.ts` | **High/Medium CPU + Disk `stat` + Startup RAM** | Medium | The sidebar's "recent activity" dots won't show file edits that happened *before* you opened Spec Explorer in that window. |
| **7** | **Batch `reviewed-copies/index.json` writes + avoid re-diffing on every tab return.** (a) Collect updates in `gitSync.ts` and use `setMany`/`deleteMany` instead of rewriting `index.json` inside the loop; debounce `saveIndex()` (~300 ms + flush on `deactivate()`) and allow concurrent `get()` reads in `reviewedCopies.ts`. (b) Defer `changes.start()` off the critical paint path (and skip when hidden) or cache `ChangeSummary` in the extension host. | `packages/ide-ext/src/reviewedCopies.ts`, `packages/ide-ext/src/gitSync.ts`, `packages/ui-core/src/ui/changesController.ts`, `packages/ui-core/src/ui/app.ts` | **Medium Disk writes + tab-return CPU** | Small–Medium | Abrupt crash within 300 ms of marking a file reviewed could miss that one index update (gracefully re-baselines on next open; no file data loss). |
| **8** | **Quick zero-trade-off cleanups.** (a) Stream link-update scanning in `fileOps.ts` / `linkScan.ts` instead of holding every workspace file in RAM at once. (b) Cache `currentSyntaxCss()` in `syntaxThemeLoader.ts` and skip `pushSyntaxColors()` when no webviews are open; consolidate duplicate `onDidChangeConfiguration` and `tabGroups` listeners in `extension.ts`. (c) Cap `persistedReviewed` (`LruCache(10)`) and `docHistory` undo cap (e.g., 40–50 snapshots). | `packages/ide-ext/src/fileOps.ts`, `packages/ide-ext/src/linkScan.ts`, `packages/ide-ext/src/syntaxThemeLoader.ts`, `packages/ide-ext/src/extension.ts`, `packages/ui-core/src/ui/app.ts`, `packages/ui-core/src/ui/documentHistory.ts` | **Low–Medium RAM + CPU** | Small | Undo depth capped at ~40–50 edits per file instead of 100. |

---

## 4. Suggested Implementation Order (Parallel Waves)

To keep changes isolated and easy to verify:

- **Wave A (Isolated modules — parallel):**
  - Search refactor (`searchText.ts` + tests) — Item #4
  - Reviewed copies batching & `gitSync` (`reviewedCopies.ts`, `gitSync.ts` + tests) — Item #7a
  - Link-scan streaming (`fileOps.ts`, `linkScan.ts` + tests) + `syntaxThemeLoader.ts` cache — Item #8a, #8b
  - PDF lazy rendering & worker cleanup (`pdfPreview.ts` + tests) — Item #5b
  - CodeMirror lazy-loading + `vite.config.ts` external fonts/worker + `file-browser.js` entry — Item #2
- **Wave B (Core wiring — parallel by package):**
  - `packages/ui-core`: Item #3 (skip hidden `fileBrowser` + fix double `listTree`), Item #7b (defer `changes.start()`), Item #8c (`persistedReviewed` LRU + `docHistory` cap), plus optional undo-tail in `viewState.ts` if requested.
  - `packages/ide-ext`: Item #1 (unload `standalonePanel` & `specFilesView`), Item #5a (skip hidden/unrelated watch reads), Item #6 (lazy watcher, async `git ls-files`, deferred startup), Item #4/#7/#8 wiring in `extension.ts` and `specFilesView.ts`.

---

## 5. Verification Plan

1. **Automated tests (`npm test` across `ui-core`, `ide-ext`, `web`):**
   - Unit tests for async cancellable `searchWorkspaceText`, debounced `reviewedCopies` + `deleteMany`, streaming `scanForLinks`, `pdfPreview` `pdf.destroy()` + lazy render, and `syntaxThemeLoader` caching.
2. **Full build (`npm run build`):**
   - Verify built asset sizes in `packages/ui-core/dist/` and `packages/ide-ext/media/` (confirm main JS drop from ~1.82 MB to ~1.1 MB, `ui-core.css` drop from ~514 KB to ~190 KB, and separate `file-browser.js` entry).
3. **Manual checks in VS Code / Cursor / Antigravity / Kiro:**
   - Switch away from and back to the main Spec tab and Spec Files sidebar with unsaved edits, review notes, and scroll position; verify Process Explorer RAM drops while hidden and state restores cleanly on return.
   - Open a `.json`/`.yaml` file, run full-text search while typing quickly, and scroll a multi-page PDF.
