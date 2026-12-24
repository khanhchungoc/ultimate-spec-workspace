# Plan: Column mapper (choose the column of each status)

Status: **Proposed** (2026-12-24). Not started.
Related: [spec-board-spec.md](spec-board-spec.md) (Group statuses), [spec-board-mockup.html](spec-board-mockup.html) (working mockup, **Columns** button), [status-columns-from-colours-plan.md](status-columns-from-colours-plan.md) (better defaults).

## 1. Goal

A team can use status words that the app does not know, or can disagree with a default. The user opens **Columns** on the board and moves a status to another column. The board, the sidebar, and the story map follow at once.

This plan builds the window that `spec-board-spec.md` already approves. It does not need the plan for better defaults. If both are approved, build the defaults first, because fewer statuses then need a manual move.

## 2. What exists

| Part | State |
|---|---|
| Setting `specStatuses`, saved for each workspace in VS Code and in the browser | Done |
| Board, List, sidebar icons, progress counts, "Blocked by", and story map use the setting | Done |
| Refresh after the setting changes | Done |
| Window to change the setting | **Missing** |
| Check of the saved values | **Missing** |

## 3. User experience

- A **Columns** button is in the board toolbar, in the Board and List views.
- The window shows **Uncategorized** above three columns: Open, In progress, and Closed.
- It lists each status of the workspace once, with its number of items, such as `QA Passed (4)`. It uses all specs, not only the epic on screen, because the choice applies to the whole workspace.
- `To Do` and `to-do` are one status. The window shows the most frequent spelling.
- **Mouse:** Drag a status to a column.
- **Touch or click:** Select a status, then select a column.
- **Keyboard:** Tab goes to a status. The left and right arrow keys move it. Enter selects it. A screen reader hears "QA Passed moved to Closed".
- **Reset to defaults** puts all statuses back. It takes effect only on **Save**.
- **Save** applies the choice. **Cancel**, Escape, and a click outside change nothing.
- If no item has a status, the window says "No statuses found in these specs."

Items without a status stay in Open. The window does not list them.

## 4. Rules for the saved choice

- Save only the statuses that differ from the default. Later improvements to the defaults then still reach the user.
- A status moved to Uncategorized is saved as `null`.
- Keep saved choices for statuses that no file uses now. A status can return after a branch change. **Reset to defaults** removes them too.
- Ignore a saved value that is not `open`, `progress`, `closed`, or `null`. The default then applies.
- The choice is personal to the user and the workspace. It never changes a spec file.

## 5. Build steps

1. **Logic (`specBoard.ts`):** Add one function that lists the statuses with label, count, and column. Add one function that turns the window's result into the smallest saved setting. Make `columnOf` ignore wrong saved values.
2. **Window (new `ui/specColumns.ts`):** Follow the structure of `ui/specLevels.ts` for focus, Escape, Tab, and the backdrop. Reuse the `sb-dialog` styles, the column icons, and the drag behaviour of the mockup. Show status names as plain text, because they come from files.
3. **Wiring (`boardPage.ts`, `app.ts`):** Add the button and one host callback. Save with `saveSpecSetting`, update the sidebar with `fileBrowser.setSpecState`, then call `refreshSpecs`.
4. **Docs:** Update `README.md`, `README.vi.md`, `packages/ide-ext/README.md`, and the status line of `spec-board-spec.md`.

`packages/ide-ext` and `packages/web` need no code change, because both already store the setting.

## 6. Tests

- **Logic:** spelling variants join, counts are right, only differences are saved, choices for absent statuses stay, reset empties the setting, and wrong saved values are ignored.
- **Window:** move with the arrow keys, move with two clicks, Cancel saves nothing, and a status that contains HTML shows as text.
- **Browser (`e2e/spec-board.web.ts`):** drag an unknown status to Closed and save. The card moves, the progress count changes, the sidebar icon changes, and the choice stays after a reload.
- **VS Code:** drag once by hand in the real webview. The browser tests do not cover it.

## 7. Not included

- New, renamed, or reordered columns. The spec fixes three columns for version 1.
- Drag of a card to change its status. The board stays read-only.
- A mapping shared with the team through a file in the repo.
- A different mapping for each epic or folder.

## 8. Decision for the user

**Empty columns:** `spec-board-spec.md` says that the board hides a column without statuses. The app shows all three columns today.
Recommendation: keep all three visible, because a fixed layout is easier to read. If you agree, change that line in the spec in step 4.
