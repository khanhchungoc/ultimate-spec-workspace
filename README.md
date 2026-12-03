# Ultimate Spec Explorer

![Ultimate Spec Explorer logo](packages/ide-ext/resources/icon.png)

Browse, edit, and review Markdown specifications in VS Code. Ultimate Spec Explorer provides a readable view of your files, structured table editing, and tools for reviewing changes.

See the [extension guide](packages/ide-ext/README.md) for features, requirements, and getting started. See the [changelog](packages/ide-ext/CHANGELOG.md) for release notes.

## Publishing

GitHub Actions publishes the packaged extension to the Visual Studio Marketplace when a GitHub Release is published. Before the first release, configure a Trusted Publishing policy for your Marketplace publisher:

- Repository owner: `khanhchungoc`
- Repository: `ultimate-spec-workspace`
- Workflow: `package-vsix.yml`
- Environment: leave blank

Create the policy in [Marketplace publisher management](https://marketplace.visualstudio.com/manage) under **Trusted Publishing**. For a private repository, run the workflow within 48 hours after creating the policy.

Create the GitHub Release from the latest `main` commit after its packaging workflow has finished updating the version. Each Marketplace release needs a new extension version; a GitHub pre-release is packaged as a Marketplace pre-release. Check the Actions run for publishing errors.

## License

[MIT](LICENSE)
