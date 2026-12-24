# Spec Board: detection scenarios and rule proposal

Status: decisions made, build not started. No code has changed. The current rules are in [spec-board-spec.md](spec-board-spec.md).

## Result

We ran the current detector on 32 repo layouts on 2026-12-24. Five used real files from the framework repos. The other 27 are small samples, written from the framework templates and documents, or from common team habits.

| Result | Count | Scenarios |
|---|---|---|
| Correct | 2 | A1, A2 |
| Partly correct: items, parents, or statuses are missing | 11 | A3, A5, A7, A8, A9, A12, A13, A15, A16, B3, B5 |
| Wrong cards | 4 | A18, B6, B7, B11 |
| Nothing found | 15 | A4, A6, A10, A11, A14, A17, B1, B2, B4, B8, B9, B10, B12, B13, B14 |

Three causes explain most failures:

1. **One file is one item.** Many layouts put all stories in one file, as headings.
2. **Only front matter is read.** Many files write `Status: Done` or `**Epic:** EP-01` as normal text.
3. **Names are too strict.** The detector does not know `epic_id`, `epic.md`, `US-01-login.md`, or `ready-for-dev`.

## Decisions from the review on 2026-12-24

These replace the matching parts of [spec-board-spec.md](spec-board-spec.md).

| Topic | Decision |
|---|---|
| Order | Build detection first, then the sidebar. |
| Specs section | A permanent section at the bottom of the sidebar replaces the **Files / Specs** switch. The user can fold and resize it. It is hidden if the repo has no specs. |
| Default content | All specs in the repo. A picked folder narrows it. One click returns to all specs. |
| Board | The board in the main area follows the picked folder. Children in other folders that link to its items still appear. |
| Outline | It moves from the sidebar to the right panel, at the top of **File info**. In narrow windows, the short outline at the top of the document stays. |
| Folder split | It is not available while the Specs section is open. |
| Folder menu | The option to open a folder as specs appears if the folder has clear specs or weak clues. It does not appear if there are no clues. |
| Unsure detection | Clear specs open directly. With weak clues only, the app asks which subfolders are epics, features, or stories. |
| Memory | The picked folder opens again after a restart. A bookmark is made only if the user asks for one, and it opens the folder as specs. |
| Bugs, spikes, and tasks | They are cards at the story level, with a type label. They count in the progress. |

**Assumption:** "Open" means not folded. If the user folds the Specs section, the folder split is available again.

**CAUTION:** The outline moved to the sidebar on purpose in [deep-tree-and-outline-plan.md](deep-tree-and-outline-plan.md). This decision reverses that choice. Check the result in a narrow VS Code pane before release.

### What detection must return for this

- **A confidence for each item:** clear or weak. Clear means a `type` field, a file ending such as `.us.md`, a known framework layout, or two clues that agree. Weak means one clue, such as only a file name.
- The repo view shows only clear items. The folder menu uses both kinds.
- **The original work type** of each card: story, bug, spike, or task.

### Speed

A right-click must never read files or start detection.

**Measured on 2026-12-24** with invented specs of about 3.5 KB each, in Node, in the cloud container. File reading is not included.

| Markdown files | One detection run |
|---|---|
| 525 | 0.1 s |
| 2,100 | 0.4 to 0.7 s |
| 5,250 | 1.7 to 2.4 s |
| 10,500 | 5.1 to 5.8 s |
| 5,000 notes without specs | 0.1 to 0.2 s |

The time grows faster than the number of specs. Two searches in `specBoard.ts` go through too many items for each item: the choice between items with the same ID (`nearest`), and the search for an epic by its title. Each saved Markdown file also starts a full run, which can freeze the sidebar in a large repo.

Rules for the build:

