# Plan: Paste as Markdown (Rich Text, Word, Excel, PowerPoint, Images)

Status: **Implemented** (2026-12-09, branch `feat/copy-paste-as-markdown`, along with Copy/Cut-as-Markdown, URL-over-text auto-linking, and whole-table Copy as Markdown).
Packages: `packages/ui-core`, `packages/ide-ext`, `packages/web`.

## 1. Goal

Make pasting into Markdown specs (`Ctrl+V` / `Cmd+V`) produce clean, self-contained Markdown across every editing surface—whether the user copied from:

1. **Rich text** (browsers, Google Docs, Confluence, Notion, Slack/Teams, email).
2. **Microsoft Word** (headings, bold/italic/underline/strike, links, nested `MsoListParagraph` lists, tables, code snippets).
3. **Microsoft Excel / Google Sheets** (cell ranges with formatting, multi-line cells, merged spans).
4. **Microsoft PowerPoint** (slide text boxes/bullets, slide tables, or copied slides/charts/shapes as images).
5. **Images** (screenshots/Snipping Tool, browser "Copy image", copied image files, SVG/PNG/JPEG/WebP/GIF).

Keep `Ctrl+Shift+V` / `Cmd+Shift+V` (Paste as Plain Text) available to bypass rich conversion and paste `text/plain` verbatim.

## 2. Current State & Gaps (Verified)

| Surface | File | Current behaviour | Gap |
|---|---|---|---|
| Visual block editor | `packages/ui-core/src/ui/blockEditor.ts` (`mountVisualBlockEditor`) | No `paste` listener on `targetEl` (`contentEditable`). | Browser inserts raw styled HTML (`mso-*`, `<font>`, `<span>`) or drops unsaveable `data:`/`file://` images; multi-block pastes trap blocks inside a single `<p>`/`<h1>`. |
| Document-level paste | `packages/ui-core/src/ui/app.ts` (`document.addEventListener('paste', ...)`, L8219–8229) | Only handles `text/plain` when `getActiveDocSelection()` is active on rich-text blocks. | Ignores `text/html` and `image/*` / `Files`; does nothing when no selection range is active (e.g. empty doc or selected block). |
| Insert draft (`+` / slash) | `packages/ui-core/src/ui/app.ts` (`openInsertDraft`, L4302–4369) | Reads `input.textContent` on `input`. | Strips all rich formatting, tables, lists, and ignores images. |
| Table editor | `packages/ui-core/src/ui/tableEditor.ts` (`gridWrap` paste, L1143–1163) | Reads `text/plain` via `parseTsvClipboard` + `applyTsvMatrix`. | `parseTsvClipboard` splits blindly on `\t`/`\n` (breaks quoted multi-line Excel cells); ignores `text/html` `<table>` formatting (`**bold**`, links, `<br>`). |
| Serializer | `packages/ui-core/src/markdown/richSerializer.ts` | `htmlToMarkdown` handles basic rendered block DOM; `parseTsvClipboard` splits raw `\t`. | No general clipboard HTML sanitizer/converter (no Word `MsoListParagraph`, Google Docs bold wrapper, `<pre><code>`, `<table>` -> GFM, or quoted TSV). |
| Asset persistence | `packages/ui-core/src/adapter.ts`, `packages/ide-ext/src/extension.ts`, `packages/web/src/webAdapter.ts` | `saveReviewSnip` writes `.spec-review/snips/`; `fileOp.import` exists only in `ide-ext` (absent in `webAdapter`). | No shared `StorageAdapter` method to save pasted image assets relative to the active Markdown file in both VS Code and Web. |

## 3. Core Architecture & Clipboard Disambiguation

### 3.1 Clipboard MIME Priority (Critical for Office Apps)

Windows/macOS Office apps place **multiple competing formats** on the clipboard at once. In particular, copying cells in Excel (or a table in Word/PowerPoint) emits `text/html`, `text/plain`, **and** an `image/png` bitmap snapshot of the cells. Choosing `image/*` first would paste a screenshot instead of a Markdown table.

Introduce a pure classifier + converter module `packages/ui-core/src/markdown/clipboardToMarkdown.ts`:

