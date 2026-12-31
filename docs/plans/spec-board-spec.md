# Spec Board: initiatives, epics, features, and stories on one board

Status: approved. Build steps 1 to 3 and the List view are done. The column setup is also done. The board and the file view are now one spec page with the tabs **Board**, **List**, and **Spec**. The Overview tab and the folder picker are not built yet. Mockup: [spec-board-mockup.html](spec-board-mockup.html)

**Planned changes:** [spec-board-detection-plan.md](spec-board-detection-plan.md) has the decisions behind this design.

## Goal

Show the initiatives, epics, features, and user stories of a repo on a board, as Jira and Azure DevOps (ADO) do. The board reads the Markdown files that already exist. It needs no new metadata.

## Decisions

| Topic | Decision |
|---|---|
| Editing | The board is read-only in version 1. It never writes to a spec file. |
| Setup | The folder setup is personal to each user and workspace. It adds no file to the repo. |
| Parent links | Links between files are a main clue, together with parent fields and folders. |
| Folders | The user picks the highest folder. The board detects the levels and children below it. |
| Levels | The board supports four levels: initiative, epic, feature, and story. A level appears only if the board finds it. |
| Columns | Version 1 has three fixed columns: Open, In progress, and Closed. The user drags statuses between them. Statuses without a column appear in **Uncategorized**. |
| Identity | The file path identifies an item, not its ID. Duplicate IDs are allowed. |
| Sidebar | The file sidebar gets a **Specs** section below the files. It shows the hierarchy. The section also shows if there are no specs. |
| Layout | The main area shows one item at a time. An item with items below it has the tabs Board, List, and Spec, and Files if its folder has files. The board never puts a box inside another box. |
| Item view | An item with a file has one spec page: a read-only header and its tabs. A click on a story card shows the preview sheet first. **Open** in the sheet opens the page. There is no **View** button. |

No sample repo has initiative or feature files. The rules for these two levels are assumptions.

CAUTION: Do not add drag-to-change-status without a new review. Many stories link to ADO work items. A local change could make the file and ADO disagree.

## User experience

### Open the board

- The main way in is the **Specs** section in the file sidebar.
- The Home page also has a **Board** link if the workspace has specs. VS Code has the command **Ultimate Spec Explorer: Board**.
- The board opens in the main area. Back and Forward work as they do for the Search page. The board of each item is a separate step in the history.

### Sidebar: files and the Specs section

- The files stay on top. The **Specs** section is below them and above **Bookmarks**, in VS Code and in the web app.
- The title row folds the section. It also shows the picked folder, **Show all specs**, and a button that fills the sidebar with specs. A menu has **Collapse all items**, **Bookmark folder**, and **Change levels**. The section has no search of its own, because the board has one.
- The user can change the height with the pointer or with the Up and Down arrow keys. The fold state and the height are saved for each workspace.
- The default height is half of the free space. If the user presses the button, or drags the section over the whole file list, the files fold into a **Files** title row at the top. A click on that row, or on the button, brings the files back at the last height. This state is saved.
- The section always shows, and it is open by default. If the user folds it, it stays folded, also after a restart and when the first specs appear. An old saved sidebar mode gives an open section.
- **Files** is the file list, with normal file and folder icons. Only the Specs section shows the icon of each level.
- **The section** shows initiatives, epics, features, and stories, each below its parent. The hover hint of an item with children shows its closed stories, such as "2 of 5 closed". Each row has one line, whatever the user selected for the file names. A long name ends in "…".
- **IDs:** Each item shows its ID in small gray text. The ID is always before the title, on the same line. If a level has IDs longer than 8 characters, show only the last part. For example, `ep-00-lib-002` becomes `002`, also if another epic ends in `002`. The full ID is in the hover hint and below the page title. Sort and search use the full ID.
- **No specs found:** The section is only as high as its content. It shows **No specs found** and **Set up specs…**. A workspace without Markdown files has no button.
- **Open as Specs:** The folder menu shows it for a folder with specs. It narrows the section and the board to that folder. **Show All Specs** removes the choice. A folder with weak clues only has **Open as Specs…**. A folder with Markdown files and no clues has **Set Up as Specs…**. A folder without Markdown files has no entry. A folder that is not read yet has **Look for Specs**.
- **Loading:** The section shows a spinner on the first load. The old list stays during updates. An error has a **Try again** button.
- **Main area:** The **All specs** row opens the board of all specs. Folding the section changes only the sidebar.
- **Split view:** An open split hides while the section is open and has specs. It comes back when the section folds. The folder menu has no **Open in Split View** during that time.
- **Bookmarks:** A folder can have a normal bookmark and a bookmark that opens it as specs. The second one has its own icon and the word **Specs**.
- **Click:** An initiative, epic, or feature opens its board. A story opens its file. A story inside a file opens the file at its heading. In VS Code, it opens in the tab of the board, if there is one, so Back returns to the board. If the file is open in another tab, VS Code goes to that tab. The area from the arrow to the end of the icon only opens or closes the branch.
- **Folder of the item:** A click on an item or one of its files goes into the folder of the item in the file list above. For a file, this is its parent folder. **All specs** and the groups have no folder, so the file list stays. The view of changes and a filter stay on.
- **Item folders:** If an initiative, epic, feature, or story has a folder of its own, the other files and subfolders in it show below the item, in the sidebar and in the List tab. These files are no stories, so they do not count in the progress. Files in the folder of a story belong to the story, not to its epic. Other specs, hidden files, and folders that hold two specs of the same level directly do not show this way.
- **Files on the board:** A card shows a button with the file count, such as **3 files**. A click lists all files. The page of an item has a **Files** tab with the same count. Stories, and the files in their folders, do not count in the files of a parent.
- **Change levels:** The window shows the folders as a tree with short names. Story folders side by side are one row, named after the folder above them. A long list starts with only the likely folders open.
- **Many specs:** A drag changes only the height. The rows are drawn again only if they changed, and the browser skips the rows that are out of sight. The first scan reads three batches of files at the same time.
- **Same behavior:** An initiative, epic, and feature behave the same. Each one has a sidebar branch, the same tabs, and a title that opens its file. The numbers of a parent include all stories below it, at any depth.
- **Alignment:** Each level has one fixed indentation of 16 pixels, so the dot of a story is always to the right of the icon above it. If initiatives exist, epics without one appear under a **No initiative** group, so all epics align. Features without an epic use a **No epic** group in the same way.
- **No folder view:** The section always shows the whole tree of the picked folder. It has no step into a folder and no path line.
- **Right-click menu:** Only the options that make sense for an item: **Open in New Tab**, **Open With…**, **Copy Path**, **Bookmark**, and **Reveal** in VS Code. There is no new file, rename, delete, cut, paste, or drag. The **All specs** entry and the groups have no menu.
- **More menu:** The sidebar menu keeps the refresh, name display, and workspace folder options. The name display changes only the files.
- **Keyboard:** The Right and Left arrow keys open and close a branch. Enter does the same as a click.
- **Fixed entries:** **All specs** is first. **No parent found** is last and appears only if a story needs it.
- **Selection:** Open the parents of the selected item, so that the selection is always visible.

