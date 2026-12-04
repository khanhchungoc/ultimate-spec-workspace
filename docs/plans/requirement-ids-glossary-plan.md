# Plan: Requirement IDs, Glossary and Traceability

Status: **Draft** (2026-12-04). Not started. Open questions are marked **Q1…Q10** (section 10).
Packages: `packages/ui-core` (index, hover cards, panels). Hosts unchanged: the index is built from the existing `listTree` / `readFile` adapter calls, so it works in VS Code and the browser version.
Builds on: link preview popover / modal (`ui/linkPreview.ts`), right panel tabs, `onFileActivity` / `onExternalChange` events, Cite to Chat.
Roadmap: new section in `project-summary.md` §3 (between G "Linked Files" and the roadmap).

## 1. Goal

BAs work with **requirement IDs** (`BR-012`, `FR-3`, `UC-07`) and **defined terms** every day in DOORS, Jira and Confluence. In the spec browser:

- Hover any requirement ID → see its definition (title, text, file). Click → jump to it.
- **Where used:** every place in the workspace that mentions that ID.
- Hover a glossary term → see its definition.
- Later: a **traceability view** (which use cases / tests mention which business rules), built from the same index.

Nothing is written into spec files: links and underlines are display-only, so Git diffs stay clean.

## 2. Guiding rules

- **No definition, no link.** An ID or term is only made interactive if it is *defined* somewhere in the workspace. Look-alikes (`ISO-4217`, `UTF-8`, Jira keys) stay plain text.
- **Explicit sources only.** Definitions come from a few fixed formats (section 3). No guessing from prose.
- **One index, many uses.** One workspace index (ID and term → definition + references) feeds hover cards, Where used, traceability, and the Rule-Change Alerts plan's "defined IDs only" option.
- **No new libraries.**

## 3. Recognising definitions

### 3.1 Requirement IDs

ID shape (default): `[A-Z]{1,6}(-[A-Z]{1,6})*-\d{1,5}(\.\d+)*[a-z]?` — `BR-012`, `NFR-10`, `BR-PAY-01`, `FR-1.2`, `UC-07a`. Prefix list can be restricted (**Q2**).

An ID is **defined** where it appears as:

| Format | Example | Definition title / text |
|---|---|---|
| Table row, first cell, column header is `ID`, `Req ID`, `Requirement ID`, `Rule ID`, `Key` (**Q1**) | `\| BR-012 \| Refund window \| Refunds within 5 days \|` | Title = 2nd cell; text = the other cells as "Header: value" |
| Heading starting with the ID | `### BR-012 — Refund window` | Title = rest of heading; text = first paragraph under it |
| Line starting with the bold ID | `**BR-012**: Refunds must be issued within 5 days.` | Text = rest of the line |
| Front matter `id:` of a file (**Q1**) | `id: UC-07` | Title = file's H1 |

- Same ID defined twice → both get a "Defined twice" warning, and the hover card lists both.
- Every other occurrence of a defined ID is a **reference** (file, line, the sentence around it).

### 3.2 Glossary terms

Sources (**Q4**):
- Any file named `glossary.md` (any folder), or listed in the project settings file.
- Inside it: a table whose headers include `Term` (or `Acronym`) and `Definition` (or `Meaning`), optional `Aliases` column; or lines `**Term**: definition`; or `### Term` headings followed by a paragraph.

Matching rules:
- Whole words, case-insensitive, simple plurals (`s`, `es`, `ies`).
- Acronyms (all capitals, ≤ 6 letters) match only with exact case: `PAN` never matches "pan".
- Longest term wins: "Refund Request" before "Refund".
- Not matched inside code, links, headings, front matter, or the glossary's own definitions.
- Underline only the **first mention per section** (**Q5**).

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

- **Build:** after the first file is shown, read every `.md` file from `listTree` with `readFile`, in small batches during idle time (no slowdown when opening a file). Skipped: hidden / dependency folders (same list as the file browser), files > 2 MB. Cap: 3,000 files (**Q6**).
- **Keep fresh:** re-index one file on save, on `onExternalChange`, and on `onFileActivity` (created / changed / deleted); re-list on `onTreeChanged`. The open file is always indexed from the in-memory text, so unsaved edits count.
- **Multi-root:** paths use the existing `<folder>/<path>` scheme; IDs are global across folders (**Q7**).
- **Browser version:** same code; reading many files is slower but runs in the background. Status line in the panel: "Indexing 120 / 340 files".