```ts
export interface ClipboardImagePayload {
  mime: string;
  bytes: Uint8Array;
  suggestedName?: string;
}

export interface ClipboardConvertInput {
  html?: string;
  text?: string;
  images?: ClipboardImagePayload[];
  plainTextOnly?: boolean; // Ctrl+Shift+V
}

export type ClipboardConvertResult =
  | { kind: 'empty' }
  | { kind: 'plain'; markdown: string; inlineOnly: boolean }
  | { kind: 'markdown'; markdown: string; inlineOnly: boolean }
  | { kind: 'table'; markdown: string; grid: string[][] }
  | { kind: 'image'; alt: string; image: ClipboardImagePayload }
  | { kind: 'markdownWithWarnings'; markdown: string; inlineOnly: boolean; warnings: string[] };
```

**Deterministic resolution order:**

1. **Plain-text mode (`plainTextOnly === true`)**: Return `text` as-is (`kind: 'plain'`).
2. **Unwrap fragment & inspect HTML**: Extract `<!--StartFragment-->...<!--EndFragment-->` if present, strip MSO conditional comments (`<!--[if ...]>...<![endif]-->`), and sanitize in an inert `DOMParser().parseFromString(html, 'text/html')` using `dompurify` (already a dependency of `packages/ui-core`) configured with an allowlist of structural/inline tags (`h1`–`h6`, `p`, `div`, `span`, `br`, `hr`, `strong`, `b`, `em`, `i`, `u`, `del`, `s`, `strike`, `code`, `pre`, `blockquote`, `ul`, `ol`, `li`, `input`, `a`, `img`, `table`, `thead`, `tbody`, `tfoot`, `tr`, `th`, `td`, `colgroup`, `col`) and safe attributes (`href`, `src`, `alt`, `title`, `colspan`, `rowspan`, `class`, `style`, `type`, `checked`, `start`). Never attach clipboard HTML directly to the live DOM.
3. **Image vs Text/Table disambiguation**:
   - Inspect whether the sanitized HTML (and `text`) contains meaningful text or a `<table>`.
   - **Treat as `image`** when:
     - `images.length > 0` AND (`html` is empty / contains only an `<img>` or `<v:imagedata>` with no other text AND `text` is empty or just an image filename/URL), **OR**
     - `images.length > 0` AND `html` has a single `<img src="file:///...">` or `<img src="data:...">` (typical when copying a single picture/shape/chart from Word/PowerPoint/browser).
   - **Treat as `table`** when sanitized HTML contains a `<table>` with `>= 1` row/cell (even if `images` also contains an Excel bitmap snapshot).
   - **Treat as `markdown`** when sanitized HTML contains rich content (`h1`–`h6`, formatting, lists, links, paragraphs, blockquotes, `pre`).
   - **Fallback to `text/plain`**: When HTML is absent, empty after sanitization, or is purely a monospace `<pre>`/`<div>` code-editor wrapper (e.g. VS Code / terminal copy where `text/plain` is already clean text or Markdown).

### 3.2 Handling `file://` Images in Multi-Block Word / PPTX HTML

Browser and VS Code webview sandboxes cannot read local temp paths such as `file:///C:/Users/.../msohtmlclip1/01/clip_image001.png`.