### Main area

- An item with a file has one page for its board and its file. It starts with a short read-only header: the path and the title, then the status, the priority, and the progress. The path and the title are on one line, such as **All specs › EP-01 › ST-014 Reset password**. Each parent shows only its ID, small and gray. The item has its level icon, its ID in the same small gray text as the parent IDs, and its full title, larger and in the color of a heading. A click on a parent opens its page. A click on the title scrolls to the top of the page. The header has no field list and no **Edit** button. **All specs** shows only its title.
- **Frozen lines:** When the page scrolls, two lines stay below the toolbar: the path with the title, and the tabs. The rest of the header scrolls away. A long title wraps at the top of the page. In the frozen line it is cut to one row, and the hover hint shows the full title. The parents shorten first. A story without tabs has one frozen line. Column names, table headers, heading jumps, and the find bar stop below the frozen lines. Each tab keeps its own scroll position, and the first visit to a tab starts at the top.
- **Description:** Below the title of an initiative, epic, or feature, up to three lines say what it is about. This is always text of the author. Use the first that exists: the `description` or `summary` field, the first paragraph of a section or label such as Overview, Introduction, or Goal, or the first paragraph before the first story in the file. Labels, template notes, tables, lists, and the text of stories do not count. If nothing fits, show no description.
- **Below the description:** The **Visuals** button.
- **Tabs:** **Board**, **List**, and **Spec** are below the header. Board and List keep their tools, such as search and sort: the search box (**Search by ID or title**) and the **…** menu are at the right end of the tab row, and take a second line in a narrow pane. **Spec** does not show them. **Spec** shows the full Markdown view of the file, with its **Details** table (closed at first on a spec page, open at first in other Markdown files), editing, comments, find, and history. Its icon is the level icon of the item, in the level color, and it shows the change mark of the file. For an item inside a file, the Spec tab shows the whole file at its heading. A story without files has the header and then the Markdown view, without tabs.
- **Files tab:** It is last and shows only if the folder of the item has files. Its label has a folder icon and the count, such as **Files 3**. It lists the files with their icons and subfolder names, and a click shows a file in the preview sheet. A story with files has the tabs **Spec** and **Files**, and opens on **Spec**. It has no search box or **…** menu. On a page without a file, such as a group, the choice of this tab is not saved.
- **First open:** A page opens on **Board**. If the board is empty, it opens on **Spec**. The choice is not saved. Back and Forward return to the tab that the user had. Ctrl+click (Cmd+click on a Mac) or a middle-click on a tab opens that view in a new tab.
- **Above the header:** A page with tabs shows the notice about linked folders outside the workspace, as **All specs** does. The picked folder shows only in the title row of the **Specs** section. If it leaves the board empty, the board names the folder and shows **Show all specs**.
- **No file:** **All specs**, the groups, folders, and table rows have **Board** and **List**. An item with files also has **Files**.
- **Opening a file:** A spec file from the file list or VS Code opens this page. A file that opens at a line, a heading, or a search result shows the **Spec** tab at that place.
- **Narrow windows:** Measure the width of the page, not of the screen, because VS Code panes can be narrow.

| Tab | Content |
|---|---|
| Overview | The number of stories in each column, one progress bar, the stories in progress with any blocker, the stories to check, and the progress of each child. It has no total for blocked stories. |
| Board | One set of columns with one card for each item directly below the selected item |
| List | The children of the selected item as rows. Each row opens in place to show the next level, down to the stories. The borders between the columns can be moved with the pointer or the arrow keys, and a double click resets them. The widths are saved. It uses the same **No initiative** and **No epic** groups as the sidebar, so all epics align. |

