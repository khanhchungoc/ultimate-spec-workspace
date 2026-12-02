---
title: "BA Spec Browser — Controlled Test Master Specification"
status: "In Review"
owner: "Business Analysis Guild"
jira_key: "BSB-101"
version: "0.2.2"
tags: [spec-browser, controlled-test, tables, diagrams, breadcrumbs]
---

# 1. Master Specification Overview

> [!IMPORTANT]
> This controlled test file exercises every Markdown, table, diagram, link, and scroll-freeze feature described in `project-summary.md`.

Use this document to verify:
1. **Heading Breadcrumbs Freeze** when scrolling down through `H1`–`H6` sections.
2. **Table Top Row Freeze** and **Column 1/2 Freeze** when scrolling vertically and horizontally through tall, wide tables.
3. **Linked File Previews** via [Validation Rules](./domains/payments/checkout/rules/validation-rules.md#validation-rules) and [Settlement Reconciliation](./domains/payments/checkout/v2/edge-cases/settlement-reconciliation.md).

---

## 2. Core Architecture & Runtime Matrix

### 2.1 Environment Capabilities

> [!NOTE]
> The UI core (`packages/ui-core`) routes all file system and Git operations through `StorageAdapter`.

| Environment | Runtime | File System Adapter | Git History | Git Fetch/Push | Hot Reload | Notes & Constraints |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| VS Code | `.vsix` Webview | `vscode.workspace` | Yes | Yes | `vscode.workspace.onDidChangeTextDocument` | Full `CustomTextEditorProvider` + Focus Mode |
| Cursor | `.vsix` Webview | `vscode.workspace` | Yes | Yes | `vscode.workspace.onDidChangeTextDocument` | Requires `enableScripts: true` on panel |
| Kiro | `.vsix` Webview | `vscode.workspace` | Yes | Yes | `vscode.workspace.onDidChangeTextDocument` | Compatible with VS Code extension API |
| Antigravity | `.vsix` Webview | `vscode.workspace` | Yes | Yes | `vscode.workspace.onDidChangeTextDocument` | Companion side-by-side with AI Chat |
| Chrome / Edge | Web App | File System Access API | No | No | 1s `lastModified` polling | Handle cached in IndexedDB |

### 2.2 StorageAdapter Contract

#### 2.2.1 File & Binary Operations

- [x] `listTree(rootPath)` — Browse nested folders and filter supported extensions.
- [x] `readFile(path)` / `saveFile(path, content)` — Direct UTF-8 read and surgical save.
- [x] `readBinary(path)` / `getAssetUrl(path)` — Binary `Uint8Array` and zero-copy webview URLs.
- [ ] `writeBinary(path, data)` — Drag-and-drop import with collision modal.

##### 2.2.1.1 Deep Heading Level H5 Check

This `H5` section verifies color coding and breadcrumb truncation at 5 levels deep (`1 > 2 > 2.2 > 2.2.1 > 2.2.1.1`).

###### 2.2.1.1.1 Deepest Heading Level H6 Check

This `H6` section verifies the 6th heading level in breadcrumbs and collapse/expand behavior.

---

## 3. Large Requirement & Validation Matrix (Scroll Freeze Test)

> [!WARNING]
> Scroll vertically through this 30-row table and horizontally across its 8 columns to verify that **both** the heading breadcrumbs and the table header row remain frozen on screen.

<!-- table-config: freeze=2 widths=90,180,110,110,260,240,160,180 -->
| Req ID | Feature Area | Priority | Status | Business Rule & Acceptance Criteria | Edge Cases & Error Handling | Linked Artifact | Owner |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| REQ-001 | Companion Layout | Must | Completed | Sit side-by-side at 60–65% width next to IDE Chat. | Narrow viewport collapses drawer cleanly. | [Architecture](./diagrams/architecture-overview.html) | Core UI |
| REQ-002 | BA Focus Mode | Must | Completed | 1-click command closes explorer and opens single tab. | Re-running focuses existing tab without reset. | [Checkout Flow](./diagrams/flows/checkout.mmd) | IDE Ext |
| REQ-003 | Overlay Drawer | Must | Completed | `Ctrl+B` toggles drawer; pin mode shifts content. | Deep folder paths scroll horizontally cleanly. | [PKCE Flow](./domains/identity/auth/oauth2/pkce-flow.md) | Core UI |
| REQ-004 | Quote to Chat | Must | Completed | `Ctrl+Shift+Q` copies `@path:L12-L20` + snippet. | Multi-root workspace prefixes `@folder/`. | [Validation Rules](./domains/payments/checkout/rules/validation-rules.md#validation-rules) | Core UI |
| REQ-005 | Direct Edit & Save | Must | Completed | Single-click Confluence-style edit + `Ctrl+S` save. | Unsaved edits prompt or warn on reject. | — | Editor |
| REQ-006 | Surgical Diffs | Must | Completed | Untouched lines remain byte-for-byte identical:<br>- Preserve CRLF/LF<br>- Preserve HTML comments | No-op edit produces `+0/-0` git diff. | — | Parser |
| REQ-007 | Frozen Columns | Must | Completed | Column 1 sticky by default; configurable via `freeze=N`. | Works alongside horizontal scroll and resize. | [Validation Matrix](./data/validation-matrix.csv) | Table |
| REQ-008 | Frozen Table Header | Must | Completed | Top `<thead>` row freezes under breadcrumbs on scroll. | Unsticks cleanly at bottom of table. | — | Table |
| REQ-009 | Frozen Breadcrumbs | Must | Completed | Active heading hierarchy freezes on 1 compact row. | Clicking breadcrumb jumps to target heading. | — | Navigation |
| REQ-010 | Resizable Columns | Should | Completed | Drag column borders; persist in `table-config`. | Width changes ignored by diff engine. | — | Table |
| REQ-011 | Lists in Cells | Should | Completed | Support bulleted and numbered lists inside cells:<br>1. Render as `<ul>`/`<ol>`<br>2. Serialize without raw newlines | Escaped pipes `\|` stay intact. | — | Serializer |
| REQ-012 | Heading Collapse | Must | Completed | Chevron button folds/unfolds heading section. | Hidden headings excluded from breadcrumbs. | — | Core UI |
| REQ-013 | Row & Col Reorder | Must | Completed | Move rows/cols via hover tab or drag-and-drop. | Moving and moving back produces zero diff. | — | Table |
| REQ-014 | TSV Clipboard | Must | Completed | Copy/paste Excel/TSV cell ranges seamlessly. | Handles CRLF, LF, and quoted cells. | [Release Tracker](./data/release-tracker.xlsx) | Table |
| REQ-015 | Quick Formatting | Must | Completed | Bold, Italic, `<u>Underline</u>`, `<br>`, Link. | Preserves inline code spans safely. | — | Editor |
| REQ-016 | Zero-Jump Reload | Must | Completed | External writes reload without losing scroll Y. | Preserves `window.scrollY` and `docEl.scrollTop`. | — | Sync |
| REQ-017 | Visual Prose Diff | Must | Completed | Word-level green additions and red deletions. | Whitespace preserved across diffs. | — | Diff |
| REQ-018 | Visual Table Diff | Must | Completed | Match rows by Column 1 key; highlight cell changes. | Duplicate/blank keys fall back to remove+add. | — | Diff |
| REQ-019 | Jump Pill | Must | Completed | Floating pill navigates changed sections (`↑`/`↓`). | Supports Sticky vs 5s Flash mode. | — | Diff |
| REQ-020 | Safe Edit in Diff | Must | Completed | Clicking changed block auto-accepts into edit mode. | Rejecting dirty block warns user first. | — | Diff |
| REQ-021 | HTML Diagrams | Must | Completed | Sandboxed `<iframe srcdoc>` without `allow-same-origin`. | Supports `postMessage` save bridge. | [Architecture](./diagrams/architecture-overview.html) | Diagrams |
| REQ-022 | Mermaid Preview | Must | Planned | Fenced `mermaid` and `.mmd`/`.mermaid` preview. | Strict `securityLevel: 'strict'` + theme sync. | [Auth Sequence](./diagrams/flows/auth-sequence.mermaid) | Diagrams |
| REQ-023 | BPMN / DMN Viewer | Should | Planned | Offline `bpmn-js` pan/zoom preview. | Hand off complex edits to external tool. | [Order BPMN](./diagrams/bpmn/order-fulfillment.bpmn) | Diagrams |
| REQ-024 | Draw.io Preview | Should | Planned | Sandboxed viewer with `allowEval = false`. | Open in Draw.io IDE extension. | [UI Wireframe](./diagrams/drawio/ui-wireframe.drawio) | Diagrams |
| REQ-025 | Merge Guard | Must | Completed | Detect `<<<<<<<` markers before WYSIWYG parse. | Banner opens VS Code Merge Editor. | [Conflict Sample](./edge-cases/merge-conflict-sample.md) | Git |
| REQ-026 | Image Preview | Must | Planned | Render `.svg`/`.png` via native `<img>` + lightbox. | Zoom clamped `[0.25, 8]`; Escape closes. | [Sample Flow](./assets/sample-flow.svg) | Previews |
| REQ-027 | Spreadsheet View | Must | Planned | Multi-sheet `.xlsx`, `.csv`, `.tsv` in frozen table. | Paginate large tables; warn >10 MB. | [API Endpoints](./data/api-endpoints.tsv) | Previews |
| REQ-028 | Email Card | Should | Planned | Metadata card for `.eml`/`.msg` + Open Native. | Escapes XSS in filenames and dates. | [Signoff Email](./references/emails/stakeholder-signoff.eml) | Previews |
| REQ-029 | Code & Config | Should | Planned | Syntax view for `.json`, `.yaml`, `.sql`, `.proto`. | JSON offers Pretty-Print and Table view. | [Events Proto](./references/schemas/payment-events.proto) | Previews |
| REQ-030 | Bloat Guardrail | Must | Planned | Warn when binary files exceed `10 MB`. | Suggest Git LFS or `.gitignore`. | — | Previews |

---

## 4. Embedded Diagrams & Visuals

### 4.1 Fenced Mermaid Diagram

```mermaid
flowchart LR
  User["Business Analyst"] -->|"Scrolls Spec"| Breadcrumbs["Frozen Heading Breadcrumbs"]
  User -->|"Scrolls Table"| TableHead["Frozen Table Top Row"]
  Breadcrumbs -->|"Click Segment"| ScrollJump["Smooth Scroll to Heading"]
  TableHead -->|"Syncs"| FreezeCol["Frozen Left Columns"]
```

### 4.2 Embedded HTML Diagram & SVG

![Architecture Overview](./diagrams/architecture-overview.html)

![Sample Flow Diagram](./assets/sample-flow.svg)

![Sample Badge](./assets/sample-badge.png)

---

## 5. Linked Specs & Reference Files

* [Validation Rules (Heading Slice `#validation-rules`)](./domains/payments/checkout/rules/validation-rules.md#validation-rules)
* [Settlement Reconciliation (Deep Nested Spec)](./domains/payments/checkout/v2/edge-cases/settlement-reconciliation.md)
* [PKCE OAuth2 Flow (Deep Auth Folder)](./domains/identity/auth/oauth2/pkce-flow.md)
* [Merge Conflict Guard Sample](./edge-cases/merge-conflict-sample.md)
* [Spec Settings JSON](./references/config/spec-settings.json)
* [Tamper-Resistant Comments YAML](./references/config/spec.comments.yaml)
* [Orders SQL Schema](./references/schemas/orders.sql)
* [Sync Agent Log](./references/logs/sync-agent.log)

---

## 6. Long Narrative Section (Scroll Padding & Breadcrumb Persistence Test)

> IMPORTANT<br>All **MUST** requirements in Section 3 apply to both the IDE `.vsix` webview and the standalone browser adapter.

Paragraph 1: Business Analysts working with Docs-as-Code need predictable navigation when reviewing 300+ line specifications. Without frozen heading breadcrumbs, scrolling deep into a requirement table causes the reader to lose track of which domain, capability, or version they are reviewing.

Paragraph 2: By pinning the active heading trail (`H1 > H2 > H3`) into a compact single row below the toolbar, the reader always sees their exact location in the document hierarchy and can jump back up to any parent heading in one click.

Paragraph 3: Similarly, when a requirement matrix or field-mapping table spans 25–100 rows, freezing the `<thead>` row at the top of the viewport (right beneath the breadcrumb bar) ensures column headers remain visible without trapping the mouse wheel inside a nested vertical scrollbox.

Paragraph 4: Combined with horizontal `freeze-col` sticky columns, wide and tall specification tables behave like a spreadsheet while remaining plain, diff-friendly Markdown on disk.