1. **Menu:** When detection ends, save one summary for each folder: clear, weak, or none, with a count. The right-click only looks up that summary.
2. **First seconds:** If detection is not ready, the menu opens at once without the option. It never waits.
3. **Open a folder as specs:** Filter the items in memory. Do not detect again. Only new level choices from the user start a new run.
4. **Fix the two slow searches in step 1,** before the new clues add work. Use an index for titles and for repeated IDs.
5. **Keep the parsed result of each file.** After a save, parse only the changed file.
6. **Large repos:** Pause between batches of files so that the sidebar still responds.
7. **Weak clues:** Use only the path and the text that is already in memory. Never read a file again for them.

| Action | Limit for 5,000 Markdown files |
|---|---|
| Right-click menu check | 5 ms |
| Open a folder as specs, after detection | 100 ms |
| Update after one saved file | 200 ms |
| Longest pause of the sidebar during detection | 50 ms |

Add a test that fails if the run time for 4 times the files grows by much more than 4 times. A fixed time limit is not reliable on shared test machines. Check the limits by hand in VS Code before release.

### Build order

1. Step 1 below, with confidence and work type. Fix the two slow searches first.
2. Step 2 below: several stories in one file.
3. The sidebar: Specs section, Outline move, folder menu, question for the levels, and bookmark.
4. Step 3 below: layouts with one folder for each spec.
5. Step 4 below, only if users ask for it.

## A. Agile layouts

| # | Layout | Expected | Today |
|---|---|---|---|
| A1 | `epic-01-auth/epic-01-auth.epic.md`, `001-a/001-a.us.md` | 1 epic, 2 stories | Correct |
| A2 | `epics/auth.md`, `stories/login.md` with a "Parent epic" link | 1 epic, 1 story | Correct |
| A3 | As A2, with `**Epic:** EP-01` and `**Status:** Done` as text | Parent and status | Items only |
| A4 | `EP-01-auth.md`, `FT-01-login.md`, `US-01-sso.md` in one folder | 1 epic, 1 feature, 1 story | Nothing |
| A5 | `epics/01-auth/epic.md`, `epics/01-auth/stories/01-login.md` | 1 epic, 2 stories | Stories only |
| A6 | `epics/01-auth/README.md`, `epics/01-auth/story-01-login.md` | 1 epic, 2 stories | Nothing |
| A7 | Epic, feature, and story folders, each with `index.md` | 3 levels | Epic is missing |
| A8 | One file per epic, with `## Story 1.1: Login` headings | 1 epic, 2 stories | Epic only |
| A9 | One file per epic, with a table of stories | 1 epic, 2 stories | Epic only |
| A10 | One `backlog.md` with all epics and stories as headings | 2 epics, 3 stories | Nothing |
| A11 | Jira or ADO fields: `key`, `issue_type`, `summary`, `epic_link` | 1 epic, 1 story | Nothing |
| A12 | `epic_id` and `depends_on`, with an underscore | Parent and dependency | The folder gives the parent. The dependency is lost. |
| A13 | `epic: EP-01`, where the value is an ID | Parent | No parent |
| A14 | The status is the folder: `stories/done/US-01.md` | 2 stories with a status | Nothing |
| A15 | SAFe types: theme, capability, enabler | 4 items | 1 epic |
| A16 | Bugs, spikes, and tasks next to stories | 1 epic, 3 work items | Epic only |
| A17 | Singular folders: `epic/`, `story/` | 1 epic, 1 story | Nothing |
| A18 | `docs/features/dark-mode.md` is a user guide | No items | 2 false features |

## B. Spec-driven frameworks

The board shows only stories as cards. For this reason, **the smallest tracked unit of a framework becomes a story**.

