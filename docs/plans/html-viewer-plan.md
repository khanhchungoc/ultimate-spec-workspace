# Plan: HTML Viewer — Save Diagrams in Place, Preview Other HTML, Cite for Chat

Status: **Draft v2** (2026-12-04). Not started.
Repos: `ultimate-spec-workspace` (`packages/ui-core`, `packages/ide-ext`, `packages/web`) and `ultimate-diagraming-skill` (the `ultimate-diagram` npm package: `assets/shell/shell.js`).
Builds on: Standalone HTML Diagrams (`project-summary.md` §D), Review Mode / Cite for Chat (§A), the standalone file view in `ui/app.ts` `loadFile()`, the diagram card in `diagrams/diagramRouter.ts`, and frame snips (`diagrams/diagramInteraction.ts` host script, `ui/snipCapture.ts`).

## 1. Goal

When the user opens an `.html` file in the spec browser:

- **Ultimate diagram** (made by the diagram skill, has a Save button) → show it and let the user edit it. **Save** (button or `Ctrl/⌘+S` inside the diagram) writes straight back to the same file on disk. No download, no file dialog.
- **Any other HTML page** → a normal preview, like a browser shows it, plus **Open in text editor**.
- **Both** → **Cite for Chat** (review mode) works like it does for Markdown: select text or click a part of the page, add a note, and the citation with file path and line numbers goes to the clipboard.
- **VS Code Explorer** → `.html` files get **Open With → Ultimate Spec Explorer**.

## 2. Decisions

| # | Question | Decision |
|---|---|---|
| Q1 | Web version: "open in default text editor" | **Pending confirmation.** The web version runs inside Chrome / Edge. Websites are not allowed to start programs on the computer (Notepad, VS Code, …). Proposed: in the web version the button is **View source** and shows the file's code inside the page. In VS Code the button opens the file in VS Code's text editor, as asked. |
| Q2 | Files a page links to (its own styles, images, scripts) | Keep regular HTML preview features: **load linked local files** so the page looks the way it does in a browser (§5.3). |
| Q3 | Diagram files made before the skill update | No banner, no extra button. The spec browser opens them with its own up-to-date copy of the diagram app, so Save works for every diagram file (§7). |
| Q4 | Open With in VS Code Explorer | **Yes** (§8). |
| — | Cite for Chat in HTML | **Yes**, same feel as Markdown (§6). |

## 3. What happens today (findings)

| Area | Today | Problem |
|---|---|---|
| Opening a standalone `.html` file (`app.ts` `loadFile()`, non-Markdown branch) | Every `.html` file becomes a diagram card (`mountDiagramCard`) with pan/zoom and **Open Source**. | No save handler is passed, and plain web pages get diagram pan/zoom they do not need. |
| Diagram Save inside the spec browser | The diagram's own Save tries a local helper, a file picker or a download. | The diagram runs in a locked-down frame (`sandbox="allow-scripts"`), where all three are blocked. Edits are lost. |
| Save bridge (`save-html-diagram` message) | The spec browser listens for it, the IDE writes the file and replies `save-confirmed`. | **Nothing sends it.** `ultimate-diagram` 1.6.2 has no code that talks to a host page. |
| Diagram app inside each file | Every diagram `.html` carries its own copy of the diagram app (`shell.js`), copied in when the file was made. | A fix in the skill only reaches new files, unless the spec browser supplies the app itself (§7). |
| Unsaved diagram edits | Tracked inside the diagram only. | Switching files or an outside change silently throws edits away. |
| Linked files in HTML pages | The page is loaded from text, with no folder behind it. | Relative styles, images and scripts do not load. |
| Cite for Chat | Diagram frames: a click notes the whole diagram, dragging a box makes a snip picture (host script `sb-snip-capture`). | No text selection or line numbers inside HTML pages: the frame is isolated, so the spec browser cannot see what the user selected. |
| "Open Source" | IDE: `vscode.open`. Web: opens the raw file in a new browser tab. | In the web version an HTML file *renders* in that tab, so the user never sees the code. |

## 4. Guiding rules

- One shared detector decides "ultimate diagram or not" (SSOT), used by every place that opens HTML.
- The diagram app owns its file format. The spec browser never edits diagram data itself; it writes the full HTML the diagram hands back.
- Frames stay locked down: `sandbox="allow-scripts"` only. Never `allow-same-origin`, `allow-downloads`, `allow-forms`, `allow-popups` or `allow-top-navigation`.
- The spec browser decides **which file** gets written. A message from a frame never chooses a path.
- Preview-only helpers (line markers, review bridge, asset links) are added to the copy shown on screen, never to the file on disk.
- Reuse: `save-html-diagram` / `save-confirmed`, `adapter.saveFile`, `adapter.openSourceFile`, `adapter.getAssetUrl`, `renderCodeBlockHtml`, the bundled diagram templates (`ultimateDiagram/renderer.ts`), the review tray and note format (`markdown/reviewNotes.ts`), and frame snips.
- No new libraries.

