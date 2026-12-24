# Spec detector: framework gaps and demo refresh plan

Status: Phases 0 to 4 implemented. Not done: GSD Pi `.gsd/`, `.ralph/` and `prd-*` with `tasks-*` pairs, custom Superpowers and Conductor folders, Spec Kit bug reports, and BMAD `after` dependencies.
Research date: 2026-12-24

## Goal

1. The board never shows a wrong status or a false card.
2. The board shows the work that each supported method writes.
3. Each demo matches the current layout of its method.

## Basis

- Detector and demo sources: `main` at `9ea61a2`.
- Detector results come from small sample folders, built from upstream templates and source. They are not copies of real projects.
- Nobody tested the VS Code screens, the browser screens or the live demo pages.

| Method | Upstream version read |
|---|---|
| BMAD | 7.3.0 (`2047f07`), also 6.12.4 and 4.44.3 |
| AWS AI-DLC | 2.12.0 (`eb75b66`), also `v1` branch |
| OpenSpec | 2.4.2 (`cbd4edd`), also 0.23.0 |
| Spec Kit | 1.5.1 (`571736d`), also 0.0.55 and 0.0.90 |
| Kiro | kiro.dev docs, changelog 1.7.43 (the product is closed source) |
| Superpowers | 7.1.0 (`522986d`) |
| GSD | GSD Core 1.25.0 (`4649eb3`), GSD Pi 1.23.0 (`86c1c3b`) |
| Backlog.md | 2.0.6 (`4d10654`) |
| Agent OS, Conductor, CCPM | 3.0.0, `main` 2026-09-01, `main` 2026-11-04 |
| Task Master, Ralph | 0.43.1, `main` 2026-02-01 |

## Rules for every phase

- Keep the detector read-only. It never changes a user file.
- Add each new layout to the framework table in `packages/ui-core/src/specFrameworks.ts` where the table can express it.
- For each gap, add one test case with the input and the expected cards. Write the test first.
- Use invented content in tests and demos. Do not copy text from a real project.

## Phase 0: default "Specs folder" demo

The default demo lives in `packages/web/demo/workspace`.

### 0.1 Remove the sample progress files

- Delete every `progress.md` in the default demo.
- The demo then shows no delivery stages. The detector keeps its support for progress files.
- Update `packages/web/test/demoWorkspace.test.ts`, the demo browser tests and any demo text that names delivery stages.

Done when: the demo folder has no progress file and the tests pass.

### 0.2 Use the `.agent-artifacts` layout for the demo

```text
.agent-artifacts/requirements/
  index.md
  input/index.md
  output/
    index.md
    vision-scope.md
    functional-decomposition.md
    elicitation/<topic>.elicitation.md
    <epic-slug>/
      <epic-slug>.epic.md
      <slug>.elicitation.md
      <NNN>-<slug>/<NNN>-<slug>.us.md
      <screen-slug>.gui.md
      <api-slug>.api.md
      wireframes/
      diagrams/
```

- Move the current sample epics and stories below `.agent-artifacts/requirements/output/`.
- Add the missing sample files: the two index files at the top, the functional decomposition and one discovery note.
- Fix every link and every hard-coded demo path.
- Write invented frontmatter and content.

Tested: the current demo files in this layout give 3 epics and 16 stories. The index, decomposition and discovery files give no card.

Still to check: the web demo and the VS Code tree show a folder whose name starts with a dot.

### 0.3 Support the work-stream layout

```text
.workspace/<work-stream>/specs/
  epics/<epic-slug>.md
  <module>/published/<NNN>-<feature>/<NNN>-<story>.md
  <module>/drafts/<NNN>-<feature>/<NNN>-<story>.md
```

A local check shows that the detector already reads epics, stories, statuses and parents in this layout. The work is to protect this behavior.

- Add a test with invented content and invented frontmatter. Cover published stories, draft stories and the parent link from a story to its epic.
- Expect no card for index files, history files and wireframe folders.
- Decide if files in a subfolder of a feature folder (for example `components/`) are cards. They give no card today.

### 0.4 Read both folders when Git ignores them

Add `.agent-artifacts` and `.workspace` to `KNOWN_SPEC_DIRS` in `packages/ide-ext/src/explorerExclude.ts`. Check the file limit of 2000 for a large work stream.

## Phase 1: wrong results

| ID | Method | Input | Result today | Expected result |
|---|---|---|---|---|
| W1 | OpenSpec | Tasks `- [x] a` and `- [] b` | Done | In Progress, as in upstream `src/utils/task-progress.ts`. Check `[ x]` and `[~]` against the same source. |
| W2 | GSD | Plan with a summary that has `status: halted` | Done | Not Done |
| W3 | BMAD 6 | `epics.md` with `## Epic List` / `### Epic 1:` and a later `## Epic 1:` | Two epics | One epic |
| W4 | BMAD | `*-plan.md` with `type: feature` and no story file | A feature that can take other stories | Attached to its story |
| W5 | BMAD 6 | Retrospective, epic context, `archive-v6/` | Extra epics | No card |
| W6 | BMAD 6 | Two projects in one repo | Duplicate epics and stories | Each story joins the epic of its project |
| W7 | BMAD 6 | `spec-1-1-name.md` build files | Extra features | Part of story 1.1 |
| W8 | Superpowers | Finished plan with unticked boxes | To Do | No status |
| W9 | Superpowers | Plan names its spec in `**Spec:**`, with another topic or a late date. Two plans for one spec. | Extra cards | One card |
| W10 | Superpowers | `.worktrees/` or `.claude/worktrees/` copies | Duplicate cards, if read | No card from a copy |
| W11 | AI-DLC | `memory.md` diaries, `archive/` folder | False or duplicate stories | No card |
| W12 | AI-DLC | Intent `complete` or `archived` in `intents.json` | Open | Closed |
| W13 | Backlog.md | `.backlog/` folder, or `backlog_directory` in `backlog.config.yml` | No cards, or every task is a feature | Same tree as `backlog/` |
| W14 | Kiro | Only optional `[ ]*` tasks are open | In Progress | Done |

