---
title: "BA Spec Browser — Controlled Test Master Specification"
status: "In Review"
owner: "Business Analysis Guild"
jira_key: "BSB-101"
version: "0.3.0"
last_updated: "2026-12-02"
reviewers:
  - "Lead Business Analyst"
  - "Core UI Architect"
  - "QA Automation Guild"
tags: [spec-browser, controlled-test, markdown-syntax, tables, diagrams, breadcrumbs, usecase, c4, gantt, erd, mermaid-fallback]
---

# 1. Master Specification Overview

> [!IMPORTANT]
> This controlled test file exercises every Markdown construct, frozen table configuration, deep heading hierarchy (`H1`–`H6`), embedded diagram type, cross-file link, and scroll-freeze behavior described in the BA Spec Browser specification.

Use this document to verify:
1. **Heading Breadcrumbs Freeze** when scrolling down through `H1`–`H6` sections across multiple domains.
2. **Table Top Row Freeze** and **Column 1 / Column 2 Freeze** when scrolling vertically and horizontally through tall, wide tables.
3. **Complex Markdown Rendering & Surgical Diffs** across alerts, nested lists, task checklists, blockquotes, fenced code blocks, inline formatting, and horizontal rules.
4. **Large Interactive Mermaid Diagrams** including **Use Case**, **C4 Container**, **Gantt Chart**, **Entity-Relationship Diagram (ERD)**, **Sequence Diagram**, and **Flowchart**.
5. **Linked File Previews & Heading Slices** via [Validation Rules](./domains/payments/checkout/rules/validation-rules.md#validation-rules), [Settlement Reconciliation](./domains/payments/checkout/v2/edge-cases/settlement-reconciliation.md), and [PKCE OAuth2 Flow](./domains/identity/auth/oauth2/pkce-flow.md).

> [!TIP]
> Press `Ctrl+B` (`Cmd+B` on macOS) to toggle the overlay file drawer, or use `Ctrl+Shift+Q` after selecting any paragraph, table row, or diagram card to quote `@path:Lstart-Lend` directly into IDE Chat.

---

## 2. Core Architecture & Runtime Matrix

### 2.1 Environment Capabilities

> [!NOTE]
> The UI core (`packages/ui-core`) routes all file system, binary asset, and Git operations through a single `StorageAdapter` interface so both IDE extensions and the standalone browser web app share identical rendering and editing logic.

<!-- table-config: freeze=1 widths=130,130,200,100,110,230,280 -->
| Environment | Runtime | File System Adapter | Git History | Git Fetch/Push | Hot Reload | Notes & Constraints |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **VS Code** | `.vsix` Webview | `vscode.workspace` | **Yes** | **Yes** | `vscode.workspace.onDidChangeTextDocument` | Full `CustomTextEditorProvider` + BA Focus Mode + Merge Editor handoff |
| **Cursor** | `.vsix` Webview | `vscode.workspace` | **Yes** | **Yes** | `vscode.workspace.onDidChangeTextDocument` | Requires `enableScripts: true` and strict CSP nonce on webview panel |
| **Kiro** | `.vsix` Webview | `vscode.workspace` | **Yes** | **Yes** | `vscode.workspace.onDidChangeTextDocument` | Compatible with VS Code extension API `^1.85.0` |
| **Antigravity** | `.vsix` Webview | `vscode.workspace` | **Yes** | **Yes** | `vscode.workspace.onDidChangeTextDocument` | Companion side-by-side (`60–65%` width) next to AI Chat |
| **Chrome / Edge** | Standalone Web App | File System Access API | ~~No~~ | ~~No~~ | `1000ms` `lastModified` polling | Directory handle persisted in IndexedDB; read/write prompt per session |
| **Firefox / Safari** | Fallback Mode | Read-only ZIP / Drop | ~~No~~ | ~~No~~ | Manual refresh only | Graceful degradation when `showDirectoryPicker` is unavailable |

### 2.2 StorageAdapter Contract & Deep Hierarchy Verification

#### 2.2.1 File, Binary & Git Operations

- [x] `listTree(rootPath)` — Browse nested folders and filter supported extensions (`.md`, `.mmd`, `.mermaid`, `.html`, `.bpmn`, `.dmn`, `.drawio`, `.xlsx`, `.csv`, `.tsv`, `.eml`, `.msg`).
- [x] `readFile(path)` / `saveFile(path, content)` — Direct UTF-8 read and byte-preserving surgical save:
  - Preserves original line endings (`CRLF` vs `LF`) per file.
  - Leaves untouched Markdown blocks byte-for-byte identical (`+0/-0` git diff).
  - Strips or normalizes trailing whitespace *only* inside edited blocks.
- [x] `readBinary(path)` / `getAssetUrl(path)` — Binary `Uint8Array` loading and zero-copy webview resource URIs.
- [ ] `writeBinary(path, data)` — Drag-and-drop image/attachment import with collision resolution modal:
  1. Prompt user when target path already exists (`Overwrite`, `Rename with timestamp`, `Cancel`).
  2. Enforce `10 MB` bloat guardrail before committing binary writes.
  3. Insert relative Markdown embed `![alt](./assets/filename.png)` at cursor block.

##### 2.2.1.1 Deep Heading Level H5 — Surgical Persistence Guarantees

This `H5` section verifies color coding, collapse controls, and breadcrumb truncation at 5 levels deep (`1 > 2 > 2.2 > 2.2.1 > 2.2.1.1`).

> [!CAUTION]
> Never rewrite the entire AST on save when only a single paragraph or table row changed. Unintended reformatting of unrelated sections pollutes pull-request diffs and breaks automated blame tracking.

###### 2.2.1.1.1 Deepest Heading Level H6 — Line-Anchor & Comment Integrity

This `H6` section verifies the 6th heading level in breadcrumbs, anchor jumping, and tamper-resistant review comment binding:

* Review threads stored in [spec.comments.yaml](./references/config/spec.comments.yaml) bind to **content hashes** + **heading paths**, not brittle raw line numbers alone.
* When a paragraph shifts down by `N` lines due to an upstream edit, the anchor resolver relocates the thread automatically and marks shifted anchors as `relocated` rather than `orphaned`.

##### 2.2.1.2 Deep Heading Level H5 — Conflict Detection Before Parse

When opening or reloading a Markdown file, the parser scans for Git conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`) *before* building the block editor tree.

###### 2.2.1.2.1 Deepest Heading Level H6 — Merge Guard Banner Behavior

If conflict markers are detected:
1. Wysiwyg editing locks immediately to prevent corrupting partial conflict hunks.
2. A prominent alert banner offers **Open in Merge Editor** (IDE host) or **View Raw Conflict Source** (standalone browser).
3. See [Merge Conflict Guard Sample](./edge-cases/merge-conflict-sample.md) for the controlled conflict fixture.

---

## 3. Large Requirement & Validation Matrix (Scroll Freeze Test)

> [!WARNING]
> Scroll vertically through this **36-row** table and horizontally across its **8 columns** to verify that **both** the heading breadcrumbs and the table header row remain frozen on screen, while Columns 1 & 2 stay pinned on the left.

<!-- table-config: freeze=2 widths=90,180,100,110,270,250,170,150 -->
| Req ID | Feature Area | Priority | Status | Business Rule & Acceptance Criteria | Edge Cases & Error Handling | Linked Artifact | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| REQ-001 | Companion Layout | Must | Completed | Sit side-by-side at `60–65%` width next to IDE Chat without crowding prose. | Narrow viewport (`<768px`) collapses drawer cleanly into overlay. | [Architecture](./diagrams/architecture-overview.html) | Core UI |
| REQ-002 | BA Focus Mode | Must | Completed | 1-click command closes explorer sidebar and opens single spec tab. | Re-running command focuses existing tab without resetting scroll Y. | [Checkout Flow](./diagrams/flows/checkout.mmd) | IDE Ext |
| REQ-003 | Overlay Drawer | Must | Completed | `Ctrl+B` toggles drawer; pin mode shifts document container smoothly. | Deep folder paths (8+ segments) scroll horizontally without wrapping. | [PKCE Flow](./domains/identity/auth/oauth2/pkce-flow.md) | Core UI |
| REQ-004 | Quote to Chat | Must | Completed | `Ctrl+Shift+Q` copies `@path:L12-L20` + fenced snippet to clipboard/chat. | Multi-root workspace prefixes `@folder/` unambiguously. | [Validation Rules](./domains/payments/checkout/rules/validation-rules.md#validation-rules) | Core UI |
| REQ-005 | Direct Edit & Save | Must | Completed | Single-click Confluence-style block edit + `Ctrl+S` surgical save. | Unsaved edits prompt confirmation before navigation or close. | — | Editor |
| REQ-006 | Surgical Diffs | Must | Completed | Untouched lines remain byte-for-byte identical:<br>- Preserve `CRLF`/`LF`<br>- Preserve HTML comments | No-op edit & save produces `+0/-0` git diff. | — | Parser |
| REQ-007 | Frozen Columns | Must | Completed | Column 1 sticky by default; configurable via `freeze=N` (`0..3`). | Works alongside horizontal scroll, resize handles, and RTL text. | [Validation Matrix](./data/validation-matrix.csv) | Table |
| REQ-008 | Frozen Table Header | Must | Completed | Top `<thead>` row freezes directly under breadcrumbs on vertical scroll. | Unsticks cleanly at bottom boundary of each table without overlap. | — | Table |
| REQ-009 | Frozen Breadcrumbs | Must | Completed | Active heading hierarchy (`H1 > H2 > ...`) freezes on 1 compact row. | Clicking any breadcrumb segment scrolls smoothly to target heading. | — | Navigation |
| REQ-010 | Resizable Columns | Should | Completed | Drag column borders; persist pixel widths in `table-config` comment. | Width-only updates flagged as metadata-only in diff summary. | — | Table |
| REQ-011 | Lists in Cells | Should | Completed | Support bulleted and numbered lists inside cells:<br>1. Render as `<ul>`/`<ol>`<br>2. Serialize with `<br>` without raw newlines | Escaped pipes `\|` and inline `` `code` `` stay intact after round-trip. | — | Serializer |
| REQ-012 | Heading Collapse | Must | Completed | Chevron button folds/unfolds heading section and descendant headings. | Hidden headings are excluded from active breadcrumb trail. | — | Core UI |
| REQ-013 | Row & Col Reorder | Must | Completed | Move rows/cols via hover grip tab or drag-and-drop indicator line. | Moving row down then back up produces zero net diff. | — | Table |
| REQ-014 | TSV Clipboard | Must | Completed | Copy/paste Excel/TSV cell ranges seamlessly into multi-cell selection. | Handles quoted multiline cells, `CRLF`, `LF`, and embedded tabs. | [Release Tracker](./data/release-tracker.xlsx) | Table |
| REQ-015 | Quick Formatting | Must | Completed | Bold, Italic, `<u>Underline</u>`, `~~Strike~~`, `<br>`, Link toolbar. | Preserves inline code spans without escaping inner markdown chars. | — | Editor |
| REQ-016 | Zero-Jump Reload | Must | Completed | External file writes reload DOM without losing reader scroll position. | Restores both `window.scrollY` and nested scroll containers. | — | Sync |
| REQ-017 | Visual Prose Diff | Must | Completed | Word-level green additions and red strikethrough deletions inline. | Whitespace and punctuation tokens preserved accurately across diffs. | — | Diff |
| REQ-018 | Visual Table Diff | Must | Completed | Match rows by Column 1 key; highlight cell-level deltas cleanly. | Duplicate or blank keys fall back to positional remove + add. | — | Diff |
| REQ-019 | Jump Pill | Must | Completed | Floating pill navigates changed sections (`↑`/`↓`) with counter `2/7`. | Supports `Sticky` vs `5s Flash` auto-hide preference. | — | Diff |
| REQ-020 | Safe Edit in Diff | Must | Completed | Clicking changed block auto-accepts clean hunk into edit mode. | Rejecting a dirty edited block warns user before discarding changes. | — | Diff |
| REQ-021 | HTML Diagrams | Must | Completed | Sandboxed `<iframe srcdoc>` without `allow-same-origin`. | Supports `postMessage` save bridge for editable diagram HTML. | [Architecture](./diagrams/architecture-overview.html) | Diagrams |
| REQ-022 | Mermaid Preview | Must | Completed | Fenced `mermaid` and `.mmd`/`.mermaid` interactive card + Ultimate Diagram. | Strict `securityLevel: 'strict'` + dark/light theme sync. | [Auth Sequence](./diagrams/flows/auth-sequence.mermaid) | Diagrams |
| REQ-023 | BPMN / DMN Viewer | Should | Planned | Offline `bpmn-js` / `dmn-js` pan/zoom preview inside diagram card. | Hand off complex edits to external IDE extension with 1 click. | [Order BPMN](./diagrams/bpmn/order-fulfillment.bpmn) | Diagrams |
| REQ-024 | Draw.io Preview | Should | Planned | Sandboxed viewer with `allowEval = false` for `.drawio` / `.drawio.svg`. | Open native Draw.io IDE extension when user triggers edit. | [UI Wireframe](./diagrams/drawio/ui-wireframe.drawio) | Diagrams |
| REQ-025 | Merge Guard | Must | Completed | Detect `<<<<<<<` markers before WYSIWYG parse and lock unsafe edits. | Banner opens VS Code Merge Editor or raw diff fallback. | [Conflict Sample](./edge-cases/merge-conflict-sample.md) | Git |
| REQ-026 | Image Preview | Must | Completed | Render `.svg`/`.png`/`.webp` via native `<img>` + zoom lightbox. | Zoom clamped `[0.25x, 8x]`; `Escape` closes lightbox immediately. | [Sample Flow](./assets/sample-flow.svg) | Previews |
| REQ-027 | Spreadsheet View | Must | Completed | Multi-sheet `.xlsx`, `.csv`, `.tsv` rendered in frozen sticky table. | Paginates `>500` rows; warns when workbook exceeds `10 MB`. | [API Endpoints](./data/api-endpoints.tsv) | Previews |
| REQ-028 | Email Card | Should | Completed | Metadata card (`From`, `To`, `Subject`, `Date`) for `.eml`/`.msg`. | Escapes untrusted HTML/XSS in headers, filenames, and bodies. | [Signoff Email](./references/emails/stakeholder-signoff.eml) | Previews |
| REQ-029 | Code & Config | Should | Planned | Syntax-highlighted view for `.json`, `.yaml`, `.sql`, `.proto`, `.log`. | JSON offers toggle between Pretty-Print tree and flat Table view. | [Events Proto](./references/schemas/payment-events.proto) | Previews |
| REQ-030 | Bloat Guardrail | Must | Planned | Warn when binary files or embedded assets exceed `10 MB` threshold. | Suggest Git LFS tracking or `.gitignore` rule before staging. | — | Previews |
| REQ-031 | Review Comments | Should | Completed | Inline BA review comments persisted in sidecar YAML with status filter. | Relocates anchors gracefully when upstream headings shift lines. | [Comments YAML](./references/config/spec.comments.yaml) | Review |
| REQ-032 | Link Slice Preview | Must | Completed | Hover/click relative `.md#heading` links to open scoped slice drawer. | Missing anchor falls back to top of target doc with subtle toast. | [Settlement](./domains/payments/checkout/v2/edge-cases/settlement-reconciliation.md) | Navigation |
| REQ-033 | Keyboard A11y | Must | Completed | Full keyboard navigation across tree, headings, tables, and modals. | Focus ring never trapped inside sticky headers or diagram iframes. | — | Core UI |
| REQ-034 | Theme Parity | Must | Completed | Automatic light/dark CSS token sync with host IDE or OS preference. | Diagram iframes receive live `theme-change` `postMessage` update. | [Spec Settings](./references/config/spec-settings.json) | Core UI |
| REQ-035 | Export & Print | Could | Planned | Export clean specification bundle as PDF or standalone HTML snapshot. | Expands collapsed headings and converts Mermaid SVGs inline. | — | Export |
| REQ-036 | Telemetry Opt-Out | Must | Completed | Zero network telemetry by default; local-only diagnostics log. | Offline/air-gapped enterprise environments run with zero errors. | [Sync Log](./references/logs/sync-agent.log) | Security |

---

## 4. Architecture, Behavior & Planning Diagrams (Mermaid Suite)

> [!NOTE]
> All Mermaid diagrams below are authored to exercise the workspace's **Ultimate Diagram** interactive renderer (`flowchart`, `usecase`, `C4Container`, `gantt`, `erDiagram`, and `sequenceDiagram`) with large node counts, nested boundaries, dependencies, and cardinality annotations.

### 4.1 System Use Case Diagram (Actors, Subject Boundaries & Relationships)

This large Use Case diagram models every primary and secondary actor interacting with the **BA Spec Browser** across three functional subject boundaries: **Spec Authoring & Surgical Editing**, **Diff Review & Git Governance**, and **Interactive Diagrams & Asset Previews**.

```mermaid
---
title: "BA Spec Browser — End-to-End Functional Use Cases"
---
%% @type usecase
flowchart LR
  BA["Business Analyst"]
  LeadBA["Lead BA Reviewer"]
  Dev["Extension / Spec Engineer"]
  GitEngine["Git CLI & Merge Engine"]:::system
  FileWatcher["Workspace File Watcher"]:::time

  BA -- "is a" --> LeadBA

  subgraph SubAuthoring["Spec Authoring & Navigation"]
    ucBrowse(("Browse Nested Spec Tree")):::summary
    ucSearch(("Filter Specs & Headings"))
    ucFocus(("Toggle BA Focus Mode")):::subfunction
    ucBreadcrumbs(("Jump via Frozen Breadcrumbs"))
    ucEditBlock(("Edit Prose Block Inline"))
    ucEditTable(("Edit & Reorder Table Cells"))
    ucPasteTSV(("Paste TSV / Excel Range")):::subfunction
    ucResizeCols(("Persist Column Widths")):::subfunction
    ucSurgicalSave(("Perform Surgical Byte-Preserving Save"))
    ucQuoteChat(("Quote @path:Lines to AI Chat"))
  end

  subgraph SubReview["Diff Review, Comments & Git Governance"]
    ucViewDiff(("Inspect Visual Prose & Table Diff"))
    ucJumpPill(("Navigate Deltas via Jump Pill")):::subfunction
    ucSafeEditDiff(("Accept & Edit Changed Block"))
    ucAddComment(("Attach Content-Anchored Review Comment"))
    ucResolveComment(("Resolve or Reopen Review Thread"))
    ucMergeGuard(("Detect Git Merge Conflict Markers"))
    ucOpenMerge(("Launch Host Merge Editor")):::subfunction
    ucReloadZeroJump(("Reload External Edits Without Scroll Jump"))
  end

  subgraph SubPreviews["Diagrams & Multi-Format Previews"]
    ucRenderMermaid(("Render Interactive Mermaid Diagram"))
    ucEditDiagram(("Edit Diagram Visually & Save Back"))
    ucPreviewHTML(("View Sandboxed HTML Diagram"))
    ucPreviewSheet(("Inspect Multi-Sheet XLSX / CSV / TSV"))
    ucPreviewEmail(("Inspect EML / MSG Metadata Card"))
    ucBloatGuard(("Validate 10 MB Asset Bloat Guardrail")):::subfunction
  end

  BA --> ucBrowse
  BA --> ucBreadcrumbs
  BA --> ucEditBlock
  BA --> ucEditTable
  BA --> ucQuoteChat
  BA --> ucRenderMermaid
  BA --> ucEditDiagram
  BA --> ucPreviewSheet
  BA --> ucPreviewEmail

  LeadBA --> ucViewDiff
  LeadBA --> ucSafeEditDiff
  LeadBA --> ucAddComment
  LeadBA --> ucResolveComment
  LeadBA --> ucPreviewHTML

  Dev --> ucFocus
  Dev --> ucMergeGuard
  Dev --> ucSurgicalSave

  ucBrowse -. "<<include>>" .-> ucSearch
  ucEditTable -. "<<include>>" .-> ucSurgicalSave
  ucEditBlock -. "<<include>>" .-> ucSurgicalSave
  ucEditDiagram -. "<<include>>" .-> ucSurgicalSave

  ucPasteTSV -. "<<extend>> (clipboard has TSV) : multi-cell paste" .-> ucEditTable
  ucResizeCols -. "<<extend>> (border dragged) : layout resize" .-> ucEditTable
  ucJumpPill -. "<<extend>> (diff > 0) : next/prev delta" .-> ucViewDiff
  ucOpenMerge -. "<<extend>> (conflict markers) : IDE host available" .-> ucMergeGuard
  ucBloatGuard -. "<<extend>> (size > 10 MB) : large workbook" .-> ucPreviewSheet

  ucReloadZeroJump --> FileWatcher
  ucMergeGuard --> GitEngine
  ucViewDiff --> GitEngine
```

### 4.2 C4 Container Architecture Diagram

This **C4 Container** diagram details the runtime boundaries between the IDE Extension Host, the shared Browser/Webview UI Core, the Diagram & Preview Engines, local persistence, and external ecosystem integrations.

```mermaid
C4Container
  title BA Spec Browser — C4 Container & Integration Architecture

  Person(ba, "Business Analyst", "Authors specifications, tables, and diagrams in Docs-as-Code repos")
  Person(reviewer, "Technical Reviewer", "Reviews diffs, resolves comment threads, and checks contracts")

  Enterprise_Boundary(ent, "Local Workstation & IDE Workspace") {
    System_Boundary(bsb, "BA Spec Browser Platform") {
      Container(ideHost, "IDE Extension Host", "TypeScript / VS Code API", "Manages CustomTextEditorProvider, Focus Mode, Merge Editor handoff, and workspace file watchers")
      Container(webShell, "Standalone Browser Shell", "TypeScript / File System Access API", "Provides zero-install browser editing with 1s polling and handle persistence")
      Container(uiCore, "UI Core Renderer", "TypeScript / Vite / unified + remark-gfm", "Renders H1-H6 breadcrumbs, sticky tables, Confluence-style block editor, and link slice drawers")
      Container(surgicalEngine, "Surgical Diff & Serializer", "TypeScript / AST Offset Mapper", "Computes word/table visual diffs and persists byte-identical edits preserving CRLF/LF and comments")
      Container(diagramRouter, "Diagram & Preview Router", "TypeScript / Ultimate Diagram + SheetJS", "Routes Mermaid, HTML, BPMN, Draw.io, XLSX/CSV/TSV, EML/MSG, and image previews")
      Container(sandboxFrame, "Sandboxed Diagram Iframe", "HTML srcdoc (sandbox=allow-scripts)", "Executes interactive pan/zoom/edit diagrams isolated without allow-same-origin")
      ContainerDb(localStore, "Browser Handle & State Cache", "IndexedDB / Webview State", "Caches directory handles, drawer width, table freeze prefs, and jump-pill mode")
    }

    System(aiChat, "IDE AI Coding Assistant", "Receives @path:Lstart-Lend quoted spec slices and executes spec-driven implementation")
    System(gitLocal, "Local Git Repository", "Stores Markdown specs, sidecar YAML comments, schemas, and commit history")
    System(extEditors, "External IDE Extensions", "Draw.io, BPMN/DMN editors, and native VS Code Merge Editor")
  }

  System_Ext(gitRemote, "Git Remote / PR Platform", "GitHub / Azure DevOps pull requests, branch protection, and CI spec checks")
  System_Ext(issueTracker, "Jira / Issue Tracker", "Linked epic and story keys such as BSB-101 referenced in YAML frontmatter")

  Rel(ba, ideHost, "Opens and edits specs", "VS Code / Cursor / Kiro / Antigravity")
  Rel(ba, webShell, "Opens local spec folder", "Chrome / Edge")
  Rel(reviewer, uiCore, "Inspects diffs and resolves threads", "HTTPS / Webview RPC")

  Rel(ideHost, uiCore, "Mounts bundle and bridges RPC", "postMessage")
  Rel(webShell, uiCore, "Mounts bundle via File System adapter", "DOM Events")
  Rel(uiCore, surgicalEngine, "Requests diff & surgical save", "In-memory AST")
  Rel(uiCore, diagramRouter, "Delegates diagram & asset blocks", "Adapter API")
  Rel(diagramRouter, sandboxFrame, "Renders interactive HTML / Mermaid", "srcdoc + postMessage")
  Rel(webShell, localStore, "Persists FileSystemDirectoryHandle", "IndexedDB")

  Rel(uiCore, aiChat, "Sends quoted context snippet", "Clipboard / Chat API")
  Rel(ideHost, gitLocal, "Reads diffs, branches & conflict status", "Git CLI / Extension API")
  Rel(ideHost, extEditors, "Hands off BPMN / Draw.io / Merge conflicts", "VS Code Commands")
  Rel(gitLocal, gitRemote, "Pushes reviewed spec branches", "HTTPS / SSH")
  Rel(gitRemote, issueTracker, "Syncs frontmatter jira_key status", "Webhook")
```

### 4.3 Multi-Phase Delivery & Hardening Roadmap (Gantt Chart)

```mermaid
gantt
  title BA Spec Browser — v0.3.0 Controlled Release & Verification Schedule
  dateFormat YYYY-MM-DD
  excludes weekends

  section 1. Parser & Surgical Serializer
  AST block boundaries & CRLF preservation   :done, p1, 2026-10-05, 5d
  HTML comment & table-config preservation   :done, p2, after p1, 4d
  List-in-cell escaping & pipe round-trip    :done, p3, after p2, 4d
  No-op edit zero-diff verification suite    :done, milestone, m1, after p3, 0d

  section 2. Frozen UX & Navigation
  Sticky H1-H6 breadcrumb trail bar          :done, u1, 2026-10-12, 5d
  Heading fold/unfold & breadcrumb sync      :done, u2, after u1, 4d
  Frozen table thead & freeze=N columns      :done, u3, after u2, 6d
  Column resize handles & width persistence  :done, u4, after u3, 4d
  TSV multi-cell clipboard & row reorder     :active, u5, after u4, 5d

  section 3. Visual Diff & Merge Guard
  Word-level prose diff highlighter          :done, d1, 2026-10-26, 4d
  Column-1 keyed table diff engine           :done, d2, after d1, 5d
  Floating Jump Pill (Sticky vs 5s Flash)    :done, d3, after d2, 3d
  Safe-edit click-to-accept & dirty warning  :active, d4, after d3, 4d
  Merge conflict pre-parse lock banner       :crit, d5, after d4, 3d

  section 4. Diagrams & Rich Previews
  Sandboxed HTML iframe & save bridge        :done, g1, 2026-11-02, 4d
  Ultimate Diagram (Flow/Seq/ERD/C4/Gantt)   :done, g2, after g1, 6d
  Use Case diagram @type importer & layout   :active, g3, after g2, 4d
  Multi-sheet XLSX/CSV/TSV sticky preview    :g4, after g3, 5d
  EML/MSG sanitized metadata card            :g5, after g4, 3d
  BPMN / DMN / Draw.io offline handoff card  :g6, after g5, 4d

  section 5. Cross-Host QA & Release
  VS Code / Cursor / Kiro / Antigravity smoke:crit, q1, after d5, 4d
  Chrome & Edge File System Access E2E       :q2, after g6, 4d
  10 MB bloat guardrail & perf benchmarks    :q3, after q2, 3d
  v0.3.0 Release Candidate Sign-off          :milestone, m2, after q3, 0d
```

### 4.4 Spec Browser Domain Entity-Relationship Diagram (ERD)

This **ERD** models the normalized domain entities backing workspace indexing, heading breadcrumbs, configurable tables, visual diff snapshots, review comment threads, and diagram/preview artifacts.

```mermaid
---
title: "BA Spec Browser — Domain Data Model (ERD)"
---
erDiagram
  WORKSPACE_ROOT {
    uuid workspace_id PK
    string root_name "Display name for multi-root prefix"
    string adapter_kind "vscode_workspace | fsa_browser"
    boolean git_enabled
    timestamp last_indexed_at
  }

  SPEC_DOCUMENT {
    uuid doc_id PK
    uuid workspace_id FK
    string relative_path UK "Workspace-relative POSIX path"
    string line_ending "CRLF or LF"
    string content_sha256
    string frontmatter_status "Draft | In Review | Approved"
    string? jira_key "Optional linked issue key"
    boolean has_conflict_markers
    timestamp updated_at
  }

  HEADING_NODE {
    uuid heading_id PK
    uuid doc_id FK
    uuid? parent_heading_id FK "Null for H1 root headings"
    int depth "1 through 6"
    string slug
    string title_text
    int start_line
    boolean is_collapsed
  }

  TABLE_CONFIG {
    uuid table_id PK
    uuid doc_id FK
    uuid? heading_id FK
    int freeze_columns "0 to 3 sticky left columns"
    string widths_csv "Comma-separated px widths"
    int row_count
    int col_count
  }

  REQUIREMENT_ROW {
    uuid row_id PK
    uuid table_id FK
    string req_key UK "Column 1 match key e.g. REQ-001"
    string priority "Must | Should | Could"
    string status "Planned | Active | Completed"
    string owner_team
    int row_order
  }

  DIFF_SNAPSHOT {
    uuid snapshot_id PK
    uuid doc_id FK
    string base_ref "HEAD or origin/stg"
    int added_words
    int removed_words
    int changed_cells
    boolean metadata_only
    timestamp computed_at
  }

  REVIEW_THREAD {
    uuid thread_id PK
    uuid doc_id FK
    uuid? heading_id FK
    string anchor_hash "Content hash for relocation"
    string anchor_status "attached | relocated | orphaned"
    string resolution_state "open | resolved"
    timestamp created_at
  }

  REVIEW_COMMENT {
    uuid comment_id PK
    uuid thread_id FK
    string author_name
    string body_markdown
    boolean edited
    timestamp created_at
  }

  DIAGRAM_ARTIFACT {
    uuid diagram_id PK
    uuid doc_id FK
    string source_kind "fence | embed"
    string diagram_type "flowchart | usecase | sequence | erd | c4 | gantt | html | bpmn"
    string? target_path "Null for inline fenced blocks"
    int? byte_size
    boolean exceeds_bloat_limit
  }

  VALIDATION_ISSUE {
    uuid issue_id PK
    uuid doc_id FK
    string rule_code "DEAD_LINK | BLOAT_10MB | CONFLICT_MARKER"
    string severity "info | warning | error"
    int? line_number
    string message
  }

  WORKSPACE_ROOT ||--o{ SPEC_DOCUMENT : contains
  SPEC_DOCUMENT ||--o{ HEADING_NODE : outlines
  HEADING_NODE ||--o{ HEADING_NODE : nests
  SPEC_DOCUMENT ||--o{ TABLE_CONFIG : embeds
  HEADING_NODE ||--o{ TABLE_CONFIG : scopes
  TABLE_CONFIG ||--o{ REQUIREMENT_ROW : orders
  SPEC_DOCUMENT ||--o{ DIFF_SNAPSHOT : tracks
  SPEC_DOCUMENT ||--o{ REVIEW_THREAD : hosts
  HEADING_NODE ||--o{ REVIEW_THREAD : anchors
  REVIEW_THREAD ||--|{ REVIEW_COMMENT : collects
  SPEC_DOCUMENT ||--o{ DIAGRAM_ARTIFACT : renders
  SPEC_DOCUMENT ||--o{ VALIDATION_ISSUE : reports
```

### 4.5 Surgical Edit, Conflict Guard & Diff Lifecycle (Sequence Diagram)

```mermaid
---
title: "Surgical Edit, Merge Guard & Diff Sequence"
---
sequenceDiagram
  autonumber
  actor BA as Business Analyst
  participant UI as UI Core (Webview)
  participant Parser as Surgical Parser
  participant Adapter as StorageAdapter
  participant Git as Git Engine

  BA->>UI: Click table cell REQ-018 and edit text
  UI->>UI: Enter inline edit mode (snapshot original block)
  BA->>UI: Press Ctrl+S to save
  UI->>Adapter: readFile(docPath) [fresh disk check]
  Adapter-->>UI: Latest UTF-8 text + EOL metadata
  UI->>Parser: scanConflictMarkers(latestText)
  alt Conflict markers detected
    Parser-->>UI: ConflictFound(lineRanges)
    UI-->>BA: Lock WYSIWYG & show Merge Guard banner
  else Clean working file
    Parser->>Parser: applySurgicalBlockPatch(originalAST, editedBlock)
    Parser-->>UI: Patched text (unchanged lines byte-identical)
    UI->>Adapter: saveFile(docPath, patchedText)
    Adapter-->>UI: SaveAck(mtime)
    UI->>Git: diffAgainstHead(docPath)
    Git-->>UI: Unified diff hunks
    UI->>UI: Recompute prose & keyed table diff without scroll jump
    UI-->>BA: Update Jump Pill counter & show Saved toast
  end
```

### 4.6 Scroll-Freeze & Navigation Pipeline (Flowchart)

```mermaid
---
---
title: "Scroll-Freeze & Navigation Pipeline"
---
flowchart TB
  %% @swimlanes false
  %% @view boxes
  %% @icon lane_main users
  subgraph lane_main["Process"]
    Start(["User Opens Specification"])
    CheckMerge{"Contains Git<br>Conflict Markers?"}
    MergeBanner["Render Merge Guard Banner"]
    ParseMD["Parse AST via unified + remark-gfm"]
    LockEditor["Disable Inline WYSIWYG"]
    ExtractMeta["Extract YAML Frontmatter & table-config"]
    BuildTree["Build H1-H6 Heading Index"]
    MountDiagrams["Route Mermaid / HTML / BPMN / XLSX Cards"]
    ObserveScroll["Attach Scroll & Resize Observers"]
    ScrollVert{"Vertical Scroll<br>Crosses Heading?"}
    UpdateCrumb["Update Frozen Breadcrumb Trail"]
    CheckTable{"Inside Table<br>Bounds?"}
    PinThead["Pin Table Header Below Breadcrumbs"]
    UnpinThead["Release Sticky Header State"]
    PinCols["Apply sticky left to Columns 1..freeze"]
    Ready(["Interactive Spec Ready"])
  end
  Start --> CheckMerge -->|"Yes"| MergeBanner --> LockEditor
  CheckMerge -->|"No"| ParseMD --> ExtractMeta --> BuildTree --> MountDiagrams --> ObserveScroll --> ScrollVert
  ScrollVert -->|"Yes"| UpdateCrumb
  ScrollVert -->|"No"| CheckTable -->|"Yes"| PinThead --> PinCols
  CheckTable -->|"No"| UnpinThead
  UpdateCrumb & PinCols & UnpinThead --> Ready
  class lane_main c1
  classDef c1 fill:#e0f2fe
  Start --> CheckMerge -->|"Yes"| MergeBanner --> LockEditor
  CheckMerge -->|"No"| ParseMD --> ExtractMeta --> BuildTree --> MountDiagrams --> ObserveScroll --> ScrollVert
  ScrollVert -->|"Yes"| UpdateCrumb
  ScrollVert -->|"No"| CheckTable -->|"Yes"| PinThead --> PinCols
  CheckTable -->|"No"| UnpinThead
  UpdateCrumb & PinCols & UnpinThead --> Ready
  class lane_main c1
  classDef c1 fill:#e0f2fe

### 4.7 Embedded HTML, SVG & Raster Assets

![Architecture Overview](./diagrams/architecture-overview.html)

![Sample Flow Diagram](./assets/sample-flow.svg)

![Sample Badge](./assets/sample-badge.png)

---

## 4.8 Mermaid Compatibility Gallery — Standard Renderer Fallbacks

> [!IMPORTANT]
> These diagrams intentionally cover Mermaid types outside the Ultimate Diagram renderer. Supported types should use Ultimate Diagram; all others should render through the standard Mermaid runtime with strict security.

### 4.8.1 Class Diagram

```mermaid
classDiagram
  class Account {
    +UUID id
    +String email
    +activate()
    +deactivate()
  }
  class BusinessAccount {
    +String companyName
    +inviteMember()
  }
  Account <|-- BusinessAccount
  Account "1" --> "many" Session : owns
```

### 4.8.2 State Diagram

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> InReview : submit
  InReview --> Approved : approve
  InReview --> Draft : request changes
  Approved --> Published : release
  Published --> Archived : archive
  Archived --> [*]
```

### 4.8.3 Mindmap

```mermaid
mindmap
  root((Spec Browser))
    Authoring
      Markdown
      Tables
      Comments
    Review
      Diff
      Merge guard
      Approval
    Previews
      Mermaid
      Images
      Spreadsheets
```

### 4.8.4 Pie Chart

```mermaid
pie showData
  title Requirement Status
  "Completed" : 18
  "Active" : 8
  "Planned" : 6
  "Blocked" : 2
```

### 4.8.5 Git Graph

```mermaid
gitGraph
  commit id: "main-001"
  branch feature/spec-preview
  checkout feature/spec-preview
  commit id: "feat-001"
  commit id: "feat-002" type: HIGHLIGHT tag: "review"
  checkout main
  merge feature/spec-preview id: "merge-001" tag: "v0.3.0"
```

### 4.8.6 User Journey

```mermaid
journey
  title Business analyst reviews a specification
  section Discover
    Open workspace: 5: Analyst
    Find master specification: 5: Analyst
  section Review
    Inspect diagrams: 4: Analyst, Reviewer
    Compare changes: 3: Reviewer
  section Approve
    Resolve comments: 4: Reviewer
    Approve release: 5: Reviewer
```

### 4.8.7 Quadrant Chart

```mermaid
quadrantChart
  title Preview capability assessment
  x-axis Low effort --> High effort
  y-axis Low value --> High value
  quadrant-1 Strategic investment
  quadrant-2 Quick wins
  quadrant-3 Defer
  quadrant-4 Automate
  Mermaid fallback: [0.72, 0.82]
  Table freeze: [0.34, 0.76]
  BPMN handoff: [0.68, 0.42]
  Image preview: [0.20, 0.58]
```

### 4.8.8 Timeline

```mermaid
timeline
  title Controlled test release history
  2026-10 : Parser baseline
         : Table freeze prototype
  2026-11 : Diagram cards
         : Diff review workflow
  2026-12 : Standard Mermaid fallback
         : Release candidate validation
```

### 4.8.9 Sankey Chart

```mermaid
sankey-beta
  Authoring,Markdown,40
  Authoring,Tables,25
  Authoring,Diagrams,35
  Markdown,Review,30
  Tables,Review,20
  Diagrams,Review,30
  Review,Approved,55
  Review,Changes requested,25
```

### 4.8.10 XY Chart

```mermaid
xychart-beta
  title "Preview render time by diagram size"
  x-axis ["Small", "Medium", "Large", "XL"]
  y-axis "Milliseconds" 0 --> 1000
  bar [120, 260, 540, 880]
  line [100, 240, 500, 820]
```

### 4.8.11 Block Diagram

```mermaid
block-beta
  columns 3
  Client space Gateway
  space:2 Core
  Database Cache Queue
```

### 4.8.12 Packet Diagram

```mermaid
packet-beta
  0-3: "Version"
  4-7: "Flags"
  8-15: "Length"
  16-31: "Payload"
```

### 4.8.13 Radar Chart

```mermaid
radar-beta
  title "Viewer capability profile"
  axis Markdown,Tables,Mermaid,Diffs,Links
  curve Core[0.95, 0.90, 0.92, 0.88, 0.86]
  curve Fallback[0.90, 0.78, 0.98, 0.55, 0.70]
```

### 4.8.14 Kanban Board

```mermaid
kanban
  Todo
    item1[Add diagram fixture]
    item2[Run browser smoke test]
  In Progress
    item3[Verify standard Mermaid fallback]
  Done
    item4[Keep strict security mode]
```

### 4.8.15 Architecture Diagram

```mermaid
architecture-beta
  group api(cloud)[Spec Browser]
  service ui(server)[Viewer] in api
  service renderer(server)[Mermaid Renderer] in api
  service storage(database)[Workspace Files] in api
  ui:R --> L renderer
  renderer:B --> T storage
```

### 4.8.16 Requirement Traceability Flowchart

```mermaid
flowchart LR
  A[Markdown source] --> B{Diagram type}
  B -->|Ultimate supported| C[Ultimate Diagram iframe]
  B -->|Other Mermaid type| D[Standard Mermaid runtime]
  B -->|Invalid source| E[Escaped source fallback]
  C --> F[Interactive preview]
  D --> F
  E --> G[Copy Mermaid / Open Source]
```

## 4.9 Markdown Syntax Compatibility Gallery

This section exercises Markdown forms used in real specifications. Check source fidelity, safe rendering, links, images, code highlighting, and round-trip behavior.

### 4.9.1 Inline Formatting and Links

Plain text, **strong text**, *emphasis*, ***strong emphasis***, ~~deleted text~~, <u>underlined text</u>, and `inline code` appear together.

Use an [inline relative link](./references/config/spec-settings.json), an [anchored link](#markdown-syntax-compatibility-gallery), and an image link: [![Sample badge](./assets/sample-badge.png)](./assets/sample-badge.png).

Autolink-style text: <https://example.com/spec> and <mailto:qa@example.com>.

### 4.9.2 Headings, Breaks, Quotes, and Alerts

# H1 fixture heading

## H2 fixture heading

### H3 fixture heading

#### H4 fixture heading

##### H5 fixture heading

###### H6 fixture heading

---

> A regular blockquote with **inline formatting**.
> It spans multiple lines and preserves the quoted boundary.

> [!NOTE]
> GitHub-style note callout with a line break.<br>Second line.

> [!TIP]
> Tip callout.

> [!WARNING]
> Warning callout.

> [!CAUTION]
> Caution callout.

> IMPORTANT<br>Legacy inline callout syntax.

### 4.9.3 Lists and Task Checkboxes

- Unordered item using a hyphen
  - Nested item
    - Deep nested item
- Item with **bold**, `code`, and a [link](./references/config/spec-settings.json)

* Unordered item using an asterisk
+ Unordered item using a plus sign

1. Ordered item
2. Ordered item with nested list:
   1. Nested ordered item
   2. Another nested ordered item
3. Final ordered item

- [ ] Open task
- [x] Completed task
- [X] Completed task using uppercase marker

### 4.9.4 Fenced Code Blocks

```text
Plain text fence
with <literal> markup and no language-specific assumptions.
```

```typescript
export function normalizePath(path: string): string {
  return path.replaceAll('\\\\', '/').replace(/^\\.\\//, '');
}
```

```json
{"name":"spec-browser","enabled":true,"limits":{"maxBytes":10485760}}
```

```yaml
name: spec-browser
features:
  - markdown
  - mermaid
strictSecurity: true
```

```sql
SELECT req_id, status FROM requirements WHERE priority = 'Must';
```

```gherkin
Feature: Mermaid fallback
  Scenario: Render unsupported diagram
    Given a Mermaid class diagram
    When the viewer opens the specification
    Then the standard Mermaid renderer displays the diagram
```

### 4.9.5 Tables, Escaping, and HTML

<!-- table-config: freeze=1 rows=2 widths=180,260,180,180 -->
| Syntax | Example | Expected result | Safety |
| :--- | :--- | :--- | :--- |
| Pipe | `a \| b` | Pipe stays inside cell | Escaped |
| Inline | **bold** and `code` | Formatting stays visible | Safe |
| Break | Line one<br>Line two | Two visual lines | Safe |
| Link | [settings](./references/config/spec-settings.json) | Relative link | Safe |

<details open>
<summary>Expandable Markdown details</summary>

Details content is hidden or shown by the native disclosure control.

</details>

Raw-looking markup must stay safe: `<script>alert('xss')</script>` and `&lt;not-an-element&gt;`.

### 4.9.6 Images and Reference Links

![SVG asset](./assets/sample-flow.svg)

![PNG asset](./assets/sample-badge.png)

Reference links: [Validation Rules][ref-validation] and [PKCE Flow][ref-pkce].

---

## 5. Field-Level Wire Contract & Serialization Matrix

> [!NOTE]
> The table below exercises **10 columns** with `freeze=2`, inline code, escaped pipes (`\|`), nested `<br>` lists, strikethrough deprecations, and underlined highlights.

<!-- table-config: freeze=2 widths=140,150,110,90,110,160,180,220,160,150 -->
| Field Name | JSON Path | Wire Type | Nullable | Default | Validation Rule | Serialization Note | Error Code | Linked Schema | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `docId` | `$.document.id` | `uuid` | No | — | RFC 4122 v4 | Lowercase canonical string | `ERR_DOC_ID_001` | [Orders SQL](./references/schemas/orders.sql) | Core |
| `relativePath` | `$.document.path` | `string` | No | — | POSIX `/` separator; no `..` | Normalized relative to workspace root | `ERR_PATH_TRAVERSAL` | [Spec Settings](./references/config/spec-settings.json) | Adapter |
| `eolStyle` | `$.document.eol` | `enum` | No | `"LF"` | `"LF"` \| `"CRLF"` | Auto-detected from first newline | `ERR_EOL_INVALID` | — | Parser |
| `freezeCols` | `$.table.freeze` | `integer` | Yes | `1` | Range `0..3` | Persisted in `<!-- table-config -->` | `ERR_TABLE_FREEZE` | — | Table |
| `colWidths` | `$.table.widths` | `int[]` | Yes | `[]` | Each width `60..600` px | Ignored by semantic diff filter | `ERR_TABLE_WIDTH` | — | Table |
| `diagramKind` | `$.diagram.kind` | `enum` | No | `"flowchart"` | One of `6` Ultimate types or `html` | Uses `%% @type usecase` for Use Case | `ERR_DIAG_KIND` | [Events Proto](./references/schemas/payment-events.proto) | Diagrams |
| `securityLevel` | `$.mermaid.security` | `string` | No | `"strict"` | Must equal `"strict"` | Blocks inline script injection | `ERR_SEC_LEVEL` | — | Security |
| `maxAssetBytes` | `$.guard.maxBytes` | `int64` | No | `10485760` | Exact `10 * 1024 * 1024` | Triggers LFS warning above limit | `WARN_BLOAT_10MB` | — | Previews |
| `legacyMode` | ~~`$.ui.legacyRender`~~ | ~~`boolean`~~ | ~~Yes~~ | ~~`false`~~ | Deprecated in `v0.3.0` | <u>Removed in next minor</u> | — | — | Core UI |
| `commentHash` | `$.comments[].hash` | `sha256` | No | — | 64-char hex digest | Anchors thread across line shifts:<br>1. Normalize whitespace<br>2. Hash heading + block | `ERR_ANCHOR_HASH` | [Comments YAML](./references/config/spec.comments.yaml) | Review |

---

## 6. Reference Configuration & Schema Snippets

### 6.1 Workspace Spec Settings (`JSON`)

```json
{
  "$schema": "https://ba-spec-browser.local/schemas/spec-settings.v1.json",
  "companionLayout": {
    "defaultWidthPercent": 62,
    "drawerShortcut": "Ctrl+B",
    "quoteShortcut": "Ctrl+Shift+Q"
  },
  "tableDefaults": {
    "stickyHeader": true,
    "defaultFreezeColumns": 1,
    "minColumnWidthPx": 72
  },
  "diff": {
    "jumpPillMode": "sticky",
    "autoAcceptOnClick": true,
    "ignoreWidthOnlyTableConfigEdits": true
  },
  "guardrails": {
    "maxBinaryBytes": 10485760,
    "lockOnMergeMarkers": true
  }
}
```

### 6.2 Tamper-Resistant Review Comment Sidecar (`YAML`)

```yaml
version: 1
document: "01-master-specification.md"
threads:
  - id: "thr-bsb-101-a"
    status: "open"
    headingPath:
      - "3. Large Requirement & Validation Matrix (Scroll Freeze Test)"
    anchor:
      contentHash: "9f86d081884c7d659a2feaa0c55ad015"
      fallbackLine: 64
    comments:
      - author: "Lead Business Analyst"
        createdAt: "2026-12-01T14:20:00+07:00"
        body: |
          Confirmed `freeze=2` keeps both `Req ID` and `Feature Area` pinned
          while scrolling horizontally to `Linked Artifact` and `Owner`.
```

### 6.3 Surgical Patch Verification (`Diff` & `SQL`)

```diff
--- a/test-artifacts/01-master-specification.md
+++ b/test-artifacts/01-master-specification.md
@@ -1,6 +1,6 @@
 ---
 title: "BA Spec Browser — Controlled Test Master Specification"
 status: "In Review"
-version: "0.2.2"
+version: "0.3.0"
 ---
```

```sql
-- Mirror of core document & table indexing query
SELECT d.relative_path,
       h.depth,
       h.title_text,
       t.freeze_columns,
       COUNT(r.row_id) AS requirement_count
FROM spec_document d
JOIN heading_node h ON h.doc_id = d.doc_id
LEFT JOIN table_config t ON t.heading_id = h.heading_id
LEFT JOIN requirement_row r ON r.table_id = t.table_id
WHERE d.has_conflict_markers = FALSE
GROUP BY d.relative_path, h.depth, h.title_text, t.freeze_columns
ORDER BY d.relative_path ASC, h.start_line ASC;
```

---

## 7. Deep Nested Lists, Blockquotes & Acceptance Checklists

### 7.1 Multi-Level Acceptance Checklist (Mixed Ordered, Unordered & Code)

1. **Markdown Block Fidelity & Round-Trip Tests**
   - [x] Verify **bold**, *italic*, ***bold-italic***, `<u>underline</u>`, `~~strikethrough~~`, and `` `inline code` `` render cleanly.
   - [x] Verify nested blockquotes inside lists preserve attribution and indentation:
     > "Every saved edit must leave unrelated Markdown paragraphs, list markers (`-` vs `*`), and HTML comments untouched."
   - [ ] Verify multi-paragraph list items with embedded code fences serialize without breaking list numbering:

     ```typescript
     export function assertZeroUnexpectedDiff(before: string, after: string): boolean {
       return before.replace(/\r\n/g, '\n') === after.replace(/\r\n/g, '\n');
     }
     ```

2. **Cross-File Reference & Preview Validation**
   * Validate relative Markdown heading anchors:
     1. [Validation Rules (`#validation-rules`)][ref-validation]
     2. [Settlement Reconciliation][ref-settlement]
     3. [PKCE OAuth2 Flow][ref-pkce]
   * Validate non-Markdown artifact previews:
     + [Validation Matrix CSV](./data/validation-matrix.csv)
     + [API Endpoints TSV](./data/api-endpoints.tsv)
     + [Release Tracker XLSX](./data/release-tracker.xlsx)
     + [Stakeholder Signoff EML](./references/emails/stakeholder-signoff.eml)
     + [Compliance Review MSG](./references/emails/compliance-review.msg)
     + [Order Fulfillment BPMN](./diagrams/bpmn/order-fulfillment.bpmn)
     + [Credit Decision DMN](./diagrams/dmn/credit-decision.dmn)
     + [UI Wireframe Draw.io](./diagrams/drawio/ui-wireframe.drawio)
     + [Sync Agent Log](./references/logs/sync-agent.log)

---

## 8. Long Narrative Section (Scroll Padding, Breadcrumbs & Sticky Verification)

> IMPORTANT<br>All **MUST** requirements in Section 3 apply equally to the IDE `.vsix` webview and the standalone File System Access browser adapter.

Paragraph 1: Business Analysts working in Docs-as-Code repositories routinely review specifications exceeding 400–800 lines, containing nested domain rules, wide field-mapping tables, and multi-boundary architecture diagrams. Without frozen heading breadcrumbs, scrolling deep into a dense requirement matrix causes the reviewer to lose track of which domain, capability, or version slice they are inspecting.

Paragraph 2: By pinning the active heading trail (`H1 > H2 > H3 > H4 > H5 > H6`) onto a single compact header row directly beneath the action bar, readers maintain instant spatial orientation throughout the entire document and can jump upward to any parent section in a single click.

Paragraph 3: When a requirement matrix or wire-contract table spans 30+ rows and 8–10 columns, freezing the `<thead>` row right beneath the breadcrumb bar keeps column labels visible during vertical scrolling without trapping the mouse wheel inside a nested vertical scroll container.

Paragraph 4: Combined with horizontal `freeze=N` sticky columns, wide specification tables behave like a structured spreadsheet during review and editing while remaining plain, line-diffable, version-controlled Markdown on disk.

Paragraph 5: Finally, embedding **Use Case**, **C4**, **Gantt**, **ERD**, **Sequence**, and **Flowchart** diagrams directly inside fenced `mermaid` blocks keeps architecture, data models, schedules, and functional scope synchronized inside the same pull request as the requirements table.

---

[ref-validation]: ./domains/payments/checkout/rules/validation-rules.md#validation-rules
[ref-settlement]: ./domains/payments/checkout/v2/edge-cases/settlement-reconciliation.md
[ref-pkce]: ./domains/identity/auth/oauth2/pkce-flow.md
