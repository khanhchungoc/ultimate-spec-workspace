# Ultimate Spec Explorer: guide for coding agents
A VS Code extension and a web app to browse and edit Markdown specs. TypeScript, npm workspaces, plain DOM (no UI framework).
Short paths in this file: `core/` = `packages/ui-core/src/`, `ext/` = `packages/ide-ext/src/`, `web/` = `packages/web/src/`.
A bare file name is in the same folder as the path before it. `app.ts` is always `core/ui/app.ts`, `extension.ts` is `ext/extension.ts`.

## Packages
- `packages/ui-core`: the whole UI. It does not know its host: all files, Git and settings go through `StorageAdapter` (`core/adapter.ts`).
- `packages/ide-ext`: the VS Code extension. It shows the ui-core bundle in webviews and does the file, Git and settings work.
- `packages/web`: the browser app on a local folder, and the demos in `packages/web/demo`.
- `e2e`: Playwright tests. `*.web.ts` run on the built web app, `spec-browser.spec.ts` on the mock IDE in `scripts/demo-video/demo-app`.
- `scripts`: `run-scoped-tests.mjs` (tests for changed files) and `demo-video/` (records the README media).

## Generated, do not edit by hand
- `core/diagrams/ultimateDiagram/`: `types/*`, `mermaidFlow.*`, `tokens.json`. Run `npm run sync:ultimate-diagram` (needs Python). `renderer.ts` and `detectHtml.ts` are hand-written.
- `packages/ide-ext/README.md`: edit the root `README.md`, then run `node packages/ide-ext/scripts/sync-readme.mjs`. `README.vi.md` is translated by hand.
- `packages/ide-ext/media/` and `packages/ide-ext/resources/ultimate-diagram/` (not in Git): `npm run build`.
- Version numbers in `package.json` files: CI bumps them on `main`.

## Commands (from the repo root)
- One test file: `node --experimental-strip-types --test packages/ui-core/test/linkSlicer.test.ts`. One case: add `--test-name-pattern="..."` before the path.
- One package: `npm test --workspace=packages/ui-core`. Set `NODE_OPTIONS=--test-reporter=dot` first: 2 KB of output, not 124 KB. Failures still print in full.
- Types: `npm run typecheck`. Tests do not check types, so run both.
- Only what changed since `origin/main`, unit and e2e: `npm run test:changed`. Add `-- --dry-run` to see the plan.
- Build: `npm run build`. E2E: `npm run test:e2e`. One e2e test: `npx playwright test --config=e2e/web.config.ts -g "renames a file"`.
- In a Git worktree below the main checkout without its own `npm ci`, unit tests work, but typecheck reports a false error (`emf-converter` not found) and stops there; then run `npx tsc --noEmit -p packages/ide-ext`. Build and e2e need `npm ci`.

