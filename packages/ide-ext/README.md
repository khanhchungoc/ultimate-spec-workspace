<!-- Generated from the repository's README.md by scripts/sync-readme.mjs. Edit that file instead. -->

# Ultimate Spec Explorer

**Language:** English · [Tiếng Việt](https://github.com/khanhchungoc/ultimate-spec-workspace/blob/main/README.vi.md)

**Created by a BA, for BAs (and everyone else).**

Read, review and edit your specifications like a real document, with your AI assistant right beside you. Your files stay plain Markdown, so AI tools and Git keep working as before.

[**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Try in your browser, no install**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Open the demo with sample specs**](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

Works in VS Code, Cursor, Kiro and Antigravity.

[![Play the product demo video](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/product-demo-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#product-demo)

## Get started

[![Play the video: how to get started](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/getting-started-poster.png)](https://khanhchungoc.github.io/ultimate-spec-workspace/videos/#getting-started)

1. Install the extension from the marketplace of your editor: VS Code, Cursor, Kiro or Antigravity. The last three use Open VSX.
2. Open the folder that holds your specifications.
3. Open Spec Explorer with one of these buttons:
   - The **Ultimate Spec Explorer** icon in the bar on the far left shows your list of files.
   - The **Spec Browser** button in the bottom bar opens your current file, or the **Home** page.
   - The **Ultimate Spec Explorer** icon at the top right of a file tab opens that file.
4. Pick a spec, or start from the **Home** page. Home has a search box, a story map, changed specs, recent files and bookmarks.

Markdown files open here automatically. To see the raw text, choose **⋯ → View raw**.

If Spec Explorer cannot show the open file, such as program code, the last two buttons open **Home**. A link to a line, such as `spec.md#L70` in an AI chat, opens here at that line. To keep the text editor, turn off the VS Code setting `baSpecBrowser.openLineLinksInViewer`.

## See your specs on a board or a list

![A board of epics with Open, In progress and Closed columns for BMAD Method, above small boards for AWS AI-DLC, Spec Kit and Kiro](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-board.png)

If your folder holds epics, features or user stories, the **Specs** section shows them as a tree.

- Click an epic to see its stories in three columns: Open, In progress and Closed.
- Choose the **List** tab to see the same stories as rows, with status, priority and progress.
- Click a card to read the story over the board. Press **Open** for the full page.
- Pin an epic with its **pin** button to keep it at the top. Your pins are personal: your team does not see them.
- Search by name, or sort by **Last updated**.
- In the **…** menu, choose **Columns…** to set the column for each status. This choice is yours alone.

The board reads your Markdown files and never changes them. A file behind a symbolic link shows once. Linked folders outside the workspace stay unread until you allow them. The extension also looks for specs after it starts, and the status bar shows how many it found.

It works with these frameworks. Open a demo in your browser, with no install. You can edit it, and a page reload brings the original back.

| Framework | Demo | What it shows |
|---|---|---|
| Specs folder (default) | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/) | Epics, user stories, wireframes and diagrams |
| BMAD Method | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/bmad/) | BMAD 7 initiative, epics and stories, with planned stories from `tickets.toml` |
| OpenSpec | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/openspec/) | Changes with tasks, and archived changes |
| Spec Kit | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/spec-kit/) | Feature folders with user stories and tasks |
| Kiro | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/kiro/) | Requirements, design and tasks in `.kiro/specs` |
| AWS AI-DLC | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/ai-dlc/) | Intents, units of work and stories |
| Superpowers | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/superpowers/) | Designs and implementation plans |
| GSD | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/gsd/) | Phases and plans in `.planning` |
| Backlog.md | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/backlog-md/) | Milestones, tasks and subtasks |

## See the whole story on Home

![The Home page with a story map: one row for each epic and one tile for each story](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-story-map.png)

The story map on **Home** shows one row for each epic and one small tile for each story. You see the state of your work before you open a file.

## Save space: browse without the file sidebar

![A spec open next to an AI chat with the file sidebar closed. Folder columns open from the path at the top and end with the headings of the file](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-folder-columns.png)

You do not need the file sidebar, so your spec fits in split view beside your AI chat.

- Click a folder or file in the path at the top. Folders open as columns, down to the headings of a file.
- Or press `Ctrl+L` to search in the folder that you selected.
- Drag a file or folder onto another folder to move it.
- Press the button beside the search box to keep the columns open above your spec.

## Cite to AI

![A selected sentence and a table row in a spec, and an AI chat with the pasted file name, line numbers and notes](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-cite.png)

Turn on **Cite to AI**, then point at what needs work:

- select a sentence,
- click a table row,
- drag a box over a picture or diagram,
- or add a note to a whole file or folder from the file list.

Write a short note for each one. Everything is copied in one go. Paste it into your AI chat, and the AI gets the file name, the exact lines and your notes.

## Read Word, Excel and PDF files

![A Word document, a PDF and an Excel sheet shown in Spec Explorer](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-previews.png)

Word files show page by page, Excel sheets show as sheets, and PDF files show as pages.

With **Cite to AI**, you can add a note to a whole Word, Excel or PDF file from the file list.

Spec Explorer also shows:

- Mermaid files (`.mmd`, `.mermaid`) and HTML pages,
- pictures, PowerPoint slides (`.pptx`), and CSV or TSV files,
- emails (`.eml`, `.msg`),
- text, log, JSON, YAML, TOML, INI and XML files,
- JSON Lines (`.jsonl`, `.ndjson`) and JSON with comments (`.jsonc`),
- Gherkin tests (`.feature`) and SQL files.

Anything else opens in your editor's usual viewer.

