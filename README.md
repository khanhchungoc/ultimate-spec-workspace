<div align="center">

# Ultimate Spec Explorer

**Created by a BA, for BAs (and everyone else).**

Read, review and edit your specifications like a real document, with your AI assistant right beside you. Your files stay plain Markdown, so AI tools and Git keep working as before.

[**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Try in your browser, no install**](https://khanhchungoc.github.io/ultimate-spec-workspace/)

Works in VS Code, Cursor, Kiro and Antigravity.

</div>

![A quick tour of Ultimate Spec Explorer](docs/media/ultimate-spec-explorer-teaser.gif)

## Get started

![Click the Ultimate Spec Explorer button, pick a spec, or search from Home](docs/media/readme/01-get-started.png)

1. **Install** the extension from the Visual Studio Marketplace.
2. **Open the folder** that holds your specifications.
3. **Click the Ultimate Spec Explorer button** in the bar on the far left. Your specs appear in the **Spec Files** list.
4. **Pick a spec**, or start from the **Home** page: your bookmarks, recent files and a search box.

Markdown files open here automatically. To see the raw text, choose **Reopen Editor With… → Text Editor**.

## Find any spec in seconds

![Search results grouped into bookmarks, files and headings, with the Bookmarks list in the sidebar](docs/media/readme/02-search-bookmarks.png)

Type in the search box at the top. Results are grouped into bookmarks, files, headings and matching text across the whole folder.

Click the **star** to bookmark a spec, or a single section of it. Group bookmarks into folders, such as one per release.

## See exactly what your AI changed

![A table with old values struck out in red, new values in green, and Accept / Reject on each changed row](docs/media/readme/03-review-changes.png)

When an AI assistant or a teammate edits a spec, the changes are marked where they happened. Removed words are red, added words are green, and table cells show old → new.

- **Accept or reject** each change, or a whole file at once.
- The **Changes** list shows every spec that changed since you last reviewed it, including files that were closed at the time.
- Your reading position stays put while the file updates.

## Compare with any earlier version

![The History list with an earlier version selected and its differences marked in the spec](docs/media/readme/04-history.png)

Open **History** in the side panel and pick an earlier version. Its differences are marked in the spec, the same way as AI changes. Bring back old wording if you need it; it comes back as an unsaved edit you can check first.

History needs the folder to be in Git, which most teams already use.

## Give your AI precise feedback

![Cite for Chat: a highlighted sentence and table row, with the notes pasted into the AI chat](docs/media/readme/05-cite-for-chat.png)

Turn on **Cite for Chat**, then point at what needs work:

- select a sentence,
- click a table row,
- drag a box over a picture or diagram,
- or add a note to a whole file from the Spec Files list.

Write a short note for each one. Everything is copied in one go. Paste it into your AI chat, and the AI gets the file name, the exact lines and your notes.

## Discuss with reviewers

![A comment thread on a sentence, with a reply and Resolve button](docs/media/readme/06-comments.png)

Comment on a sentence, a table row or a whole section. Reply, resolve, and see who wrote what once the file is saved to Git. Comments are stored inside the spec, so they travel with it.

## Edit like a document

![The column menu on a table: insert, freeze, copy, spotlight and delete](docs/media/readme/07-tables.png)

Click anywhere and type. Add headings, lists, callouts, checkboxes, links and code from the toolbar.

Tables work like a spreadsheet:

- insert, move and resize rows and columns;
- freeze the first columns while you scroll sideways;
- paste straight from Excel;
- open a wide table full screen.

Saving changes only the lines you edited, so reviewers see small, clean differences.

## Diagrams in place

![A sequence diagram shown inside the spec, with Present and Fit buttons](docs/media/readme/08-diagrams.png)

Mermaid diagrams written in a spec show as pictures: flowcharts, sequence diagrams, data models, use cases, C4 and Gantt charts. Zoom, present full screen, or edit and save them back.

HTML diagrams and pages show as they would in a browser. The bundled **Ultimate Diagram** skill helps your AI assistant draw them. Accept the offer on first launch, or run **Ultimate Spec Explorer: Install Ultimate Diagram Skill** later.

## Follow links without losing your place

![A linked section opened in a preview panel over the current spec](docs/media/readme/09-linked-specs.png)

Click a link to another spec to preview it, or just the linked section, in a panel over your page. Open it in its own tab when you need more.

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