- **Board cards:** The cards are the items directly below the selected item: initiatives, epics, features, and stories without a parent at this level. The board has no rows.
- **Column of a parent:** The first rule that matches decides. If the status of the parent is closed, or all stories below it are closed, it is in Closed. If the status of the parent is in progress, or one story is in progress or closed, it is in In progress. Else, it is in Open.
- **Parent cards:** A card of an initiative, epic, or feature shows the closed stories, such as "2 of 5 closed". A click on the card opens its board. A click on its title or ID shows its spec in the preview sheet.
- **Items inside a card:** A button with a count, such as **8 stories** or **3 items**, opens the list of the items directly below. A story in the list shows its state and opens in the preview sheet. Another item opens its board.
- **One button for all lists:** In the Board and List tabs, one button closes all open lists and rows, then opens those that were open before, then opens all. In the List tab, it stops at the stories, so it does not open their files.
- **First state:** All lists in cards start closed. A search opens the lists with a match and shows only the items that match.
- **List columns:** The state dot of a story is in the Status column. Rows have no **Visuals** button, so the names get its room. If a linked visual changed, the row has a dot. Rows have room for an arrow only if a row can open. If no row has progress or dependencies, the Progress column goes away and the names get its room.
- **Names in the List tab:** A click on an initiative, epic, or feature opens its board. A click on a story shows it in the preview sheet. The empty space of a row does the same as its name. Only the arrow opens and closes a row.

### Tabs and the way back

- A click on a story shows the preview sheet. A click on the row or the card of a parent opens its board, and a click on the title or ID of its card shows the preview sheet. A middle-click, or Ctrl+click (Cmd+click on a Mac), opens a new tab. An item inside a file opens at its heading, in the same tab and in a new tab.
- A right-click on a card or a row shows **Open in New Tab** and **Copy Path**. The path starts at the workspace folder. On hover or keyboard focus, a card, a row, and the title of the board also show a copy button for the path. It turns into a check mark for a moment.
- **Path:** The header of a spec page shows the IDs of the items above it, before its title. A click opens the page of that item in the same tab. It also shows while the Specs section is folded. If a file only has items inside it, the file has no header of its own: a path shows above it, and its last entry is the file name. This line also stays below the toolbar. A file that is not a spec, or that is outside the picked folder, has no header.
- **Outline:** Dots beside the scroll bar of an open Markdown file show its headings (H1 to H4). Point at them to see the list, which covers the dots and shows the heading levels with an indent and text weight, and click a heading to go there. The sidebar and **File info** have no Outline.
- **Mouse side buttons:** The back and forward buttons of a mouse do the same as Back and Forward in the toolbar.
- **Browser button in VS Code:** The button at the top right of an editor opens the file in a new tab. If a spec tab already shows the file, VS Code goes to that tab.

### Large repos

- Show 15 cards in each column first, then a small **Show more** text link with an arrow. The column title always shows the full count.
- Show 8 rows in each Overview section first, with the same link.
- Epics start closed in the sidebar and in the List tab.
- The folder picker shows a folder with many story folders as one row with a count.

### Colors and icons

Each icon answers one question. If an icon only repeats what the user already knows, leave it out.

| Question | Icon | Where |
|---|---|---|
| Which level is it? | A teal flag for an initiative, an orange lightning bolt for an epic, purple layers for a feature | Sidebar, page title, List tab, Overview rows, cards, and the path above an open spec. On a card and in the path, a story has a blue book. |
| What is the state? | An empty gray circle for Open, a half-filled blue circle for In progress, a green check for Closed, an amber question mark for Uncategorized | Column titles, Overview numbers, and the Columns window. In the sidebar, in the List tab, and inside a parent card, each story has a small dot in the same color, and an empty ring for Open. The hover hint gives the exact status. Progress bars use the same colors, with a lighter gray for Open. |
| Is there a problem? | A red stop sign for "Blocked by", an amber triangle for **Check parent** | Cards, the List tab, and Overview rows |
| How urgent is it? | An orange double arrow for High, yellow lines for Medium, a light blue arrow for Low. A card shows only the icon. The List tab also shows the word. | Cards and the List tab |

- A card does not repeat its state, because the column title shows it. Every card has its level icon before the title, so that a story and an epic never look the same. The hover hint names the level.
- Color has a fixed meaning. Blue also marks the selected tab, the selected item, and links.
- Do not use color as the only sign. Each priority and state has its own shape. In the sidebar, the state icon of a story has a text label for screen readers and a hint on hover.
- Each tab has a small gray icon. It becomes blue when the tab is selected.
- Use the current icon set and color tokens of the product. Normal text needs a contrast of at least 4.5:1 in light and dark themes. State icons need at least 3:1.

### Story card

