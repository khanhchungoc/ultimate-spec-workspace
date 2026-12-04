# Plan: HTML Viewer — Save Diagrams in Place, Preview Other HTML

Status: **Draft** (2026-12-04). Not started.
Repos: `ultimate-spec-workspace` (`packages/ui-core`, `packages/ide-ext`, `packages/web`) and `ultimate-diagraming-skill` (the `ultimate-diagram` npm package: `assets/shell/shell.js`).
Builds on: Standalone HTML Diagrams (`project-summary.md` §D), the standalone file view in `ui/app.ts` `loadFile()`, and the diagram card in `diagrams/diagramRouter.ts`.

## 1. Goal

When the user opens an `.html` file in the spec browser:

- **Ultimate diagram with a Save button** → show it and let the user edit it. **Save** (button or `Ctrl/⌘+S` inside the diagram) writes straight back to the same file on disk. No download, no file dialog.
- **Any other HTML page** → show a normal preview of the page, plus an **Open in text editor** button.

## 2. What happens today (findings)

| Area | Today | Problem |
|---|---|---|
| Opening a standalone `.html` file (`app.ts` `loadFile()`, non-Markdown branch) | Every `.html` file becomes a diagram card (`mountDiagramCard`) with pan/zoom and **Open Source**. | No save handler is passed (`onSaveHtmlDiagram` missing), and plain web pages get diagram pan/zoom they do not need. |
| Diagram Save inside the spec browser | The diagram's own Save tries a local helper, a file picker or a download. | The diagram runs in a locked-down frame (`sandbox="allow-scripts"`, no downloads, no file picker), so all three fail. Edits are lost. |
| Save bridge (`save-html-diagram` message) | The spec browser already listens for it (`diagramRouter.ts`, `app.ts`) and the IDE writes the file (`extension.ts` `saveHtmlDiagram`), then replies `save-confirmed`. | **Nothing sends it.** `ultimate-diagram` 1.6.2 (`shell.js`) has no code that talks to a host page. |
| Saved file content | The diagram rebuilds its file from the live page when it cannot re-read its own file (`loadSourceText()`). | Inside the spec browser that live page also holds the spec browser's injected helper bits, so a naive save could write them into the file. |
| Unsaved diagram edits | The diagram tracks them internally. | The spec browser cannot see them, so switching files or an outside change silently throws edits away. |
| "Open Source" | IDE: `vscode.open` (VS Code text editor). Web: `env.openRaw` opens the file in a new browser tab. | In the web version an HTML file *renders* in the new tab, so the user never sees the text. |

Key point: each diagram file carries its own copy of the diagram app (`shell.js` is inlined at generation time). A fix in the skill only reaches **new or regenerated** files. Older files need the upgrade path in §6.

## 3. Guiding rules

- One shared detector decides "ultimate diagram or not" (SSOT), used by every place that opens HTML.
- The diagram app owns its own file format. The spec browser never edits diagram JSON itself; it only writes the full HTML the diagram hands back.
- Keep the frame locked down: `sandbox="allow-scripts"` only, never `allow-same-origin`, never `allow-downloads`, `allow-forms` or `allow-popups`.
- The spec browser decides **which file** gets written (the file it opened). A message from the frame can never choose a path.
- Reuse what exists: `save-html-diagram` / `save-confirmed` messages, `adapter.saveFile`, `adapter.openSourceFile`, `renderCodeBlockHtml`, `buildUltimateDiagramHtml`.
- No new libraries.

## 4. Behaviour

### 4.1 Telling the two kinds apart

New `isUltimateDiagramHtml(text)` in `diagrams/ultimateDiagram/` returns true when the file has both:

