# Plan: Requirement IDs, Glossary and Traceability

Status: **Ready to build** (2026-12-04). Decisions recorded in section 10 (answers to Q1–Q10).
Packages: `packages/ui-core` (index, hover cards, panels). Hosts unchanged: the index is built from the existing `listTree` / `readFile` adapter calls, so it works in VS Code and the browser version.
Builds on: link preview popover / modal (`ui/linkPreview.ts`), right panel tabs, `onFileActivity` / `onExternalChange` events, Cite to Chat.
Roadmap: new section in `project-summary.md` §3 (between G "Linked Files" and the roadmap).

## 1. Goal

BAs work with **requirement IDs** (`BR-012`, `FR-3`, `UC-07`) and **defined terms** every day in DOORS, Jira and Confluence. In the spec browser:

- Hover any requirement ID → see its definition (title, text, file). Click → jump to it.
- **Where used:** every place in the workspace that mentions that ID.
- Hover a glossary term → see its definition.
- A **traceability view** (which use cases / tests mention which business rules, and orphans), built from the same index — part of phase 1.
- Jira / Azure DevOps keys (`BSB-101`) open the ticket when the project configures its tracker.

Nothing is written into spec files: links and underlines are display-only, so Git diffs stay clean.

## 2. Guiding rules

- **No definition, no link.** An ID or term is only made interactive if it is *defined* somewhere in the workspace. Look-alikes (`ISO-4217`, `UTF-8`, Jira keys) stay plain text.
- **Explicit sources only.** Definitions come from a few fixed formats (section 3). No guessing from prose.
- **One index, many uses.** One workspace index (ID and term → definition + references) feeds hover cards, Where used, traceability, and the Rule-Change Alerts plan's "defined IDs only" option.
- **No new libraries.**

## 3. Recognising definitions

### 3.1 Requirement IDs

ID shape (default): `[A-Z]{1,6}(-[A-Z]{1,6})*-\d{1,5}(\.\d+)*[a-z]?` — `BR-012`, `NFR-10`, `BR-PAY-01`, `FR-1.2`, `UC-07a`. Any code of this shape counts once it is **defined**; a team may restrict prefixes in `.spec-browser.json` (optional). Codes with a configured Jira / ADO prefix are never requirement IDs (section 3.3).

An ID is **defined** where it appears as:

| Format | Example | Definition title / text |
|---|---|---|
| Table row, first cell, column header is `ID`, `Req ID`, `Requirement ID`, `Rule ID`, `Key` (more via `idColumnHeaders`) | `\| BR-012 \| Refund window \| Refunds within 5 days \|` | Title = 2nd cell; text = the other cells as "Header: value" |
| Heading starting with the ID | `### BR-012 — Refund window` | Title = rest of heading; text = first paragraph under it |
| Line starting with the bold ID | `**BR-012**: Refunds must be issued within 5 days.` | Text = rest of the line |
| Front matter `id:` of a file (one requirement per file) | `id: UC-07` | Title = file's H1; text = first paragraph |

- Same ID defined twice → both get a "Defined twice" warning, and the hover card lists both.
- Every other occurrence of a defined ID is a **reference** (file, line, the sentence around it).

### 3.2 Glossary terms

Sources:
- Every file named `glossary.md` (any folder, any case), merged; plus any extra files listed in `glossaryFiles`. The same term defined in two glossaries shows both definitions in the card.
- Inside it: a table whose headers include `Term` (or `Acronym`) and `Definition` (or `Meaning`), optional `Aliases` column; or lines `**Term**: definition`; or `### Term` headings followed by a paragraph.

Matching rules:
- Whole words, case-insensitive, simple plurals (`s`, `es`, `ies`).
- Acronyms (all capitals, ≤ 6 letters) match only with exact case: `PAN` never matches "pan".
- Longest term wins: "Refund Request" before "Refund".
- Not matched inside code, links, headings, front matter, or the glossary's own definitions.
- **No underline.** Terms are marked with an invisible span; hovering one (after ~400 ms) shows its card, with a "help" cursor as the only hint. For keyboard and screen-reader users, the References tab lists the terms used in the open file (section 6).

## 4. The workspace index

New module `refs/specIndex.ts` (pure, unit-tested):

```ts
interface IdDefinition { id: string; path: string; line: number; title: string; text: string; headingSlug?: string }
interface IdReference  { id: string; path: string; line: number; snippet: string }
interface GlossaryTerm { term: string; aliases: string[]; definition: string; path: string; line: number }
interface SpecIndex {
  definitions: Map<string, IdDefinition[]>;
  references: Map<string, IdReference[]>;
  terms: GlossaryTerm[];
}
indexDocument(path: string, text: string): DocumentIndex   // one file
mergeIndex(docs: DocumentIndex[]): SpecIndex                // whole workspace
```

- **Build:** after the first file is shown, read every `.md` file from `listTree` with `readFile`, in small batches during idle time (no slowdown when opening a file). Skipped: hidden / dependency folders (same list as the file browser), files > 2 MB. Cap: **3,000 files**; past that, the References tab says which folders were left out.
- **Keep fresh:** re-index one file on save, on `onExternalChange`, and on `onFileActivity` (created / changed / deleted); re-list on `onTreeChanged`. The open file is always indexed from the in-memory text, so unsaved edits count.
- **Multi-root:** paths use the existing `<folder>/<path>` scheme; IDs are **shared across folders** (a use case in repo A can point at `BR-012` in repo B). The same ID defined in two folders shows "Defined twice".
- **Browser version:** same code; reading many files is slower but runs in the background. Status line in the panel: "Indexing 120 / 340 files".