W12 and W13 need the host to pass non-Markdown files to the detector. Do that once, and use it for Phase 3 too.

## Phase 2: missing work

| ID | Method | Input | Result today | Expected result |
|---|---|---|---|---|
| M1 | Kiro | Spec folder with `bugfix.md`, `design.md`, `tasks.md` | No card | One card |
| M2 | Kiro | Spec folder with only requirements, design or tasks | No card. The demo `room-approvals` has this fault. | One card |
| M3 | Spec Kit | `spec.md` with `plan.md` or `tasks.md`, no "User Story" heading (lean preset, 0.0.55) | No card | One feature card |
| M4 | Spec Kit | Tasks without `[US1]` tags | Stories have no status | Status from the folder tasks |
| M5 | Spec Kit | All stories Done, feature says Draft | Draft | Status from the stories |
| M6 | OpenSpec | Change folder without `proposal.md` | No card | One card |
| M7 | OpenSpec | Custom schema with other task files | No status | Status from nested `tasks.md` |
| M8 | AI-DLC | Intent without `stories.md` (bugfix, refactor) | No card | One epic for each folder with `aidlc-state.md` |
| M9 | GSD | `project_code` or custom phase folder names | No card | Cards |
| M10 | GSD | `workstreams/<name>/phases/`, `.planning/<project>/phases/`, archived workstreams | No card | Cards |
| M11 | GSD | `PLAN.md` and nested `plans/PLAN-01-x.md` | No card | Cards, as in upstream `src/plan-scan.cts` |
| M12 | GSD | Phase in `ROADMAP.md` without a plan | No card | One feature card |
| M13 | Backlog.md | 1.x finished tasks in `archive/tasks/` | No card | Done cards |
| M14 | CCPM | `epics/archived/` and `epics/.archived/` | No card | Closed epics |
| M15 | CCPM | Titles | "Epic: x", "Task: y" | Title without the prefix |
| M16 | Agent OS | 2.x `spec.md` and `tasks.md`, 1.x `.agent-os/specs/` | No card | Cards |
| M17 | Task Master | `.taskmaster/tasks/task_001.md` | No card | Cards with status |
| M18 | Ralph | `passes: true` in `prd.json` | To Do | Done |
| M19 | Conductor | Status only in `conductor/tracks.md` | Status from `plan.md` only | Status from both |

Lower priority: `.ralph/` layouts, `prd-*` with `tasks-*` pairs, Superpowers legacy `docs/plans/`, a custom Superpowers folder, a custom Conductor tracks folder, GSD Pi `.gsd/`, and Spec Kit bug reports.

## Phase 3: BMAD 7

BMAD 7 writes `_bmad-output/<slug>/tickets/`. A planned story can exist only in `tickets.toml`. The status is in `*-result.md`, or in an older `*-plan.md`.

- Read `tickets.toml`.
- Join result files to stories by the `ticket` value.
- Nest a child initiative below its program.
- Show unticketed `spec-*.md` files.
- Keep tests for BMAD 6 and BMAD 4.
- Then update the BMAD demo to the version 7 layout.

Out of scope: status that lives in an external tracker.

## Phase 4: other demos

| Demo | Change |
|---|---|
| Kiro | Add a bugfix spec, a design-first spec and an optional task. Use the current `tasks.md` shape. |
| Superpowers | Use the current spec and plan templates. Remove the `**Status:**` lines. Show plans as upstream leaves them. |
| OpenSpec | Add `.openspec.yaml`, delta specs and the template headings. Add the missing scenario and `## Capabilities`. |
| Spec Kit | Add `checklists/requirements.md`, the missing template sections, file paths in tasks and the missing phases. |
| AI-DLC | Add `AC1.1.1` IDs, `uuid` and `scope` in `intents.json`, one completed intent and one `memory.md`. |
| GSD | Link to GSD Core. Use `granularity` in the config. Add the `STATE.md` header, summary status, `milestones/` and `quick/` examples. |
| Backlog.md | Use the 2.0 format: `TASK-1`, `parent_task_id`, lowercase milestone files and body section markers. |

## Not planned

Compound Engineering, Trellis, ai-dev-tasks, PRPs, specsmd and spec-kitty work items have their own layouts and are not fully supported. Add them only after Phases 0 to 3.

## Open questions

- Kiro `[-]` and `[~]`: the sources do not agree if `[-]` means in progress or cancelled.
- `docs/plans/spec-board-detection-scenarios.md` is partly out of date. Update or archive it after Phase 2.
