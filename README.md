# Ultimate Spec Explorer

**Language:** English · [Tiếng Việt](README.vi.md)

**Created by a BA, for BAs (and everyone else).**

Read, review and edit your specifications like a real document, with your AI assistant right beside you. Your files stay plain Markdown, so AI tools and Git keep working as before.

[**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Try in your browser, no install**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Open the demo with sample specs**](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/)

Works in VS Code, Cursor, Kiro and Antigravity.

![A quick tour of Ultimate Spec Explorer](docs/media/ultimate-spec-explorer-teaser.gif)

## Demos

Open one in your browser, with no install. Each demo is a small sample project. You can edit it, and a page reload brings the original back.

| Framework | Demo | What it shows |
|---|---|---|
| Specs folder (default) | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/) | Epics, user stories, wireframes and diagrams |
| BMAD Method | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/bmad/) | Epics and stories, with a story status from each file |
| OpenSpec | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/openspec/) | Changes with tasks, and archived changes |
| Spec Kit | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/spec-kit/) | Feature folders with user stories and tasks |
| Kiro | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/kiro/) | Requirements, design and tasks in `.kiro/specs` |
| AWS AI-DLC | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/ai-dlc/) | Intents, units of work and stories |
| Superpowers | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/superpowers/) | Designs and implementation plans |
| GSD | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/gsd/) | Phases and plans in `.planning` |
| Backlog.md | [Open demo](https://khanhchungoc.github.io/ultimate-spec-workspace/demo/backlog-md/) | Milestones, tasks and subtasks |

## Get started

![Three numbered steps: click the Ultimate Spec Explorer button on the left, pick a spec, or search everything](docs/media/readme/01-get-started.png)

1. **Install** the extension from the Visual Studio Marketplace.
2. **Open the folder** that holds your specifications.
3. **Click the Ultimate Spec Explorer button** in the bar on the far left. Your specs appear in the **Spec Files** list.
4. **Pick a spec**, or start from the **Home** page: your bookmarks, recent files and a search box.

Markdown files open here automatically. To see the raw text, choose **Reopen Editor With… → Text Editor**.

## Find any spec in seconds

![Typing in the search box lists matching bookmarks, files and headings; the bookmark icon bookmarks a spec; bookmarks are grouped in folders](docs/media/readme/02-search-bookmarks.png)

Type in the search box at the top. Results are grouped into bookmarks, files, headings and matching text across the whole folder.

By default the search reads specs and data files (Markdown, text, JSON, YAML, CSV and similar). Switch to **All files** under the results to include code too. To search inside one folder, right-click it in the file list and pick **Search in This Folder**, or use the small search button next to a folder in the results.

Click the **bookmark icon** next to the search box to bookmark a spec, or a single section of it. Group bookmarks into folders, such as one per release.

## See exactly what your AI changed

![A table with old values struck out in red, new values in green, and Accept / Reject on each changed row](docs/media/readme/03-review-changes.png)

When an AI assistant or a teammate edits a spec, the changes are marked where they happened. Removed words are red, added words are green, and table cells show old → new.

- **Accept or reject** each change, or a whole file at once.
- The **Changes** list shows every spec that changed since you last reviewed it, including files that were closed at the time. Files that arrive through Git (pull, merge, checkout, rebase) are not listed: only your own and your tools' edits are.
- Your reading position stays put while the file updates.

## Compare with any earlier version

![An earlier version picked in History, with the words changed since then marked in the spec](docs/media/readme/04-history.png)

Open **History** in the side panel and pick an earlier version. Its differences are marked in the spec, the same way as AI changes. Bring back old wording if you need it; it comes back as an unsaved edit you can check first.

History needs the folder to be in Git, which most teams already use.

## Give your AI precise feedback

![Cite for Chat in three steps: select text, or click a table row, then paste into your AI chat with file, lines and notes](docs/media/readme/05-cite-for-chat.png)

Turn on **Cite for Chat**, then point at what needs work:

- select a sentence,
- click a table row,
- drag a box over a picture or diagram,
- or add a note to a whole file from the Spec Files list.

Write a short note for each one. Everything is copied in one go. Paste it into your AI chat, and the AI gets the file name, the exact lines and your notes.

## Discuss with reviewers

![A comment on a sentence, with a reply and Reply / Resolve buttons in the side panel](docs/media/readme/06-comments.png)

Comment on a sentence, a table row or a whole section. Reply, resolve, and see who wrote what once the file is saved to Git. Comments are stored inside the spec, so they travel with it.

## Edit like a document

![The column menu on a table: insert, freeze, copy as CSV or Markdown, open full screen](docs/media/readme/07-tables.png)

Click anywhere and type. Add headings, lists, callouts, checkboxes, links and code from the toolbar.

Tables work like a spreadsheet:

- insert, move and resize rows and columns;
- freeze the first columns while you scroll sideways;
- paste straight from Excel;
- open a wide table full screen.

Saving changes only the lines you edited, so reviewers see small, clean differences.

## Diagrams in place

![A sign-up flowchart typed as text in the spec and shown as a diagram, with a Present button](docs/media/readme/08-diagrams.png)

Mermaid diagrams written in a spec show as pictures: flowcharts, sequence diagrams, data models, use cases, C4 and Gantt charts. Zoom, present full screen, or edit and save them back.

HTML diagrams and pages show as they would in a browser. The bundled **Ultimate Diagram** skill helps your AI assistant draw them. Accept the offer on first launch, or run **Ultimate Spec Explorer: Install Ultimate Diagram Skill** later.

## Follow links without losing your place

![Clicking a link to another spec opens that section right under the link](docs/media/readme/09-linked-specs.png)

Click a link to another spec to open the linked section right under the link, or preview it in a small window. Open it in its own tab when you need more.

![A web link from a table, a design board, previewed in a sheet over the spec, with Open in Tab](docs/media/readme/10-external-links.png)

Web links in a table, such as a design board or a policy page, open in a sheet over your spec. Use **Open in Tab** to open the page in your browser. Some websites don't allow previews; open those in your browser instead.

Reorganize freely: drag a spec into another folder, or rename it, in the **Spec Files** list. Links to it from other specs are updated for you, and you see which files will change before anything moves.

## Opens more than Markdown

Alongside specs, Ultimate Spec Explorer shows:

- Mermaid files (`.mmd`, `.mermaid`) and HTML pages;
- pictures and PDFs;
- Excel sheets (`.xlsx`) and CSV / TSV files;
- emails (`.eml`, `.msg`);
- text, JSON and YAML files.

Anything else opens in the editor's usual viewer.

## Two ways to use it

| | In VS Code, Cursor, Kiro or Antigravity | In your browser |
|---|---|---|
| **Best for** | Daily work beside your AI chat | A quick look without installing anything |
| **Your files** | The folder open in your editor | A folder you pick in Chrome or Edge on a computer |
| **Version history** | Yes | No |
| **Move and rename files** | Yes, links update for you | Yes, links update for you |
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

README screenshots are captured with `node scripts/demo-video/capture-readme-shots.mjs`.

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