## 5. Viewing

### 5.1 Telling the two kinds apart

New `isUltimateDiagramHtml(text)` in `diagrams/ultimateDiagram/`: true when the file has both `<script id="diagram-data" type="application/json">` (the diagram's data) and an element with `id="btn-save"`. Everything else is a **plain HTML page**.

### 5.2 Ultimate diagram view

- Full-height diagram view as today (Fullscreen, Export PNG, Open in text editor).
- Save inside the diagram writes the file; the diagram's own badge shows "Saved", plus the VS Code "Saved HTML diagram" message.
- Unsaved dot in the spec browser top bar while the diagram has unsaved edits.
- Switching files, closing the tab or reloading with unsaved edits asks **Save / Discard / Cancel** (reuse the existing unsaved-changes prompt; confirm where it lives first).
- File changed on disk (AI agent, `git pull`):
  - no unsaved edits → reload in place (as today);
  - unsaved edits → banner *"This file changed on disk."* **Reload** (lose my edits) / **Keep mine** (next Save overwrites).
- Diagrams **embedded** in a Markdown spec (`![](diagram.html)`) gain the same Save, since they already listen for `save-html-diagram`.

### 5.3 Plain HTML page view

- The page fills the content area, no pan/zoom, no diagram toolbar.
- Toolbar: **Open in text editor** (web: **View source** / **Preview** toggle, see Q1), **Reload**, **Cite for Chat** (the normal review button).
- **Regular preview features kept:**
  - Scripts run (isolated from the spec browser, the user's files and cookies).
  - **Linked local files load:** styles (`<link href>`), images (`<img src>`, `srcset`, CSS `url()` in the page), scripts (`<script src>`), fonts, iframes of other local pages. Before showing the page, the spec browser rewrites relative addresses in the *preview copy* to addresses it can serve: VS Code `asWebviewUri` (through `adapter.getAssetUrl`), web version object URLs. Online addresses (`https://…`) are left as they are.
  - Links: `#section` links scroll inside the page. A link to another local file opens it in the spec browser (same as links in a spec). Online links open in the system browser through the existing external-link path. The frame itself never navigates away.
  - Outside changes reload the preview in place and keep the scroll position.
- **Limits:** relative addresses built by the page's own scripts at run time, and CSS files that import further CSS files, may not load. Only files inside the workspace load (same rule as images in specs).
- VS Code: the webview security policy must allow the webview's own resource address for styles, scripts, images and fonts inside the frame. Check this does not widen what the main spec browser page may load.

## 6. Cite for Chat (review mode) in HTML

Same entry points and tray as Markdown: toolbar **Review** button, `Ctrl/⌘+Shift+Q`, notes collect in the tray, the whole list is re-copied after each change, Exit clears it.

### 6.1 How line numbers work

Before showing the page, the spec browser scans the HTML text once and adds a hidden marker with the source line number to each tag in the preview copy (`data-sb-line="42"`). Script, style and comment contents are skipped. The file on disk is unchanged. Inside the frame, a small review helper (added to the same injected host script) reads those markers to tell the spec browser which lines the user's selection or click came from.

### 6.2 Plain HTML pages

| User action in review mode | Note created | Pasted citation |
|---|---|---|
| Select text | `text` note | `@path/page.html:L40-L44` + the selected text as a quote |
| Click a table row | `table` note | `@path/page.html:L60` + header row and clicked row as a Markdown table |
| Click a list item, heading, paragraph, image or other element | `block` note | `@path/page.html:L52-L55` + the element's visible text (images: `alt` text) |
| Drag a box | `snip` note (existing frame snip) | `@path/page.html (region x= y= w= h=)` + `Snip: @.spec-review/snips/…png` |
| Note on the whole file (Files drawer / sidebar) | `file` note (existing) | `@path/page.html` |

- Hover tints only the part a click would quote; noted parts stay marked while reviewing (same look as Markdown).
- If the page's scripts rebuilt the clicked part and the marker is gone, fall back to finding the selected text in the source; if that fails too, cite without line numbers.
- Links and buttons in the page do nothing while review mode is on, so clicks only select.

### 6.3 Ultimate diagrams

- Keep today's behaviour: click = note on the whole diagram, drag = snip.
- **Add (needs the skill contract, §9):** clicking a single shape, line or note in the diagram creates a note naming that item, e.g. `@path/flow.html (node "Approve order", id n12)` with its label as the quote. The diagram reports the clicked item; the spec browser builds the note. Line numbers point at the item's entry in the diagram's data block when the diagram reports them.
- While review mode is on, the diagram is locked (no editing), the same way Markdown editing controls hide in review mode.

### 6.4 Note format

`ReviewNote` gains an optional `itemLabel` (for diagram items). `formatReviewNoteLocation` prints it in the brackets after the path, next to `region` and `context`. No other format changes; HTML notes reuse the existing `text`, `table`, `block`, `snip` and `file` kinds.

## 7. Diagram files made before the skill update

Every diagram file carries its own copy of the diagram app, frozen at the version it was made with. Files made with `ultimate-diagram` 1.6.2 or earlier cannot talk to the spec browser.

Fix: when the spec browser opens any ultimate diagram, it reads the file's **data block** (the diagram itself: shapes, text, positions) and shows it inside its own bundled, up-to-date diagram app (the templates already bundled for Mermaid → diagram conversion). So:

- Every diagram file can save in place, old or new.
- On Save, the file is written with the newer app around the same data. For an older file, Git shows one larger change the first time (the app code), then normal small changes after that. The VS Code save message says so once: *"Diagram app updated to the latest version."*
- If the file's diagram type is not in the bundled set, show it as before with Save disabled and a hint: *"Ask your AI agent to update this diagram."*
- Files made with a **newer** skill than the bundled one are shown as-is (their own app), so the spec browser never downgrades a file.

## 8. VS Code: Open With for `.html`

- `ide-ext/package.json` `customEditors`: add `*.html` to the `baSpecBrowser.editor` selector, `priority: "option"`. VS Code keeps its normal text editor as the default for `.html`; the spec browser appears under **Open With…** (and the user can make it the default from there).
- Check `resolveCustomTextEditor` handles `.html` the same way it handles `.md` (review-session tab reuse, file switching, external change watch).
- **Open in text editor** from the spec browser uses `vscode.openWith(uri, 'default')`, so it always opens the text editor even if the user made the spec browser the default for `.html`.

## 9. Host ↔ diagram contract (new, version 1, in the skill)

Messages between the spec browser (host) and the diagram frame. Both sides check the sender: host accepts only its own frame; the diagram accepts only `window.parent`.

| # | Direction | Message | Meaning |
|---|---|---|---|
| 1 | host → diagram | `{ type: 'diagram-host-hello', version: 1, source: <file text as on disk> }` | Sent on frame load. Tells the diagram it is hosted and hands it the real file text. |
| 2 | diagram → host | `{ type: 'diagram-host-ready', version: 1 }` | The diagram supports hosted mode. |
| 3 | diagram → host | `{ type: 'diagram-dirty', dirty: true \| false }` | Unsaved state changed. |
| 4 | diagram → host | `{ type: 'save-html-diagram', html: <full new file text> }` | Existing name. Sent on Save / `Ctrl+S` in hosted mode, instead of picker / helper / download. |
| 5 | host → diagram | `{ type: 'save-confirmed' }` (existing) or `{ type: 'save-failed', message }` | Clear the unsaved badge, or show a toast and stay unsaved. |
| 6 | host → diagram | `{ type: 'diagram-review', on: true \| false }` | Review mode on/off: lock editing, report item clicks. |
| 7 | diagram → host | `{ type: 'diagram-item-picked', kind: 'node' \| 'edge' \| 'note' \| 'lane', id, label }` | User clicked one item while review mode is on. |

The diagram builds the saved file from `source` (#1), not from its live page, so untouched parts stay byte-for-byte the same and the spec browser's preview helpers never leak into the file.

Host checks on #4: only from the active file's frame; a string under a size cap (for example 20 MB); must still pass `isUltimateDiagramHtml`. Otherwise reply `save-failed`.

## 10. Code changes

### 10.1 `ultimate-diagraming-skill` (release `ultimate-diagram` 1.7.0)

- `assets/shell/shell.js`: messages #1–#7 (hosted save, dirty state, review lock and item pick). Hosted mode never turns on at top level or under claude.ai artifact hosts.
- Contract doc in `references/` (the §9 table, marked public API).
- Tests: hosted page posts the right messages; saved HTML equals the source with only the data block (and title) changed; review mode blocks edits. Rebuild examples (`build_examples.py --check`).

### 10.2 `ultimate-spec-workspace`

- `package.json`: bump `ultimate-diagram` to `^1.7.0`; `npm run sync:ultimate-diagram`.
- `ui-core/src/diagrams/ultimateDiagram/`:
  - `isUltimateDiagramHtml()`.
  - `rebuildUltimateDiagramHtml(fileText)`: read the data block and diagram type, wrap in the bundled template (shares code with `buildUltimateDiagramHtml`; skip when the file's skill version is newer).
- `ui-core/src/diagrams/htmlPreview.ts` (new, plain pages):
  - `addSourceLineMarkers(html)` (tag scanner, skips script / style / comments).
  - `rewriteLocalAssetUrls(html, resolve)` using `adapter.getAssetUrl`.
  - `mountHtmlPage()`: sandboxed frame, toolbar, link handling, reload with scroll keep.
- `ui-core/src/diagrams/diagramInteraction.ts` host script: add the review helper (hover tint, selection / click → `{ type: 'sb-review-pick', kind, startLine, endLine, text, tableHeader?, tableRow? }`, marks for noted parts, link blocking while reviewing). Keep it one shared script for diagram cards and HTML pages.
- `ui-core/src/diagrams/diagramRouter.ts`: send `diagram-host-hello` / `diagram-review`; handle `diagram-host-ready`, `diagram-dirty`, `diagram-item-picked`, `save-failed`; expose `isDirty()` on the handle.
- `ui-core/src/ui/app.ts` `loadFile()` `.html` branch: route diagram vs page; wire save (`adapter.saveFile`, then `save-confirmed` / `save-failed`); dirty dot, switch prompt, changed-on-disk banner; turn frame picks into review notes through the existing review-note flow.
- `ui-core/src/markdown/reviewNotes.ts`: optional `itemLabel`.
- `ide-ext/package.json`: `*.html` in the custom editor selector.
- `ide-ext/src/extension.ts`: `openSourceFile` uses `vscode.openWith(uri, 'default')`; webview security policy allows the webview resource address inside frames; check `resolveCustomTextEditor` for `.html`.
- `web/src/webAdapter.ts`: object URLs for linked page files (revoke on file switch). No change to `openSourceFile` if Q1 is confirmed (in-page View source).
- Docs: `project-summary.md` (§A review row, §D HTML row, file-management row), `packages/ide-ext/README.md`, `CHANGELOG.md`.

## 11. Tests

- `isUltimateDiagramHtml`: real diagram file, plain page, page that only mentions `diagram-data` in text.
- `rebuildUltimateDiagramHtml`: 1.6.2 file in → same data block out, newer app; newer-version file left alone.
- `addSourceLineMarkers`: correct lines for nested tags, multi-line tags, script / style / comments untouched, output used only for preview.
- `rewriteLocalAssetUrls`: relative, `./`, `../`, `srcset`, inline CSS `url()`; online and `data:` addresses untouched; paths outside the workspace refused.
- Router: save accepted only from its own frame and for the active file; size cap; `save-failed`; review picks become notes with the right lines.
- Plain page frame mounts with `sandbox="allow-scripts"` only.
- IDE: `openSourceFile` on `.html` calls `vscode.openWith(…, 'default')`; `.html` opens through Open With.
- Targeted browser tests: (1) open a 1.6.2 diagram, move a node, Save, file changed only in data block + app; (2) open a plain page with a linked CSS and image, both load; (3) review mode on a plain page, select text, citation has correct `:Lx-Ly`.
- Fast checks during iteration; full E2E + build only before PR to `main` (repo rule).

## 12. Phases

| Phase | Scope | Repo |
|---|---|---|
| 1 | Plain HTML page view with linked files, links, Open in text editor / View source; detector; Open With for `.html` | spec-workspace |
| 2 | Cite for Chat in plain HTML pages (line markers, review helper, text / table / block notes; snips already work) | spec-workspace |
| 3 | Skill release 1.7.0 (contract §9); spec browser: in-place Save, bundled-app upgrade for older files, unsaved prompt, changed-on-disk banner | both |
| 4 | Cite single diagram items (needs #6–#7 from phase 3) | spec-workspace |

Phases 1 and 2 need nothing from the skill. Phase 3 needs the skill released first.

## 13. Risks

- **Two repos, ordered release.** The skill must ship before phase 3.
- **Upgrading older diagram files** rewrites the app code in the file on first Save (one large Git change). Data stays the same; a golden test checks it.
- **Linked files in previews** widen what the frame may load (workspace files only). Keep the frame without `allow-same-origin` so a page still cannot read the spec browser or other files directly. Needs a security review of the VS Code policy change.
- **Scripts in plain pages** run isolated but can still use CPU or show misleading content; same exposure as opening the file in a browser.
- **Line markers** can drift on pages whose scripts rebuild the page; falls back to text search, then no line numbers.
