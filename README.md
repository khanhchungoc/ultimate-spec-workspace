<div align="center">

# Ultimate Spec Explorer

**Created by a BA, for BAs (and everyone else).**

Read, edit, and review Markdown specifications like a modern document—while keeping clean Markdown, clean Git diffs, and your AI workflow intact.

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/KhanhChu.ultimate-spec-browser?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Try the web app](https://img.shields.io/badge/try%20in%20browser-GitHub%20Pages-2ea44f)](https://khanhchungoc.github.io/ultimate-spec-workspace/)

[**Try in Browser — No Install**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser) · [**Read the extension guide**](packages/ide-ext/README.md)

</div>

## See it at a glance

<video src="https://github.com/khanhchungoc/ultimate-spec-workspace/raw/main/docs/media/ultimate-spec-explorer-demo.mp4" controls muted loop playsinline width="100%"></video>

![Ultimate Spec Explorer workspace](docs/media/hero-workspace.png)

Readable Markdown, visual review, and precise AI context in one workspace.

[**Try in Browser — No Install**](https://khanhchungoc.github.io/ultimate-spec-workspace/) · [**Install for VS Code**](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser)

## Navigate long specifications

![Home, bookmarks, search, and outline](docs/media/navigate-outline.png)

Start from Home, return to bookmarked files and sections, search from the address bar, then jump through the document with Outline.

## Review AI changes visually

![Visual specification review](docs/media/review-diffs.png)

Review prose and table edits where they make sense. Accept or reject changes without losing your position.

## Compare with Git History

![Git History and version comparison](docs/media/git-history.png)

Open an earlier commit in the History panel and compare it with the current specification in the same visual review view. Restore selected old content as an unsaved edit.

## Cite exact context into AI chat

![Cite for Chat](docs/media/cite-for-chat.png)

Select text, table rows, blocks, images, or diagrams. Cite for Chat copies file paths, line references, table headers, and review notes for one precise paste into AI chat.

## Smaller features

| Preview | Feature | Included |
|---|---|---|
| ![Editing](docs/media/hero-workspace.png) | **Editing** | Headings, callouts, lists, links, task checkboxes, and clean Markdown saves. |
| ![Tables](docs/media/table-editor.png) | **Tables** | Frozen columns, resizing, row and column reorder, Excel/TSV paste, and table spotlight. |
| ![Documents](docs/media/linked-spec-preview.png) | **Documents** | Linked-file previews, heading slices, images, spreadsheets, PDFs, and email metadata. |
| ![Diagrams](docs/media/diagram-preview.png) | **Diagrams** | Mermaid, HTML diagrams, Draw.io, BPMN, and DMN routes with pan, zoom, and fullscreen. |
| ![Change tracking](docs/media/review-diffs.png) | **Change tracking** | External-change reloads, zero scroll jump, changes list, and diff navigator. |
| ![Workspace](docs/media/navigate-outline.png) | **Workspace** | File management, metadata, find and replace, light/dark themes, and IDE theme following. |
| ![Safety](docs/media/cite-for-chat.png) | **Safety** | Merge-conflict detection, sandboxed previews, and focused Git diffs. |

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