## To change X, open Y
| X | Y |
|---|---|
| State that many parts share | `core/ui/appSession.ts` (`AppSession`), see "Session and feature modules" |
| App shell, toolbar, `...` menu | `core/ui/app.ts`: `container.innerHTML` in `mountSpecBrowser`, `updateSaveUi`, `updateNavUi` |
| Open, save, outside change of a file | `core/ui/app.ts`: `loadFile`, `saveToDisk`, `handleExternalChange`, `renderNotices` |
| File list | `core/ui/fileBrowser.ts` (`createFileBrowser`), `fileManage.ts` (menu, drag, rename), `treeNames.ts`; VS Code sidebar: `fileBrowserView.ts`, `ext/specFilesView.ts` |
| Tables | `core/ui/tableEditor.ts`, `tableSelection.ts`, `tableSpotlight.ts`, `core/markdown/tableCells.ts`; `app.ts`: `mountInteractiveTable`, `attachTableViewHeaderHandles` |
| Block editor | `core/ui/blockEditor.ts`, `richEditHelpers.ts`, `crossBlockSelection.ts`, `core/markdown/richSerializer.ts`; `app.ts`: `openBlockEditor` |
| Action bar on a selection | `core/ui/actionBar.ts` (`getActionBarGroups`); `app.ts`: `buildBlockActionContext`, `updateSelectionBar` |
| Comments (saved in the file) | `core/ui/commentsPanel.ts`, `core/markdown/comments.ts` |
| Review notes, Cite to AI | `core/ui/reviewMode.ts` (`createReviewMode`), `reviewTray.ts`, `snipCapture.ts`, `core/markdown/reviewNotes.ts`; `ext/chatBridge.ts`, `ext/reviewSnips.ts` |
| Diffs, changes list | `core/diff/diffEngine.ts`, `diffUi.ts`, `core/ui/changesController.ts`, `changesList.ts`; `app.ts`: `recomputeDiffs`; baseline text: `ext/reviewedCopies.ts` |
| Version history, compare | `core/ui/compareView.ts` (`createCompareView`), `historyPanel.ts`, `core/diff/compareSession.ts`; `ext/gitHistory.ts`, `ext/localHistoryStore.ts` |
| Search, address bar, find in file | `core/search.ts`, `core/ui/searchPage.ts`, `searchShared.ts`, `addressBar.ts`, `findReplace.ts`; text search on disk: `ext/searchText.ts` |
| Bookmarks, Home | `core/bookmarks.ts`, `core/ui/bookmarksPane.ts`, `homePage.ts`, `storyMap.ts` |
| Spec board | `core/ui/specBoardView.ts` (`createSpecBoard`: reads the specs, opens the board), `boardPage.ts`, `specColumns.ts`, `core/specView.ts`; Specs section of the file list: `core/ui/specSection.ts` |
| Framework detection (Spec Kit, BMAD, ...) | `core/specFrameworks.ts` (`FRAMEWORKS` table), `specBoard.ts` (`detectSpecs`), `specFile.ts`, `specBmad.ts`, `specSidecars.ts` |
| Diagrams, wireframes | `core/diagrams/diagramRouter.ts`, `diagramInteraction.ts`, `ultimateDiagram/renderer.ts`, `core/markdown/asciiWireframe.ts` |
| HTML preview | `core/diagrams/htmlPreview.ts`, `core/diagrams/pageAssets.ts` (local files of a page), `packages/web/public/preview-frame.html` |
| File previews (PDF, Office, image, text) | `core/previews/previewRouter.ts`, `previewTypes.ts`; text and code: `core/ui/codeFileView.ts` |
| Export and import HTML | `core/ui/htmlExchange.ts` (`createHtmlExchange`), `core/export/htmlExporter.ts`, `exportViewerScript.ts`, `htmlCommentImport.ts` |
| Settings | `UserSettings` in `core/adapter.ts`; `app.ts`: `applySettings`, `setSettingsOpen`; `ext/extension.ts`: `readSettings`, `saveUserSettings` |
| Markdown parse, render | `core/markdown/parser.ts` (`parseSpecBlocks`), `renderer.ts` (`renderBlockHtml`); `app.ts`: `renderDocumentCore` |
| Design tokens, shared UI | `core/styles/tokens/`, `core/styles/components.css`; `core/ui/icons.ts`, `confirmDialog.ts`, `contextMenu.ts` |
| Host file operations | `ext/fileOps.ts`, `linkRewrite.ts`, `safeFiles.ts`, `specTree.ts` (path guards) |
| Git status, commit, discard | `ext/gitStatus.ts`, `gitSync.ts`; `extension.ts`: `commitAndPushWorkspace`, `discardChangesWorkspace`; `core/ui/commitDialog.ts` |
| Web host | `web/webAdapter.ts` (`createWebAdapter`), `folderStore.ts`, `browserPage.ts`, `web/demos/` |
| Host and webview messages | `ext/extension.ts`: `bindSpecBrowserWebview`, `getWebviewHtml`, `postToSpec`; sidebar: `ext/specFilesView.ts` |

## Session and feature modules
`mountSpecBrowser` in `app.ts` makes one `session` object (`core/ui/appSession.ts`) and passes it to the feature modules: `reviewMode.ts`, `compareView.ts`, `specBoardView.ts`, `htmlExchange.ts`.
- **Read `session.x` when you need it.** It can change during any `await`. To check that the same file is still open, copy it first: `const path = session.activePath;`, and compare after the `await`. Do not destructure the session.
- **A field belongs in the session** only if many parts of `app.ts`, or two feature modules, use it. State of one feature is a `let` inside its module.
- **A new feature module** exports `createX(session, deps)`, which returns a small object of functions. `deps` lists what it needs from `app.ts`. With more than about 15 entries, the cut is in the wrong place. Put logic without a DOM in exported functions beside it, and test those.
- In `app.ts`, make the module where its code was before. If a dep is a `const` or `let` that `app.ts` declares later, pass a getter or an arrow function (see `createSpecBoard`).
- A module that is loaded on first use: `lazyModule(() => import('./x.ts'))` from `core/ui/lazyModule.ts`.

