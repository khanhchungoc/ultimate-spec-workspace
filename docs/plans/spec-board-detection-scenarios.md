# Spec Board: detection scenarios

This file is the evidence: the layouts, and what the detector found on 2026-12-24. The decisions, rules, and build steps are in [spec-board-detection-plan.md](spec-board-detection-plan.md).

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

## Sources

Layouts came from the public repos of Spec Kit, BMAD (v4.44.3, v6.10.0, and the current version), AWS AI-DLC (`v1` branch and `main`), Superpowers, OpenSpec, cc-sdd, claude-code-spec-workflow, CCPM, Backlog.md, GSD, Agent OS, Ralph, Conductor, PlanFS, and Task Master, read on 2026-12-24. Ostler came from its PyPI page.
