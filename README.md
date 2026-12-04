<div align="center">

# Ultimate Spec Explorer

**Created by a BA, for BAs (and everyone else).**

Read, edit, and review Markdown specifications like a modern document—while keeping clean Markdown, clean Git diffs, and your AI workflow intact.

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/KhanhChu.ultimate-spec-browser?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Try the web app](https://img.shields.io/badge/try%20in%20browser-GitHub%20Pages-2ea44f)](https://khanhchungoc.github.io/ultimate-spec-workspace/)

[**Try in Browser — No Install**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Read the extension guide**](packages/ide-ext/README.md)

</div>

## Product tour

![Ultimate Spec Explorer demo highlights](docs/media/ultimate-spec-explorer-teaser.gif)

- **Watch full walkthrough (1080p desktop, 88s):** [`docs/media/ultimate-spec-explorer-demo.mp4`](https://github.com/khanhchungoc/ultimate-spec-workspace/raw/main/docs/media/ultimate-spec-explorer-demo.mp4)
- **Watch mobile-friendly zoom-follow walkthrough (720p, 88s):** [`docs/media/ultimate-spec-explorer-demo-mobile.mp4`](https://github.com/khanhchungoc/ultimate-spec-workspace/raw/main/docs/media/ultimate-spec-explorer-demo-mobile.mp4)

> Covers live AI file activity, Outline & File Metadata, visual inline diffs, **Cite for Chat** (text, table rows, cropped image snips, whole files), interactive Mermaid diagrams (edit, zoom, pan, save), linked-spec bottom sheets, and Confluence-like editing with Table Spotlight.

## Why Ultimate Spec Explorer?

AI makes it easy to create and change specifications. It does not make those specifications easy for humans to navigate, review, or discuss.

Ultimate Spec Explorer gives business analysts and technical teams a visual workspace for specs-as-code:

- Raw Markdown becomes a readable, navigable document.
- AI changes become visual, reviewable diffs instead of a wall of red and green text.
- Precise citations move from a spec into your AI chat in one paste.
- Tables and diagrams stay useful without exporting away from your source of truth.

## The workflow

### 1. Navigate the whole spec at a glance

Use the **Spec Files** browser to move through a workspace, see files changed by an AI agent, and collect a whole-file citation. Save frequently used files, folders, headings, or blocks in the collapsible **Bookmarks** tree (with nested folders and drag-to-move), jump anywhere with the **address bar** (`Ctrl+L` / `Cmd+L`) searching bookmarks, file names, headings, and full text across spec/doc files, or start from the **Home** page with your recent bookmarks and files. Open the **Outline** panel to browse the heading hierarchy, jump between sections, and track your current position. Expand **File Metadata** to see the active file's name, path, size, modified time, line count, and word count.

Front matter is surfaced as readable metadata, including status, priority, and tags. Long specifications become something you can understand before you edit.

### 2. Review AI changes inside the formatted Markdown view

When an agent, script, or another editor changes a file, Ultimate Spec Explorer reloads it without throwing away your place. It remembers each file as you last reviewed it, so changes made while a file was closed are highlighted the next time you open it, in any folder, with or without Git. Review changes where they make sense:

- Prose additions and removals are highlighted inline.
- Table changes are shown cell by cell, with the previous value and new value.
- Changed diagrams receive an update marker.
- A floating change navigator jumps between updates.
- Accept or reject a block, row change, or all changes.
- **Change marks**: ticks beside the scrollbar show where each change is in the open file (green added, red removed, orange edited); click one to jump there.
- **Changes list**: a small label at the bottom-left says when other files are changing or have changed. Open it to see every changed file with how many sections changed, accept or reject a whole file or everything (single changes are accepted or rejected on the page), and step through the files one by one (`Alt+Shift+C` opens it; `Alt+]` / `Alt+[` move between changed files).
- **Version History** (IDE): pick any earlier commit in the right panel's History tab to see what changed since then, in the same view. Restore old parts as unsaved edits.

You review business meaning, not raw file noise.

### 3. Cite exactly what your AI needs

Click **Cite for Chat** or press `Ctrl+Shift+Q` / `Cmd+Shift+Q` to enter review mode. Build one review package from several kinds of context:

- Selected text with line references.
- Table rows with their header context.
- A selected block, list item, image, or diagram.
- A cropped image or diagram snippet.
- An entire file selected from the file browser.

Each note is copied as a structured `@path:Lx-Ly` reference with your note. Add several notes, then paste once into the AI chat panel beside the spec. In VS Code, saved snippets live in `.spec-review/` and are ignored by Git; in browser mode, snippets remain available from the review tray.

> **One paste carries the context, location, visual snippet, and review note.**

### 4. Preview and work with diagrams where they live

Render diagrams inline instead of leaving the specification to open another tool:

- Mermaid flowcharts
- Mermaid sequence diagrams
- Mermaid ERDs
- Mermaid use-case, C4, and Gantt diagrams
- Standalone HTML diagrams
- Draw.io, BPMN, and DMN diagram routes

Pan, zoom, and open diagrams fullscreen. Edit Mermaid source, save it back to the Markdown or `.mmd` / `.mermaid` file, and keep the rendered result beside the surrounding requirements. Standalone HTML diagrams run in a sandbox and support source opening, fullscreen, export, and saving through the host.

Standalone Mermaid and HTML diagrams open in the full workspace view, ready to interact. Use **Exit Fullscreen** to return to the workspace, or **Open Source** at the top to open the original file.

### 5. Follow linked context without losing your place

Click a local Markdown link to open its related specification in a read-only **bottom-sheet preview**. Heading links can show only the referenced section. Preview related requirements, rules, decisions, or contracts, then close the sheet and continue exactly where you were.

Open the file in its own tab or edit it in a modal when the preview is not enough.

### 6. Edit Markdown with a Confluence-like experience

Click into content and edit it in place. Use block controls for headings, lists, quotes, callouts, code, links, and task checkboxes. Save with the button or `Ctrl+S` / `Cmd+S`.

Tables are built for real specifications:

- Freeze the first column while scrolling wide tables.
- Resize columns.
- Reorder rows and columns.
- Copy and paste rows, columns, or cell ranges from Excel or TSV.
- Edit lists inside table cells.
- Open a table in a fullscreen spotlight view.
- Keep table layout settings in invisible Markdown comments when needed.

The editor uses surgical source updates so untouched Markdown stays byte-for-byte stable. Your document can feel like Confluence while remaining a reviewable file in Git.

## What you get

- Readable Markdown with color-coded headings, collapsible sections, callouts, task checkboxes, and link previews.
- Outline and file metadata panels for fast orientation.
- Live external-change detection and zero-scroll-jump reloads.
- Visual diff mode with sticky or fading highlights.
- AI review citations for text, tables, files, images, and diagrams.
- File activity markers for files changed outside the app.
- Find and replace in the active Markdown file.
- Inline previews for images, `.xlsx`, `.csv`, `.tsv`, `.eml`, and `.msg` files.
- Light, dark, and IDE-following themes.
- Merge-conflict detection that prevents misleading structured rendering.
- VS Code file management: create, rename, move, copy, duplicate, and delete files and folders.

## Run it where your work happens

| | IDE extension | Web app |
|---|---|---|
| **Best for** | Daily work beside VS Code, Cursor, Kiro, Antigravity, and AI chat | Quick local review without installing an extension |
| **Files** | Workspace files through VS Code | A folder you choose through the browser File System Access API |
| **Git** | Version History tab (compare with any earlier commit); works alongside your IDE's Git tools | No browser-side Git history, fetch, or push |
| **File management** | Full Spec Files sidebar and browser | Browse, open, edit, and save selected local files |
| **Privacy** | Files stay in your workspace | Files stay on your computer; nothing is uploaded |
| **Browser support** | VS Code 1.85 or later | Chrome or Edge on desktop |

## Quick start

### VS Code, Cursor, Kiro, or Antigravity

1. Install [Ultimate Spec Explorer from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser).
2. Open a workspace containing your specifications.
3. Select **Ultimate Spec Explorer** in the activity bar, or right-click a supported file and choose **Ultimate Spec Explorer: Open**.
4. For Markdown, use **Open With... → Ultimate Spec Explorer** when needed.

Use **Focus Mode** to make the spec browser the main editor view while keeping AI Chat available beside it.

### Browser, no install

1. Open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/) in Chrome or Edge on desktop.
2. Choose a folder containing your specifications.
3. Browse and edit local files. The app does not upload them.

The browser adapter checks the open file for outside edits every two seconds and refreshes the file list when you return to the tab. It does not provide VS Code's Git integration, merge editor, or full file-management commands.

## Develop locally

```bash
npm install
npm test
npm run build
```

Run the web app locally:

```bash
npm run dev --workspace=packages/web
```

The shared experience lives in `packages/ui-core`. The IDE extension and browser app are thin adapters around the same UI and storage contracts.

<details>
<summary>Publishing and release notes</summary>

Every push to `main` publishes the web version to GitHub Pages. Set **Settings → Pages → Source** to **GitHub Actions**.

GitHub Actions packages the extension for the Visual Studio Marketplace when a GitHub Release is published. Marketplace trusted publishing uses:

- Repository owner: `khanhchungoc`
- Repository: `ultimate-spec-workspace`
- Workflow: `package-vsix.yml`
- Environment: blank

Name the release (its tag) after the version to publish, for example `1.2.3` or `v1.2.3`: the workflow packages that version whichever commit the release targets. Each Marketplace release needs a new, higher version than the last one. A GitHub pre-release is packaged as a Marketplace pre-release.

</details>

## License

[MIT](LICENSE)
