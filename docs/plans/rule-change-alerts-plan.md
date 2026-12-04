# Plan: Rule-Change Alerts in the Change View

Status: **Draft** (2026-12-04). Not started. Open questions are marked **Q1…Q9** (section 9).
Packages: `packages/ui-core` only (works in VS Code and the browser version).
Builds on: the diff engine (`diff/diffEngine.ts`), diff rendering and Jump pill (`diff/diffUi.ts`), compare mode (`diff/compareSession.ts`).
Roadmap: new item for `project-summary.md` §3.C (Live Auto-Reload & Visual Diffs).

## 1. Goal

When an AI agent (or a teammate, or an older version in Version History) changes a spec, the change view already shows *what* changed. This feature points out the changes a BA **must not miss** because they change a business rule:

| Check | Example | Message shown |
|---|---|---|
| Obligation strength | `MUST` → `SHOULD` | "Obligation weakened: MUST → SHOULD" |
| Negation flip | "must **not** store" → "must store" | "Negation removed: 'not'" |
| Numbers, limits, money, dates | "5 days" → "10 days", `>= 0` → `> 0` | "Value changed: 5 days → 10 days" |
| Requirement ID removed | `BR-012` no longer in the file | "Requirement ID removed: BR-012" |

The checks follow fixed rules, so each flag can say exactly why. Precision beats recall: a flag must almost never be wrong; missing a creative rewrite is acceptable and stated.

## 2. Guiding rules

- **Facts, not words.** Each sentence is reduced to its "facts" (obligation words, negation, values, IDs); old and new facts are compared. The word diff's token split never decides a flag.
- **Only changed text is checked.** Unchanged blocks and unchanged table cells are never scanned.
- **Pure functions, no AI, no new libraries.** One new module, `diff/ruleChecks.ts`, fully unit-tested.
- **Same markup, one place.** Flags render through `diffUi.ts` for blocks and table rows, and for both review and compare mode.

## 3. What counts as a fact

### 3.1 Obligation words (English)

| Strength | Words and phrases (case rules below) |
|---|---|
| Strong (3) | MUST, SHALL, REQUIRED, "is required to", "has to", "needs to", "is mandatory" |
| Strong negative (3, negative) | MUST NOT, SHALL NOT, "must never", "is not allowed to", "is prohibited" |
| Medium (2) | SHOULD, RECOMMENDED, "is expected to" |
| Medium negative (2, negative) | SHOULD NOT, NOT RECOMMENDED |
| Weak (1) | MAY, OPTIONAL, "can", "is allowed to", "is optional" |

- RFC 2119 capitals (`MUST`, `SHOULD`, `MAY`…) always count.
- Lowercase `must` / `shall` / `should` / `may` count only when **Q1** says so.
- Phrases ("has to", "is required to") count in any case.
- Per sentence the fact is the **strongest** obligation present, with its polarity.
- Flags: strength goes down ("weakened"), up ("strengthened"), polarity changes ("prohibition ↔ obligation"), obligation appears in a changed sentence ("added"), or disappears ("removed"). **Q2** decides which of these show.

### 3.2 Negation

- Words: `not`, `no`, `never`, `none`, `nothing`, `cannot`, `without`, `unless`, `except`, `neither`, `nor`, and words ending in `n't`.
- A negation that is part of an obligation phrase (`MUST NOT`) is handled by 3.1, not counted twice.
- Flag when the **count** of negations in the paired sentence changes parity (odd ↔ even) — that is when the meaning flips. "not … not" → "…" is reported as "rewording around negations, check meaning" only if **Q3** wants the low-confidence variant.

### 3.3 Values

Extracted as `{ value, unit, comparator, raw }`:

- Numbers: `5`, `1,000`, `1.000` (**Q4** for decimal comma), `2.5`, `10k`, `1.5M`, words `one`–`twenty`.
- Units glued or next to the number: time (`ms`, `seconds`, `minutes`, `hours`, `days`, `business days`, `weeks`, `months`, `years`), `%`, size (`KB`, `MB`, `GB`), currency symbols and codes (`$`, `€`, `£`, `¥`, `₫`, `USD`, `EUR`, `VND`…).
- Comparators: `>`, `>=`, `≥`, `<`, `<=`, `≤`, `=`, "at least", "at most", "more than", "less than", "no more than", "up to", "within", "minimum", "maximum", "before", "after".
- Dates: `2026-12-04`, `04/12/2026`, `4 Dec 2026`, `December 4, 2026` (compared as written, after trimming).
- Normalisation so harmless edits do not flag: `1,000` = `1000`, `5 days` = `five days`, `$5` = `USD 5` (**Q4**), `≥` = `>=`.
- Comparison: the old and new **multisets** of values in a sentence pair. Reordering the same values does not flag. A value or comparator that changes, appears or disappears flags.
- Skipped: numbers inside requirement IDs (`BR-012`), section numbers at a heading's start (`2.1`), list numbering, version strings in front matter, footnote markers.

### 3.4 Requirement IDs (document level)

- ID shape: `^[A-Z]{1,6}(-[A-Z]{1,6})*-\d{1,5}(\.\d+)*[a-z]?$` (`BR-012`, `NFR-10`, `BR-PAY-01`, `FR-1.2`, `UC-07a`).
- Whole-document compare: IDs present in the old text and absent from the new text are flagged once, on the block where the ID used to be. Moving an ID inside the file does not flag.
- Ignore list for look-alikes: `ISO-…`, `UTF-…`, `SHA-…`, `RFC-…`, `CVE-…`, `COVID-…`, `TLS-…` (editable, **Q5**).
- When the Requirement IDs feature (separate plan) exists, "removed" can be limited to **defined** IDs (**Q5**).

