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
| **VS Code / Cursor / Kiro / Antigravity** | Single `.vsix` Webview (`CustomTextEditorProvider`) | `vscode.workspace` via `postMessage()` | `gitHistory: true`, `gitFetch: true`, `gitPush: true` (`vscode.git`) |
| **Claude Code / Codex CLI** | Local/hosted Web App (Chrome / Edge) — *optional local companion server later if Git/watching needed* | File System Access API (`showDirectoryPicker`, folder handle cached in IndexedDB for 1-click reconnect) + 1s `lastModified` polling | `gitHistory: false`, `gitFetch: false`, `gitPush: false` *(no `isomorphic-git` in browser)* |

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

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Companion Design** | Sit cleanly side-by-side (60–65% width) with the user's native IDE Chat or CLI terminal (35–40%). |
| **Must** | **BA Focus Mode (IDE Command)** | 1-click command that closes the native IDE file explorer, opens the Spec Browser in the main pane, and keeps AI Chat open. |
| **Must** | **Overlay Folder Drawer** | Collapsible left rail (`Ctrl+B`) to preserve 100% width for wide tables and diagrams. |
| **Must** | **Quote to Chat — Text & Tables (Copy Only)** | Floating action on selection to **copy to clipboard**: `@relative/path.md:L12-L20` + quoted snippet (`> ...`) for text/headings; `@relative/path.md:L34-L36` + header row & selected row(s) as a Markdown table for column context. Multi-repo rule: prefix `@<folder-name>/relative/path` when 2+ folders are open. |
| **Should** | **Quote to Chat — Diagrams, Images & Binaries** | Toolbar button copying `@relative/path/to/file` (plus active sheet name for `.xlsx`, page number for `.pdf`, or optional PNG snapshot to clipboard for images/diagrams). |
| **Should** | **Drag-and-Drop File Import** | Drag files from OS File Explorer into any folder in the drawer, checking name collisions (**Overwrite / Keep Both / Skip**) and triggering the >10 MB repo-bloat warning if oversized. |
| **Should** | **Settings Panel (Core)** | Toolbar gear button opening a compact preferences panel saved as JSON (`getSettings` / `saveSettings`): font size (S / M / L or `px` slider) and theme auto-following IDE theme. |
| **Could** | **Settings Panel (Extended)** | Explicit Light / Dark override and view/layout options (e.g., table density, default diff mode). |
| **Won't** | **Built-in AI Chat / Direct Chat Injection** | Do not rebuild AI chat or inject directly into IDE chat boxes (copy-only quote avoids cross-IDE API breakage). |

### B. WYSIWYG Markdown & Frozen-Column Tables

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Direct Edit & Save** | Full inline editing with `Ctrl+S` direct save to disk. |
| **Must** | **Clean Git Diffs (Critical Risk & Fallback)** | Use an AST-based Markdown serializer (e.g., TipTap / Milkdown) so untouched sections stay byte-for-byte identical. **Fallback:** Benchmark on a real 200-line spec in Week 1—if diffs are noisy on tables/bullets/comments, pivot to a **read-first rendered view with per-section / per-table click-to-edit**. |
| **Must** | **Frozen Columns** | Horizontal scroll wrapper on all tables with Column 1 frozen by default (`position: sticky; left: 0;`). |
| **Should** | **Image Drop / Paste to `./assets/`** | Dropping or pasting an image onto the editor copies it into `./assets/` (auto-suffixing on collision so existing images are never silently overwritten) and inserts `![alt](./assets/...)`. |
| **Should** | **Invisible Table Config** | Support optional HTML comments above tables (e.g., `<!-- table-config: freeze=2 -->`) so GitHub/Jira rendering stays clean. |

### C. Live Auto-Reload & Visual Diffs

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Zero Scroll Jump Auto-Reload** | Hot-reload `.md` files immediately on any external write (AI agent, `git pull`, or another editor) while preserving scroll position. |
| **Must** | **Google Docs-Style Inline Diffs** | Diff new content against an in-memory `lastReviewed` snapshot: **Prose** (green additions, red strikethroughs); **Tables** (match rows by Column 1 key and highlight changed cells `old` → **new**, falling back to old row removed + new row added on blank/duplicate/renamed keys); **Diagrams** (amber border + `"Updated externally"` badge). |
| **Must** | **Accept / Reject Diffs & Jump Pill** | Inline **Accept** (updates `lastReviewed`, clears highlight) and **Reject** (reverts block/row and saves to disk) per change, plus floating Jump-to-Change pill (`4 sections updated [ ↑ ] [ ↓ ] [ Accept All ] [ Reject All ]`). |
| **Must** | **Safe Editing During Active Diffs** | Keep diff review and typing separate so you never type inside red/green markup. Clicking to edit a changed block auto-accepts that block into normal edit mode while untouched blocks keep Accept/Reject controls. Warn before rejecting if a block has unsaved local edits. |
| **Should** | **Diff Display Mode Toggle** | Toggle between **Sticky Diff** and **5-second Flash**. |

