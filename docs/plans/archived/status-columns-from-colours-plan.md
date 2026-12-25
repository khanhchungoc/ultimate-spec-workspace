# Plan: Better default columns from the status colours

Status: **Implemented** (2026-12-24). Section 1 describes the app before this change.
Related: [spec-board-spec.md](../spec-board-spec.md) (Step 3: Group statuses into columns), [column-mapper-plan.md](column-mapper-plan.md) (the window to change columns).

## 1. Result of the check

The app has two separate lists of status words.

| List | Purpose | Words | Place |
|---|---|---|---|
| Status colours | Colour of the status pill in the file metadata and in the board header | 112 | `STATUS_TONES` in `packages/ui-core/src/markdown/renderer.ts` |
| Default columns | Column of a story | 63 | `DEFAULT_STATUSES` in `packages/ui-core/src/specBoard.ts` |

- 71 words have a colour but no column. Examples are `Merged`, `QA`, `Needs Review`, and `Paused`. Their stories go to **Uncategorized**.
- 23 words have a column but no colour. Examples are `New`, `Refinement`, and `UAT`. Most of these gaps are harmless.
- The two lists compare text differently. `✅ Done (2026-01-01)` goes to Closed, but its pill is gray.

**Decision: use the words, not the colours.** A colour does not identify one column:

| Colour | Why it cannot set the column |
|---|---|
| Green | `Done` is Closed, but `Approved` and `Ready` are Open, and `Verified` is In progress. |
| Red | `Blocked` is In progress, but `Cancelled` is Closed. |
| Amber | `Draft` is Open, but `On Hold` is In progress. |
| Blue | `In Progress` is In progress, but `Open` is Open. |

CAUTION: Do not map green to Closed. An approved story without any work would count as closed, and the progress count would be wrong.

## 2. Change

### Add 69 words to the default columns

| Column | New words |
|---|---|
| Open (28) | Drafting, Outline, Sketch, Discovery, Exploring, Waiting, RFC, Scheduled, Queued, Upcoming, Deferred, Postponed, On Ice, Icebox, Triage, Needs Triage, Needs Info, Awaiting Approval, Needs Approval, Triaged, Assigned, Reopened, Signed, Final, Finalized, Ratified, Adopted, Greenlit |
| In progress (36) | Progress, Working, Developing, Implementing, In Dev, Under Review, Reviewing, Peer Review, QA Review, Design Review, Ready for Review, Needs Review, Pending Review, Awaiting Review, Needs Changes, Changes Requested, Test, In Testing, QA, Validating, Verifying, Staging, Canary, Rolling Out, Hold, Paused, Snoozed, Fixed, Merged, Passed, Certified, Failed, Broken, Stalled, Stuck, At Risk |
| Closed (5) | Live, GA, Launched, Delivered, Declined |

The new words follow the groups that exist today:

- An agreement (`Final`, `Ratified`) is Open, as `Approved` is.
- Built work that is not released (`Merged`, `Fixed`) is In progress, as `Implemented` is.
- Paused work is In progress, as `On Hold` is.

`Overdue` and `Error` stay in Uncategorized. They do not say if work has started.

No word moves from its present column. The colours stay the same.

### Compare text in one way

- `statusTone` uses `statusKey` from the board. The pill then ignores emoji and a date in brackets, as the board does.
- Put `statusKey` in a small shared file. The board file must not import the renderer, because the renderer brings in the Markdown libraries.
- `priorityTone` keeps its present text rule, because it uses the first word of the value.

## 3. Effects to check

- **Blocked marks:** A story in In progress shows "Blocked by" if its dependency is open. Some stories that leave Uncategorized can now show this mark. A dependency in Closed no longer blocks.
- **Progress counts and the story map on Home:** Both use the same columns, so their numbers can change.
- **Spec frameworks:** For framework files such as OpenSpec, checked task boxes set the status, unless the written status is already In progress or Closed. A file with `Merged` and all boxes checked shows as Done today. With the new words, it shows as In progress, because the written status then wins. Add a test for this case.
- **Status folders:** A folder such as `stories/done/` gives its files a status. The new words do not do this. Otherwise a feature in `features/discovery/index.md` would disappear from the board.
- **Saved choices:** A saved choice in `specStatuses` still wins over the default.

## 4. Steps

1. Move `statusKey` to the shared file, and use it for the board and the colours.
2. Add the words to a second list, `MORE_STATUSES`, which the folder rule does not use.
3. Update the default groups in `spec-board-spec.md`.

## 5. Tests

- Each word with a colour has a column, except `Overdue` and `Error`. This test stops the two lists from drifting apart again.
- `✅ Done (2026-01-01)` has a green pill and is in Closed.
- `Abandoned` and `Not blocked` stay gray. The existing colour tests pass without changes.
- The existing board, framework, and story map tests pass.

## 6. Not included

- New colours for the 23 gray words.
- One merged list for colour and column. The two answers differ too often, so the test in section 5 is the simpler guard.
