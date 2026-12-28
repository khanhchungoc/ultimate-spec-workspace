# Bookmark feature for the spec browser (plan, brainstorm output)

## Context
Users want quick navigation to places they use often. Bookmarks can point to a file, a folder, or a specific block inside a markdown file. Work lives in `ultimate-spec-workspace` (`packages/ui-core`, `web`, `ide-ext`).

## Decisions (from user)
- UI: collapsible "Bookmarks" section in the left sidebar (next to file tree / outline).
- Storage: global, one list, in `UserSettings`. Entries hold the **full disk path** plus an optional block anchor.
- Missing target (workspace lacks that folder/file): entry shown greyed out; clicking shows a message instead of opening.
- Create via: (1) right-click file/folder in tree, (2) click any block in a document, then a bookmark icon appears in the existing toolbar; clicking it saves the bookmark **and copies the path to the clipboard**, (3) bookmark current page/heading.
- Folder bookmark click: reveal + expand in file tree.

## Data model (new `ui-core/src/bookmarks.ts`, pure, unit-testable)
`Bookmark { id, absPath, kind: 'file'|'folder', anchor?: { headingSlug?, blockIndex?, textHint? }, label, createdAt }`
- Add `bookmarks?: Bookmark[]` to `UserSettings` (`ui-core/src/adapter.ts:14`).
- Persist through existing `getSettings`/`saveSettings` (web `localStorage`, VS Code `globalState`). No new host storage method.
- Pure helpers: add (dedupe by absPath+anchor), remove, rename, reorder, resolve(bookmark, workspaceRoots) -> `{status:'ok', relPath} | {status:'missing'}`.

## Open design points / assumptions to confirm
1. **Block anchor**: headings already have slugs. Plain paragraphs/lists/tables have no stable id. Proposal: store `blockIndex` + short `textHint` (first ~60 chars); on open, try textHint match first, fall back to index, fall back to top of file. Edits can drift anchors; accepted for v1.
2. **Clipboard content**: assume it copies `absPath` plus `#anchor` when present. Confirm if you want a different format.
3. **Resolve**: `absPath` -> workspace-relative path by checking it sits under an open workspace root. Web host (File System Access API) has no real disk paths: store path relative to the picked root with the root's folder name as prefix. Needs a decision on how web shows "missing".
4. Clicking a block as "select" is new; today clicks only handle links and a link toolbar. Needs a light block-selection state so the toolbar icon knows its target.

## Implementation slices
1. `bookmarks.ts` + tests (`ui-core/test/bookmarks.test.ts`, node test runner).
2. Sidebar section: new `ui/bookmarksPane.ts`, mounted under file list near `outlinePane.ts`; grey state + "not in this workspace" message; remove/rename actions.
3. Toolbar bookmark icon (`ui/icons.ts`, toolbar at `app.ts:~362`) + block selection + clipboard copy.
4. Tree right-click item: in-app menu in `ui/fileBrowser.ts`, and VS Code contribution `baSpecBrowser.ctx.bookmark` in `ide-ext/package.json` + `specFilesView.ts:181` + `extension.ts`.
5. Open handler: files via `openLinkedPath` (`app.ts:1133`) with anchor; folders via new reveal action using `fileBrowser.setActivePath`/`expandedDirs`.
6. Sync VS Code sidebar view after changes (`specFilesView?.settingsChanged()`; extend the `expandedDirs`-style broadcast to bookmarks).
7. Docs: README + CHANGELOG entry.

## Phase 2 additions: Home page, address bar, bookmark folders

Later change: the address bar no longer has a text input or a suggestion list. A press on it opens the folder columns, which have a search box at the top (`ui/columnSearch.ts`). The search covers the selected folder.

### Decisions (from user)
- **Home page**: blank welcome tab in the main editor area. Opens when the Spec Files sidebar view becomes visible (`onDidChangeVisibility` on the view, `specFilesView.ts:100-153`), only if no spec tab is open. Never steals focus from an open document.
- **Content**: bookmarks (with folders), most recent bookmarks, and the address bar/search box.
- **Address bar**: replaces `#sb-filepath` right after back/forward (`app.ts:~345`, template `app.ts:333-380`). Shows current path; click or Ctrl+L to type. Browser-style suggestions dropdown. Also doubles as search.
- **Bookmark button in the navbar**: a bookmark icon at the right end of the address bar, like a browser. Filled when the current file (+ heading/block, if selected) is already bookmarked; click toggles. Same action as the toolbar bookmark icon: saves and copies the path to the clipboard. Removing on a filled bookmark icon asks nothing (undo toast). Updates live when bookmarks change from the sidebar, home page or another panel. Hidden on the home page (nothing to bookmark). This replaces the separate "icon appears after clicking a block" idea as the main path; block-level bookmarking stays via the same icon when a block is selected.
- **Search scope**: file names, headings and full text from day one. **Code files are excluded** from address-bar suggestions and full-text scan (cs, ts, tsx, js, jsx, py, java, go, rs, cpp, c, h, etc.); everything else is included (md, txt, json, yaml, html, csv, diagrams...). One shared exclude-extension list in `ui-core/src/search.ts` (single source of truth), used by both hosts; check `ui-core/src/ui/codeFileView.ts` / `codeLanguages` first and reuse its extension list if it exists. Typing an exact path for a code file in the address bar still opens it; it just never appears as a suggestion or text hit. Also makes the scan faster.
- **Bookmark folders**: nested; create / rename / delete / drag to move.