- The first line is the level icon and the title. The title is the only bold text.
- The second line has the priority icon, the ID, and the exact status. In the In progress column, the delivery stage is at the right end. What does not fit goes to the next line.
- A third line appears only for a problem ("Blocked by" or **Check parent**), or if the buttons need their own line.
- An icon without a word has a hint on hover and a text label for screen readers.
- A story card always shows its exact status, unless it is the same as the column title. Epic and feature cards do not show it, because their column can come from their stories. The List tab always shows the exact status.
- If parent clues disagree, the card shows **Check parent**. The hint explains which clue won and which clue disagreed.
- If another story in the same epic has the same ID, a small copy icon is next to the ID. The hint names the other folder.
- If the file is new or changed, the card has the same mark as the file list in its corner, and a border in the same color. The mark blinks while the file is still being written. In a Git repo, the mark stays until the commit. Outside Git, it goes when the user opens the file. Rows and the List view show the same mark for the file of the item, and a dot if something below it changed. The **Changes** view of the file list shows deleted files.
- A deleted story stays on the board for five seconds, crossed out in red, and then fades out. It is in the counts until then. A click does nothing. A moved file is not deleted: it has the same file name, or the same ID and title, in another place.
- **Visuals:** The **Visuals** button shows that the spec has wireframes, diagrams, or images. It is small, with an icon and no number. An icon alone did not say what it opens. The button has no box, because the card is a box already. A background shows only on hover. On a card, this button and the button for the folder items are together at the right end of their line, with this one first. They share the line of a problem, such as "Blocked by". Without a problem, they are below the ID and the delivery stage, or on the ID line if there is no stage. If the line is too narrow, they move together to their own line. A click opens all of them in the preview sheet, each below its name. The title of the sheet is "Visuals in" and the name of the item, and its button is **Open story**. Next to each visual, "Linked file" stands with **Open file**, or "In this story" stands with **Go to section**. These buttons open in the same tab, and Ctrl+click opens a new tab. The visuals are ASCII wireframes and Mermaid blocks in the text, and links to local HTML pages, diagram files, images, and Markdown files with ASCII wireframes. A link to another spec does not count, because that spec has its own visuals. The name is the link text, or the heading above a drawing in the text. If a linked file changed, the button has its change mark. The web version sees such a change only in a linked Markdown file. The header of the spec page shows the same button. The List view does not. In an open file, the outline list shows a small diagram icon next to each heading that has a visual in its section.
- **Click on a story card:** It shows the spec in the preview sheet, over the board. For an item inside a file, it shows only the section of that item. The sheet counts as "opened" for the change mark.
- **Open** in this sheet opens the file in the same tab. Back returns to the same scroll position, search, and sort. Ctrl+click opens a new tab. Sheets from other places keep **Open in Tab**, which opens a new tab.
- **Keyboard:** A card is one stop for the Tab key. Enter shows the sheet. Ctrl+Enter (Cmd+Enter on a Mac) opens the file in a new tab. Esc closes the sheet, and the focus returns to the card.

### Dependencies

- A dependency is a problem only if work has started. Use this table:

| Story | Story that it depends on | The board shows |
|---|---|---|
| In progress | Not closed | "Blocked by" in red |
| Open or Uncategorized | Not closed | Nothing on the card. "Depends on" in gray in the List tab. |
| Any | Closed | Nothing |
| Closed | Any | Nothing |

- "Blocked by" is only a red stop sign and the IDs, such as "003". If two items of the level end the same, the ID has one more part here, such as "lib-003". The words are in the hint and for screen readers. If the pointer or the keyboard focus is on such an ID, the blocking card or row gets a red outline. If the card is not visible, its board row gets the outline. The list of stories inside a parent card does not show "Blocked by", because an ID alone says too little there.
- Each ID in "Blocked by" and "Depends on" is a link. It shows that story in the preview sheet. Show all IDs. Cards and the Overview tab show only "Blocked by". The List tab shows both.
- The link and the card are separate controls. Do not put one button inside another.
- Read dependencies only from a clear field: `depends-on` or `blocked-by`, at the top level or under `metadata`.
- Never guess a dependency from normal text, a RAID table, or a plain link. These sources also name APIs, screens, and external services.

### Delivery stages

- Read the stages only from a file with `type: story/progress` in the story folder. Use the table with the columns **Stages** and **Status**.
- Show a small bar with three parts, in the order BA, Dev, Test, and one word for the current stage, such as "Dev". Green means done, blue means in progress, and gray means not started.
- The hint gives the exact values, such as "BA: Published, Dev: Initiated, Test: Not started".
- Show the bar for every story with a progress file, in every column: on cards, in the List tab, and in the Overview tab.
- The current stage is the last stage with a value. If that stage is done, it is the next one.
- The last status in each stage means done. All other values mean in progress. An empty value means not started.
- The done values are: Published or Approved for BA, Completed for Dev, and User Story Resolved for Test.
- If there is no such file, show no stage. Never guess a stage from the story status.

### Search and sort

- One search box matches the ID and title of the initiatives, epics, features, and stories below the selected item. Every word must match the item or something above it, so a word from the epic and a word from the story work together. A match shows with everything below it, and all rows are open. The title of the selected item does not count. If the search finds nothing, the board offers **Search all specs**.
- **Sort by** is in the **…** menu at the right end of the tab row. It has five options: Priority (default), ID, Title, Last updated, and Blocked first. There is no priority filter.
- The sort applies to the cards in each column, the Overview sections, and the items below each parent in the List tab. Equal items use the ID order. The sidebar always uses the ID order.
- **Last updated** puts the newest file change first. A parent uses the newest change of its own file and of all items below it. 
- Stories without a priority come last. Save the last sort option for each workspace.
- If no story matches, the board says so and offers **Clear search**.

### Search in the top bar

On the board, a result opens like this. In all other cases, the search does not change.

| Result | Action |
|---|---|
| File or folder of an initiative, epic, or feature | Open its board or list in the same tab |
| File or folder of a story | Open the story file in the same tab |
| Heading or text match | Open the file at that place in the same tab |
| Other file, or other folder | The same as outside the board |
| Bookmark | The rule for its target |

### Choose folders