| # | Framework | Where the specs are | Mapping | Status source | Today |
|---|---|---|---|---|---|
| B1 | Spec Kit | `specs/001-name/spec.md`, `plan.md`, `tasks.md` | Folder = feature. `### User Story 1 - Title (Priority: P1)` = story. | `[US1]` checkboxes in `tasks.md` | Nothing |
| B2 | Kiro, cc-sdd, spec-workflow | `.kiro/specs/name/requirements.md`, `design.md`, `tasks.md` (or `.claude/specs/`) | Folder = feature. `### Requirement 1: Title` = story. | Checkboxes in `tasks.md`, with `_Requirements: 1.1_` | Nothing |
| B3 | BMAD v7 | `_bmad-output/initiative-x/tickets/epic-y/tickets/story-z.md` | Same levels. `program` = initiative. | `story-z-result.md`, or the older `story-z-plan.md` | Levels and parents are correct. Story statuses are missing. |
| B4 | BMAD v6 | `planning-artifacts/epics.md`, `implementation-artifacts/1-1-name.md` | `## Epic 1:` and `### Story 1.1:`. The story file adds detail to the same story. | `Status:` line, `sprint-status.yaml` | Nothing |
| B5 | BMAD v4 | `docs/prd/epic-1-name.md`, `docs/stories/1.1.name.md` | The number `1.1` gives epic 1 | Text below `## Status` | Stories without a parent or status |
| B6 | AWS AI-DLC v1 | `aidlc-docs/inception/user-stories/stories.md` | `## Epic 1:` and `### US-CAT-001:` | None for each story | 2 wrong stories: `stories.md` and `personas.md`. Expected: 7 epics, 27 stories. |
| B7 | AWS AI-DLC v2 | `aidlc/spaces/<space>/intents/<date-name>/inception/user-stories/stories.md` | Intent = epic. `US1.1` = story. | `intents.json` for the intent | 1 wrong story: `stories.md` |
| B8 | Superpowers | `docs/superpowers/specs/<date>-name-design.md`, `docs/superpowers/plans/<date>-name.md` | Spec and plan together = one story | `**Status:**` line, then plan checkboxes | Nothing |
| B9 | OpenSpec | `openspec/changes/name/proposal.md`, `tasks.md` | Change = story. `openspec/specs/` describes the current system, so it has no cards. | `changes/archive/` = closed, else checkboxes | Nothing |
| B10 | CCPM | `.claude/epics/name/epic.md`, `001.md` | Epic = epic. Numbered file = story. | `status` field | Nothing |
| B11 | Backlog.md | `backlog/tasks/`, `backlog/completed/`, `backlog/milestones/` | Milestone = epic. Task = story. Task with subtasks = feature. | `status` field | 52 false features, because `type: feature` means a kind of work |
| B12 | GSD | `.planning/ROADMAP.md`, `.planning/phases/01-name/01-01-PLAN.md` | Phase = feature. Plan = story. | Checkboxes in `ROADMAP.md` | Nothing |
| B13 | Agent OS | `agent-os/specs/<date>-name/plan.md` | Folder = story | None | Nothing |
| B14 | Ralph | `tasks/prd-name.md` | PRD = feature. `### US-001: Title` = story. | `prd.json` | Nothing |

Also seen, but not tested:

- **Conductor:** `conductor/tracks/<id>/spec.md` and `plan.md`. In-progress tasks use `[~]`.
- **PlanFS:** `.planfs/epics/EPIC-name.md` and `.planfs/tasks/TASK-001.md`. This is A4 plus A16.
- **Ostler:** `docs/epics/<id>/epic.md` with `story.md` files. This is close to A5.
- **Task Master:** `.taskmaster/tasks/tasks.json`. It has no Markdown source.

## Conditions that can occur in all layouts

- Several frameworks, or an old and a new version, in one repo.
- A monorepo with one `specs` folder in each package. IDs such as `001` repeat.
- The same story in an epic file and in its own file. The board must show one card.
- Templates, commands, and skills of the framework itself, such as `.specify/templates/`, `.kiro/settings/`, and `.claude/commands/`. They must not become cards. Today `speckit.git.feature.md` becomes a feature.
- Files next to a story: plan, design, research, result, review, and retrospective. They must not become cards.
- Archived work. It must be closed, not open.
- Folders that Git ignores. The VS Code file list does not read them until the user opens them, so the board finds no specs there. This comes from the code. We did not test it.
- Text in another language, such as `Trạng thái: Hoàn thành`. IDs, file names, and front matter still work.

