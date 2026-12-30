# Ultimate Spec Explorer: guide for coding agents
A VS Code extension and a web app to browse and edit Markdown specs. TypeScript, npm workspaces, plain DOM (no UI framework).
Short paths in this file: `shared/` = `packages/shared/src/`, `core/` = `packages/ui-core/src/`, `ext/` = `packages/ide-ext/src/`, `web/` = `packages/web/src/`.
A bare file name is in the same folder as the path before it. `app.ts` is always `core/ui/app.ts`, `extension.ts` is `ext/extension.ts`.

## Packages
- `packages/shared`: types, limits and pure functions that the UI and the hosts both need. No DOM, Node or `vscode` API. Imported by relative path with `.ts`: `../../shared/src/paths.ts`.
- `packages/ui-core`: the whole UI. It does not know its host: all files, Git and settings go through `StorageAdapter` (`core/adapter.ts`).
- `packages/ide-ext`: the VS Code extension. It shows the ui-core bundle in webviews and does the file, Git and settings work. `packages/ide-ext/scripts/bundle.mjs` (esbuild) makes one file for the host (`out/extension.js`) and one for each page script (`media/vscode-*.js`).
- `packages/web`: the browser app on a local folder, and the demos in `packages/web/demo`.
- `e2e`: Playwright tests. `*.web.ts` run on the built web app, `spec-browser.spec.ts` on the mock IDE in `scripts/demo-video/demo-app`.
- `scripts`: `guardrails.mjs` (limits, see "Limits that a check enforces"), `run-scoped-tests.mjs` (tests for changed files) and `demo-video/` (records the README media).

## Generated, do not edit by hand
- `core/diagrams/ultimateDiagram/`: `types/*`, `mermaidFlow.*`, `tokens.json`. Run `npm run sync:ultimate-diagram` (needs Python). `renderer.ts` and `detectHtml.ts` are hand-written.
- `packages/ide-ext/README.md`: edit the root `README.md`, then run `node packages/ide-ext/scripts/sync-readme.mjs`. `README.vi.md` is translated by hand.
- `packages/ide-ext/media/` and `packages/ide-ext/resources/ultimate-diagram/` (not in Git): `npm run build`.
- Version numbers in `package.json` files: CI bumps them on `main`.

## Commands (from the repo root)
- Run tests with Node 24, as GitHub does. On Node 22, five tests of `packages/ide-ext` fail without a defect.
- One test file: `node --experimental-strip-types --test packages/ui-core/test/linkSlicer.test.ts`. One case: add `--test-name-pattern="..."` before the path.
- One package: `npm test --workspace=packages/ui-core`. Set `NODE_OPTIONS=--test-reporter=dot` first: 2 KB of output, not 124 KB. Failures still print in full.
- Limits: `npm run check` (3 seconds). Run it before each commit.
- Types: `npm run typecheck`. Tests do not check types, so run both.
- Only what changed since `origin/main`, unit and e2e: `npm run test:changed`. Add `-- --dry-run` to see the plan.
- Build: `npm run build`. E2E: `npm run test:e2e`. One e2e test: `npx playwright test --config=e2e/web.config.ts -g "renames a file"`.
- In a Git worktree below the main checkout without its own `npm ci`, unit tests work, but typecheck reports a false error (`emf-converter` not found) and stops there; then run `npx tsc --noEmit -p packages/ide-ext` and `npx tsc --noEmit -p packages/ide-ext/tsconfig.webview.json`. Build and e2e need `npm ci`.