- The user picks one folder with **Open as Specs**. The sidebar and the board then show that folder.
- **Weak clues:** A file with only one clue is weak. Examples are the name `US-01-sso.md`, the folder `story/`, a file in `features/` with plain text, and `type: theme`. Tool folders, templates, lists, plans next to a story, and READMEs are not weak.
- **Window for the levels:** It lists folders with the number of files, two file names, and a level. It fills in the best guess. A count such as "2 epics, 9 stories" shows the result before the user saves.
- A level applies to the files in a folder and to the main files of its subfolders. A level that the user chose wins over all detection rules. **Ignore** removes all items in the folder.
- **Open as Specs…** lists the folders with weak files.
- **Set Up as Specs…** and **Set up specs…** list all folders with Markdown files. A folder without a guess starts as **Not specs**, which saves nothing. More than 15 folders get a name filter. The set-up for the whole workspace then opens the board.
- **Change levels…** in the section's menu shows the saved choices. **Automatic** returns a folder to detection.
- **Cancel** saves nothing. Saved levels are personal and apply to one workspace. A save keeps the levels of other folders.

### Group statuses

- **Columns…** in the **…** menu opens a window with Open, In progress, and Closed, and an **Uncategorized** area above them.
- The user drags a status to another column. There are no menus or move buttons.
- For keyboard use, the arrow keys move the selected status. For touch use, the user taps a status and then taps a column. The window needs no extra controls for this.
- The board always shows the three columns, also when they are empty. A hidden column could hide specs from view. In a narrow pane, where the columns stack, an epic lists only its columns with stories, so no story is hidden.
- **Reset to defaults** puts all statuses back into the default columns.
- **Uncategorized** appears on the board only if a story needs it. New statuses go there, unless the default grouping knows them.
- The setup is personal and applies to one workspace. It changes the board only, not the files.

## Detection rules

A false card is worse than a missed card. The user's folder setup wins over all rules.

### Fields

- Field names ignore letter case, spaces, `-`, and `_`. So `epic_id`, `epicId`, and `epic-id` are the same.
- A field can be at the top level or under `metadata`.
- The first name in each row wins.

| Field | Also accept |
|---|---|
| `type` | `issue_type`, `work_item_type`, `kind` |
| `id` | `key` |
| `title` | The first `#` heading, then `summary`, then `name` |
| `parent` | `parent_id`, `parent_key`, `parent_task_id` |
| `epic-id` | `epic_key`, `epic_link`, and `epic` with an ID or path. The same applies to `feature` and `initiative`. |
| `depends-on` | `dependencies`, `after`, and also `blocked-by` |

- `kind` counts only if its value is a level or a work type.

### Text labels

- The board reads these labels in normal text: Status, Priority, Epic, Feature, Initiative, Parent.
- Accept `Status: Done`, `**Status:** Done`, `- **Status**: Done`, and a two-column table row. One line can hold several labels with `|` between them.
- Read labels only above the first `##` heading. One exception: the first line below a `## Status` or `## Priority` heading.
- Never read labels in code blocks or comments.
- Front matter wins over text.
- Never read dependencies from normal text.

### Values that are not values

`[...]`, `{{...}}`, `{...}`, `<...>`, a list of choices such as `Draft | Approved | Done`, `N/A`, `None`, and `TBD` count as empty.

### Skipped files

- A file with a name that ends in `template`.
- The folders `templates`, `.github`, `.specify`, `.kiro/settings`, `.kiro/steering`, `_bmad`, and `.bmad-core`.
- The folders `commands`, `skills`, `agents`, `rules`, `prompts`, and `hooks` inside a hidden folder.

### Step 1: Find the level of each file

The first match wins.

1. The user's folder setup.
2. The `type` field. The value is `initiative`, `epic`, `feature`, `story`, or `user story`, with an optional `requirement` prefix. `program` is an initiative. `capability` is a feature. Any other value means that the file is not a card, unless it is a work type.
3. The file name ending: `.initiative.md`, `.epic.md`, `.feature.md`, or `.us.md`.
4. An ID in the file name or in the first heading, with a second clue.
5. The folder name in the plural form: `initiatives`, `epics`, `features`, `stories`, or `user-stories`. Use this rule for a file directly in that folder, or for the main file of a folder in it. A singular name such as `rules/epic` does not count.

**IDs:** A file name can start with `INIT-`, `EP-`, `EPIC-`, `FT-`, `FEAT-`, `FEATURE-`, `US-`, or `STORY-` and a number. A first heading can be `Epic 1 Foundation` or `Story 1.1: Setup`.

**Second clues:** A status, priority, parent, or ID field. An "Acceptance criteria" heading. The text "As a … I want …". A file name and a first heading with the same number. Another file in the same folder with such an ID.

**Main file of a folder:** The first file that exists wins.

1. The file with the name of the folder.
2. The file with the name of the level, such as `epic.md`.
3. `index.md`.
4. `README.md`.

Rules 2 to 4 apply only to a folder directly inside a level folder. An `index.md` or `README.md` counts only with a second clue, or with lower items in its folder. `epics/README.md` itself is not an epic.

**Status folders:** A folder such as `stories/done/` does not hide the level folder above it.

**Numbered files:** A file such as `001.md`, next to the main file of an epic or feature, is a story if it has a status.

**Folders without a main file:** A folder directly inside `features` is a feature if it contains stories. The folder name is its title, and its title has no link.

### Work types

- `bug`, `defect`, `spike`, `task`, `chore`, and `enabler` are cards at the story level. The card and the List view show the type. These items count in the progress.
- They count only if the repo also has an initiative, epic, feature, or story.
- `type: feature` is not a level if the folder also has a `bug`, `chore`, `enhancement`, or `refactor` type, and no story.

### Fewer false cards