### D. Diagrams & Embedded Visuals
**UX Pattern:** *Preview Inline (read-only pan/zoom to prevent accidental drags); delegate heavy editing to the file itself or existing libraries/extensions.*

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Unified Diagram Embed Router** | Intercepts fenced blocks and standard Markdown syntax `![Title](./path/to/file)`. |
| **Must** | **Native Mermaid (Read-Only Preview)** | Fenced ```` ```mermaid ```` blocks & `.mmd`/`.mermaid` files via lazy-loaded `mermaid.js` (`securityLevel: 'strict'`, synced to IDE light/dark theme) with pan/zoom and Export SVG/PNG. |
| **Must** | **Standalone HTML Diagrams (`.html`)** | Self-editable files from `ultimate-diagraming-skill` / `ultimate-wireframing-skill` rendered inline via `<iframe srcdoc={html} sandbox="allow-scripts" />` (omit `allow-same-origin`), with **Fullscreen**, **Open Source**, **Export PNG**, targeted hot-reload, and a save bridge (`postMessage` to disk or `allow-downloads`). |
| **Should** | **BPMN 2.0 (`.bpmn`) & DMN (`.dmn`) Viewer** | Lazy-loaded `bpmn-js` (`NavigatedViewer`) for offline inline pan/zoom preview. |
| **Should** | **Draw.io Offline Preview & Edit Handoff** | Vendored `viewer-static.min.js` in a sandboxed iframe (`mxStencilRegistry.allowEval = false`) for `.drawio`/`.dio`/`.drawio.svg`. Hand off editing to the installed Draw.io IDE extension (`vscode.open`). |
| **Could** | **BPMN / DMN Offline Modal Editor** | Lazy-loaded `bpmn-js` `Modeler` in a modal for 100% offline drag-and-drop editing + direct XML save. |
| **Won't** | **Live Mermaid Editor / Online Draw.io Embed** | No in-browser Mermaid code editor (edit source in IDE tab); no online `embed.diagrams.net` dependency. |

### E. Git Integration & Tamper-Resistant Comments

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Merge Conflict Guard (Phase 1)** | Intercept `<<<<<<<` markers before WYSIWYG parsing so tables never corrupt; show a banner to open in the VS Code Merge Editor. |
| **Should** | **Version History Drawer** | Auto-detected on Git folders. Lists commits for the active file; clicking any commit loads it into the **visual diff engine** against the current working file. |
| **Should** | **Fetch from Remote (IDE Only)** | Calls `repo.fetch()` via `vscode.git` using existing SSH/GitHub/ADO credentials; shows status pill (`↓ 2 updates`) with 1-click Pull. |
| **Should** | **Commit & Push / Pull Modal (IDE Only)** | Toolbar button opening a confirmation modal with a **changed-files checklist** and pre-filled **commit message** (`"docs: update specs"`), staging/committing/pushing via `vscode.git`; prompts **Pull & Push** if remote is ahead and hands conflicts to the IDE Merge Conflict Editor. |
| **Could** | **Tamper-Resistant Comments (Zero Author in File)** | Single MVP format (`<!-- @comment[open]: ... -->` or `spec.comments.yaml`) with no `author` field; async origin-commit lookup (`git log -S "<comment_id>" --reverse --format="%an\|%ae\|%aI\|%G?" -- <file>`) cached per `comment_id`; **Verified** badge for GPG/SSH-signed commits; local `git config user.name` + `"Draft"` fallback; AI agents can read and resolve open comments. |
| **Could** | **Visual Merge Conflict Cards** | Visual Conflict Cards for prose/tables and side-by-side visual pickers for diagrams (Phase 3+). |
| **Won't** | **Browser-Side Git (`isomorphic-git`)** | Skipped in the browser adapter; CLI users needing Git can use a future local companion server. |

### F. Binary & Reference File Previews (Read-Only + Escape Hatch)
*All parsers lazy-loaded on demand; every viewer includes an **"Open in Native App"** toolbar button (`vscode.env.openExternal`).*

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Images** | `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`, `.avif`, `.bmp`, `.ico` via native `<img>` + click-to-lightbox with pan/zoom (render `.svg` via `<img>` to block embedded scripts). |
| **Must** | **PDF (`.pdf`)** | `pdfjs-dist` multi-page canvas viewer with search & zoom. |
| **Must** | **Excel & Delimited Data (`.xlsx`, `.csv`, `.tsv`)** | `xlsx` (SheetJS) rendered with sheet tabs directly inside the **frozen-column table component**. |
| **Must** | **Word (`.docx`)** | `mammoth` clean semantic scrollable preview (headings, tables, images—avoiding brittle pixel-perfect layout cloning) + **"Open in Word"**. |
| **Must** | **PowerPoint (`.pptx`)** | Lightweight offline slide-outline preview (`jszip` / `pptxtojson`) rendering each slide's title, bullets, tables, embedded images, and speaker notes as searchable, quotable cards + **"Open in PowerPoint"**. |
| **Must** | **Repo Bloat Guardrail** | Gentle warning for binary files >10 MB suggesting Git LFS or `.gitignore`d reference folders. |
| **Should** | **Structured Data, Code & Text** | `.json`, `.yaml`/`.yml`, `.xml`, `.sql`, `.cs`, `.ts`, `.py`, `.proto`, `.graphql`, `.http`, `.txt`, `.log`, etc.: read-only syntax-highlighted viewer with folding, search, Copy, and **Edit in IDE**; `.json` adds **Pretty-Print** and **"View as Table"** for flat record arrays. |
| **Should** | **Email Metadata Card (`.eml`, `.msg`)** | Simple metadata card (filename, size, modified date) + **"Open in Native App"**. |
| **Could** | **Inline Email Parsing & `.xlsx` Editing** | Sanitized inline `.eml`/`.msg` viewer and optional `.xlsx` inline cell editing (Backlog). |

### G. Local Linked Files & Heading-Sliced Previews
*Applies to all local hyperlinks inside Markdown (`[Title](./other.md)` or `[Rules](./other.md#validation-rules)`).*

| Priority | Feature | Specification |
| :--- | :--- | :--- |
| **Must** | **Open in Tab** | Opens the target file in a Spec Browser tab with full editing, `Ctrl+S`, and AI diffs (auto-scrolls to `#heading` if present). |
| **Should** | **Quick Popup Modal** | Fast preview modal without leaving the current file, with 1-click **Edit in Modal** or **Open in Tab**. |
| **Should** | **Expand Below (Inline Accordion)** | Renders the referenced file **read-only** directly below the link (max depth 1 to prevent cycles) so `Ctrl+S` always applies unambiguously to the main file; includes **Edit in Modal** / **Open in Tab**. |
| **Should** | **Heading-Sliced Preview (`#heading`)** | Inline accordion and quick preview slice and render only the target section (from matched heading down to next same/higher heading). Editing loads the full file at that heading so whole-file saves stay safe. |
| **Could** | **Side-by-Side Split** | Optional split pane when AI Chat is collapsed (Backlog). |

---

## 4. Phased Delivery Roadmap

| Phase | Scope | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 0: Risk Spikes** *(Week 1)* | Validate make-or-break risks | Benchmark Markdown AST serializer on a real 200-line spec (confirm clean Git diffs or trigger read-first + section-edit fallback); verify minimal `.vsix` webview + sandboxed `.html` diagram iframe + Quote-to-Chat copy across VS Code / Cursor / Antigravity |
| **Phase 1: Core & IDE MVP** | Universal `.vsix` (VS Code, Cursor, Kiro, Antigravity) | Monorepo (`ui-core`, `ide-ext`, `web-app`), `StorageAdapter`, collapsible folder drawer, `.md` editor (per Phase 0 decision), frozen Column 1 tables, direct save, BA Focus Mode, conflict-detection banner |
| **Phase 2: AI-Native UX & Diagrams** | Live visual diffs & embedded visuals | External file watcher, block & row-keyed table diff engine (with remove+add fallback and edit-auto-accepts-block behavior), Jump-to-Change pill, Quote-to-Chat (copy only), unified Diagram Embed Router (read-only `mermaid.js`, self-editable `.html` diagrams with save bridge, `bpmn-js`, offline `.drawio` viewer + IDE extension edit handoff), local linked-file previews (Tab / Modal / read-only Accordion + `#heading` slicing) |
| **Phase 3: Git, Comments, Browser & Binaries** | Full ecosystem & Claude Code support | `vscode.git` history, fetch & Commit/Push/Pull modal (with IDE conflict-resolver handoff), async tamper-resistant Git comments, Chrome File System Access API adapter (no `isomorphic-git`), drag-and-drop file import from OS Explorer (+ image drop to `./assets/`), lazy-loaded PDF/XLSX/DOCX/PPTX/Image previews + "Open in Native App" (metadata card for `.eml`/`.msg`) |
| **Backlog (Low Priority)** | Advanced collaboration & exports | Visual Merge Conflict Cards (prose/tables/diagrams), side-by-side linked-file split view, optional local companion server for CLI Git/watching, inline `.eml`/`.msg` email parser, Word/Excel export, optional `.xlsx` inline cell editing |

---

## 5. Critical Technical Guardrails
* **Cursor Compatibility:** Explicitly set `webview.options = { enableScripts: true }` in `CustomTextEditorProvider` (required by Cursor).
* **Offline-First & Lazy Loading:** Bundle all JS/CSS/fonts locally (`webview.asWebviewUri()`) and dynamically import heavy parsers (`mermaid`, `bpmn-js`, `pdfjs-dist`, `xlsx`, `mammoth`) only when needed.
* **Serializer Benchmark (Go/No-Go):** Test the Markdown AST serializer on a real 200-line spec with complex tables and HTML comments in Phase 0; if diffs are noisy, switch to read-first view with section/table click-to-edit.
* **Webview & Iframe Security:** Initialize Mermaid with `securityLevel: 'strict'`, sandbox `.html` iframes with `sandbox="allow-scripts"` (omit `allow-same-origin` unless required; wire `postMessage` or `allow-downloads` for self-saving HTML diagrams), sandbox `.drawio` iframes, and disable `mxStencilRegistry.allowEval` for Draw.io.