## To change X, open Y
| X | Y |
|---|---|
| State that many parts share | `core/ui/appSession.ts` (`AppSession`), see "Session and feature modules" |
| App shell, toolbar, `...` menu | `core/ui/app.ts`: `container.innerHTML` in `mountSpecBrowser`, `core/ui/appToolbarHtml.ts`, `updateSaveUi`, `updateNavUi` |
| Open, save, outside change of a file | `core/ui/app.ts`: `loadFile`, `saveToDisk`, `handleExternalChange`, `renderNotices` |
| Undo, Redo | `core/ui/editorUndo.ts` (keys, editor opens again at the change), `documentHistory.ts` (step rules), `cellUndo.ts` (cell typing in table views without live history: spotlight, Gherkin), `core/markdown/tableReplace.ts` (writes table edits, keeps unchanged lines), `textChange.ts` |
| File list | `core/ui/fileBrowser.ts` (`createFileBrowser`), `fileManage.ts` (menu, drag, rename), `fileDrop.ts` (files from the computer), `treeNames.ts`, `copyLinkButton.ts`; change marks without a sidebar in the page: `core/ui/hostFileList.ts`; VS Code sidebar: `fileBrowserView.ts`, `ext/specFilesView.ts` |
| Tables | `core/ui/tableEditor.ts`, `tableSelection.ts`, `tableSpotlight.ts`, `core/markdown/tableCells.ts`; `app.ts`: `mountInteractiveTable`, `attachTableViewHeaderHandles` |
| Block editor | `core/ui/blockEditor.ts`, `richEditHelpers.ts`, `crossBlockSelection.ts`, `core/markdown/richSerializer.ts`; `app.ts`: `openBlockEditor` |
| Action bar on a selection | `core/ui/actionBar.ts` (`getActionBarGroups`); `app.ts`: `buildBlockActionContext`, `updateSelectionBar` |
| Comments (saved in the file) | `core/ui/commentsPanel.ts`, one row look shared with ticket comments: `core/ui/commentRow.ts`, `core/styles/app/comment-row.css`; `core/markdown/comments.ts` |
| Right side panel (File info, Comments, References), also on Board and List of a spec | `core/ui/rightPanelShell.ts` (tab bar and panes), `referencesFeature.ts`, `remoteCommentsFeature.ts` (both parts of the Comments tab), `remoteCommentsSection.ts`, `commentsSectionHeader.ts`; `app.ts`: `renderRightPanel`, `renderDeferredSpecDoc`; `core/styles/app/side-panel.css` |
| Review notes, Cite to AI | `core/ui/reviewMode.ts` (`createReviewMode`), `reviewTray.ts`, `snipCapture.ts`, `core/markdown/reviewNotes.ts`; `ext/chatBridge.ts`, `ext/reviewSnips.ts` |
| Diffs, changes list | `core/diff/diffEngine.ts`, `diffUi.ts`, `core/ui/changesController.ts`, `changesList.ts`; `app.ts`: `recomputeDiffs`; baseline text: `ext/reviewedCopies.ts` |
| Version history, compare | `core/ui/compareView.ts` (`createCompareView`), `historyPanel.ts`, `core/diff/compareSession.ts`; `ext/gitHistory.ts`, `ext/localHistoryStore.ts` |
| Search, address bar, find in file | `core/search.ts`, `shared/search.ts` (limits), `core/ui/searchPage.ts`, `searchShared.ts`, `addressBar.ts`, `findReplace.ts`; search box of the folder columns: `core/ui/columnSearch.ts`, `suggestList.ts`; path items over the address bar and the folder menu: `core/ui/pathCrumbs.ts`; pasted paths, links and breadcrumbs: `core/pastedPath.ts`; folder columns: `core/ui/folderBrowser.ts` (dropdown, pinned pane, Home, menu of a path item), `folderPane.ts` (pane under the toolbar, its height and saved state), `columnBrowser.ts` (the component), `columnHost.ts` (what it needs from the app), `columnDetails.ts` (last column of a file without headings), `columnDrag.ts`, `columnScrollbars.ts`, `columnRows.ts`, `columnModel.ts`; text search on disk: `ext/searchText.ts` |
| Bookmarks, Home | `core/bookmarks.ts`, `core/ui/bookmarksPane.ts`, `homePage.ts`, `storyMap.ts` |
| Spec board | `core/ui/specBoardView.ts` (`createSpecBoard`: reads the specs, opens the board), `boardPage.ts`, `boardCardParts.ts`, frozen header lines and title: `specStickyHeader.ts`, `specColumns.ts`, `core/specView.ts`; pins: `specConfigFile.ts`, `pinButton.ts`; Specs section of the file list: `core/ui/specSection.ts`; symbolic links: `core/specLinks.ts` (one path for each file), `core/ui/outsideLinksNotice.ts`, `ext/linkInfo.ts` |
| Spec folders page, examples | `core/ui/specFoldersPage.ts`, `specFoldersView.ts` (its wiring to the app), `specScopeStep.ts` (the folder with all specs, the question after a drag from the VS Code sidebar), `specFolderTree.ts` (exceptions), `specTemplateSlots.ts` (one row for each example), `specExamplePicker.ts`; rules learned from examples: `core/specTemplates.ts`; `shared/specConfigYaml.ts` |
| Background spec scan (status bar count, message) | `ext/backgroundSpecScan.ts`, `specScanWorker.ts`, `core/specScan.ts` (built to `out/spec-scan.js`) |
| Linked folders outside the workspace | `ext/allowedSpecLinks.ts`, `core/specLinks.ts`, `core/ui/specLinkNote.ts`, `outsideLinksNotice.ts` |
| Framework detection (Spec Kit, BMAD, ...) | `core/specFrameworks.ts` (`FRAMEWORKS` table), `specBoard.ts` (`detectSpecs`), `specFile.ts`, `specBmad.ts`, `specSidecars.ts` |
| Diagrams, wireframes | `core/diagrams/diagramRouter.ts`, `diagramInteraction.ts` (click, resize grip), `diagramEmbed.ts` (Edit, Fit, size and look of a diagram in the page), `ultimateDiagram/renderer.ts`, `core/markdown/asciiWireframe.ts` |
| HTML preview | `core/diagrams/htmlPreview.ts`, `core/diagrams/pageAssets.ts` (local files of a page), `core/diagrams/sandboxCompat.ts` (browser features that the frame blocks), `packages/web/public/preview-frame.html` |
| File previews (PDF, Office, image, text) | `core/previews/previewRouter.ts`, `previewTypes.ts`; text and code: `core/ui/codeFileView.ts` |
| Export and import HTML | `core/ui/htmlExchange.ts` (`createHtmlExchange`), `core/export/htmlExporter.ts`, `exportViewerScript.ts`, `htmlCommentImport.ts` |
| Settings | `UserSettings` in `core/adapter.ts`; `app.ts`: `applySettings`, `setSettingsOpen`; `ext/extension.ts`: `readSettings`, `saveUserSettings` |
| Markdown parse, render | `core/markdown/parser.ts` (`parseSpecBlocks`), `renderer.ts` (`renderBlockHtml`); `app.ts`: `renderDocumentCore` |
| Motion | `core/ui/motion.ts` (`isMotionEnabled`, `jumpBehavior`, `highlightElement`, `fadeInContent`), `statusPill.ts` (short messages); opening of menus and bars: `core/styles/components.css` |
| Design tokens, shared UI | `core/styles/tokens/`, `core/styles/components.css`; `core/ui/icons.ts`, `dialogShell.ts` (all dialogs), `popup.ts` (small menus), `confirmDialog.ts`, `contextMenu.ts` |
| Host file operations | `ext/fileOps.ts`, `safeFiles.ts`, `specTree.ts` (path guards); links to fix after a move: `shared/linkRewrite.ts`, `linkScan.ts` |
| Git status, commit, discard | `ext/gitStatus.ts`, `gitSync.ts`; `extension.ts`: `commitAndPushWorkspace`, `discardChangesWorkspace`; `core/ui/commitDialog.ts` |
| Web host | `web/webAdapter.ts` (`createWebAdapter`), `folderStore.ts`, `browserPage.ts`, `web/demos/` |
| Host and webview messages | Types: `ext/webview/messages.ts`. Page side: `ext/webview/pages/vsCodeAdapter.ts` (`createVsCodeAdapter`), `hostChannel.ts` (requests, retry). Host side: `ext/extension.ts`: `bindSpecBrowserWebview`, `getWebviewHtml`, `postToSpec`. Sidebar: `ext/specFilesView.ts`, `ext/webview/pages/sidebarPage.ts` |