These rules do not apply to a level that the user set.

- A file directly in `features` needs a second clue, an ID, a link to an epic, or stories. Stories count if they are in the folder with the same name, or if they name the file as their feature.
- A file with a name that starts with `stories`, `epics`, `features`, `user-stories`, or `personas` is not a story.
- A file next to a story is not a card if its name is the story name plus `-plan`, `-design`, `-research`, `-result`, `-review`, `-analysis`, `-notes`, `-tasks`, `-progress`, or `-retrospective`.

### ID and title

- The ID comes from the `id` field, then the file name, then the first heading.
- A main file with a general name, such as `epic.md`, takes the ID from the folder name. It takes the title from the folder name if it has no other title.
- The title drops the level and number. `Story 1.1: Setup` becomes "Setup" with the ID `1.1`.

### Step 2: Find the parent of each item

A parent can be any higher level. A story can belong to a feature, an epic, or an initiative. The first rule that gives exactly one answer wins.

1. The parent that the user selected for the folder.
2. A parent field or text label. The value can be an ID, a file path, or the name of the parent's file or folder.
3. A labelled link. In a child, the link row or line contains "Parent" and a level name, such as "Parent epic". In a parent, the link is under a heading such as "User Stories", "Features", or "Epics".
4. The only item of the nearest higher level that the child links to.
5. The nearest parent folder that contains exactly one higher-level main file.
6. The `epic` field or label, if it equals the title of exactly one epic.
7. The number. Story `1.2` belongs to epic `1`, if the nearest folders have exactly one epic `1`. This rule applies only if no other rule gives an answer.

More rules:

- If the clues name two items in the same chain, such as a feature and its epic, use the lower one. This is not a conflict.
- The parent that the user selected is final. It shows no conflict.
- If a lower rule gives a different single answer, keep the winner and show **Check parent**.
- Never use plain text mentions of an ID. Never use an unlabelled link from a parent down to a child.

### Duplicate IDs

- Show every file as its own item, even if IDs repeat.
- Links and folders point to one exact file, so duplicates do not affect them.
- If a field contains an ID that several files use, choose the file that shares the deepest common folder with the current file.
- If two files are equally near, do not guess. Continue with the next rule.
- Use the same nearest-folder rule for `depends-on`.

### Status

Use the first source that exists.

1. Front matter.
2. Text label.
3. A BMAD result file: `<story>-result.md`, then `<story>-plan.md`. It must have a `ticket` field.
4. A status folder, such as `stories/done/`.
5. For stories only, the checkboxes in the file. None checked is To Do. Some checked is In Progress. All checked is Done.

### Step 3: Group statuses into columns

Ignore letter case, spaces, hyphens, underscores, emoji, and text in brackets at the end. `✅ Done (2026-01-01)` is Done. The default groups are:

| Column | Statuses |
|---|---|
| Open | Draft, Drafted, Refinement, Analysis, Proposed, Idea, Quality Gate Checked, To Do, New, Open, Backlog, Ready, Published, Approved, Signed-off, Selected for Development, Planned, Ready for Dev, Pending, Not Started, Drafting, Outline, Sketch, Discovery, Exploring, Waiting, RFC, Scheduled, Queued, Upcoming, Deferred, Postponed, On Ice, Icebox, Triage, Needs Triage, Needs Info, Awaiting Approval, Needs Approval, Triaged, Assigned, Reopened, Signed, Final, Finalized, Ratified, Adopted, Greenlit |
| In progress | In Progress, Active, Doing, Started, Initiated, Committed, In Development, Implemented, Blocked, On Hold, In Review, Review, Code Review, Pending Code Review, Ready for QA, Ready for Test, In QA, Testing, In Test, UAT, WIP, Built, Verified, Progress, Working, Developing, Implementing, In Dev, Under Review, Reviewing, Peer Review, QA Review, Design Review, Ready for Review, Needs Review, Pending Review, Awaiting Review, Needs Changes, Changes Requested, Test, In Testing, QA, Validating, Verifying, Staging, Canary, Rolling Out, Hold, Paused, Snoozed, Fixed, Merged, Passed, Certified, Failed, Broken, Stalled, Stuck, At Risk |
| Closed | Done, Resolved, Closed, Completed, Released, Deployed, Cancelled, Deprecated, Removed, Rejected, Won't Do, Duplicate, Obsolete, Complete, Accepted, Shipped, Archived, Superseded, Dropped, Live, GA, Launched, Delivered, Declined |

- Put a card without a status in **Open**. The List tab shows "No status" for such a story. The story map on Home still shows it as "Other", because it claims nothing about a missing status.
- Put all other statuses in **Uncategorized**.
- The progress count shows closed stories, such as "2 of 5 closed". It includes cancelled stories.
- Signed-off means that the requirement is agreed, not that the work is delivered. For that reason, it is in Open.

### Items inside one file

A heading or a table row can be an item. The item opens its file at the heading.

| Heading | Level |
|---|---|
| `Epic 1: Title` | Epic |
| `Feature 1: Title` | Feature |
| `Story 1.1: Title`, `User Story 1 - Title` | Story |
| `US-001: Title`, `US-CAT-001: Title`, `US1.1: Title` | Story |
| `Requirement 1: Title` | Story, only in `requirements.md` next to `design.md` or `tasks.md` |

- A `Story` heading needs a number or an ID. Without `:` or a dash, the title must start with a capital letter.
- A table row is a story only below a `User Stories` heading. The table needs an ID column and a title column. A row with a link to a Markdown file is not a story.
- Headings in code blocks, comments, and quotes are not items. A heading with a placeholder title or a link to a file is not an item.

