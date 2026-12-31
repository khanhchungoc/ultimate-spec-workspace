<!-- Generated from the repository's README.md by scripts/sync-readme.mjs. Edit that file instead. -->

# Ultimate Spec Explorer

**Language:** English · [Tiếng Việt](https://github.com/khanhchungoc/ultimate-spec-workspace/blob/main/README.vi.md)

**Created by BA, for BAs**

Read, edit and review Markdown specs in your editor, beside your AI chat. Your files stay plain Markdown.

[Install for VS Code](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [Try in your browser, no install](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [Open the demo with sample specs](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

[![Play the product demo video](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/product-demo-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#product-demo)

## Get started

[![Play the video: how to get started](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/getting-started-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#getting-started)

1. Install the extension from the marketplace of [VS Code](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser), Cursor, Kiro or Antigravity. The last three use Open VSX.
2. Open the folder with your specs.
3. Open Spec Explorer with one of these buttons:
   - The **Ultimate Spec Explorer** icon in the far left bar shows your file list.
   - The **Spec Browser** button in the bottom bar opens your current file or **Home**.
   - The **Ultimate Spec Explorer** icon at the top right of a file tab opens that file.
4. Select a spec, or start from **Home**. Home has search, a story map, changed specs, recent files and bookmarks.

Markdown files open here automatically. To see the raw text, select **⋯ → View raw**.

## Spec board and list

![A board of epics with Open, In progress and Closed columns for BMAD Method, above small boards for AWS AI-DLC, Spec Kit and Kiro](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-board.png)

The **Specs** section shows your epics, features and user stories as a tree. The board reads your Markdown files and never changes them.

- Click an epic to see its stories on the board, or select the **List** tab for rows with status, priority and progress.
- Click a card to read the story over the board. Click **Open** for the full page.
- Click the **pin** button to keep an epic at the top. Your team does not see your pins.
- In the editor extension, the board, the list and the spec page show the live status of the linked Jira or Azure DevOps ticket. It needs the same command line tool as the comments.

The board reads these frameworks. Each demo runs in your browser. You can edit a demo, and a page reload restores it.

| Framework | Demo | Content |
|---|---|---|
| Specs folder (default) | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/) | Epics, stories, wireframes, diagrams |
| BMAD Method | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/bmad/) | BMAD 7 initiative, epics, stories, planned stories from `tickets.toml` |
| OpenSpec | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/openspec/) | Changes with tasks, archive |
| Spec Kit | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/spec-kit/) | Feature folders, stories, tasks |
| Kiro | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/kiro/) | Requirements, design and tasks in `.kiro/specs` |
| AWS AI-DLC | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/ai-dlc/) | Intents, units of work, stories |
| Superpowers | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/superpowers/) | Designs, implementation plans |
| GSD | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/gsd/) | Phases and plans in `.planning` |
| Backlog.md | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/backlog-md/) | Milestones, tasks, subtasks |

## Story map

![The Home page with a story map: one row for each epic and one tile for each story](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-story-map.png)

The story map on **Home** shows the state of your work before you open a file.

## Folder columns

![A spec open next to an AI chat with the file sidebar closed. Folder columns open from the path at the top and end with the headings of the file](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-folder-columns.png)

You do not need the left sidebar. This gives more room for a split view with your AI chat.

- Click the path at the top to open folders as columns, down to the headings of a file.
- Press `Ctrl+L` to search in the selected folder.
- Drag a file or folder onto another folder to move it.

## Cite to AI

![A selected sentence and a table row in a spec, and an AI chat with the pasted file name, line numbers and notes](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-cite.png)

Turn on **Cite to AI**, select text, a table row or a picture, and write a note. Then paste into your AI chat. The AI gets the file, the lines and your notes.

- On a picture or diagram, drag a box.
- For a whole file or folder, add the note from the file list.

## Word, Excel and PDF previews

![A Word document, a PDF and an Excel sheet shown in Spec Explorer](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-previews.png)

Read Word, Excel and PDF files beside your specs. You can add a **Cite to AI** note to a whole file from the file list.

## Jira and Azure DevOps comments

![The Comments tab beside a spec, with ticket comments from Jira and from Azure DevOps](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-tickets.png)

The comments of the linked ticket show at the bottom of the spec and in the **Comments** tab. You need the editor extension and a command line tool. For the setup, see "Details and special settings" below.

- The first time, select Jira or Azure DevOps.
- Add comments and replies.
- Send a comment to your AI with **Cite to AI**.

## Given / When / Then viewer

![Given, When and Then steps in color with their Examples, and the same two scenarios as a table](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-gherkin.png)

Click **Table** to see and edit one row for each scenario, with its **Examples** tables. The file keeps its original format.

## Mermaid diagrams

![A swimlane flowchart with one step clicked and its paths traced, above a data model diagram](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-mermaid.png)

Mermaid text shows as a flowchart, sequence, state, data model, use case, C4 or Gantt diagram. Flowchart groups show as swimlanes.

