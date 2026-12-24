# Plan: Better spec detection and a permanent Specs section

Status: phases 1 to 5 are built. Phase 6 (YAML, TOML, and JSON status files) is not built.

- **Evidence:** [spec-board-detection-scenarios.md](spec-board-detection-scenarios.md) has the 32 tested layouts. This plan uses its numbers, such as A3 and B1.
- **Current rules and design:** [spec-board-spec.md](spec-board-spec.md). If the two files disagree, the design file is newer.

## Goal

1. The board finds epics, features, and stories in most agile and spec-driven repos, not only in our own layout.
2. The user can browse files and specs at the same time.
3. Both stay fast in large repos.

## Decisions

| Topic | Decision |
|---|---|
| Order | Build detection first, then the sidebar. |
| Specs section | A permanent section at the bottom of the sidebar replaces the **Files / Specs** switch. The user can fold and resize it. It always shows, also in a repo without specs, and it starts open. If the user folds it, it stays folded. |
| Default content | All specs in the repo. A picked folder narrows it. One click returns to all specs. |
| Board | The board in the main area follows the picked folder. Children in other folders that link to its items still appear. |
| Outline | It moves from the sidebar to the right panel, at the top of **File info**. In narrow windows, the short outline at the top of the document stays. |
| Folder split | It is not available while the Specs section is open and has specs. An empty Specs section does not block it. |
| Folder menu | **Open as Specs** appears if the folder has clear specs or weak clues. A folder with Markdown files but no clues shows **Set Up as Specs…**. A folder without Markdown files shows no option. |
| Unsure detection | Clear specs open directly. With weak clues only, the app asks which subfolders are epics, features, or stories. |
| Loading | If detection is not ready, the menu opens at once and shows a loading row. |
| Memory | The picked folder opens again after a restart. A bookmark is made only if the user asks for one, and it opens the folder as specs. |
| Bugs, spikes, and tasks | They are cards at the story level, with a type label. They count in the progress. |

## Phases

Each phase is one pull request. A merge to `main` publishes a new version, so each phase must be complete and useful alone.

| Phase | What the user gets | Size | Scenarios that it targets |
|---|---|---|---|
| 1. Speed | No visible change. Large repos stop freezing after a save. | Small | None |
| 2. General clues | More layouts work, with fewer false cards | Medium | A3 to A7, A11 to A14, A16, A18, B3, B5, B10, and the wrong cards in B6, B7, and B11 |
| 3. Items inside one file | Spec Kit, Kiro, AI-DLC, BMAD v6, and backlog files work | Large | A8 to A10, B1, B2, B4 to B7, B14 |
| 4. Specs section | Files and specs together, folder menu, loading row, bookmark | Large | A15, A17, and other weak clues |
| 5. One folder for each spec | OpenSpec, Superpowers, Backlog.md, GSD, Agent OS, and Conductor work | Medium | B8, B9, B11 to B13 |
| 6. Other status files | Status from YAML, TOML, and JSON files. Only if users ask. | Medium | Better status for B3, B4, B7, B14 |

---

## Phase 1: Speed

### Why

Measured on 2026-12-24 with invented specs of about 3.5 KB each, in Node, in the cloud container. File reading is not included.

| Markdown files | One detection run |
|---|---|
| 525 | 0.1 s |
| 2,100 | 0.4 to 0.7 s |
| 5,250 | 1.7 to 2.4 s |
| 10,500 | 5.1 to 5.8 s |
| 5,000 notes without specs | 0.1 to 0.2 s |

The time grows faster than the number of specs. Each saved Markdown file also starts a full run.

### Changes

All changes are in `packages/ui-core/src/specBoard.ts` and `specSource.ts`. The results must stay the same.

1. **Same ID in many folders** (`nearest`): Today it compares all items that share the ID. Use an index by ID, level, and folder, and walk up from the current file.
2. **Epic title** (`answers`): Today each item goes through all items. Use an index of epic titles.
3. **Folders without a main file** (`findFolderItems`): Today it goes through all items for each folder. Calculate the highest level inside each folder once.
4. **Two or more equal answers** (`single`): Stop early if the lowest level has more than one item, because there is no answer then.
5. **Parsed files:** Keep the parsed fields and links of each file in `specSource.ts`. Parse a file again only if its text changed.
6. **Pauses:** Parse each batch of 200 files directly after it is read, so that the sidebar can respond between batches.
7. **Picked folder:** Move the folder filter out of detection into its own function. A new folder then needs no new detection.

### Limits