**Which files can hold items.** A story file never holds items. A file holds items only if one of these is true:

1. The file is an initiative, epic, or feature. Only lower levels count.
2. The name is `stories`, `epics`, `features`, `initiatives`, `user-stories`, `backlog`, `requirements`, `spec`, or `prd`. A name that starts with `prd-` or `epic-1`, or ends with `-backlog`, `-stories`, `-epics`, or `-prd`, also counts.
3. The file is directly in a folder with a level name, or in `backlog`, `requirements`, or `prd`.
4. Two or more item headings each have acceptance criteria, "As a … I want …", a status, or a priority.

These files hold no items:

- A retrospective.
- A file next to the file that it describes, such as `x-plan.md` next to `x.md`.
- A file with a type that is not a level, if its name does not match rule 2.
- A file in `guides`, `tutorials`, `how-to`, `retrospectives`, `reports`, `reviews`, `plans`, `research`, or `examples`, or with a name such as `README`, a guide, a plan, a report, a review, or a status file. This does not apply to a file that an ID or a type makes an item.
- `x.md` next to a folder `x/` which has items. It is the whole text that was split into that folder.

**Parent and the file itself.**

- The parent is the heading above with a higher level. If there is none, the parent is the file, if it is an item. If not, the `Epic:` label, the folder, and the number rules apply.
- `spec.md`, `requirements.md`, and `prd-*.md` become a feature if they hold only stories. The title is the first `#` heading without a prefix such as `Feature Specification:`, or else the folder name. The ID comes from the folder name, such as `001-login`.
- In `intents/<date>-<name>/` (AI-DLC v2), the intent folder is an epic. A unit in `unit-of-work.md` is a feature if `unit-of-work-story-map.md` gives it a story. A story with several units stays with the epic.

**Status.** Use the first source that exists: the label below the heading, then `tasks.md` of the same folder, then the checkboxes below the heading. In `tasks.md`, `[US1]` is for user story 1, and `_Requirements: 1.2_` is for requirement 1. Only stories get a status from checkboxes.

**One story in two places.** A heading and a file with the same level and ID become one card. The epic must be the same, or the file has no known epic. The file gives the title, status, and click target. The heading gives the parent if the file has none. If more than one file or heading fits, both stay.

**In the app.**

- Only the top item of a file shows the change mark.
- A card shows only the visuals below its own heading. A table row shows none.
- A removed heading goes away at once. A renamed heading is a new item, so a selection of it goes back to **All specs**.
- Two equal headings in one file give two cards. Both open the first heading.

### Frameworks with one folder for each spec

One table in `specFrameworks.ts` describes these frameworks. The framework folder can be below other folders, such as `packages/shop/openspec/`. One repo can hold several frameworks and normal agile files.

| Framework | Item | Level | Status |
|---|---|---|---|
| OpenSpec | `openspec/changes/<name>/proposal.md` | Story | In `changes/archive/`: Archived. Else `tasks.md`. |
| Superpowers | `docs/superpowers/specs/<date>-<topic>-design.md`, or a plan without a spec | Story | Text label, else the plan |
| Agent OS | `agent-os/specs/<name>/plan.md` | Story | Text label only |
| Conductor | `conductor/tracks/<name>/spec.md` | Story | `plan.md`. In `conductor/archive/`: Archived. |
| GSD | `.planning/phases/<NN-name>/*-PLAN.md` | Story. The phase folder is a feature. | A `-SUMMARY.md` file means Done. Else To Do. |
| Backlog.md | `backlog/tasks/` and `backlog/completed/` | Story, or feature if it has sub-tasks. A milestone is an epic. | `status` field. A completed task is closed. |

- **Other files.** The other files of an item give no card and no items from headings. This includes design, task, and summary files.
- **No cards.** The following give no cards: all other files in `openspec/`, `.planning/quick/`, and the archive, draft, document, and decision folders of Backlog.md.
- **Backlog.md check.** A task needs an `id` such as `task-1`. Without one task, a `backlog/` folder is a normal folder.
- **Superpowers plans.** A plan joins the spec with the same date and topic. If only one spec has the topic, the dates can differ by 14 days.
- **Checked work.** If some boxes are checked, they win over a label of the Open column, such as Approved. A label of another column wins over the boxes.
- **Title.** The `title` field, then the first heading if it is a `#` heading, then the folder or file name. Words such as `Proposal:` and dates are removed. For GSD, the `<objective>` text comes before the heading.
- **Parent.** GSD and Backlog.md give the parent themselves. An item of another framework gets a parent only from the user, a field, a label, or a link. Folders above it give no parent.
- **User setup.** An ignored folder gives nothing. If the user chose a level for a folder, the framework rules do not apply in it.

## Evidence from real specs

We tested the clues on a real repo with 24 epics and 102 stories. The `epic-id` field gave the expected answer for each story.

| Clue | Correct | Ambiguous | Wrong | No answer |
|---|---|---|---|---|
| Story links up to an epic | 101 | 1 | 0 | 0 |
| Epic ID anywhere in the story text | 66 | 36 | 0 | 0 |
| Epic links down to a story, without a label | 0 | 0 | 1 | 101 |

The finished rules give the correct parent for all 102 stories. They also give the correct parent for all 102 stories if the `epic-id` field is removed.