## Traps
- **Very large files: never read them whole.** `core/ui/app.ts` (13,500 lines, about 140k tokens) is almost all one closure, `mountSpecBrowser`. Its inner functions have a 2-space indent: Grep `^  (async )?function name`, then Read only that range. Same for `core/styles/spec-browser.css`, `ext/extension.ts` and `core/ui/fileBrowser.ts`.
- **Search:** `.ignore` files hide generated files from ripgrep. In Claude's Grep tool, a `glob` that matches a hidden file shows it again, so use `type: ts` or `glob: *.css`, not `glob: *.js` or `*.html`.
- **`ext/` cannot import from `core/`** (CommonJS build with `rootDir: src`; only its tests can), so it holds copies. Change both sides together:
  - `linkScan.ts`, `linkRewrite.ts`: `ext/` and `core/markdown/` (no test compares them).
  - `ext/searchText.ts`: `slugifyHeading` (`core/markdown/linkSlicer.ts`), `stripSimpleMarkdown` and the limits (`core/search.ts`), `BINARY_EXTENSIONS` (`core/markdown/linkScan.ts`).
  - `isSpecInput`: `ext/readMarkdownFiles.ts` and `core/specSidecars.ts`. `COMMENT_ID_RE`: `ext/gitHistory.ts` and `core/markdown/comments.ts`.
  - In `ext/extension.ts`: `followMovesInAccessHistory` (`core/accessHistory.ts`), `BOARD_VIEW_PATH` (`core/specView.ts`), `PREVIEWABLE_EXTENSIONS` (`core/previews/previewTypes.ts`).
  - Types of `core/adapter.ts` (`FileOp`, `FileTreeNode`, `GitCommitInfo`, ...) are declared again in `ext/`.
  - The two hosts also share rules: `DEFAULT_SETTINGS`, `LINKING_EXTENSIONS` and size limits in `web/webAdapter.ts` and `ext/`. A setting for one workspace goes in `WORKSPACE_BOOKMARK_KEYS` (`ext/workspaceBookmarks.ts`) and `FOLDER_SETTING_KEYS` (`web/webAdapter.ts`).
- **A new `StorageAdapter` method** needs `web/webAdapter.ts`, the untyped adapter inside the template string of `getWebviewHtml`, and a `case` in `bindSpecBrowserWebview` (both in `ext/extension.ts`; the compiler does not see a missing one). E2E uses a third, mock adapter: `scripts/demo-video/demo-app/demoMain.ts`.
- **Same name, different thing:** `core/ui/specTree.ts` makes the rows of the Specs section; `ext/specTree.ts` walks folders on disk. "History" is:
  - `accessHistory`, `accessHistoryPage`: visited files (Browsing History page). `navigationHistory`, `navHistoryMenu`: Back and Forward, and their menu.
  - `documentHistory`: undo steps in memory; `undoHistoryStore`: the same steps on disk.
  - `historyPanel`: the Version History tab; `gitHistory`: its commits; `localHistoryStore`: its saves without a commit.
- **Names:** product "Ultimate Spec Explorer", ids of commands and settings `baSpecBrowser.*`, package scope `@ba-spec-browser`, CSS prefix `sb-`. Old docs say "BA Spec Browser".
- **CSS:** use the tokens and the shared classes (`.sb-menu`, `.sb-select`, `.sb-seg`, `.sb-btn`, `.sb-dialog`) before you add new ones. `--vscode-*` only in `core/styles/tokens/vscode-bridge.css`. `packages/ui-core/test/designTokens.test.ts` guards most of this. Import a new CSS file in `core/index.ts`.
- **Docs:** `docs/plans/*` are design records: check the Status line first, some are not built. `project-summary.md` has table rows of up to 4 KB: search it, do not read it whole.

## CodeGraph
Use CodeGraph only when a task explores or edits source code here. Skip it for docs, planning or reviews, so startup stays fast. It is best for call paths and blast radius. For one function inside a very large file, Grep and Read cost much less.
- **First code task in a session or worktree:** if `.codegraph/codegraph.db` does not exist, create it once (about 12 seconds): `CODEGRAPH_TELEMETRY=0 codegraph init -y --local-only`, or without `codegraph` on `PATH`: `CODEGRAPH_TELEMETRY=0 npx -y @colbymchenry/codegraph@1.6.7 init -y --local-only`. If it exists, use it, or run `CODEGRAPH_TELEMETRY=0 codegraph sync -q` when it is stale.
- **MCP tool (from `.mcp.json`):** `codegraph_explore` returns source with line numbers, call paths and blast radius in one call.
- **Shell:** `codegraph explore "<symbol names or question>"` (or `npx -y @colbymchenry/codegraph@1.6.7 explore "<query>"`) prints the same.
- The version is pinned on purpose. To update it, change it here and in `.mcp.json`.