## Proposed rules

Add general clues first. Add framework knowledge only for facts that a general clue cannot give.

### Step 1: More general clues

Targets: A3 to A7, A11 to A18, B3, B5, B10, and the false cards.

1. **Field names:** Treat `_`, `-`, and letter case as equal. Add `key`, `issue_type`, `kind`, `summary`, `name`, `epic_link`, `after`, `dependencies`, and `parent_task_id`.
2. **Text fields:** Read `Status:`, `**Epic:**`, `**Priority:**`, and the line below `## Status`. Read them only before the second section, so that normal text does not count. Front matter wins.
3. **Main file of a folder:** Accept `epic.md`, `feature.md`, `story.md`, `index.md`, and `README.md` for a folder directly inside `epics`, `features`, or `stories`.
4. **ID at the start of a file name:** `EP-`, `EPIC-`, `FT-`, `FEAT-`, `US-`, `STORY-`. The file also needs a second clue, such as a status, a parent, or acceptance criteria.
5. **Parent from a value or number:** `epic:` can hold an ID. Story `1.2` belongs to epic `1` in the same folder tree.
6. **Status:** Use the first source that exists: front matter, text field, result file, checkboxes, folder name. No checked box is Open, some are In progress, and all are Closed.
7. **More status words:** `ready-for-dev`, `pending`, `not started` (Open). `built`, `wip`, `verified` (In progress). `complete`, `accepted`, `shipped`, `archived`, `superseded`, `dropped` (Closed). Ignore an emoji or a date around the word.
8. **Fewer false cards:**
   - A file in `features/` needs a second clue.
   - `stories.md`, `epics.md`, `user-stories.md`, and `personas.md` are never one story.
   - If the same folder also uses `type: bug` or `type: chore`, then `type: feature` is a kind of work, not a level.
   - Skip the template, command, and skill folders of the tools.

### Step 2: Items inside one file

Targets: A8 to A10, B1, B2, B4, B6, B7, and B14.

- A heading is an item if it has a level word and a number (`Epic 1:`, `Story 1.1:`, `User Story 1 -`, `Requirement 1:`) or a story ID (`US-001:`, `US1.1:`).
- A row is an item only in a table below a "User Stories" heading with an ID column.
- The heading depth gives the parent.
- If a story also has its own file, join them into one card. The file wins.
- `Requirement 1:` counts only in a spec folder of the Kiro type. Other documents use this heading too.
- **Effect on the app:** Today each card is one file. A card now also needs a place in a file. A click opens the file at that heading.

### Step 3: Layouts with one folder for each spec

Targets: B8, B9, B11, B12, B13, and Conductor.

Use one small table, with one row for each framework: the folder that identifies it, the main file, the level, the files to ignore, and the closed folder. Do not write separate code for each framework.

### Step 4: Status files that are not Markdown

Read `sprint-status.yaml`, `tickets.toml`, `tasks.json`, `prd.json`, and `intents.json`. The app reads only Markdown for the board today, so this step also changes both hosts. Do it only if users ask for it.

## Tests

- Turn each scenario into one small test with the expected levels, parents, and statuses.
- Keep the current tests. A1 and the demo workspace must give the same result as today.
- For each new clue, add one test where the clue must not match.

## Sources

Layouts came from the public repos of Spec Kit, BMAD (v4.44.3, v6.10.0, and the current version), AWS AI-DLC (`v1` branch and `main`), Superpowers, OpenSpec, cc-sdd, claude-code-spec-workflow, CCPM, Backlog.md, GSD, Agent OS, Ralph, Conductor, PlanFS, and Task Master, read on 2026-12-24. Ostler came from its PyPI page.
