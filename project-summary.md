# BA Spec Browser — Brainstorming & MVP Specification

## 1. Problem Statement (BA Pain Points in an AI-Native World)
Business Analysts adopting developer AI tools (VS Code, Cursor, Kiro, Antigravity, Claude Code, Codex CLI) gain AI superpowers with Docs-as-Code, but hit severe daily friction:
* **Source of Truth Drift:** Pushing `.md` to Jira/ADO is mostly one-way; exporting to Word/Excel for stakeholder sign-off breaks styling and makes re-importing feedback painful.
* **Non-Technical Stakeholder Wall:** Business users and compliance teams struggle to review raw Markdown or Git PRs.
* **Markdown's Ceiling:** Complex data-mapping tables, validation matrices, and diagrams are miserable to edit and read in raw Markdown.
* **AI-Specific Friction (Diff Fatigue):** Reviewing 400-line AI refactors in VS Code's raw-text diff is exhausting—easy to miss subtle business-rule mutations (e.g., `MUST` → `SHOULD`).
* **Terminal Blindness:** CLI-first agents (Claude Code, Codex) lack a visual file tree and formatted preview.

---

## 2. Core Architecture: 1 UI Core + 2 Thin Adapters
Build a single HTML/CSS/TypeScript web app (`packages/ui-core`) that never touches the file system directly. Route all I/O and Git operations through a unified `StorageAdapter` interface with capability flags.

| Target Environment | Runtime | File System Adapter | Git & Capabilities |
| :--- | :--- | :--- | :--- |
| **VS Code / Cursor / Kiro / Antigravity** | Single `.vsix` (Standalone Webview Panel + `CustomTextEditorProvider` **Open With...**) | `vscode.workspace` via `postMessage()` | `gitHistory: true`, `gitFetch: true`, `gitPush: true` (`vscode.git`) |
| **Claude Code / Codex CLI** | Web App on GitHub Pages (`packages/web`, Chrome / Edge) — *optional local companion server later if Git/watching needed* | File System Access API (`showDirectoryPicker`, folder handle cached in IndexedDB for 1-click reconnect) + 2s `lastModified` check of the open file and its diagrams; file list re-read when the tab regains focus. No file management (`fileOp`) yet. | `gitHistory: false`, `gitFetch: false`, `gitPush: false` *(no `isomorphic-git` in browser)* |

*(Dropped single-file Claude Artifact target: conflicts with lazy-loading heavy viewers and lacks disk/Git access.)*

