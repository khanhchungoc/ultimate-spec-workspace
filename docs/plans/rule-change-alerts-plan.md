# Plan: Rule-Change Alerts in the Change View

Status: **Ready to build** (2026-12-04). Decisions recorded in section 9 (answers to Q1–Q9).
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

English and Vietnamese wording are both supported (section 3.5).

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

- Capitals (`MUST`, `SHOULD`, `MAY`…) and lowercase (`must`, `shall`, `should`) all count. Phrases ("has to", "is required to") count in any case.
- Lowercase `may` is the risky one ("this may take time"). It counts only right after an actor: `system`, `user`, `customer`, `admin`, `application`, `service`, `API`, `it`, `they`, `we`, or a bold / capitalised role ("the **Approver** may…", "the Finance Officer may…"). Otherwise it is ignored. The sample edit set has cases for both.
- Per sentence the fact is the **strongest** obligation present, with its polarity.
- All five changes flag: **weakened** (MUST → SHOULD), **strengthened** (MAY → MUST), **polarity flipped** (MUST → MUST NOT, "must" → "must not", "phải" → "không được", and back), **removed** (a sentence / row with an obligation is gone), **added** (a new obligation sentence / row).

### 3.2 Negation

- Words: `not`, `no`, `never`, `none`, `nothing`, `cannot`, `without`, `unless`, `except`, `neither`, `nor`, and words ending in `n't`.
- A negation that is part of an obligation phrase (`MUST NOT`) is handled by 3.1, not counted twice.
- Flag when the **count** of negations in the paired sentence changes parity (odd ↔ even) — that is when the meaning flips.
- **Grey "Check meaning" hint:** when the negation words themselves change but parity stays the same ("not … unless" → "only if"), the block gets a separate grey hint. It is not counted as a rule change and is not red.

### 3.3 Values

Extracted as `{ value, unit, comparator, raw }`:

- Numbers in **both styles**: English `1,000.50` and Vietnamese `1.000,50`; plus `2.5`, `10k`, `1.5M`, words `one`–`twenty`, and Vietnamese multipliers `nghìn` / `ngàn`, `triệu`, `tỷ` ("2 triệu" = 2,000,000).
- **Ambiguous separators** (`1.000`, `1,500` — one separator followed by exactly three digits): read with the **document's style**. A document is Vietnamese-style if it contains Vietnamese diacritics, `₫`, `VND` or `đồng`; otherwise English-style. Unambiguous forms (`1,000.50`, `1.000,50`, `2.5`) are read as written. So `1,000` → `1.000` in a Vietnamese document is "same value", not a flag.
- Units glued or next to the number: time (`ms`, `seconds`, `minutes`, `hours`, `days`, `business days`, `weeks`, `months`, `years`; Vietnamese `giây`, `phút`, `giờ`, `ngày`, `ngày làm việc`, `tuần`, `tháng`, `năm`), `%`, size (`KB`, `MB`, `GB`), currency symbols, codes and words (`$`, `€`, `£`, `¥`, `₫`, `USD`, `EUR`, `VND`, `đồng`).
- Comparators: `>`, `>=`, `≥`, `<`, `<=`, `≤`, `=`, "at least", "at most", "more than", "less than", "no more than", "up to", "within", "minimum", "maximum", "before", "after"; Vietnamese "tối thiểu", "tối đa", "ít nhất", "nhiều nhất", "không quá", "trong vòng", "lớn hơn", "nhỏ hơn", "trước", "sau", "từ … đến".
- Dates: `2026-12-04`, `04/12/2026`, `4 Dec 2026`, `December 4, 2026` (compared as written, after trimming).
- Normalisation so harmless edits do not flag: `1,000` = `1000`, `5 days` = `five days`, `$5` = `USD 5`, `500.000 ₫` = `500.000 VND` = `500 nghìn đồng`, `5 ngày` = `5 days`, `≥` = `>=`.
- Comparison: the old and new **multisets** of values in a sentence pair. Reordering the same values does not flag. A value or comparator that changes, appears or disappears flags.
- Skipped: numbers inside requirement IDs (`BR-012`), section numbers at a heading's start (`2.1`), list numbering, version strings in front matter, footnote markers.

### 3.4 Requirement IDs (document level)

- ID shape: `^[A-Z]{1,6}(-[A-Z]{1,6})*-\d{1,5}(\.\d+)*[a-z]?$` (`BR-012`, `NFR-10`, `BR-PAY-01`, `FR-1.2`, `UC-07a`).
- Whole-document compare: IDs present in the old text and absent from the new text are flagged once, on the block where the ID used to be. Moving an ID inside the file does not flag.
- Any ID-shaped code counts, minus a built-in look-alike list: `ISO-…`, `UTF-…`, `SHA-…`, `RFC-…`, `CVE-…`, `COVID-…`, `TLS-…`, `ES-…` (ECMAScript), and the Jira / ADO prefixes from `.spec-browser.json` (see the Requirement IDs plan).
- Once the Requirement IDs feature ships, the check switches automatically to **defined IDs only** (any ID that the workspace index knows as defined), with the look-alike list as fallback when the index is still building.

### 3.5 Vietnamese wording

