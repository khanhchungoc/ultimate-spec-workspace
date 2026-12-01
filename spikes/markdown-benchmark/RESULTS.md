# Spike 1: Markdown Round-Trip Benchmark Results

Fixture: `fixtures/payment-settlement-spec.md` (139 lines)

| Engine | Case A: No-Op (+/-) | Case B: 1-Word Prose (+/-) | Case C: 1-Cell Table (+/-) |
| :--- | :--- | :--- | :--- |
| TipTap (tiptap-markdown) | +13 / -18<br>A<br>B<br>C | +14 / -19 | +14 / -19 |
| Milkdown (commonmark + gfm) | +44 / -37 | +45 / -38 | +44 / -37 |
| Surgical Section/Table Splice (Fallback) | +0 / -0 | +1 / -1 | +1 / -1 |

## Preservation Checks (Case A)

| Engine | `table-config` comment | `@comment` | `mermaid` fence | `> [!IMPORTANT]` | Task list | HTML diagram link | Escaped `\$0.30` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| TipTap (tiptap-markdown) | FAIL | FAIL | PASS | FAIL | PASS | FAIL | PASS |
| Milkdown (commonmark + gfm) | PASS | PASS | PASS | FAIL | FAIL | PASS | PASS |
| Surgical Section/Table Splice (Fallback) | PASS | PASS | PASS | PASS | PASS | PASS | PASS |