## 4. Where the checks run

1. `analyzeSpecDiff` already pairs old/new blocks. For each **modified** block:
   - Prose (paragraph, heading, list, blockquote): split old and new text into sentences (and list items), then pair sentences by word similarity (reuse `wordSimilarity` + LCS). Compare facts per pair. An unpaired old sentence with an obligation = "requirement removed"; an unpaired new one = "requirement added" (**Q2**).
   - Tables: per modified row, per changed cell, compare old cell facts with new cell facts. Removed rows: their obligations and IDs count as removed. Added rows: per **Q2**.
2. Removed blocks: obligations and IDs inside them flag as removed. Added blocks: per **Q2**.
3. Skipped block types: code, diagrams, HTML comments, front matter.
4. Skipped inside text: inline code (`` `MUST` ``), link addresses, HTML tags.
5. Sentence splitting: on `.`, `!`, `?`, `;` followed by space or line end; not after decimals (`2.5`), common abbreviations (`e.g.`, `i.e.`, `etc.`, `vs.`), or single capitals (`A.`).

Output: `BlockDiffEntry.ruleFlags?: RuleFlag[]` (and on table rows: `TableRowDiff.ruleFlags?`).

```ts
export interface RuleFlag {
  kind: 'obligation' | 'negation' | 'value' | 'id-removed';
  /** "weakened" | "strengthened" | "removed" | "added" | "changed" | "flipped" */
  change: string;
  before?: string;   // "MUST", "5 days", "not"
  after?: string;    // "SHOULD", "10 days"
  message: string;   // plain sentence shown to the user
}
```

## 5. How it looks

- **Block badge:** changed blocks with flags get a red **Rule changed** badge in the diff header (next to Accept / Reject). Its tooltip and a one-line list under the header give the messages, e.g. "Obligation weakened: MUST → SHOULD · Value changed: 5 days → 10 days".
- **Table rows:** a small red dot in the row's action cell, with the same tooltip.
- **Exact words:** the `before`/`after` words inside the existing red/green highlights get a stronger outline so the eye lands on them (**Q6**).
- **Jump pill:** "4 sections updated · 2 rule changes". Extra pill buttons jump only between rule changes (**Q6**).
- **Accept All guard:** when flagged changes exist, Accept All first asks: "2 rule changes are included. Accept all anyway?" (**Q7**).
- **Compare mode** (Version History): same badges; pill reads "6 differences · 2 rule changes".
- **Cite to Chat / Review notes:** a note on a flagged block appends the flag messages to the copied text, so the AI sees why it was questioned (**Q8**).
- **Setting:** Settings panel → "Rule-change alerts: On / Off" (default On). Lowercase-keyword option per **Q1**.

## 6. Accuracy plan

- **Sample edit set:** `ui-core/test/ruleChecks.test.ts` holds a table of real-looking edits (start: ~80 cases) with the flags each must and must not raise. Groups: obligation, negation, values, IDs, look-alikes, harmless rewording, reordering, formatting-only changes (`**MUST**` → `MUST`), tables.
- **Bar to ship:** zero false flags in the "must not flag" group; every case in the "must flag" group caught.
- Real specs from `test-artifacts/` are run through as a smoke test (no flag on unchanged text, none on formatting-only edits).
- Every false alarm reported later becomes a new test case before it is fixed.

## 7. Known limits (shown in the docs and the tooltip footer)

- Catches explicit wording only. "Users confirm the refund" → "Refunds go through automatically" is not caught.
- English keywords only unless **Q9** adds Vietnamese.
- Values written very loosely ("a couple of days") are not compared.

## 8. Work order

1. `diff/ruleChecks.ts`: sentence split, fact extraction, fact compare + the sample edit tests.
2. Hook into `analyzeSpecDiff` (blocks, table rows, removed/added blocks) + engine tests.
3. Rendering: badge, messages, row dot, token outline in `diffUi.ts`; pill count / jump; Accept All guard in `app.ts`.
4. Setting toggle; Cite-to-Chat text.
5. Docs: `project-summary.md`, READMEs, CHANGELOG.

Rough size: ~400 lines logic, ~150 lines UI, ~400 lines tests.

## 9. Open questions

- **Q1** Lowercase `must` / `should` / `may` in prose: count them, or only capitals?
- **Q2** Which obligation changes show: weakened only, or also strengthened / added / removed?
- **Q3** Show a low-confidence "check meaning" flag when negations are reworded but not flipped?
- **Q4** Number formats: decimal comma (`1.000,50`) and `₫` / VND formats needed? Treat `$5` and `USD 5` as equal?
- **Q5** ID removal: any ID-shaped token, or only defined IDs once that feature exists? Who edits the look-alike ignore list?
- **Q6** Pill: add "next rule change" buttons, and outline the exact changed words?
- **Q7** Accept All guard: confirm dialog, or just a warning in the pill?
- **Q8** Add flag messages to Cite-to-Chat / review notes text?
- **Q9** Vietnamese obligation words (`phải`, `không được`, `nên`, `có thể`)?