## See Jira and Azure DevOps comments beside the spec

![The Comments tab beside a spec, with ticket comments from Jira and from Azure DevOps](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-tickets.png)

The comments of the ticket that belongs to your spec show at the bottom of the spec and in the **Comments** tab. The first time, choose Jira or Azure DevOps there. This works in the editor extension only, not in the browser.

- **Azure DevOps** needs the Azure CLI (`az`) with its `azure-devops` add-on. Sign in with `az login`.
- **Jira** needs the Atlassian TWG CLI (`twg`). Sign in with `twg login`.

Spec Explorer finds the ticket from a link or a number in the spec. If it finds none, paste the ticket link once. It then learns how your specs name tickets.

You can add a comment, reply, and send a comment to your AI with **Cite to AI**. A reply takes up to 4 images, each up to 5 MB. Some Jira sites block image uploads.

## Read Given / When / Then

![Given, When and Then steps in color with their Examples, and the same two scenarios as a table](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-gherkin.png)

The steps have colors. Click **Table** to see one row for each scenario, with its **Examples** tables, and edit it there. The file keeps its original format.

## Draw with Mermaid

![A swimlane flowchart with one step clicked and its paths traced, above a data model diagram](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-mermaid.png)

Mermaid text in a spec shows as a picture: flowcharts, sequence and state diagrams, data models, use cases, C4 and Gantt charts. Groups in a flowchart show as swimlanes.

- On a new line, type `/` and choose **Diagram**. A full-screen editor opens. Press **Done** to save.
- Click a diagram to pan and zoom. Drag the grip below it to change its height.
- Open it full screen, or press **Edit** and save it back.
- In a flowchart, click a step to trace its paths.

HTML diagrams and pages show as they do in a browser. To help your AI draw them, open the Command Palette and run **Ultimate Spec Explorer: Install Ultimate Diagram Skill**.

## See text wireframes

![A screen written with text characters, and the same screen as a hand-drawn sketch](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-wireframe.png)

Screens that your AI draws with text characters show as hand-drawn sketches. Click **ASCII** to see the text.

## Search

![The search page with text matches for "check in" in several files](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-search.png)

Type in the search box at the top and press **Enter**. The search page shows each match in bookmarks, folders, files, headings and text. Each text match names its heading.

The search reads specs and data files. Turn on **All files** to include code. To search one folder, right-click it and choose **Search in This Folder**.

## Keep bookmarks

![The Bookmarks section under the file list, and a spec opened at a bookmarked section](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-bookmarks.png)

Click the bookmark icon in the search box to keep a spec, or one section of it. Put bookmarks in folders, such as one folder for each release.

## Work with two folders side by side

![The file list in split view, and the question to update links before a spec moves](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-split.png)

Right-click a folder and choose **Open in Split View**. You can compare two folders or drag specs from one to the other. When you move or rename a spec, its links in other specs are updated. You see which files change before anything moves.

To bring in files from your computer, copy them, click a folder in the list, and press **Ctrl+V** (**Cmd+V** on a Mac). You can also drag them in. VS Code needs **Shift** held while you drop.

## Edit like a document

![A table in the viewer with its column menu open, and the Save button after an edit](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-edit.png)

Click anywhere and type. Add headings, lists, callouts, checkboxes, links and code from the toolbar. Text, tables and pictures that you paste from Word, Excel or a web page become clean Markdown.

Tables work like a spreadsheet. You can move and resize rows and columns, freeze the first columns, copy as CSV or Markdown, and open a table full screen.

A save changes only the lines that you edited. If you discard your edits by mistake, **Undo** brings them back for a few seconds.

## See the history of a spec

![A version picked in History, with the old and new value marked in a table and a button to restore the version](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-history.png)

Open the side panel and look under **File info → History**. Pick a version to see its changes. **Restore this version** brings the old text back as an unsaved edit that you can check first.

History needs the folder to be in Git. If it is not, right-click the folder and choose **Show More → Turn on Version History**.

## Follow referenced specs

![The References tab lists the spec that links to the open spec](https://raw.githubusercontent.com/khanhchungoc/ultimate-spec-workspace/main/docs/media/readme/feature-references.png)

The **References** tab shows the specs that link to the open spec. Click a link in a spec to read the other spec in a preview over your page. Close it to go on where you were, or choose **Open in Tab**.

## Also included

- **AI change review (Beta).** Open **⋯ → Settings** and set **Outside change highlights** to **On**. Changes by an AI assistant or a teammate are then marked. You can accept or reject each one. Files that arrive through Git are not listed.
- **Comments in the file.** Comment on a sentence, a table row or a section. Comments are saved in the spec, so they travel with it.
- **Commit & Push.** The **Changes** tab shows your uncommitted files. Click **Commit & Push** to send them to your team, or discard the changes that you do not want.

## Two ways to use it

| | In VS Code, Cursor, Kiro or Antigravity | In your browser |
|---|---|---|
| **Best for** | Daily work beside your AI chat | A quick look without installing anything |
| **Your files** | The folder open in your editor | A folder you pick in Chrome or Edge on a computer |
| **Board of epics and stories** | Yes | Yes |
| **Move and rename files** | Yes, links update for you | Yes, links update for you |
| **Version history, Commit & Push** | Yes | No |
| **Privacy** | Files stay in your folder | Files stay on your computer. Nothing is uploaded |

To use the browser version, open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/), choose your folder, and browse.

## Requirements

VS Code 1.85 or later, or a recent Cursor, Kiro or Antigravity.

## License

[MIT](https://github.com/khanhchungoc/ultimate-spec-workspace/blob/main/LICENSE)