- On a new line, type `/` and select **Diagram** to open the full-screen editor. Click **Done** to save.
- Click a diagram to pan and zoom. Drag the grip below it to change the height.
- Open it full screen, or click **Edit**. In a flowchart, click a step to trace its paths.

HTML diagrams and pages show as they do in a browser.

## Text wireframes

![A screen written with text characters, and the same screen as a hand-drawn sketch](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-wireframe.png)

A screen that your AI draws with text characters shows as a sketch. Click **ASCII** to see the text.

## Search

![The search page with text matches for "check in" in several files](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-search.png)

Type in the top search box and press `Enter`. The search page shows matches in bookmarks, folders, files, headings and text. Each text match shows its heading.

To search one folder, right-click it and select **Search in This Folder**.

## Bookmarks

![The Bookmarks section under the file list, and a spec opened at a bookmarked section](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-bookmarks.png)

Click the bookmark icon in the search box to keep a spec or one section. You can put bookmarks in folders.

## Split file list

![The file list in split view, and the question to update links before a spec moves](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-split.png)

Right-click a folder and select **Open in Split View** to compare two folders.

- Drag specs from one folder to the other.
- When you move or rename a spec, its links in other specs update. You see the affected files first.

## Markdown editor

![A table in the viewer with its column menu open, and the Save button after an edit](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-edit.png)

Click anywhere and type. A save changes only the lines that you edited.

- Add headings, lists, callouts, checkboxes, links and code from the toolbar. Pasted Word, Excel or web content becomes Markdown.
- Move and resize table rows and columns, freeze columns, copy as CSV or Markdown, or open full screen.
- If you discard edits by mistake, click **Undo** within a few seconds.

## Version history

![A version picked in History, with the old and new value marked in a table and a button to restore the version](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-history.png)

If your folder is in Git, you can see the earlier versions of a spec.

- Open the side panel and select a version under **File info → History** to see its changes.
- Click **Restore this version** to get the old text back as an unsaved edit that you can check.

## Referenced specs

![The References tab lists the spec that links to the open spec](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-references.png)

The **References** tab shows the specs that link to the open spec. Click a link in a spec to preview the other spec, or select **Open in Tab**.

## Also included

- AI change review (Beta): accept or reject each marked change by an AI assistant or a teammate.
- Comments on a sentence, table row or section. The spec file keeps them.
- **Commit & Push** in the **Changes** tab sends your uncommitted files to your team, or you can discard changes.

## Two ways to use it

| | VS Code, Cursor, Kiro or Antigravity | Browser |
|---|---|---|
| Use | Daily work beside your AI chat | A quick look, no install |
| Files | The folder open in your editor | A folder you pick in Chrome or Edge on a computer |
| Version history, Commit & Push | Yes | No |
| Privacy | Files stay in your folder | Files stay on your computer. Nothing is uploaded |

Both versions show the board, and both update links when you move files. For the browser version, open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/) and select your folder.

<details>
<summary>Details and special settings</summary>

Files and links:

- If Spec Explorer cannot show the open file (for example, program code), the bottom bar button and the tab icon open **Home**.
- A link to a line, such as `spec.md#L70` in an AI chat, opens at that line. To use the text editor, turn off the setting `baSpecBrowser.openLineLinksInViewer`.
- To add files from your computer, copy them, click a folder and press `Ctrl+V` (`Cmd+V` on a Mac). You can also drag them in. In VS Code, hold `Shift` when you drop.
- Other previews: `.mmd`, `.mermaid`, HTML, pictures, `.pptx`, CSV, TSV, `.eml`, `.msg`, text, log, JSON, `.jsonl`, `.ndjson`, `.jsonc`, YAML, TOML, INI, XML, `.feature` and SQL. Other files open in your editor's usual viewer.

Board and search:

- Search the board by name, or sort by **Last updated**. In the **…** menu, select **Columns…** to set the column for each status, for yourself only.
- A file behind a symbolic link shows once. The board does not read linked folders outside the workspace until you allow them.
- The extension also looks for specs after it starts. The status bar shows the number found.
- Press the button beside the search box to keep the folder columns open above your spec.
- Search reads specs and data files. To include code, turn on **All files**.

Jira and Azure DevOps:

- Azure DevOps needs the Azure CLI (`az`) with the `azure-devops` add-on. Sign in with `az login`.
- Jira needs the Atlassian TWG CLI (`twg`). Sign in with `twg login`.
- Spec Explorer finds the ticket from a link or number in the spec. If it finds none, paste the link once. It then learns your ticket names.
- A reply takes up to 4 images, each up to 5 MB. Some Jira sites block image uploads.

History, diagrams and change review:

- If the folder is not in Git, right-click it and select **Show More → Turn on Version History**.
- To help your AI draw HTML diagrams, run **Ultimate Spec Explorer: Install Ultimate Diagram Skill** from the Command Palette.
- For AI change review, select **⋯ → Settings** and set **Outside change highlights** to **On**. The list does not include files that arrive through Git.

</details>

## Requirements

VS Code 1.85 or later, or a recent Cursor, Kiro or Antigravity.

## License

[MIT](https://github.com/khanhchungoc/ultimate-spec-workspace/blob/main/LICENSE)