- The one ambiguous story links to three epics. Its References table labels one link "Parent epic", which gives the correct answer.
- The one wrong match came from a deprecated epic that mentions a story as an open item.
- The nested folder variant has templates only. Rules 5 and 6 need a test on a real repo of that kind.
- Dependencies are reliable in this repo. All 102 stories have a `depends-on` field. 72 stories list 91 dependencies, and each one matches a real story.
- All 102 stories have one progress file with BA, Dev, and Test rows. BA is Published for all of them. Dev is empty for 47 stories, and Test is empty for 99 stories.
- The nested folder variant has no progress file. It also has no dependency field, only free text. Its cards show no "Blocked by" mark.
- This repo has no duplicate IDs. Test that rule with invented files.

## Technical design

- **Board rules:** Add a pure module, `packages/ui-core/src/specBoard.ts`. It takes file paths and text, and returns levels, parents, reasons, and columns. It uses the file path as the key for each item. It has no screen or file access.
- **Sidebar:** Add the Specs section to the shared file browser, `packages/ui-core/src/ui/fileBrowser.ts`. VS Code (`packages/ide-ext/src/specFilesView.ts`) and the web app both use it, so one change covers both. The section frame is `ui/specSection.ts`, and its tree rows are in `ui/specTree.ts`. It shares the resize code of the split view (`ui/paneResize.ts`).
- **Reuse the current sidebar:** The Specs tree must look and behave like the current file tree. If the mockup and the current sidebar differ, use the current sidebar.
  - Reuse its row style, indentation, arrows, hover and selected colors, hover hints, and scroll bar.
  - Reuse its open and close animation, sticky parent rows, keyboard use, and saved open folders.
  - Reuse its style for name shortening and its search box, if they fit.
  - Add new styles only for the parts that do not exist today: the section, the level and state icons, the ID, and the count.
  - Share the code of the current tree. Do not copy it.
- **Sidebar and board in VS Code:** The sidebar and the page are separate windows there. The sidebar sends its own message, `openBoard`, with the selected board item. If no page is open, the extension keeps the item until the new page asks for it.
- **Board page:** Add `packages/ui-core/src/ui/boardPage.ts` and `packages/ui-core/src/styles/board-page.css`. Follow the Search page pattern, with a `BOARD_VIEW_PATH` view.
- **Special views:** The app checks the Search and History paths in many places. Replace those repeated checks with one shared `isSpecialView` helper before you add the board path.
- **File reading:** Add one optional adapter method, `readMarkdownFiles(paths)`, for both the VS Code extension and the web app. It returns text in batches. This avoids one request per file. Reuse the workspace path checks and the size limits of the current scan.
- **Front matter:** The YAML reader is now in `packages/ui-core/src/markdown/frontmatter.ts`. The page renderer and the board rules share it. The sidebar can use it without loading the page renderer.
- **Settings:** Save the folder setup, the column setup, the sort option, and the section fold state and height per workspace, next to the workspace bookmarks. Do not save it in global settings.
- **Folder tree:** Reuse the current file tree data for the folder picker.
- **Scan range:** Read Markdown files in the whole workspace to find linked children outside the selected folder. Skip dependency and build folders, as the current scan does.
- **Live refresh:** Use the current file activity events. Read only the files that changed, then rebuild the board. Files that the app itself saves have their own event. If a whole folder changes, read all files again. A refresh keeps the scroll position, the focus, the search, and the open rows.
- **Security:** Show titles, IDs, and statuses as plain text, never as HTML.
- **Accessibility:** All controls work with the keyboard. Do not use color as the only sign of a status. Use the native dialog. The Specs tree and the List tab use normal buttons that announce their open or closed state.

## Tests

- **Dependencies:** Cover each row of the dependency table, and a story with several dependencies.
- **Rules:** Cover each level rule and parent rule, labelled links, clue conflicts, duplicate IDs, all four levels, missing files, and mixed status words. Use small invented files for both folder variants.
- **Hosts:** Cover path checks, size limits, and unreadable files for `readMarkdownFiles`.
- **Columns:** Cover the default groups, unknown statuses, columns without statuses, and new statuses after a saved setup.
- **Stages:** Cover full, empty, and missing progress files, and unknown stage values.
- **Sidebar:** Cover the section fold and height, a restart, a workspace without specs, a first spec while it is open, a missing folder, the folder menu states, split view, and both bookmark kinds.
- **Settings:** Check that a setup in one workspace does not appear in another.
- **Browser:** Use the Specs section, open each tab at each level, expand the list, search and sort the board, open a blocking story from its link, select another folder, drag a status, move a status with the keyboard, open a file from a title and from a card, and go back.
- **Speed target:** Show the board in less than 2 seconds for 500 Markdown files on a normal laptop. Measure this before release.

## Build order

1. Board rules and their tests. **Done.**
2. File reading for both hosts, settings, and the special view helper. **Done.**
3. The Specs section, the Specs tree, the Board tab, search, sort, and live refresh. **Done.**
4. Folder picker, column setup, and the file list menu item.
5. List tab. **Done.** Overview tab, more browser tests, and README.

## Not in version 1

- Status changes, card drag and drop, or new cards.
- Added, removed, renamed, or reordered columns.
- A sync with Jira or ADO.
- A shared team setup file.
- Feature rows from a table inside an epic. In the sample repo, all 102 stories name exactly one valid feature row, so this is possible later. Most of those epics have about one feature per story, so the extra level adds little there.

## Open risks

- Initiative and feature rules have no real sample. Test them when one is available.
- A workspace with thousands of Markdown files can be slow on first open. Measure the first open on a large repo.