- `<script id="diagram-data" type="application/json">` (the diagram's data block), and
- an element with `id="btn-save"` (the diagram's Save button).

Everything else is a **plain HTML page**.

### 4.2 Ultimate diagram view

- Full-height diagram view, as today (Fullscreen, Export PNG, Open Source stay).
- Save inside the diagram writes the file. A short "Saved" confirmation shows (the diagram's own status badge, plus the existing VS Code "Saved HTML diagram" message).
- The spec browser's top bar shows an **unsaved dot** while the diagram has unsaved edits.
- Switching to another file, closing the tab or reloading with unsaved diagram edits asks **Save / Discard / Cancel** (reuse the existing unsaved-changes prompt; confirm where it lives first).
- If the file changes on disk (AI agent, `git pull`):
  - no unsaved edits → reload the diagram in place (today's behaviour);
  - unsaved edits → a banner: *"This file changed on disk."* **Reload** (lose my edits) / **Keep mine** (next Save overwrites).
- The same save path also starts working for diagrams **embedded** in a Markdown spec (`![](diagram.html)`), because those already listen for `save-html-diagram`.

### 4.3 Plain HTML page view

- The page fills the content area in the same locked-down frame. No pan/zoom, no diagram toolbar.
- Small toolbar: **Open in text editor**, **Reload**.
  - **VS Code:** opens the file in VS Code's normal text editor. Use `vscode.openWith(uri, 'default')` so another extension's custom HTML viewer cannot take over.
  - **Web version:** a browser page cannot launch a desktop app. **Open in text editor** becomes **View source**: a toggle that swaps the preview for the read-only highlighted code view (`renderCodeBlockHtml`), with Cite for Chat on selected lines. Toggle back for **Preview**.
- Scripts in the page run (many generated pages need them) but stay isolated: no access to the spec browser, the user's files or cookies.
- Links that try to navigate the frame or open popups are blocked by the sandbox. That is fine for a preview.
- **Limit (phase 1):** the page is loaded from text, so files it links by relative path (its own `.css`, images, other `.js`) do not load. Self-contained pages (the usual AI-generated kind) show fully. A small note appears when the page references local files: *"Linked files (styles, images) are not loaded in preview."* See open question Q2.
- Outside changes reload the preview in place (keep scroll position where possible).
- Markdown embeds of plain HTML pages are unchanged in this plan.

## 5. Host ↔ diagram contract (new, version 1)

Messages between the spec browser (host) and the diagram frame. Both sides check the sender (`event.source`): host accepts only its own frame; the diagram accepts only `window.parent`.

| # | Direction | Message | Meaning |
|---|---|---|---|
| 1 | host → diagram | `{ type: 'diagram-host-hello', version: 1, source: <file text as on disk> }` | Sent when the frame loads. Tells the diagram it is hosted and hands it the true file text. |
| 2 | diagram → host | `{ type: 'diagram-host-ready', version: 1 }` | The diagram supports hosted save. No reply within ~1.5 s means an older file (§6). |
| 3 | diagram → host | `{ type: 'diagram-dirty', dirty: true \| false }` | Sent whenever the unsaved state changes. |
| 4 | diagram → host | `{ type: 'save-html-diagram', html: <full new file text> }` | Existing message name. Sent on Save / `Ctrl+S` in hosted mode, instead of picker / helper / download. |
| 5 | host → diagram | `{ type: 'save-confirmed' }` (existing) or `{ type: 'save-failed', message }` (new) | Diagram clears its unsaved badge, or shows a toast and stays dirty. |
| 6 | host → diagram | `{ type: 'diagram-host-hello', … }` again | After an accepted outside change, so later saves build on the new disk text. |

Why the host sends the file text (#1): the diagram builds the saved file from the real file text (`buildSavedHtml(source)`), not from its live page. Untouched parts of the file stay byte-for-byte the same (clean Git diffs), and the spec browser's injected helper code can never leak into the file.

Host-side checks on #4: only while the frame is the active file's frame; must be a string under a size cap (for example 20 MB); must still pass `isUltimateDiagramHtml`. Otherwise refuse and reply `save-failed`.

## 6. Older diagram files (made before the skill update)

These files ignore `diagram-host-hello`, so no `diagram-host-ready` arrives.

- Phase 1: view and edit as today, plus a banner: *"This diagram was made with an older version and cannot save here."* with **Update diagram**.
- **Update diagram** (phase 3): read the data block from the file, rebuild the HTML with the diagram app bundled in the spec browser (`buildUltimateDiagramHtml` path already used for Mermaid → diagram), show it, and write it on the user's first Save. The diagram data is unchanged; only the embedded app code is newer, so the Git diff is large once. See open question Q3.

## 7. Code changes

### 7.1 `ultimate-diagraming-skill` (release as `ultimate-diagram` 1.7.0)

- `assets/shell/shell.js`
  - Listen for `diagram-host-hello` from `window.parent`; store `hostSource`; reply `diagram-host-ready`.
  - `saveToFile()`: when hosted, post `save-html-diagram` with `buildSavedHtml(hostSource)` and wait for `save-confirmed` / `save-failed` (timeout → toast, stay dirty). Skip local helper, picker, modal and download.
  - Post `diagram-dirty` from the existing status update (`updateStatus`).
  - Hosted mode never activates at top level or under claude.ai artifact hosts (existing `claudeHost` path wins).
- Contract doc: add the table in §5 to the skill's docs (`references/`), marked as public API.
- Tests: unit/e2e that a hosted page posts the right messages and that the saved HTML equals the source with only the data block (and title) changed. Rebuild examples (`build_examples.py --check`).

### 7.2 `ultimate-spec-workspace`

- `package.json`: bump `ultimate-diagram` to `^1.7.0`; run `npm run sync:ultimate-diagram` (bundled runtime + VS Code skill installer copy).
- `ui-core/src/diagrams/ultimateDiagram/`: add `isUltimateDiagramHtml()`.
- `ui-core/src/diagrams/diagramRouter.ts`:
  - HTML card: send `diagram-host-hello` on frame load (and again on `updateContent`); track `diagram-host-ready` and `diagram-dirty`; add `save-failed` reply; expose `isDirty()` / `isHostedSave()` on `DiagramMountHandle`.
  - New `mountHtmlPage()` for plain pages: sandboxed frame, no `attachDiagramInteraction`, toolbar with **Open in text editor** / **View source** and **Reload**.
- `ui-core/src/ui/app.ts` `loadFile()` non-Markdown branch:
  - `.html` + `isUltimateDiagramHtml` → diagram card **with** a save handler: `adapter.saveFile(relPath, html)`, update `currentText` / `savedText`, then reply `save-confirmed` (or `save-failed` on error). Same shape as the standalone Mermaid branch.
  - `.html` otherwise → `mountHtmlPage()`.
  - Feed diagram dirty state into the existing dirty dot and switch-file prompt; add the "changed on disk" banner for a dirty diagram.
  - Remove the duplicate `save-html-diagram` window listener in `app.ts` if the card's own listener covers embeds (check `diagramEntries` users first).
- `ui-core/src/adapter.ts`: no new methods. Optional capability flag `openInTextEditor: boolean` so the button label is right per host (VS Code: "Open in text editor", web: "View source").
- `ide-ext/src/extension.ts` `openSourceFile`: for `.html`, use `vscode.openWith(uri, 'default')`.
- `web/src/webAdapter.ts`: no change if web uses the in-page **View source** toggle.
- Docs: `project-summary.md` §D row update; `packages/ide-ext/README.md` and `CHANGELOG.md`.

## 8. Tests

- Unit (`ui-core/test`): `isUltimateDiagramHtml` on a real diagram file, a plain page, and a page that only mentions `diagram-data` in text.
- Unit: router accepts `save-html-diagram` only from its own frame and only for the active file; size cap; `save-failed` path; legacy timeout shows the banner.
- Unit: plain page view mounts with `sandbox="allow-scripts"` only, no pan/zoom, buttons wired to `openSourceFile` / source toggle.
- IDE test: `openSourceFile` on `.html` calls `vscode.openWith(…, 'default')`.
- One targeted browser test: open a 1.7.0 diagram, move a node, Save, check the file on disk changed only in the data block.
- Fast checks during iteration; full E2E + build only before PR to `main` (repo rule).

## 9. Phases

| Phase | Scope | Repo |
|---|---|---|
| 1 | Plain HTML page view + Open in text editor / View source; detector; save handler wired for standalone diagrams; legacy banner (no Update button yet) | spec-workspace |
| 2 | Hosted-save contract in `shell.js`, release `ultimate-diagram` 1.7.0; spec browser sends hello, tracks dirty, unsaved prompt, changed-on-disk banner | both |
| 3 | **Update diagram** for older files | spec-workspace |
| Later (optional) | Load relative CSS/images in plain page preview (VS Code: `<base>` pointing at the file's folder via webview resource URLs; web: object URLs) | spec-workspace |

Phase 1 ships value on its own. Phase 2 needs the skill release first, then the dependency bump.

## 10. Open questions

- **Q1 — Web "default text editor".** Browsers cannot open a desktop app. Recommended: in-page **View source** toggle. Alternative: download the file. Confirm.
- **Q2 — Linked files in plain HTML previews.** Recommended: phase 1 shows self-contained pages only, with a note; add linked-file loading later only if needed (adds security and maintenance cost). Confirm.
- **Q3 — Older diagram files.** Recommended: banner now, one-click **Update diagram** in phase 3. Alternative: banner only, user asks their AI agent to regenerate. Confirm.
- **Q4 — VS Code Explorer.** Should `.html` also get "Open With → Ultimate Spec Explorer" (custom editor selector, `priority: option`)? Today only `.md` does; `.html` opens in the spec browser only from its own file list. Not in this plan unless wanted.

## 11. Risks

- **Two repos, ordered release.** The skill change must ship before phase 2 in the spec browser.
- **Saved-file correctness.** If the diagram ever falls back to building from the live page, injected helper code could enter the file. Mitigation: hosted save always uses `hostSource`; host check #4 re-validates; golden test on the saved output.
- **Scripts in plain HTML pages** run in an isolated frame. Safe for the spec browser and user files, but a page can still use CPU or show misleading content. Same exposure as opening the file in a browser.
