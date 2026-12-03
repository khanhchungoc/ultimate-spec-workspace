# Ultimate Spec Explorer

![Ultimate Spec Explorer logo](packages/ide-ext/resources/icon.png)

Browse, edit, and review Markdown specifications in VS Code. Ultimate Spec Explorer provides a readable view of your files, structured table editing, and tools for reviewing changes.

See the [extension guide](packages/ide-ext/README.md) for features, requirements, and getting started. See the [changelog](packages/ide-ext/CHANGELOG.md) for release notes.

## Web version

The same viewer also runs in a web browser, published on GitHub Pages: <https://khanhchungoc.github.io/ultimate-spec-workspace/>. Open a folder of specs from your computer to view and edit them. Files stay on your computer; nothing is uploaded.

- **Browsers:** Chrome or Edge on a desktop computer (other browsers cannot open local folders).
- **Not in the web version:** git history, fetch and push, the merge editor, the VS Code sidebar, and file management (new, rename, move, delete).
- **Outside edits:** the open file is re-checked every 2 seconds; the file list when you return to the tab.

The web host is `packages/web`: a small adapter that gives the shared viewer (`packages/ui-core`) a folder on disk. Features belong in `ui-core`, so both the extension and the web version get them. Run it locally with `npm run dev --workspace=packages/web`.

## Publishing

Every push to `main` also publishes the web version to GitHub Pages (repository **Settings > Pages > Source: GitHub Actions**).


GitHub Actions publishes the packaged extension to the Visual Studio Marketplace when a GitHub Release is published. Before the first release, configure a Trusted Publishing policy for your Marketplace publisher:

- Repository owner: `khanhchungoc`
- Repository: `ultimate-spec-workspace`
- Workflow: `package-vsix.yml`
- Environment: leave blank

Create the policy in [Marketplace publisher management](https://marketplace.visualstudio.com/manage) under **Trusted Publishing**. For a private repository, run the workflow within 48 hours after creating the policy.

Create the GitHub Release from the latest `main` commit after its packaging workflow has finished updating the version. Each Marketplace release needs a new extension version; a GitHub pre-release is packaged as a Marketplace pre-release. Check the Actions run for publishing errors.

## License

[MIT](LICENSE)