| Action | Limit for 5,000 Markdown files |
|---|---|
| Check for the right-click menu | 5 ms |
| Open a folder as specs, after detection | 100 ms |
| Update after one saved file | 200 ms |
| Longest pause of the sidebar during detection | 50 ms |

If the linking of parents alone takes more than 50 ms, split it into batches too.

### Tests

- Run the old and new detector on the same invented repos and the demo workspace. The results must be equal. This is a one-time check, not a permanent test.
- Add a permanent test: 4 times the files must not take much more than 4 times as long. Do not use a fixed time, because test machines differ.
- Add a test that a second run after one change parses only one file.

### Done when

All current tests pass without edits, and the limits are met in Node.

---

## Phase 2: General clues

### 2.1 Field names

- Ignore letter case, spaces, `-`, and `_` in field names. `epic_id`, `epicId`, and `epic-id` are the same.
- Accept these other names. The first name in each row wins.

| Field | Also accept |
|---|---|
| `type` | `issue_type`, `work_item_type`, `kind` |
| `id` | `key` |
| `title` | The first heading, then `summary`, then `name` |
| `parent` | `parent_id`, `parent_key`, `parent_task_id` |
| `epic-id` | `epic_key`, `epic_link`, and `epic` with an ID or path. The same applies to `feature` and `initiative`. |
| `depends-on` | `dependencies`, `after` |

- A parent value can also be the name of the parent's file or folder, such as `parent: epic-cart` in BMAD.

### 2.2 Status, priority, and parent as normal text

- Read only these labels: Status, Priority, Epic, Feature, Initiative, Parent.
- Accept `Status: Done`, `**Status:** Done`, `- **Status**: Done`, a table row `| Status | Done |`, and several labels on one line with `|` between them.
- Read them only above the first `##` heading. One exception: the first line below a heading with the exact name `Status` or `Priority`.
- Front matter wins over text.
- Do not read dependencies from normal text.

### 2.3 Main file of a folder

For a folder directly inside `epics`, `features`, `initiatives`, or `stories`, use the first file that exists:

1. The file with the name of the folder (today's rule).
2. The file with the name of the level, such as `epic.md`.
3. `index.md`.
4. `README.md`.

`epics/README.md` itself is still not an epic. If the main file has a general name, take the ID from the folder name.

### 2.4 File names and headings

- **ID at the start of the name:** `EP-`, `EPIC-`, `FT-`, `FEAT-`, `FEATURE-`, `US-`, `STORY-`, `INIT-`, then a number.
- **First heading:** `# Story 1.1: Setup`, `# Epic 1 Foundation`.
- Each of these is one clue. The file becomes a card only with a second clue:
  - A status, priority, parent, or ID field.
  - An "Acceptance criteria" heading.
  - The text "As a … I want …".
  - A file name and a first heading that agree.
  - Another file in the same folder with the same kind of ID.
- **Numbered files** such as `001.md`, directly next to the main file of an epic or feature, are stories if they have a status (CCPM).
- Story `1.2` belongs to epic `1`, if the nearest folders have exactly one epic `1`. This is the weakest parent clue.
- Remove the level and number from titles. `Story 1.1: Setup` becomes "Setup" with the ID `1.1`.

### 2.5 Status

Use the first source that exists:

1. Front matter.
2. Text label.
3. BMAD result file: `story-x-result.md`, then `story-x-plan.md`. It must have a `ticket` field.
4. Status folder, such as `stories/done/`.
5. Checkboxes in the story file: none checked is To Do, some are In Progress, all are Done.

More status words:

| Column | New words |
|---|---|
| Open | Ready for dev, Pending, Not started |
| In progress | WIP, Built, Verified |
| Closed | Complete, Accepted, Shipped, Archived, Superseded, Dropped |

Ignore an emoji, and text in brackets at the end. `✅ Done (2026-01-01)` is Done.

### 2.6 Work types

- `bug`, `defect`, `spike`, `task`, `chore`, and `enabler` become cards at the story level. The item keeps its type.
- They count only if the repo also has an initiative, epic, feature, or story. A single note with `type: task` must not turn the board on.
- `program` is an initiative. `capability` is a feature.
- Show the type as a small gray word on the card and in the List view. A normal story shows no word.
- **`type: feature` as a kind of work:** If the same folder also has `type: bug`, `chore`, `enhancement`, or `refactor`, and no story, then `feature` is not a level.

### 2.7 Fewer false cards

- A file directly in `features/` needs a second clue from section 2.4, or a link to an epic, or stories below it. This removes user guides such as `docs/features/dark-mode.md`.
- `stories.md`, `epics.md`, `features.md`, `user-stories.md`, `personas.md`, and files that start with these names are never one story.
- A file next to a story is not a card if its name is the story name plus `-plan`, `-design`, `-research`, `-result`, `-review`, `-analysis`, `-notes`, `-tasks`, `-progress`, or `-retrospective`.
- Skip the folders of the tools: `templates/`, `.github/`, `.specify/`, `.kiro/settings/`, `.kiro/steering/`, `_bmad/`, `.bmad-core/`, and the `commands`, `skills`, `agents`, `rules`, `prompts`, and `hooks` folders inside a hidden tool folder.
- The user's own folder setup wins over all rules in this section.

**CAUTION:** The new rule for `features/` can remove cards that users see today. A feature file with only a title and normal text is no longer a card. In phase 4, the user can bring it back with **Open as Specs**.

### 2.8 Folders that Git ignores

Today, the VS Code file list does not read a folder that Git ignores until the user opens it. This keeps folders such as `node_modules` and build output fast. The code assumes that specs are always kept in Git. That is not always true: GSD has a setting that keeps `.planning/` out of Git.

- Always read these folders, even if Git ignores them: `.planning`, `.kiro/specs`, `.claude/epics`, `.claude/specs`, `_bmad-output`, `aidlc-docs`, `aidlc/spaces`, `openspec`, `agent-os/specs`, `conductor/tracks`, `docs/superpowers`, `specs`, `.taskmaster`, and `backlog`.
- If Git ignores the parent, such as `.claude`, read only the spec folder inside it.
- Inside these folders, still skip `node_modules`, `dist`, and the other names on the current skip list.
- A folder that the user excluded in the VS Code search settings stays closed.
- Read at most 2,000 files in each ignored spec folder. If there are more, leave the folder closed, as today.
- Changes in these folders update the board, as in all other folders.
- The change is in one place: `makeLazyDirMatcher` in `ide-ext/src/explorerExclude.ts`. The file list and the change watcher both use it. The web app does not use Git ignore rules, so it needs no change.
- **Tests:** An ignored `.planning` folder is read. An ignored `dist` folder is not. With an ignored `.claude`, only its spec folder is read. An excluded folder stays closed.

### Code

- `specBoard.ts`: rules, `kind` on `SpecItem`, and a new parent reason `number`.
- `boardPage.ts`: type word, and the hint text for the new parent reason.
- `spec-board-spec.md`: replace "Detection rules" with the new rules in the same pull request.

### Tests

- One small test for each scenario of this phase, with levels, parents, and statuses.
- For each new clue, one test where it must not match.
- The demo workspace must give the same items, parents, and statuses as today.

### Done when

The scenarios of this phase give the expected result. B6, B7, and B11 show no wrong cards. They can still be empty.

---

## Phase 3: Items inside one file

### Rules

A heading is an item in these cases:

| Heading | Level |
|---|---|
| `Epic 1: Title` | Epic |
| `Feature 1: Title` | Feature |
| `Story 1.1: Title`, `User Story 1 - Title (Priority: P1)` | Story |
| `US-001: Title`, `US-CAT-001: Title`, `US1.1: Title` | Story |
| `Requirement 1: Title` | Story, only in a folder that has `requirements.md` and also `design.md` or `tasks.md` |

- **Parent:** The heading above with a higher level. If there is none, the file itself.
- **The file itself:** `spec.md`, `requirements.md`, and `prd-*.md` become a feature if they contain stories. The folder or file name gives the ID and title. For AI-DLC v2, the intent folder is the epic.
- **Table rows:** A row is a story only below a "User Stories" heading, in a table with an ID column. Read the Status and Priority columns if they exist.
- **Status:** A label directly below the heading. Else the checkboxes in `tasks.md` of the same folder: `[US1]` for Spec Kit, `_Requirements: 1.1_` for Kiro. Else the checkboxes below the heading.
- **Not items:** Headings in code blocks, comments, and quotes. A "Story" heading without a number or ID. Placeholder titles such as `[Brief Title]` or `{{story_title}}`.
- **One story in two places:** If a story file has the same ID as a heading, and the same epic, show one card. The file gives the title, status, and click target. The heading gives the parent if the file has none.

### Effect on the app

Today, one card is one file, and the app uses the file path as the card's key. This changes:

- `SpecItem.key` becomes the path plus the heading for such items. `SpecItem.path` stays the file. A new field holds the heading.
- **WARNING:** Never read the path out of the key, because a file name can contain `#`. Use `path` in all places. Check `app.ts` (board clicks, search results, visuals, change marks), `specView.ts` (`findDeletedSpecs`), `specTree.ts`, and the `openBoard` message of the extension.
- A click opens the file at the heading. The app already supports this for outline links.
- **Change marks:** If a file has several items, only the top item of that file shows the mark. The app does not know which story changed.
- **Visuals:** An item inside a file shows only the visuals below its own heading.
- **Deleted stories:** A heading that disappears from a file goes away at once, without the five-second fade.
- If a heading is renamed, the card gets a new key. A saved selection on that card then goes back to **All specs**.

### Tests

- The real AI-DLC v1 sample: 7 epics and 27 stories. Use a short copy with the same structure, because the original text belongs to that project.
- Spec Kit, Kiro, BMAD v4 and v6, Ralph, and one backlog file.
- One story in two places, equal headings in one file, and headings in code blocks.
- Browser test: a click on a card opens the file at the right heading, and Back returns to the board.

### Done when

The scenarios of this phase give the expected result, and the speed limits of phase 1 are still met.

---

## Phase 4: Specs section in the sidebar

### Layout

```
+---------------------------+
| Search                    |
| Files                     |
|   ...                     |
+== drag to resize =========+
| v Specs   payments  x     |   x returns to all specs
|   Epic 1        2/5       |
|     Story 1.1             |
+---------------------------+
| > Bookmarks               |
+---------------------------+
```

- The section uses the place and behavior of the Outline section today: a title row, fold, resize, and saved height.
- The first height is half of the free space. The user can drag the divider up until the section fills all of it. The filter row, the divider, and the title rows stay visible, so the user can always drag back.
- The search field filters files. The Specs title row has a small search icon that filters specs.
- The title row shows the picked folder. The **x** returns to all specs.
- If the section is open, **Open in Split View** is not in the folder menu. If a folder split is open and the user opens Specs, the split closes. The app keeps its folder, and shows it again when Specs is folded.
- The **Files / Specs** switch goes away. A user whose saved mode is Specs gets the section open. All other users also get it open the first time.

### Outline

- Move `outlinePane.ts` from the file list to the top of **File info** in the right panel. Keep its fold and height settings.
- Check that the current heading still follows the scroll position.
- **CAUTION:** The outline moved to the sidebar on purpose in [deep-tree-and-outline-plan.md](deep-tree-and-outline-plan.md). This plan reverses that choice. Check the result in a narrow VS Code pane before release.

### Open as Specs

When detection ends, the app saves a summary for each folder: clear, weak, or none, with the number of items. **The right-click only reads this summary. It never reads files and never starts detection.**

| State | What the menu shows |
|---|---|
| Clear specs | **Open as Specs** |
| Weak clues only | **Open as Specs…**. The app asks for the levels. |
| No clues, but Markdown files | **Set Up as Specs…**. The app asks for the levels. |
| No Markdown files | No option |
| Detection is running | A gray row with a small spinner: **Looking for specs…** |
| Detection failed | **Look for Specs Again** |
| The folder is not read yet, because Git ignores it | **Look for Specs**. A click reads the folder and shows the loading state. The right-click alone reads nothing. |

- The loading row keeps its place. When detection ends, it changes to the correct option in the open menu. If the folder has no Markdown files, it changes to a gray **No specs found**, so the menu does not jump under the pointer.
- The spinner has a text label for screen readers. It does not move if the user turned off animations.
- The menu for the picked folder shows **Show All Specs**.

**Clear or weak:** An item is clear if it passes the rules of phases 2 and 3. A file is weak if it has only one clue, for example a name such as `US-01-sso.md`, a singular folder such as `story/`, or a type such as `theme`. The section and the board show weak items only below the picked folder.

### Specs section in a repo without specs

- The section is open the first time, so that users learn that it exists. It is only as high as its content.
- It shows **No specs found** and a **Set up specs…** button. The button opens the window for the levels, for the whole repo.
- If the user folds the section, it stays folded in that workspace, also after a restart.
- When the first specs appear, the section shows them. If it is folded, it stays folded.

### Loading in the Specs section

- During the first search, show the section at once with **Looking for specs…** and a spinner.
- During later updates, keep the old list on screen. Do not show the spinner for them.
- If reading fails, show a short message with **Try again**. Never leave a spinner on screen.

### Question for the levels

- A small window lists the subfolders with weak clues, the number of files, and two example names.
- The user selects Epics, Features, Stories, or Ignore for each one. The app fills in its best guess.
- A live count shows the result, such as "2 epics, 9 stories".
- The answer goes into `specFolders.levels`, which exists already. It is personal and applies to one workspace.
- The app does not ask again for the same folder. **Change levels…** in the section's menu opens the window again.

### Memory and bookmarks

- The picked folder goes into `specFolders.roots`, which exists already. The sidebar and the board both read it.
- If the picked folder no longer exists, show all specs and remove the setting.
- The menu of the section has **Bookmark**. The bookmark gets a new optional field that says "open as specs". One folder can have a normal bookmark and a specs bookmark.
- Old versions of the app ignore the new field and open the folder in the file list.

### Code

| Part | File |
|---|---|
| Section, split rule, loading state | `ui/fileBrowser.ts`, `ui/specTree.ts` |
| Folder menu and loading row | `ui/fileManage.ts` |
| Folder summary, clear or weak | `specBoard.ts`, `specSource.ts` |
| Outline | `ui/outlinePane.ts`, `ui/app.ts` |
| Level window | New file `ui/specLevels.ts` |
| Bookmark | `bookmarks.ts`, `ui/bookmarksPane.ts`, `ui/app.ts` |
| Saved settings | `adapter.ts`, `ide-ext/src/workspaceBookmarks.ts`, `web/src/webAdapter.ts` |

### Tests

- **Menu:** Each row of the state table. The row changes in an open menu. A right-click causes no file read.
- **Section:** Fold, resize, restart, missing folder, and a workspace that gets its first spec while it is open.
- **Split:** It closes when Specs opens and returns when Specs folds.
- **Bookmark:** Both kinds for one folder, and an old bookmark without the new field.
- **Keyboard and screen reader:** Section title, menu, and level window.
- **Browser check:** Light and dark themes, a narrow pane, and a check that no errors appear in the console.

### Done when

The user can right-click a folder, open it as specs, browse files above it, restart, and see the same state. The speed limits are met in VS Code, measured by hand on a repo with 5,000 Markdown files.

---

## Phase 5: One folder for each spec

One small table describes the frameworks. No framework gets its own code.

| Framework | Found by | Epic or feature | Story | Status |
|---|---|---|---|---|
| OpenSpec | `openspec/changes/` | None | Each change folder, main file `proposal.md` | `archive/` is closed, else `tasks.md` |
| Superpowers | `docs/superpowers/specs/` and `plans/` | None | Each spec. A plan with the same date and name joins it. | Text label, else the plan |
| Agent OS | `agent-os/specs/` | None | Each folder, main file `plan.md` | None |
| Conductor | `conductor/tracks/` | None | Each track folder, main file `spec.md` | `plan.md`, with `[~]` as in progress |
| GSD | `.planning/phases/` | Phase folder is a feature | Each `*-PLAN.md` | A `*-SUMMARY.md` with the same number means done |
| Backlog.md | `backlog/config.yml` or `backlog/tasks/` | Milestone is an epic. A task with subtasks is a feature. | Each task | `status` field |

- An approved Superpowers spec is Open, not Closed. It means that the design is agreed, not built.
- `openspec/specs/` describes the current system. It has no cards.
- Backlog.md archives and drafts are not cards.

**Test before release:** Run the detector on the public repos of OpenSpec, Superpowers, and Backlog.md, and check 20 cards of each by hand.

---

## Phase 6: Other status files, only if users ask

`sprint-status.yaml`, `tickets.toml`, `tasks.json`, `prd.json`, and `intents.json`. The board reads only Markdown today, so this also changes the file reading in VS Code and in the web app.

---

## Risks

| Risk | What we do |
|---|---|
| New rules create false cards | Two clues are necessary for weak names. Each rule has a test where it must not match. |
| Users lose cards that they see today | Compare the demo workspace and a real repo before and after phase 2. Name the `features/` change in the release notes. |
| Users miss the Outline | The short outline in the document stays. Check narrow panes. |
| More rules make detection slower | Run the speed test in each phase. |
| An ignored spec folder with an unusual name is not found automatically | The user can right-click it and select **Look for Specs** (phase 4). |
| VS Code runs detection two times: in the sidebar and in the page | Not solved in this plan. Phase 1 makes each run shorter. |

## Checks for each phase

- During work: the unit tests of `ui-core`, and one browser test for the changed screen.
- Before the merge to `main`: `npm test`, `npm run build`, and `npm run test:e2e`.

## Points to confirm in the review

These are my choices. Change them if you disagree.

1. The menu text is **Open as Specs**.
2. If the menu is open and the folder has no Markdown files, it shows a gray **No specs found** row.
3. A file in `features/` needs a second clue, so some current cards can go away.
4. In a file with several stories, only the top item shows the change mark.