### `StorageAdapter` Interface
* `listTree(rootPath)` — Browse folder structure (`.md`, `.mmd`, `.html`, `.bpmn`, `.drawio`, `.json`, `.yaml`/`.yml`, `.xml`, `.sql`, `.csv`/`.tsv`, `.txt`/`.log`/code files, `.pdf`, `.xlsx`, `.docx`, `.pptx`, `.eml`/`.msg`, images).
* `readFile(path)` / `saveFile(path, content)` — Direct UTF-8 read/write to disk.
* `readBinary(path)` / `writeBinary(path, data)` / `getAssetUrl(path)` — Binary `Uint8Array` read/write (for parsers and drag-and-drop import) and zero-copy URLs (`asWebviewUri` / `createObjectURL`) for images.
* `onExternalChange(callback)` — Live file-change notifications from IDE or browser polling.
* `git?` — Optional `{ getLog, getFileAtCommit, getOriginCommit, fetchRemote, commitAndPush }`.
* `getSettings()` / `saveSettings(config)` — Read/write JSON preferences (IDE user settings JSON in `.vsix` mode; `localStorage` JSON in Browser mode so personal preferences don't dirty `git status`).

---

## 3. Feature Specifications (MoSCoW)

### A. Chat-Focused Side-by-Side Workspace

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Completed | **Companion Design** | Sit cleanly side-by-side (60–65% width) with the user's native IDE Chat or CLI terminal (35–40%). |
| **Must** | Completed | **BA Focus Mode (IDE Command & Status Bar)** | 1-click launch (status-bar button or command) that closes the native IDE file explorer, opens **BA Spec Browser** in a single standalone IDE tab showing all workspace folders in its drawer (loading clicked files inside the same tab), and keeps AI Chat open. |
| **Must** | Completed | **Overlay Folder Drawer** | Collapsible left rail (`Ctrl+B`) to preserve 100% width for wide tables and diagrams. |
| **Must** | Completed | **Quote to Chat — Text & Tables (Copy Only)** | `Ctrl+Shift+Q` shortcut or the **Cite to Chat** button in the action bar (also opened by right-click) to **copy to clipboard**: `@relative/path.md:L12-L20` + quoted snippet (`> ...`) for text/headings; `@relative/path.md:L34-L36` + header row & selected row(s) as a Markdown table for column context. Multi-repo rule: prefix `@<folder-name>/relative/path` when 2+ folders are open. |
| **Must** | Completed | **Review Mode (Multi-Note Quote to Chat)** | Toolbar **Review** button (filled call-to-action with a label) or `Ctrl+Shift+Q` with no selection toggles review mode. Selecting text, clicking a table row, a list item, or a block opens a note box (a text selection stays highlighted while the note box is open; hovering tints only the piece a click would quote; block editing controls hide while reviewing; the note box is just the note field, with the file name only for whole-file notes; everything already noted stays marked on the page while reviewing: exact text for selections, else the row, list item, block, or image/diagram outline); the floating tray shows a note count, a one-line hint, a green "Copied" status (click to copy again) and a collapsed **Show copied text** section with the exact text on the clipboard, one block per note, each with its own delete button (deleting renumbers and re-copies the list; review mode stays on). After every change the **whole** list is re-copied to the clipboard as numbered `@path:Lx-Ly` + quoted snippet (table header + row for tables) + `Note:` lines, so one paste carries every note. Notes live in memory only and clear only on **Exit** (single notes can be deleted from the copied-text section) (or the toolbar Review button; `Esc` no longer exits); nothing is written to spec files. Outside review mode, `Ctrl+Shift+Q` with a selection keeps the one-off quote. *Done:* text, table rows, blocks; whole-file notes from the Files drawer (hover note button or `N` on a focused file row) with per-file and per-folder note-count badges, mirrored in the VS Code **Spec Files** sidebar (each spec browser tab can run its own review session; the extension relays the most recently used review tab's state, and sidebar note requests open the note box there). *One tab:* while a session is open, files opened from the sidebar, links, the drawer or VS Code's Explorer load inside that review tab instead of new tabs; files the spec browser cannot show open as usual and the tray shows a dismissable "can't quote inside" notice. *Snips:* in review mode, dragging a box on an inline image, image file preview or diagram (inline SVG or sandboxed diagram frame, captured by the frame itself) crops it to a PNG; a plain click notes the whole image/diagram. The pasted text adds the region (`region x= y= w= h=`, natural image px or on-screen diagram px) and `Snip: @.spec-review/snips/<session>/NN-name.png`. VS Code saves snips in a per-tab folder there (self-ignored in git, hidden from file lists) and clears it when that tab starts review again or closes; in browser mode, where snips are not saved as files, the copied-text section shows clickable snip pictures to copy. File-list note counts use a small accent-tinted pill; hovering the row swaps it for the note button in the same spot. *Limits:* frame capture skips remote images/web fonts inside the frame; browser mode has no snip file (copy image from the tray instead). |
| **Should** | Planned | **Quote to Chat — Diagrams, Images & Binaries** | Toolbar button copying `@relative/path/to/file` (plus active sheet name for `.xlsx`, page number for `.pdf`, or optional PNG snapshot to clipboard for images/diagrams). |
| **Should** | Completed | **File Management (Drawer + VS Code Sidebar)** | One shared component, so both file lists behave the same. The lists show **every file** (except hidden, dependency and build folders such as `node_modules`, `bin`, `obj`). Picking a file the spec browser shows (Markdown, Mermaid, HTML diagrams, images, `.xlsx` / `.csv` / `.tsv`, `.eml` / `.msg`) opens it there; Word / PowerPoint / PDF / old Excel open in their own app, unless an installed VS Code extension (or the user's "Open With" choice) gives VS Code a viewer for that type, which is then used; everything else (JSON, code, logs...) opens in VS Code's own editor. Links and embeds inside a spec keep working as before. Right-click menu, keyboard and drag and drop: **New File / New Folder** (typed in place; `.md` added when no extension), **Add Files…** (file picker), **Cut / Copy / Paste / Duplicate** (`Ctrl/⌘+X/C/V/D`; the clipboard is shared by every file list), **Copy Path** (full path on disk), **Copy Relative Path** (a Markdown link from the open spec's folder; images as `![]()`), **Reveal in Finder / File Explorer**, **Rename** (`F2`, in place), **Delete** (`Delete` / `⌘⌫`; asks, then moves to the Recycle Bin / Trash). **Look:** VS Code Explorer-style rows (exactly 22px, 16px icons tinted by file type from theme colours, folder arrows, faint always-on indent guides with the open file's folder guide highlighted, accent-tinted open file, hover = soft background only); the open spec's headings line up under its file name; filter box with search icon, clear button (`Esc` also clears) and a "No files match" message; quiet header with a ghost collapse/expand-all button (the VS Code sidebar hides the redundant title); changed files show an A / M / D letter, parent folders a faint dot. Long names scroll sideways; file icons stay pinned on the left and change / note badges on the right. The right-click menu opens above the cursor near the bottom of the list. Shift- and Ctrl/⌘-click select several items. Drag items onto a folder to move them (hold `Alt` to copy; hovering a closed folder opens it); drop files from the computer to add them. Name clashes on copy / add keep both (`name copy.md`, `name 2.md`); moves into a folder that already has that name are refused. **Link updates:** before a move or rename (same dialog for both), every text file in the workspace is searched with path/token boundaries for the moved item's name (requiring path separators for folders so common words like `"references"` in prose or code are ignored; binary and >2 MB files skipped), and only matching files are checked further. In the Spec Browser drawer, an in-panel dialog lists affected files and offers **Update links** / **Move without updating** / Cancel; in the VS Code **Spec Files** sidebar, both the right-click menu (via VS Code `webview/context`) and move/delete confirmations (via VS Code native modal dialog) open natively outside the narrow sidebar panel. A thin progress bar shows at the top of the list while the check runs. Updating is a plain text rewrite (inline links, reference links, `src` / `href` attributes; anchors kept). Copies get their own relative links fixed. Tabs showing a moved file follow it. *Limits:* folders dropped from the computer are skipped (use files); VS Code may need `Shift` held while dropping from the computer onto a panel; no Overwrite / Skip choice and no large-file warning on import; links to deleted files are not reported; VS Code sidebar context menu labels are static. |
| **Should** | Completed | **Settings Panel (Core)** | Toolbar gear button opening a compact preferences panel saved as JSON (`getSettings` / `saveSettings`): font size (S / M / L or `px` slider), reading font (bundled **Inter** by default — clear letter shapes, distinct `l` / `I` / `1`; or the **VS Code** UI font; applies to the spec browser and the Spec Files sidebar), and theme auto-following IDE theme. |
| **Could** | Completed | **Settings Panel (Extended)** | Explicit Light / Dark override and view/layout options (content width Centered / Full, table density, default diff mode). |
| **Won't** | Planned | **Built-in AI Chat / Direct Chat Injection** | Do not rebuild AI chat or inject directly into IDE chat boxes (copy-only quote avoids cross-IDE API breakage). |

### B. WYSIWYG Markdown & Frozen-Column Tables

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Completed | **Direct Edit & Save** | Seamless single-click Confluence-style live editing (no visible container box, floating formatting bar above the active line/block, right-aligned top-bar edit cluster with Undo/Redo, quiet **Discard**, and **Save** button with dirty dot / `Ctrl+S` to write to disk, optional Raw MD toggle). |
| **Must** | Completed | **Clean Git Diffs (Phase 0 Locked Decision)** | **Phase 0 Benchmark Result:** TipTap (`+13/-18` no-op, dropped comments/alerts/HTML links) and Milkdown (`+44/-37` no-op, broke alerts/task lists) failed the clean-diff gate. **Locked Architecture:** Read-first rendered view with click-to-edit per section or table, using surgical line-range splice (`+0/-0` no-op, `+1/-1` single edit) so untouched lines stay byte-for-byte identical. |
| **Must** | Completed | **Frozen Columns** | Horizontal scroll wrapper on all tables with Column 1 frozen by default (`position: sticky; left: 0;`). |
| **Should** | Completed | **Resizable Table Columns** | Drag column borders to resize table column widths, optionally persisted in `<!-- table-config: ... -->` so GitHub/Jira rendering stays clean. |
| **Should** | Completed | **Lists in Table Cells** | Allow bulleted (`-`, `*`) and numbered (`1.`) lists inside table cells, rendered as structured lists in the editor and serialized cleanly to GFM-compatible Markdown. |
| **Must** | Completed | **Color-Coded Headings & Collapsible Sections** | Distinct color coding by heading level (`H1`–`H6`) in Markdown preview, plus click-to-collapse/expand chevrons on headings to fold long specs. |
| **Should** | Completed | **Readable Accents & Word-Like Editing** | Headings use one hue in steps from deep (`H1`) to soft (`H6`); list bullets/numbers are tinted; front matter tags get a stable colour per tag and `status` / `priority` values show as a coloured lozenge; callouts are full-colour panels with a type icon (no left border). Editing shows only the caret (no margin bar). Block gutter = **+** and a drag handle (click it for block actions; no separate `•••`); a thin line in the gap under any block adds content there. Action bar: ghost buttons with one set of states (hover, pressed, on, menu open, focus), hover-open dropdowns, icon-only formatting (including **Clear formatting**), comment, cite, and three "turn into" dropdowns — **Text** (icon-only trigger, Paragraph + H1–H3 with **More headings** for H4–H6), **List**, **Block** (Quote, Callout, Code) — plus a callout **type** dropdown on callouts. The insert menu has one **Callout** entry (starts as Note). Right-click opens the same action bar; with nothing highlighted the line under the pointer is selected first. Task checkboxes toggle on click in reading and editing (only that `[ ]`/`[x]` changes). |
| **Must** | Completed | **Excel-Like Table Manipulation** | Move/reorder table rows and columns, and copy/paste rows, columns, and cell ranges (Excel/TSV clipboard compatible). |
| **Must** | Completed | **Insert / Drag-and-Drop New Tables** | Insert a new table via toolbar/block action or drag-and-drop between sections. |
| **Must** | Completed | **Quick Formatting & Hyperlink Toolbar** | Inline editor toolbar buttons for **Bold**, *Italic*, Underline (`<u>...</u>`), line break (`<br>` in tables / line break in prose), and add/edit hyperlinks (`[text](url)`). |
| **Should** | Completed | **Find & Replace in File** | Toolbar search button, `Ctrl/⌘+F` (find) or `Ctrl+H` / `⌘+⌥+F` (replace) opens a small find bar under the toolbar: match count (`3 of 12`), previous / next (`Shift+Enter` / `Enter`), **Match case** and **Whole word** toggles, `Esc` closes. Matches are found in the text as shown and highlighted without changing the page. **Replace** / **All** rewrite only the Markdown lines of the block holding the match (one undo step; Save writes to disk as usual). A match is replaced only when that block's source holds exactly the matches shown; text split by formatting (`foo **bar**`), words also inside a link address, and diagram labels are skipped and reported ("Replaced 4. Skipped 1 ..."). In the raw view every match can be replaced. Works on any file shown in the spec browser; replace only on Markdown. *Limits:* plain text only (no regex); content inside collapsed headings and diagram frames is not searched; a match never joins two table cells, list items or blocks. |
| **Should** | Planned | **Image Drop / Paste to `./assets/`** | Dropping or pasting an image onto the editor copies it into `./assets/` (auto-suffixing on collision so existing images are never silently overwritten) and inserts `![alt](./assets/...)`. |
| **Should** | Completed | **Invisible Table Config** | Support optional HTML comments above tables (e.g., `<!-- table-config: freeze=2 -->`) so GitHub/Jira rendering stays clean. |

### C. Live Auto-Reload & Visual Diffs

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Completed | **Zero Scroll Jump Auto-Reload** | Hot-reload `.md` files immediately on any external write (AI agent, `git pull`, or another editor) while preserving scroll position. |
| **Must** | Completed | **Google Docs-Style Inline Diffs** | Diff new content against an in-memory `lastReviewed` snapshot: **Prose** (green additions, red strikethroughs); **Tables** (match rows by Column 1 key and highlight changed cells `old` → **new**, falling back to old row removed + new row added on blank/duplicate/renamed keys); **Diagrams** (amber border + `"Updated externally"` badge). |
| **Must** | Completed | **Accept / Reject Diffs & Jump Pill** | Inline **Accept** (updates `lastReviewed`, clears highlight) and **Reject** (reverts block/row and saves to disk) per change, plus floating Jump-to-Change pill (`4 sections updated [ ↑ ] [ ↓ ] [ Accept All ] [ Reject All ]`). |
| **Must** | Completed | **Safe Editing During Active Diffs** | Keep diff review and typing separate so you never type inside red/green markup. Clicking to edit a changed block auto-accepts that block into normal edit mode while untouched blocks keep Accept/Reject controls. Warn before rejecting if a block has unsaved local edits. |
| **Should** | Completed | **Diff Display Mode Toggle** | Toggle between **Sticky Diff** and **5-second Flash**. |

### D. Diagrams & Embedded Visuals
**UX Pattern:** *Preview Inline (read-only pan/zoom to prevent accidental drags); delegate heavy editing to the file itself or existing libraries/extensions.*

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Completed | **Unified Diagram Embed Router** | Intercepts fenced blocks and standard Markdown syntax `![Title](./path/to/file)`. |
| **Must** | Planned | **Native Mermaid (Read-Only Preview)** | Fenced ```` ```mermaid ```` blocks & `.mmd`/`.mermaid` files via lazy-loaded `mermaid.js` (`securityLevel: 'strict'`, synced to IDE light/dark theme) with pan/zoom and Export SVG/PNG. |
| **Must** | Completed | **Standalone HTML Diagrams (`.html`)** | Self-editable files from `ultimate-diagraming-skill` / `ultimate-wireframing-skill` rendered inline via `<iframe srcdoc={html} sandbox="allow-scripts" />` (omit `allow-same-origin`), with **Fullscreen**, **Open Source**, **Export PNG**, targeted hot-reload, and a save bridge (`postMessage` to disk or `allow-downloads`). |
| **Should** | Planned | **BPMN 2.0 (`.bpmn`) & DMN (`.dmn`) Viewer** | Lazy-loaded `bpmn-js` (`NavigatedViewer`) for offline inline pan/zoom preview. |
| **Should** | Planned | **Draw.io Offline Preview & Edit Handoff** | Vendored `viewer-static.min.js` in a sandboxed iframe (`mxStencilRegistry.allowEval = false`) for `.drawio`/`.dio`/`.drawio.svg`. Hand off editing to the installed Draw.io IDE extension (`vscode.open`). |
| **Could** | Planned | **BPMN / DMN Offline Modal Editor** | Lazy-loaded `bpmn-js` `Modeler` in a modal for 100% offline drag-and-drop editing + direct XML save. |
| **Won't** | Planned | **Live Mermaid Editor / Online Draw.io Embed** | No in-browser Mermaid code editor (edit source in IDE tab); no online `embed.diagrams.net` dependency. |

### E. Git Integration & Tamper-Resistant Comments

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Completed | **Merge Conflict Guard (Phase 1)** | Intercept `<<<<<<<` markers before WYSIWYG parsing so tables never corrupt; show a banner to open in the VS Code Merge Editor. |
| **Should** | Planned | **Version History Drawer** | Auto-detected on Git folders. Lists commits for the active file; clicking any commit loads it into the **visual diff engine** against the current working file. |
| **Should** | Planned | **Fetch from Remote (IDE Only)** | Calls `repo.fetch()` via `vscode.git` using existing SSH/GitHub/ADO credentials; shows status pill (`↓ 2 updates`) with 1-click Pull. |
| **Should** | Planned | **Commit & Push / Pull Modal (IDE Only)** | Toolbar button opening a confirmation modal with a **changed-files checklist** and pre-filled **commit message** (`"docs: update specs"`), staging/committing/pushing via `vscode.git`; prompts **Pull & Push** if remote is ahead and hands conflicts to the IDE Merge Conflict Editor. |
| **Could** | Planned | **Tamper-Resistant Comments (Zero Author in File)** | Single MVP format (`<!-- @comment[open]: ... -->` or `spec.comments.yaml`) with no `author` field; async origin-commit lookup (`git log -S "<comment_id>" --reverse --format="%an\|%ae\|%aI\|%G?" -- <file>`) cached per `comment_id`; **Verified** badge for GPG/SSH-signed commits; local `git config user.name` + `"Draft"` fallback; AI agents can read and resolve open comments. |
| **Could** | Planned | **Visual Merge Conflict Cards** | Visual Conflict Cards for prose/tables and side-by-side visual pickers for diagrams (Phase 3+). |
| **Won't** | Planned | **Browser-Side Git (`isomorphic-git`)** | Skipped in the browser adapter; CLI users needing Git can use a future local companion server. |

### F. Binary & Reference File Previews (Read-Only + Escape Hatch)
*All parsers lazy-loaded on demand; every viewer includes an **"Open in Native App"** toolbar button (`vscode.env.openExternal`).*

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Planned | **Images** | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`, `.bmp`, `.ico` via native `<img>` + click-to-lightbox with pan/zoom (render `.svg` via `<img>` to block embedded scripts). |
| **Must** | Completed | **PDF (`.pdf`)** | Lazy-loaded `pdfjs-dist` multi-page canvas viewer with page labels, page citation buttons (`@path.pdf#page=N`), and **"Open in Native App"**. |
| **Must** | Planned | **Excel & Delimited Data (`.xlsx`, `.csv`, `.tsv`)** | `xlsx` (SheetJS) rendered with sheet tabs directly inside the **frozen-column table component**. |
| **Must** | Planned | **Word (`.docx`)** | `mammoth` clean semantic scrollable preview (headings, tables, images—avoiding brittle pixel-perfect layout cloning) + **"Open in Word"**. |
| **Must** | Planned | **PowerPoint (`.pptx`)** | Lightweight offline slide-outline preview (`jszip` / `pptxtojson`) rendering each slide's title, bullets, tables, embedded images, and speaker notes as searchable, quotable cards + **"Open in PowerPoint"**. |
| **Must** | Planned | **Repo Bloat Guardrail** | Gentle warning for binary files >10 MB suggesting Git LFS or `.gitignore`d reference folders. |
| **Should** | Planned | **Structured Data, Code & Text** | `.json`, `.yaml`/`.yml`, `.xml`, `.sql`, `.cs`, `.ts`, `.py`, `.proto`, `.graphql`, `.http`, `.txt`, `.log`, etc.: read-only syntax-highlighted viewer with folding, search, Copy, and **Edit in IDE**; `.json` adds **Pretty-Print** and **"View as Table"** for flat record arrays. |
| **Should** | Planned | **Email Metadata Card (`.eml`, `.msg`)** | Simple metadata card (filename, size, modified date) + **"Open in Native App"**. |
| **Could** | Planned | **Inline Email Parsing & `.xlsx` Editing** | Sanitized inline `.eml`/`.msg` viewer and optional `.xlsx` inline cell editing (Backlog). |

### G. Local Linked Files & Heading-Sliced Previews
*Applies to all local hyperlinks inside Markdown (`[Title](./other.md)` or `[Rules](./other.md#validation-rules)`).*

| Priority | Status | Feature | Specification |
| :--- | :--- | :--- | :--- |
| **Must** | Completed | **Open in Tab** | Opens the target file in a Spec Browser tab with full editing, `Ctrl+S`, and AI diffs (auto-scrolls to `#heading` if present). |
| **Should** | Completed | **Quick Popup Modal** | Fast preview modal without leaving the current file, with 1-click **Edit in Modal** or **Open in Tab**. |
| **Should** | Completed | **Expand Below (Inline Accordion)** | Renders the referenced file **read-only** directly below the link (max depth 1 to prevent cycles) so `Ctrl+S` always applies unambiguously to the main file; includes **Edit in Modal** / **Open in Tab**. |
| **Should** | Completed | **Heading-Sliced Preview (`#heading`)** | Inline accordion and quick preview slice and render only the target section (from matched heading down to next same/higher heading). Editing loads the full file at that heading so whole-file saves stay safe. |
| **Could** | Planned | **Side-by-Side Split** | Optional split pane when AI Chat is collapsed (Backlog). |

---

## 4. Phased Delivery Roadmap

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 0: Risk Spikes** *(Done)* | Validate make-or-break risks | Benchmarked TipTap & Milkdown on a 132-line spec (both failed; locked **read-first + click-to-edit surgical splice**); verified `.vsix` webview + sandboxed `.html` diagram `postMessage` save bridge + `Ctrl+Shift+Q`/right-click Quote-to-Chat in VS Code |
| **Phase 1: Core & IDE MVP** *(Completed)* | Universal `.vsix` (VS Code, Cursor, Kiro, Antigravity) | Monorepo (`ui-core`, `ide-ext`), `StorageAdapter`, collapsible folder drawer (`Ctrl+B`), `.md` editor (surgical click-to-edit), frozen Column 1 & resizable/list-cell tables, `Ctrl+S` direct save, BA Focus Mode, conflict-detection banner |
| **Phase 2: AI-Native UX & Diagrams** *(In Progress)* | Live visual diffs & embedded visuals | External file watcher, block & row-keyed table diff engine (with remove+add fallback and edit-auto-accepts-block behavior), Jump-to-Change pill, Quote-to-Chat (copy only), unified Diagram Embed Router (`.html` diagrams with save bridge + Mermaid/Draw.io/BPMN routing awaiting offline parser bundles), local linked-file previews (Tab / Modal / read-only Accordion + `#heading` slicing) |
| **Phase 3: Git, Comments, Browser & Binaries** | Full ecosystem & Claude Code support | `vscode.git` history, fetch & Commit/Push/Pull modal (with IDE conflict-resolver handoff), async tamper-resistant Git comments, Chrome File System Access API adapter (no `isomorphic-git`), drag-and-drop file import from OS Explorer (+ image drop to `./assets/`), lazy-loaded PDF/XLSX/DOCX/PPTX/Image previews + "Open in Native App" (metadata card for `.eml`/`.msg`) |
| **Backlog (Low Priority)** | Advanced collaboration & exports | Visual Merge Conflict Cards (prose/tables/diagrams), side-by-side linked-file split view, optional local companion server for CLI Git/watching, inline `.eml`/`.msg` email parser, Word/Excel export, optional `.xlsx` inline cell editing |

---

## 5. Critical Technical Guardrails
- **Cursor Compatibility:** Explicitly set `webview.options = { enableScripts: true }` on the `WebviewPanel` (required by Cursor).
- **Offline-First & Lazy Loading:** Bundle all JS/CSS/fonts locally (`webview.asWebviewUri()`) and dynamically import heavy parsers (`mermaid`, `bpmn-js`, `pdfjs-dist`, `xlsx`, `mammoth`) only when needed.
- **Serializer Benchmark (Go/No-Go):** Test the Markdown AST serializer on a real 200-line spec with complex tables and HTML comments in Phase 0; if diffs are noisy, switch to read-first view with section/table click-to-edit.
- **Webview & Iframe Security:** Initialize Mermaid with `securityLevel: 'strict'`, sandbox `.html` iframes with `sandbox="allow-scripts"` (omit `allow-same-origin`; wire `postMessage` for self-saving HTML diagrams). **Phase 0 VS Code CSP Finding:** Parent webview CSP must allow `script-src 'unsafe-inline'` (or avoid nonce-only `script-src`) so inline scripts inside `srcdoc` iframes can execute while remaining isolated without `allow-same-origin`. Sandbox `.drawio` iframes and disable `mxStencilRegistry.allowEval` for Draw.io.