## Rules that must not break
- **Read first, clean Git diffs:** an edit changes only its own lines of the Markdown file. Never write the whole document again from the parsed blocks: that changes lines, comments, alerts and links that nobody edited.
- **No address bar in VS Code:** do not keep state in the URL. Use `getSettings` and `saveSettings`, the webview state, or IndexedDB in `packages/web`.
- **Clean untrusted HTML and SVG** (from Markdown, diagrams, emails, previews) with `dompurify` at the place where it goes into the page.
- **Keep the isolation:** the webview security policy (`nonce`, `localResourceRoots`), the sandbox of preview frames, and the checks of `postMessage` data.
- **Stay in the workspace:** check each path before the host reads, writes, moves or renames a file (`ext/safeFiles.ts`, `ext/specTree.ts`).
- **Before a merge to `main`:** `npm run check`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`. There is no `stg` branch. A push to `main` starts `package-vsix.yml`: it tests, publishes the website, and bumps the version. A GitHub release publishes the extension.
- **Skills:** for UI work use `engineering-standards` and `modern-web-guidance`, not `ui-styling` (no React, no Tailwind).

## Limits that a check enforces
`npm run check` runs `scripts/guardrails.mjs`, here and on GitHub. The limits of old, large code are in `scripts/guardrails.json`.
- **Size:** 800 lines for a new file, 150 lines for a new function, without the functions inside it. Larger old code may not grow. If a file is near its limit, move a part out first.
- **Packages:** `shared` imports nothing else, `ui-core` has no host API, and the host does not import `ui-core`.
- **No second copy:** no top-level function with a name that another file has, no own dialog, no new overlay with its own Escape and outside click, no page script inside a string.
- **Names and documents:** only the current product name, each path in this file exists, and a plan with "Status: Implemented" is in `docs/plans/archived/`.
- **CSS:** `packages/ui-core/test/designTokens.test.ts` limits raw font weights, line heights and times. Use `--weight-*`, `--leading-*`, `--dur-*`.
- **When a check fails, fix the code.** After code gets smaller, run `npm run check -- --update`: it only lowers limits. Raise a limit by hand only if the user agrees.

## Session and feature modules
`mountSpecBrowser` in `app.ts` makes one `session` object (`core/ui/appSession.ts`) and passes it to the feature modules: `reviewMode.ts`, `compareView.ts`, `specBoardView.ts`, `htmlExchange.ts`.
- **Read `session.x` when you need it.** It can change during any `await`. To check that the same file is still open, copy it first: `const path = session.activePath;`, and compare after the `await`. Do not destructure the session.
- **A field belongs in the session** only if many parts of `app.ts`, or two feature modules, use it. State of one feature is a `let` inside its module.
- **A new feature module** exports `createX(session, deps)`, which returns a small object of functions. `deps` lists what it needs from `app.ts`. With more than about 15 entries, the cut is in the wrong place. Put logic without a DOM in exported functions beside it, and test those.
- In `app.ts`, make the module where its code was before. If a dep is a `const` or `let` that `app.ts` declares later, pass a getter or an arrow function (see `createSpecBoard`).
- A module that is loaded on first use: `lazyModule(() => import('./x.ts'))` from `core/ui/lazyModule.ts`.

## Traps
- **Very large files: never read them whole.** `core/ui/app.ts` (13,500 lines, about 140k tokens) is almost all one closure, `mountSpecBrowser`. Its inner functions have a 2-space indent: Grep `^  (async )?function name`, then Read only that range. Same for `ext/extension.ts` and `core/ui/fileBrowser.ts`.
- **Search:** `.ignore` files hide generated files from ripgrep. In Claude's Grep tool, a `glob` that matches a hidden file shows it again, so use `type: ts` or `glob: *.css`, not `glob: *.js` or `*.html`.
- **Code that both the UI and the extension host need goes in `packages/shared`**, not in a copy. The old `core/` files export it again, so imports from there still work. The host does not import from `core/`: that code needs a DOM. Only `ext/webview/pages/` (runs in the page) takes types from `core/`.
- **The two hosts share rules that no test compares:** `DEFAULT_SETTINGS`, `LINKING_EXTENSIONS` and size limits in `web/webAdapter.ts` and `ext/`. A setting for one workspace goes in `WORKSPACE_BOOKMARK_KEYS` (`ext/workspaceBookmarks.ts`) and `FOLDER_SETTING_KEYS` (`web/webAdapter.ts`).
- **A new `StorageAdapter` method** needs `web/webAdapter.ts`, a message in `ext/webview/messages.ts`, `createVsCodeAdapter`, and a `case` in `bindSpecBrowserWebview`. `npm run typecheck` reports a missing one, also for an optional method in the VS Code adapter. It does not check the data that a `case` sends back. E2E uses a third, mock adapter: `scripts/demo-video/demo-app/demoMain.ts`.
- **Messages from a page are not trusted:** the host sees each field as `unknown`. Check the type and the path in the `case`, as the others do.
- **Same name, different thing:** `core/ui/specTree.ts` makes the rows of the Specs section; `ext/specTree.ts` walks folders on disk. "History" is:
  - `accessHistory`, `accessHistoryPage`: visited files (Browsing History page). `navigationHistory`, `navHistoryMenu`: Back and Forward, and their menu.
  - `documentHistory`: undo steps in memory; `undoHistoryStore`: the same steps on disk.
  - `historyPanel`: the Version History tab; `gitHistory`: its commits; `localHistoryStore`: its saves without a commit.
- **Names:** product "Ultimate Spec Explorer", ids of commands and settings `baSpecBrowser.*`, package scope `@ba-spec-browser`, CSS prefix `sb-`. Old docs say "BA Spec Browser".
- **CSS:** use the tokens and the shared classes (`.sb-menu`, `.sb-select`, `.sb-seg`, `.sb-btn`, `.sb-icon-btn` for small icon buttons, `.sb-truncate` for cut text, `.sb-dialog`, `.sb-page*` for full pages) before you add new ones. `--vscode-*` only in `core/styles/tokens/vscode-bridge.css`. `packages/ui-core/test/designTokens.test.ts` guards most of this. Import a new CSS file in `core/index.ts`. The order there matters: a later file wins.
  - `core/styles/app/`: the main app, one file per feature (`toolbar`, `file-tree`, `document`, `tables`, `comments`, `dialogs`, ...). To find a rule, Grep the class in `core/styles`.
  - `core/styles/*.css`: `components.css` (shared classes), `page.css` (frame of the full pages), and one file for each other view (`search-page`, `board-page`, `story-map`, ...).
- **Shared UI code:** build a dialog with `createDialog` (`core/ui/dialogShell.ts`: focus, Tab, Escape, backdrop). For a small menu use `placeBelow`, `moveMenuFocus` and `watchPopup` (`core/ui/popup.ts`). Pop-ups with other opening or placing rules (settings, table menus, link preview) keep their own code.
- **Docs:** `docs/plans/*` are design records: check the Status line first, some are not built. `project-summary.md` has table rows of up to 4 KB: search it, do not read it whole.

## CodeGraph
Use CodeGraph only when a task explores or edits source code here. Skip it for docs, planning or reviews, so startup stays fast. It is best for call paths and blast radius. For one function inside a very large file, Grep and Read cost much less.
- **First code task in a session or worktree:** if `.codegraph/codegraph.db` does not exist, create it once (about 12 seconds): `CODEGRAPH_TELEMETRY=0 codegraph init -y --local-only`, or without `codegraph` on `PATH`: `CODEGRAPH_TELEMETRY=0 npx -y @colbymchenry/codegraph@1.6.7 init -y --local-only`. If it exists, use it, or run `CODEGRAPH_TELEMETRY=0 codegraph sync -q` when it is stale.
- **MCP tool (from `.mcp.json`):** `codegraph_explore` returns source with line numbers, call paths and blast radius in one call.
- **Shell:** `codegraph explore "<symbol names or question>"` (or `npx -y @colbymchenry/codegraph@1.6.7 explore "<query>"`) prints the same.
- The version is pinned on purpose. To update it, change it here and in `.mcp.json`.