| Kind | Words and phrases |
|---|---|
| Strong (3) | `phải`, `bắt buộc`, `cần phải`, `buộc phải`, `yêu cầu phải`, `cần` (when followed by a verb) |
| Strong negative | `không được`, `không được phép`, `cấm`, `nghiêm cấm`, `tuyệt đối không` |
| Medium (2) | `nên`, `khuyến nghị` |
| Medium negative | `không nên` |
| Weak (1) | `có thể`, `được phép`, `tùy chọn`, `không bắt buộc` |
| Negation | `không`, `chưa`, `chẳng`, `đừng`, `trừ khi`, `ngoại trừ`, `trừ` |

- Matching uses whole-word boundaries for Vietnamese letters (Unicode-aware), longest phrase first: "không được phép" before "không được" before "không".
- `không` inside an obligation phrase is not counted again as a negation.
- `có thể` also means "possibly"; it only counts as an obligation in a sentence that has an actor (same actor rule as English `may`, with `hệ thống`, `người dùng`, `khách hàng`, `quản trị viên`).
- Vietnamese text is NFC-normalised before matching, so differently typed accents compare equal.

## 4. Where the checks run

1. `analyzeSpecDiff` already pairs old/new blocks. For each **modified** block:
   - Prose (paragraph, heading, list, blockquote): split old and new text into sentences (and list items), then pair sentences by word similarity (reuse `wordSimilarity` + LCS). Compare facts per pair. An unpaired old sentence with an obligation = "requirement removed"; an unpaired new one = "requirement added".
   - Tables: per modified row, per changed cell, compare old cell facts with new cell facts. Removed rows: their obligations and IDs count as removed. Added rows: their obligations count as added.
2. Removed blocks: obligations and IDs inside them flag as removed. Added blocks: their obligations flag as added (one combined flag per block, e.g. "3 new obligations", to keep a newly written section readable).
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
- **Grey hint:** "Check meaning" badge (grey, section 3.2), same tooltip pattern; not counted.
- **Exact words:** the `before`/`after` words inside the existing red/green highlights get a stronger outline so the eye lands on them.
- **Jump pill:** "4 sections updated · 2 rule changes" (warning text in red). No extra jump buttons; the normal up/down jump still visits every change.
- **Accept All:** works as today. The red count in the pill is the warning; no confirm dialog.
- **Compare mode** (Version History): same badges; pill reads "6 differences · 2 rule changes".
- **Cite to Chat / Review notes:** citing or noting a flagged block adds a line to the copied text, e.g. `Rule changes: Obligation weakened: MUST → SHOULD; Value changed: 5 days → 10 days`, so the AI sees why it was questioned.
- **Setting:** Settings panel → "Rule-change alerts: On / Off" (default On).

## 6. Accuracy plan

- **Sample edit set:** `ui-core/test/ruleChecks.test.ts` holds a table of real-looking edits (start: ~120 cases, about a third Vietnamese) with the flags each must and must not raise. Groups: obligation (all five changes), lowercase `may` / `có thể` with and without an actor, negation flips and grey hints, values in both number styles and VND, Vietnamese units and multipliers, IDs, look-alikes, harmless rewording, reordering, formatting-only changes (`**MUST**` → `MUST`), tables.
- **Bar to ship:** zero false flags in the "must not flag" group; every case in the "must flag" group caught.
- Real specs from `test-artifacts/` are run through as a smoke test (no flag on unchanged text, none on formatting-only edits).
- Every false alarm reported later becomes a new test case before it is fixed.

## 7. Known limits (shown in the docs and the tooltip footer)

- Catches explicit wording only. "Users confirm the refund" → "Refunds go through automatically" is not caught.
- English and Vietnamese only. Mixed-language sentences work if each phrase is on one of the lists.
- Values written very loosely ("a couple of days") are not compared.

## 8. Work order

1. `diff/ruleChecks.ts`: sentence split, fact extraction, fact compare + the sample edit tests.
2. Hook into `analyzeSpecDiff` (blocks, table rows, removed/added blocks) + engine tests.
3. Rendering: badge, messages, row dot, token outline in `diffUi.ts`; pill count / jump; Accept All guard in `app.ts`.
4. Setting toggle; Cite-to-Chat text; grey hint.
5. Docs: `project-summary.md`, READMEs, CHANGELOG.

Rough size: ~550 lines logic (incl. Vietnamese lists), ~150 lines UI, ~550 lines tests.

## 9. Decisions (2026-12-04)

| # | Question | Decision |
|---|---|---|
| Q1 | Lowercase obligation words | Count them; lowercase `may` / `có thể` only after an actor (3.1, 3.5). |
| Q2 | Which obligation changes flag | All: weakened, strengthened, polarity flipped, removed, added. |
| Q3 | Low-confidence negation rewording | Grey "Check meaning" hint, not counted as a rule change. |
| Q4 | Number formats | English and Vietnamese styles, VND, Vietnamese units and multipliers; ambiguous separators follow the document's style. |
| Q5 | ID removal | Any ID-shaped code minus look-alikes now; defined IDs only once the Requirement IDs index exists. |
| Q6 | Pointers | Outline the exact changed words. No "next rule change" buttons. |
| Q7 | Accept All | Warning only (red count in the pill). |
| Q8 | Cite to Chat | Add the flag messages to cited / noted text. |
| Q9 | Language | English + Vietnamese. |
