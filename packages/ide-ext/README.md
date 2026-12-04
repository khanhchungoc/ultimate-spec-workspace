# Ultimate Spec Explorer

**Created by a BA, for BAs (and everyone else).**

A visual workspace for Markdown specifications in VS Code, Cursor, Kiro, and Antigravity. Read specs like modern documents, review AI changes visually, cite exact context into your AI chat, preview diagrams, and edit tables without losing clean Markdown on disk.

[Install from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [Try the web version](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [View the project README](https://github.com/khanhchungoc/ultimate-spec-workspace)

![Ultimate Spec Explorer demo highlights](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/ultimate-spec-explorer-teaser.gif)

- **Watch full walkthrough (1080p desktop):** [Download / play MP4](https://github.com/khanhchungoc/ultimate-spec-workspace/raw/main/docs/media/ultimate-spec-explorer-demo.mp4)
- **Watch mobile-friendly zoom-follow walkthrough (720p):** [Download / play MP4](https://github.com/khanhchungoc/ultimate-spec-workspace/raw/main/docs/media/ultimate-spec-explorer-demo-mobile.mp4)

## Features

### Navigate and understand specs

- **Spec Files sidebar:** Browse the whole workspace and see files changed by an AI agent or another editor.
- **Outline panel:** Browse the heading hierarchy, jump between sections, and track the current section.
- **File Metadata:** See the active file's name, path, size, modified time, line count, and word count.
- **Front matter:** Read status, priority, and tags as document metadata.

### Review AI changes visually

- External edits reload without losing your scroll position.
- Changes made while a file was closed are highlighted when you open it: each file's last reviewed version is remembered (in the extension's own storage, not in your workspace).
- Changes list (`Alt+Shift+C`): every Markdown file changed since you last reviewed it, with summaries and Accept / Reject per change, per file or for all.
- Prose additions and removals appear inline.
- Table changes show old and new cell values.
- Changed diagrams receive an update marker.
- Jump between changes and accept or reject individual blocks or all changes.
- **Version History:** the right panel's History tab lists the commits that changed the open spec (following renames). Pick one to see the differences from it, hide them one by one, or restore old parts as unsaved edits.

### Cite to Chat

Use **Cite for Chat** or `Ctrl+Shift+Q` / `Cmd+Shift+Q` to collect context for an AI conversation:

- Select text and add a note.
- Cite table rows with header context.
- Drag over an image or diagram to create a snippet.
- Add a whole-file note from the Spec Files sidebar.
- Paste the complete review package into your AI chat in one step.

References include file paths and line ranges. Review snippets are saved under `.spec-review/` and ignored by Git.

### Diagrams and linked specifications

- Preview Mermaid flowcharts, sequence diagrams, ERDs, use cases, C4 diagrams, and Gantt charts.
- Edit Mermaid source and save it back to Markdown or `.mmd` / `.mermaid` files.
- Pan, zoom, and open diagrams fullscreen.
- Preview standalone HTML diagrams in a sandbox, edit them, and save straight back to the file (diagrams made with Ultimate Diagram 1.7.0 or later).
- Preview any other HTML page as a normal page (its own styles, images and links) with **Open in text editor**, and cite parts of it for chat.
- Includes the bundled **Ultimate Diagram** AI skill (optional prompt on first launch, or run **Ultimate Spec Explorer: Install Ultimate Diagram Skill** anytime) to install user-level diagram generation for Claude Code, GitHub Copilot, OpenAI Codex, Gemini CLI, Antigravity, and Kiro.
- Open linked Markdown files and heading-specific sections in a read-only bottom-sheet preview.
- Open a linked file in its own tab or edit it in a modal.

### Confluence-like Markdown editing

- Edit paragraphs and blocks in place.
- Insert headings, lists, quotes, callouts, code, links, and task checkboxes.
- Freeze the first table column while scrolling.
- Resize and reorder table columns and rows.
- Copy and paste rows, columns, and cell ranges from Excel or TSV.
- Edit lists inside table cells.
- Open wide tables in a fullscreen spotlight view.
- Save with the button or `Ctrl+S` / `Cmd+S`.

Surgical source updates keep unrelated Markdown stable, so visual editing does not create noisy Git diffs.

## Getting started

1. Open a folder containing your specification files in VS Code.
2. Select **Ultimate Spec Explorer** in the activity bar, then choose a file from **Spec Files**.
3. Alternatively, right-click a supported file in Explorer and select **Ultimate Spec Explorer: Open**.
4. For Markdown, use **Open With... → Ultimate Spec Explorer** when needed.

Use **Focus Mode** to keep the spec browser central while leaving AI Chat available beside it. Use **Save** or `Ctrl+S` / `Cmd+S` to write changes to disk.

## Supported files

Ultimate Spec Explorer renders Markdown, Mermaid (`.mmd`, `.mermaid`), standalone HTML diagrams and pages, images, Excel (`.xlsx`), delimited data (`.csv`, `.tsv`), and email metadata (`.eml`, `.msg`). Other files open in VS Code's normal editor or an installed viewer.

## Requirements

VS Code 1.85.0 or later. Open a workspace folder to browse its files.

## License

MIT. The license is included with the extension.