## 5. In the document

- After a block is rendered, ID and term occurrences in its **text nodes** are wrapped in `<span class="sb-ref" data-ref-id="BR-012">` (never inside `code`, `a`, headings for terms). The Markdown source is untouched.
- **Requirement ID chip:** subtle dotted underline + tinted text. Defined-twice IDs get a warning tint. Referenced-but-undefined IDs stay plain on the page (they are listed in the References tab instead).
- **Hover card** (reuses the link preview popover look):
  - `BR-012 · Refund window` — definition text (max ~6 lines), file name + line.
  - Buttons: **Open** (jump to definition), **Where used (5)**, **Cite** (copies `@path:Lx-Ly` + definition text, like Cite to Chat).
- **Glossary term:** no visible mark (section 3.2); hover card with term, aliases, definition, source file; **Open glossary**.
- **Jira / ADO key:** shown as a normal external link (opens the ticket in the browser) when its prefix is configured.
- On the definition itself (the table row / heading), the hover card shows **Where used** directly.
- Works in reading mode; in the block editor the raw text is shown as today (no chips).
- Review mode: chips stay clickable only via the hover card, so a click still adds a review note.

## 6. Where used

- Right-panel tab **References** (next to Outline / Comments / History):
  - Top: IDs defined in this file, each with its reference count.
  - Selecting an ID (from the list, the hover card, or a chip) lists every reference: file, line, sentence. Click → open the file at that line.
  - **Terms in this file:** glossary terms used in the open file, each with its definition on hover / focus.
  - Filter box; "Defined twice" and "Referenced but not defined" groups at the bottom (the only place undefined IDs are reported).
  - Indexing progress line while the index builds ("Indexing 120 / 340 files").

## 7. Traceability view (phase 1)

- Command / toolbar entry **Traceability** opens a read-only table in the spec browser:
  - Rows: defined IDs grouped by prefix (`BR`, `FR`, `UC`, `TC`…).
  - Columns: Definition file · Title · Mentioned by (IDs whose definition text mentions it, e.g. `UC-07` row mentions `BR-012`) · Files mentioning it · Count.
  - Filters: prefix, "not referenced by anything" (orphans), "references undefined IDs".
- Export: copy as Markdown table / CSV.
- Trace links come for free: when a definition's own text (a use-case row, a test case row) mentions another ID, that is a trace link.

## 8. Settings

- Settings panel: "Requirement IDs: On / Off", "Glossary underlines: First mention / All / Off".
- Optional project settings file `.spec-browser.json` at a workspace folder's root:

```json
{
  "idPrefixes": ["BR", "FR", "NFR", "UC", "TC"],
  "glossaryFiles": ["docs/glossary.md"],
  "idColumnHeaders": ["ID", "Req ID"],
  "issueLinks": [
    { "prefixes": ["BSB", "PAY"], "url": "https://example.atlassian.net/browse/{key}" },
    { "prefixes": ["AB"], "url": "https://dev.azure.com/org/project/_workitems/edit/{number}" }
  ]
}
```

- All fields optional; the feature works with no file.
- `issueLinks` (Jira / ADO): keys like `BSB-101` with a listed prefix become external links. `{key}` = whole key, `{number}` = digits only. Only `https://` URLs are accepted; the key is URL-encoded before it is inserted. Configured prefixes are excluded from requirement IDs, from "Referenced but not defined", and from the Rule-Change Alerts ID-removed check.
- The file is read like any other workspace file (adapter `readFile`) and re-read when it changes. Bad JSON → a one-line notice in the References tab, defaults used.

### 3.3 Jira / ADO keys

Not requirement IDs. Recognised only through `issueLinks` above; without that setting they stay plain text.

Committed with the specs, so the whole team gets the same behaviour.

## 9. Tests and work order

Tests (fast, ui-core): `specIndex.test.ts` (each definition format, look-alikes ignored, defined twice, references with snippets, glossary formats, aliases, plurals, acronym case, longest match), `refHighlight.test.ts` (wrapping skips code/links/headings, first-mention rule), index refresh on change/delete.

Order:
1. `specIndex.ts` + tests (IDs, then glossary).
2. Background index build + refresh wiring in `app.ts`.
3. Chips + hover cards (IDs), then glossary underlines.
4. References tab.
5. Settings + `.spec-browser.json`.
6. Traceability view.
7. Jira / ADO links.
8. Docs.

Rough size: ~600 lines logic, ~700 lines UI, ~650 lines tests. Large enough to ship in two PRs: (a) index + chips + hover cards + References tab + settings file; (b) traceability view + Jira / ADO links.

## 10. Decisions (2026-12-04)

| # | Question | Decision |
|---|---|---|
| Q1 | Definition formats | All four: table row (ID column), heading starting with the ID, bold ID at line start, front matter `id:`. |
| Q2 | Which codes are IDs | Any defined `ABC-123` code; optional prefix list in `.spec-browser.json`. |
| Q3 | Referenced but undefined | Reported only in the References tab. |
| Q4 | Glossary location | Every `glossary.md` in the workspace, merged (plus optional `glossaryFiles`). |
| Q5 | Glossary marking | None on the page; hover card only; terms listed in the References tab for keyboard access. |
| Q6 | Workspace size | Up to 3,000 Markdown files indexed, with progress shown. |
| Q7 | Multi-folder | IDs shared across folders. |
| Q8 | Where used | New right-panel tab **References**. |
| Q9 | Traceability view | In phase 1 (shipped as the second PR). |
| Q10 | Jira / ADO keys | Link to the tracker via `issueLinks` in `.spec-browser.json`. |
