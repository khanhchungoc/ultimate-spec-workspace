# Ultimate Spec Explorer

**Language:** English · [Tiếng Việt](README.vi.md)

**Created by a BA, for BAs (and everyone else).**

Read, review and edit your specifications like a real document, with your AI assistant right beside you. Your files stay plain Markdown, so AI tools and Git keep working as before.

[**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Try in your browser, no install**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Open the demo with sample specs**](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

Works in VS Code, Cursor, Kiro and Antigravity.

![A quick tour: notes pasted into an AI chat, AI edits marked in a spec, and a board of user stories](docs/media/ultimate-spec-explorer-teaser.gif)

## Demos

Open one in your browser, with no install. Each demo is a small sample project. You can edit it, and a page reload brings the original back.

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

## Get started

![Click the highlighted Ultimate Spec Explorer icon in the left bar, pick a spec from the list, or search for one](docs/media/readme/01-get-started.gif)

1. **Install** the extension from the Visual Studio Marketplace.
2. **Open the folder** that holds your specifications.
3. **Click the Ultimate Spec Explorer icon** in the bar on the far left. Your files appear in the list next to it.
4. **Pick a spec**, or start from the **Home** page: a search box, a map of your epics and stories, changed specs, recent files and bookmarks.

Markdown files open here automatically. To see the raw text, choose **⋯ → View raw**.

## Open it from anywhere in VS Code

![The three buttons that open Spec Explorer, highlighted one by one: the left bar, the bottom bar, and above an open file](docs/media/readme/01-open-anywhere.gif)

| Button | Where it is | What it opens |
|---|---|---|
| **Ultimate Spec Explorer** icon | The bar on the far left | Your list of files |
| **Spec Browser** button | The bar at the bottom | The file you have open, or the **Home** page if no file is open |
| **Ultimate Spec Explorer** icon | The top right, when a file tab is open | The file in that tab |

If Spec Explorer cannot show the open file, such as program code, the last two buttons open the **Home** page.

A link to a line in a Markdown file, for example `spec.md#L70` in an AI chat, opens here at that line. To keep the text editor, turn off the VS Code setting `baSpecBrowser.openLineLinksInViewer`.

## Find any spec in seconds

![Typing a word and pressing Enter opens a full page of matches; clicking one opens the spec at that place](docs/media/readme/02-search.gif)

Type in the search box at the top and press **Enter**. The **search page** shows every match in the folder: bookmarks, folders, files, headings and text. Each text match names the heading it sits under, so you can tell results apart before you open them.

The search reads specs and data files. Turn on **All files** to include code too. Click the address bar, or press `Ctrl+L`, to open the folders as columns with a search box. The search covers the folder that you selected. The first item of the path is the workspace itself. To search inside one folder, you can also right-click it and pick **Search in This Folder**.

Click a folder in the path at the top to browse it in **columns**, down to the headings of a file, without leaving the spec you are reading. A file without headings shows when it was last changed and, with Git, by whom. Drag a file or folder onto another folder to move it. Press the button beside the search box to keep the columns open above your spec. If your folder has no specs, Home shows the columns too.

Click the **bookmark icon** in the search box to keep a spec, or a single section of it, close at hand. Group bookmarks into folders, such as one per release.

## Work with two folders side by side

![Opening a folder in split view, dragging a spec into it, and updating the links to that spec](docs/media/readme/03-split-folders.gif)

Right-click a folder and choose **Open in Split View**. The file list now shows two places at once, so you can compare them or drag specs from one to the other.

To bring in files from your computer, copy them in Windows Explorer or Finder, click a folder in the file list, and press **Ctrl+V** (**Cmd+V** on a Mac). You can also drag them in, but VS Code needs you to hold **Shift** while you drop.

When you move or rename a spec, links to it from other specs are updated for you. You see which files will change before anything moves.

## See your epics and stories on a board

![Opening an epic from the Specs section as a board, switching to the list view, and opening a story from its card](docs/media/readme/04-board.gif)

If your folder holds epics, features or user stories, the **Specs** section below the file list shows them as a tree. Point at an epic to see how many of its stories are closed. Click an epic to see its page: a short summary at the top, and its stories in three columns: Open, In progress and Closed. Open the **Spec** tab there to read and edit its file. Click a card to read the story over the board, then press **Open** if you want the full page. If an epic, feature or story has its own folder, its other files show with it, and a click shows a file over the board. Choose the **List** tab to see the same stories as rows, with their status, priority and progress. Search by the name of an epic, a feature or a story to focus on one area, or sort by **Last updated** to see the newest changes first. Sorting is in the **…** menu above the board. Choose **Columns…** there to set which column each status belongs to, for example to move your own status "QA Passed" to Closed. This choice is yours alone and never changes a file.

Pin an epic or another parent with its **pin** button to keep it at the top of the board, the list and Home. Pins are saved in `.spec-explorer.yaml` in the folder of the spec, so your team sees them too.

The board reads the Markdown files you already have. It never changes them. A file behind a symbolic link shows once. Linked folders outside the workspace are not read until you allow them, on the board or on the Spec folders page. The choice counts on your computer only. In VS Code, the extension also looks for specs in the background after it starts. The status bar shows how many it found, and a message tells you once for each project. [Try it with sample specs](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/).

## Give your AI precise feedback

![Selecting text and a table row, adding a note to each, and pasting them into an AI chat](docs/media/readme/05-cite-for-chat.gif)

Turn on **Cite to AI**, then point at what needs work:

- select a sentence,
- click a table row,
- drag a box over a picture or diagram,
- or add a note to a whole file or folder from the file list.

Write a short note for each one. Everything is copied in one go. Paste it into your AI chat, and the AI gets the file name, the exact lines and your notes.

## See exactly what your AI changed (Beta)

![Turning on change highlights in Settings, then an AI edit marked in a table and accepted](docs/media/readme/06-review-changes.gif)

This is off until you turn it on: open **⋯ → Settings** and set **Outside change highlights** to **On**.

From then on, when an AI assistant or a teammate edits a spec, the changes are marked where they happened. Removed words are red, added words are green, and table cells show old → new.

- **Accept or reject** each change, or a whole file at once.
- The **Changes** list in the corner shows every spec that changed since you last reviewed it. Files that arrive through Git, such as a pull, are not listed.

## Edit like a document

![Typing in a table cell, opening the column menu, and showing the table full screen](docs/media/readme/07-tables.gif)

Click anywhere and type. Add headings, lists, callouts, checkboxes, links and code from the toolbar. Text, tables and pictures you paste from Word, Excel or a web page become clean Markdown.

Tables work like a spreadsheet:

- insert, move and resize rows and columns;
- freeze the first columns while you scroll sideways;
- copy as CSV or Markdown;
- open a wide table full screen.

Saving changes only the lines you edited, so reviewers see small, clean differences. If you discard your edits by mistake, **Undo** brings them back for a few seconds.

### Acceptance criteria as a table

![Given / When / Then steps in color, switched to a table with one row per scenario](docs/media/readme/08-acceptance-criteria.gif)

Given / When / Then steps are colored so they are easy to read. Click **Table** to see one row per scenario, and edit it there. The file keeps its original format.

## Diagrams and wireframes in place

![A sign-up flowchart typed as text, shown as a diagram and opened full screen](docs/media/readme/09-diagrams.gif)

Mermaid diagrams written in a spec show as pictures: flowcharts, sequence and state diagrams, data models, use cases, C4 and Gantt charts. Click a diagram to pan and zoom it, and drag the grip below it to change its height. Open it full screen, or press **Edit** and save it back.

![A screen drawn with text characters, shown as a hand-drawn sketch](docs/media/readme/10-wireframes.gif)

Screens that your AI draws with text characters show as hand-drawn sketches. Click **ASCII** to see the text behind one.

HTML diagrams and pages show as they would in a browser. The bundled **Ultimate Diagram** skill helps your AI assistant draw them. To add it, open the Command Palette and run **Ultimate Spec Explorer: Install Ultimate Diagram Skill**.

## Discuss with reviewers

![Replying to a comment on a sentence, then resolving it](docs/media/readme/11-comments.gif)

Comment on a sentence, a table row or a whole section. Reply, resolve, and see who wrote what once the file is saved to Git. Comments are stored inside the spec, so they travel with it.

## See the history of a spec

![Picking a version under File info, History, with the words it changed marked in the spec](docs/media/readme/12-history.gif)

Open the side panel and look under **File info → History**. Pick a version to see what it changed, marked in the spec. **Restore this version** brings the old text back as an unsaved edit you can check first.

History needs the folder to be in Git, which most teams already use. If yours is not, right-click the folder and choose **Show More → Turn on Version History**.

## Save and share your work with Git

![The Changes tab lists three files; Commit & Push asks for a message and sends them](docs/media/readme/13-commit-and-push.gif)

The **Changes** tab above the file list shows the files you have not committed yet. Click **Commit & Push**, check the message, and your changes go to your team. You can also discard changes you do not want.

## Follow links without losing your place

![Clicking a link to another spec shows it over the page; closing it returns to the same place](docs/media/readme/14-linked-specs.gif)

Click a link to another spec to read it in a preview over your page. Close it to go on where you were, or choose **Open in Tab** when you need more. Web links open in your browser.

## Opens more than Markdown

Alongside specs, Ultimate Spec Explorer shows:

- Mermaid files (`.mmd`, `.mermaid`) and HTML pages;
- pictures and PDFs;
- Word files (`.docx`), page by page, as in Word;
- PowerPoint slides (`.pptx`);
- Excel sheets (`.xlsx`) and CSV / TSV files;
- emails (`.eml`, `.msg`);
- text, log, JSON, YAML, TOML, INI and XML files;
- JSON Lines (`.jsonl`, `.ndjson`) and JSON with comments (`.jsonc`);
- Gherkin tests (`.feature`) and SQL files.

Anything else opens in your editor's usual viewer.

## Two ways to use it

| | In VS Code, Cursor, Kiro or Antigravity | In your browser |
|---|---|---|
| **Best for** | Daily work beside your AI chat | A quick look without installing anything |
| **Your files** | The folder open in your editor | A folder you pick in Chrome or Edge on a computer |
| **Board of epics and stories** | Yes | Yes |
| **Move and rename files** | Yes, links update for you | Yes, links update for you |
| **Version history, Commit & Push** | Yes | No |
| **Privacy** | Files stay in your folder | Files stay on your computer; nothing is uploaded |

To use the browser version, open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/), choose your folder, and browse.

## Requirements

VS Code 1.85 or later, or a recent Cursor, Kiro or Antigravity.

<!-- ext-readme:skip-start -->
## For developers

```bash
npm install
npm test
npm run build
```

Run the web app locally:

```bash
npm run dev --workspace=packages/web
```

The shared experience lives in `packages/ui-core`. The IDE extension and the web app are thin adapters around it.

`packages/ide-ext/README.md` (the Marketplace page) is generated from this file by `npm run build --workspace=packages/ide-ext`. Edit this file, not that one. Sections between the `ext-readme:skip` markers stay out of it.

The README clips are recorded with `node scripts/demo-video/record-readme-clips.mjs` (setup: [scripts/demo-video](scripts/demo-video/README.md)).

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
<!-- ext-readme:skip-end -->

## License

[MIT](LICENSE)