### Data model changes
- `Bookmark` gains `parentId?: string` (folder id, none = root). New `BookmarkFolder { id, name, parentId?, createdAt }`. Settings: `bookmarks?`, `bookmarkFolders?`, `recentBookmarks?: string[]` (ids, newest first, cap ~10, bumped on every open) and `recentFiles?: string[]` (cap ~20, for empty-query address suggestions). All in `UserSettings` (`adapter.ts:14`).
- Pure helpers in `bookmarks.ts`: add/rename/delete folder (delete asks: move contents up vs delete all), move item (reject moving a folder into itself or its descendants), tree builder for the sidebar and home page, `touchRecent`.
- Existing 6 tests stay; add tests for folder rules and recents.

### Home page
- Reuse ui-core empty state (`renderDocument`, `app.ts:4095-4118`, `.sb-empty-state`): when no `activePath`, render home (search box, Recent bookmarks, Bookmarks tree, Recent files) instead of the "No file selected" hint. Web host gets it for free.
- VS Code: in `extension.ts`, on view-visible, if no `baSpecBrowser.editor` / panel tab is open, call `openOrRevealPanel` with empty `initialRel` (`extension.ts:1346-1380`); reuse `standalonePanel`. Debounce so hide/show flicker does not reopen it. Add a "Home" command + button as the manual route.
- Home bookmark clicks go through the same open handler as the sidebar section (files via `openLinkedPath`, folders reveal in tree, missing = grey + message).

### Address bar + search
- New pure module `ui-core/src/search.ts`: fuzzy scorer (subsequence match with bonuses for basename, word starts, consecutive chars), and `suggest(query, {files, headings, recents, bookmarks, textHits})` returning grouped, ranked results: Bookmarks, Files, Headings, Text matches.
- Headings: build an index lazily from files as they are read, plus the open file's outline. Full heading index for unopened files comes from the same host scan as text search.
- Full text: new optional adapter method `searchText?(query, opts: {limit}): Promise<TextHit[]>` (`{path, line, snippet, headingSlug?}`). VS Code host (`extension.ts` + `specFilesView.ts` message `searchText`) reuses `listWorkspaceFiles` + `readText` (2 MB / binary limits, `fileOps.ts`), applies `files.exclude`/`explorerExclude.ts`, caps results (e.g. 50) and supports cancel/debounce (~150 ms). Web host: scan via File System Access handles with same limits.
- Address bar UI: new `ui/addressBar.ts` (input + listbox, arrow keys, Enter opens, Esc reverts, ARIA combobox). Enter on a typed path opens it; Enter on text with no match runs full results list (like a search page). Nav history (`navigationHistory.ts`) unchanged; back/forward buttons keep working.
- Host flag: `hostShowsFilePath` currently hides the path label in VS Code; address bar is shown regardless (decision: it is the main nav control there). Needs a visible-check so the editor tab breadcrumbs are not duplicated confusingly.

### Revised slices (order)
1. Done: `bookmarks.ts` core + tests.
2. Extend `bookmarks.ts` with folders/recents + tests; `search.ts` fuzzy + suggest + tests.
3. Sidebar Bookmarks section (tree with folders, drag-drop, context menu, grey-out).
4. Open/reveal handler, right-click + toolbar bookmark icon (block selection, clipboard).
5. Home page in ui-core + VS Code auto-open on view-visible.
6. Address bar UI (names + headings), then `searchText` host method and text results.
7. VS Code sidebar wiring, settings sync, docs.

### Risks to flag
- Auto-opening a tab on sidebar visibility can feel intrusive; guarded by "no spec tab open" and debounce.
- Full-text search on large workspaces: cap files scanned and results, run host-side, cancel stale queries.
- Web host has no absolute paths (bookmarks there use picked-folder-name root) and slower scanning.
- `app.ts` is 7.4k lines; keep new UI in separate modules (`addressBar.ts`, `bookmarksPane.ts`, `homePage.ts`) and touch `app.ts` only for wiring.

## Verification
- Unit tests for the pure store and resolver (missing, moved, duplicate, anchor fallback).
- Fast checks only during iteration; E2E for changed items before any PR to main.
- Manual: bookmark a file, folder, heading, paragraph; reload; open workspace without the folder and confirm grey-out + message; confirm clipboard text.