## 5. In the document

- After a block is rendered, ID and term occurrences in its **text nodes** are wrapped in `<span class="sb-ref" data-ref-id="BR-012">` (never inside `code`, `a`, headings for terms). The Markdown source is untouched.
- **Requirement ID chip:** subtle dotted underline + tinted text. Defined-twice IDs get a warning tint. Referenced-but-undefined IDs stay plain (**Q3**).
- **Hover card** (reuses the link preview popover look):
  - `BR-012 · Refund window` — definition text (max ~6 lines), file name + line.
  - Buttons: **Open** (jump to definition), **Where used (5)**, **Cite** (copies `@path:Lx-Ly` + definition text, like Cite to Chat).
- **Glossary term:** dotted underline; hover card with term, definition, source file; **Open glossary**.
- On the definition itself (the table row / heading), the hover card shows **Where used** directly.
- Works in reading mode; in the block editor the raw text is shown as today (no chips).
- Review mode: chips stay clickable only via the hover card, so a click still adds a review note.

## 6. Where used

- Right-panel tab **References** (next to Outline / Comments / History) (**Q8**):
  - Top: IDs defined in this file, each with its reference count.
  - Selecting an ID (from the list, the hover card, or a chip) lists every reference: file, line, sentence. Click → open the file at that line.
  - Filter box; "Defined twice" and "Referenced but not defined" groups at the bottom (**Q3**).

## 7. Traceability view (phase 2, **Q9**)

- Command / toolbar entry **Traceability** opens a read-only table in the spec browser:
  - Rows: defined IDs grouped by prefix (`BR`, `FR`, `UC`, `TC`…).
  - Columns: Definition file · Title · Mentioned by (IDs whose definition text mentions it, e.g. `UC-07` row mentions `BR-012`) · Files mentioning it · Count.
  - Filters: prefix, "not referenced by anything" (orphans), "references undefined IDs".
- Export: copy as Markdown table / CSV.
- Trace links come for free: when a definition's own text (a use-case row, a test case row) mentions another ID, that is a trace link.

## 8. Settings

- Settings panel: "Requirement IDs: On / Off", "Glossary underlines: First mention / All / Off".
- Optional project settings file `.spec-browser.json` at a workspace folder's root (**Q2**, **Q4**):

```json
{
  "idPrefixes": ["BR", "FR", "NFR", "UC", "TC"],
  "glossaryFiles": ["docs/glossary.md"],
  "idColumnHeaders": ["ID", "Req ID"]
}
```

Committed with the specs, so the whole team gets the same behaviour.

## 9. Tests and work order

Tests (fast, ui-core): `specIndex.test.ts` (each definition format, look-alikes ignored, defined twice, references with snippets, glossary formats, aliases, plurals, acronym case, longest match), `refHighlight.test.ts` (wrapping skips code/links/headings, first-mention rule), index refresh on change/delete.

Order:
1. `specIndex.ts` + tests (IDs, then glossary).
2. Background index build + refresh wiring in `app.ts`.
3. Chips + hover cards (IDs), then glossary underlines.
4. References tab.
5. Settings + `.spec-browser.json`.
6. Docs. Phase 2: traceability view.

Rough size phase 1: ~500 lines logic, ~400 lines UI, ~500 lines tests.

## 10. Open questions

- **Q1** Which definition formats do your specs actually use (table rows, headings, bold lines, front matter `id:`)? Which ID column headers?
- **Q2** ID prefixes: any `ABC-123` shape that is defined, or a fixed prefix list? Project settings file OK?
- **Q3** IDs that are referenced but never defined: show a warning (possible typo / deleted rule) or stay silent?
- **Q4** Glossary location: one `glossary.md`, many per folder, or a configured path? Table vs bold-line format?
- **Q5** Glossary underline: first mention per section, every mention, or only on hover?
- **Q6** Workspace size to plan for (number of Markdown files)?
- **Q7** Multi-folder workspaces: IDs shared across folders, or separate per folder?
- **Q8** Where used: new right-panel tab, or only inside the hover card?
- **Q9** Traceability view: part of phase 1 or later? Which ID chains matter (BR → UC → TC)?
- **Q10** Jira / ADO keys (`BSB-101`): ignore, or link to Jira when a base URL is configured?