- **Single-image copy**: Pair with the `image/*` item on `clipboardData` and save the binary asset.
- **Multi-block copy containing unreachable `file://` `<img>` tags**: Do **not** emit broken `![](file:///...)` links. Replace unreachable `file://` images with a clean placeholder (`*[Image could not be imported from clipboard]*` or HTML comment + toast warning telling the user to copy/paste that image directly).
- **`data:image/*` URIs inside HTML**: Decode base64 bytes and save as workspace assets (same pipeline as clipboard image items) so Markdown files are never bloated with megabyte-long `data:` strings.
- **Remote `https://` `<img>` tags**: Keep `![alt](https://...)` when no binary `image/*` clipboard item exists (or if it's part of a larger web article); when copying a single image from a browser (where `clipboardData` provides both `<img src="https://...">` and `image/png`), save the local asset by default so specs remain offline-readable.

## 4. Source-Specific Conversion Rules

### 4.1 Rich Text / Web / Google Docs / Confluence / Notion

- **Google Docs bold wrapper**: Google Docs wraps copied fragments in `<b id="docs-internal-guid-..." style="font-weight:normal">`. Detect `font-weight: normal` (or `400`) on `<b>` / `<strong>` and unwrap instead of wrapping the entire paste in `**...**`.
- **Inline CSS styles**: Map `font-weight: bold | 600..900` -> `**...**`, `font-style: italic` -> `*...*`, `text-decoration` containing `line-through` -> `~~...~~`, monospace `font-family` (`Consolas`, `Courier`, `JetBrains Mono`, `Menlo`, `Monaco`, `monospace`) -> `` `...` `` (unless inside `<pre>`).
- **Links**: Sanitize URLs (`http:`, `https:`, `mailto:`, relative paths); reject `javascript:` / `vbscript:`. Format as `[label](href)`. Escape literal `[` / `]` in labels.
- **Code blocks**: `<pre><code>` or `<pre>` -> fenced ```` ```lang ... ``` ```` (extracting `lang` from `class="language-*"` / `class="lang-*"`).
- **Lists**: Support nested `<ul>` / `<ol>` (`start` attribute preserved for first item) and task lists (`<input type="checkbox">` -> `- [ ]` / `- [x]`).
- **Blockquotes & Callouts**: Convert `<blockquote>` to `> ` prefixed lines; recognize GitHub/spec alert markers (`[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) when present.

### 4.2 Microsoft Word

- **Headings**: Map `<h1>`–`<h6>` and `<p class="MsoHeading1">`–`<p class="MsoHeading6">`, `MsoTitle` (`#`), `MsoSubtitle` (`##`).
- **Fake `MsoListParagraph` lists**: Word exports lists as flat `<p class="MsoListParagraph..." style="mso-list:l0 level2 lfo1">` elements rather than `<ul>`/`<ol>`.
  - Parse `mso-list` level (`level(\d+)`, 1-based -> indent `(level - 1) * 2` or `3` spaces).
  - Detect and strip the fake marker `<span style="mso-list:Ignore">...</span>` (or leading glyph `·`, `o`, ``, ``, `–`, `•`, or `1.`, `a)`, `i.`).
  - Classify as ordered (`\d+[.)]` / `[a-zA-Z][.)]`) vs unordered (bullet glyph) and group consecutive list paragraphs into clean nested Markdown lists.
- **Word tables (`MsoTableGrid`)**:
  - Unwrap `<p>` inside `<td>`/`<th>` so multi-paragraph cells join with `<br>` instead of breaking the GFM row.
  - Trim `&nbsp;` / `\u00a0` padding inside empty cells.
  - Pad `colspan` / `rowspan` with empty cells so every row matches header column count (valid GFM).

### 4.3 Microsoft Excel & Google Sheets

- **Quoted-TSV parsing**: Replace naive `line.split('\t')` in `parseTsvClipboard` (`packages/ui-core/src/markdown/richSerializer.ts`) with a proper state-machine TSV parser handling RFC-style quoted cells (`"line 1\nline 2"`, `""` escaped quotes) so multi-line Excel cells stay in one cell (mapped to `<br>` in Markdown).
- **HTML table extraction**: Extract `<table>` rows/cells, preserving inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `[text](url)`), collapsing cell newlines to `<br>`, escaping literal `|` as `\|`, and handling `colspan`/`rowspan` padding.
- **Header row rule**:
  - When pasting into prose/draft: use `<thead>` / `<th>` row if present; otherwise promote the first row as the Markdown table header (GFM requires a header row).
  - When pasting inside `tableEditor.ts`: feed the extracted 2D Markdown cell matrix into `applyTsvMatrix` starting at the active cell (`startRow = -1` for header, `>= 0` for body), auto-appending body rows if needed.

### 4.4 Microsoft PowerPoint (PPTX)

- **Text boxes & bullets**: PowerPoint copies slide text as `<div>`/`<p>`/`<ul>` HTML with font sizing and bullet markers. Convert headings/title-sized lines if semantically tagged (`<h1>`–`<h6>`), preserve bullet/numbered lists and inline formatting (`**bold**`, `*italic*`, links).
- **Slide tables**: Same `<table>` -> GFM / `tableEditor` pipeline as Word/Excel.
- **Copied slides, charts, SmartArt, shapes**: PowerPoint places `image/png` (and sometimes `text/plain` empty or shape fallback) on the clipboard. Classified as `image` -> saved as local asset and inserted as `![slide](assets/...)`.

### 4.5 Images

- **Accepted clipboard sources**: `clipboardData.items` / `clipboardData.files` matching `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/svg+xml`, and `image/bmp` (transcode BMP to PNG via `<canvas>` before saving).
- **Asset folder & naming**:
  - Save into `<activeDocDir>/assets/` relative to the active `.md` file.
  - Default filename: `pasted-YYYYMMDD-HHMMSS.<ext>` (or sanitized original filename when pasting a copied image file), deduplicated (`-2`, `-3`, ...).
  - Emit `![image](assets/pasted-20261206-231500.png)` (or `![<sanitized-name>](assets/<file>)` if file had a meaningful name).
- **Size guard**: Reject files exceeding `MAX_BINARY_PREVIEW_BYTES` (50 MB) and show a warning toast above `REPO_BLOAT_BYTES` (10 MB).

## 5. Host Adapter & Integration Points

### 5.1 `StorageAdapter` (`packages/ui-core/src/adapter.ts`)

Add an optional asset-save method (paralleling `saveReviewSnip` and `saveHtmlDiagram`):

```ts
savePastedAsset?(
  docRelativePath: string,
  fileName: string,
  base64: string
): Promise<string>; // returns path relative to docRelativePath, e.g. "assets/pasted-....png"
```

- **`packages/ide-ext/src/extension.ts`**: Handle `savePastedAsset` webview message:
  - Resolve `docRelativePath` inside workspace (`resolveWorkspacePath`), reject path traversal (`isInsideRoot`).
  - Create `<docDir>/assets/` (`fs.promises.mkdir(..., { recursive: true })`).
  - Pick collision-free filename (reusing `freeName`-style logic from `fileOps.ts`).
  - Call `markRecentlySaved(targetPath)` so external-change watcher ignores our write.
  - Write `Buffer.from(base64, 'base64')` and return `assets/<finalName>`.
- **`packages/web/src/webAdapter.ts`**: Implement `savePastedAsset`:
  - Normalize `docRelativePath` and join `joinPath(parentDir(doc), 'assets', safeName)`.
  - Probe `store.info(...)` for collision-free naming, decode base64, call `store.writeBytes(targetPath, bytes)`, call `remember(targetPath)` and `treeChanged.emit()`.
  - Return `assets/<finalName>`.
- **Fallback when `adapter.savePastedAsset` is unavailable**: Show a clear status/error message ("Image paste is not supported in this host") rather than embedding giant `data:` URLs.

### 5.2 Editor Surface Wiring (`packages/ui-core`)

1. **`blockEditor.ts` (`mountVisualBlockEditor`)**:
   - Skip rich conversion for `block.type === 'code'` and `block.type === 'frontmatter'` (keep plain-text paste in `codeTextarea`) and for `standaloneImageMatch` alt/path inputs.
   - Add `paste` listener on `targetEl` (and track `Shift` state via `keydown` / `beforeinput` for `Ctrl+Shift+V` plain-text paste):
     - If `result.kind === 'plain'` or (`result.kind === 'markdown'` && `result.inlineOnly` && `block.type !== 'list'`): insert sanitized inline nodes / Markdown-rendered inline HTML into the active `Selection` range, normalize DOM, trigger `checkVisualDirty()`, and keep the user seamlessly inside the block editor.
     - If `result.kind === 'markdown'` (`!inlineOnly`), `table`, or `image`: invoke a new `onPasteBlocks?: (markdown: string) => void` callback. `app.ts` splits `targetEl` at the current caret/selection into `[prefixMd, suffixMd]`, inserts the pasted Markdown block(s) cleanly between them via `spliceBlockLines`, calls `applyDocumentMutation` + `renderDocument()`, and restores caret/selection.
2. **`app.ts` (`openInsertDraft`)**:
   - Add `paste` listener on `input`: prevent default, resolve clipboard (including `savePastedAsset` for images), `discardInsertDraft()`, and call `insertMarkdownBelow(afterLine, md)`.
3. **`app.ts` (document-level `paste` at L8219)**:
   - Upgrade from `text/plain`-only to the full `clipboardToMarkdown` + `savePastedAsset` pipeline.
   - When `getActiveDocSelection()` is present on rich-text blocks: pass converted Markdown to `applyCrossBlockReplace(md)`.
   - When no range is selected, if a single block is focused/selected (or document is empty), insert pasted Markdown below that block (or as the first block).
4. **`tableEditor.ts` (`gridWrap` paste at L1143)**:
   - Support `text/html` `<table>` extraction (preserving inline Markdown + `<br>`) and quoted multi-line TSV parsing before falling back to single-cell native paste.
   - If pasting an image while editing inside a single cell (`editingCell`), save asset and insert `![alt](assets/...)` text.
5. **Code view (`codeFileView.ts`)**:
   - Leave plain-text CodeMirror paste untouched (not a Markdown WYSIWYG surface).

### 5.3 Undo / Redo & Dirty State

- All pasted document changes go through `applyDocumentMutation` (`app.ts` L2690), so `Ctrl+Z` / `Ctrl+Y` undoes/redoes the Markdown edit cleanly.
- **Trade-off on pasted image assets**: Writing the image file to `assets/` happens immediately on paste so `enhanceInlineImages()` can display the preview right away via `adapter.getAssetUrl`. Undoing (`Ctrl+Z`) removes the `![](assets/...)` reference from the Markdown buffer without deleting the written file from disk (avoids risky file deletion on undo/redo stacks; document this clearly).

## 6. Confirmed Decisions

1. **Image folder location**: Save pasted images to `<docDir>/assets/` (relative to the current `.md` file, e.g. `assets/pasted-20261206-231500.png`) rather than embedding base64 data URIs inside `.md` files. Keeps specs readable, Git diffs clean, and external viewers/search/reviewed-copy tracking healthy.
2. **Pasting an Excel/HTML table into a single table cell**: Spread copied rows/columns across adjacent cells (auto-appending body rows if needed), matching existing TSV paste behavior (`applyTsvMatrix`).
3. **Browser-copied image with both `https://` HTML and `image/png` binary**: Save the local binary into `<docDir>/assets/` so specs stay self-contained offline.
4. **Drag-and-drop images / files onto the editor**: Defer to Phase 2 (reusing `savePastedAsset` + `insertMarkdownBelow`), keeping v1 focused on clipboard paste.

## 7. Implementation Slices

1. **Slice 1 — Pure clipboard converter (`packages/ui-core`)**:
   - New `src/markdown/clipboardToMarkdown.ts` (HTML sanitizer, Word `MsoListParagraph` / `MsoHeading` / `MsoTableGrid`, Excel/HTML table & quoted-TSV parser, PPTX/web rich text, disambiguation logic).
   - Update `parseTsvClipboard` in `src/markdown/richSerializer.ts` to handle quoted multi-line TSV cells.
   - Unit tests in `test/clipboardToMarkdown.test.ts` covering Word HTML fragments, Excel `html + tsv + png` disambiguation, quoted multi-line TSV, PPTX text/table/image, Google Docs bold wrapper, nested task lists, XSS script stripping, and `file://` image fallback.
2. **Slice 2 — Asset saving in adapters (`ui-core`, `ide-ext`, `web`)**:
   - Add `savePastedAsset` to `StorageAdapter` (`src/adapter.ts`), `packages/ide-ext/src/extension.ts`, and `packages/web/src/webAdapter.ts`.
   - Unit tests in `packages/web/test/webAdapter.test.ts` and `packages/ide-ext/test/`.
3. **Slice 3 — Editor & document paste wiring (`packages/ui-core`)**:
   - Wire `blockEditor.ts` (`targetEl` paste + `onPasteBlocks` split/splice + `Ctrl+Shift+V` plain-text bypass).
   - Wire `app.ts` (`openInsertDraft`, document-level `paste`, image asset saving + toast/error notices).
   - Wire `tableEditor.ts` (HTML `<table>` + quoted TSV paste into grid, image in cell).
   - Unit tests in `test/richEditHelpers.test.ts` / `test/tableFeatures.test.ts`.
4. **Slice 4 — E2E verification & docs**:
   - Playwright tests simulating `ClipboardEvent` / `DataTransfer` payloads (Word HTML, Excel HTML+TSV+PNG, PPTX image, browser rich text, `Ctrl+Shift+V` plain text) in both block edit mode and insert draft.
   - Update `README.md` / `CHANGELOG.md` once implemented.

## 8. Verification Plan

- **During iteration**: Run fast workspace unit tests (`npm test --workspace=packages/ui-core`, `packages/web`, `packages/ide-ext`) covering `clipboardToMarkdown`, `parseTsvClipboard`, `savePastedAsset`, and editor splice logic.
- **Before PR to `main`**: Run full build (`npm run build`) and Playwright E2E checks across Chrome/Web and VS Code webview, plus manual copy-paste smoke test from Microsoft Word, Microsoft Excel, Microsoft PowerPoint, and Windows Snipping Tool.
