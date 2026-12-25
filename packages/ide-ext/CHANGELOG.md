# Changelog

## Unreleased

- Another file or page in the same tab, also Home or another item on the spec board, now fades in softly, so you see that the page changed. It takes about a fifth of a second. A reload of the same file has no fade.
- Menus, the selection bar, the link box, the find bar, the notes panel and the full-screen table now ease in when they open. They still close at once.
- Spec board: the stories and files inside a card now slide open and closed.
- The page behind the sheet at the bottom now gets dark and light again gradually, and the sheet stays solid while it slides.
- If you open the sheet at the bottom again while the old one still slides away, screen readers and the keyboard now find only the new sheet.
- Jumps in a long document no longer scroll for more than a second: a far target shows at once, and a tint marks it. Before, the mark was over before the target was on the screen.
- Web app: a folder in the file list now also closes smoothly, and the list is no longer drawn twice.
- Short messages such as "Saved" slide in and fade out.
- The app now follows the VS Code setting to reduce motion, and jumps no longer scroll smoothly when the system asks for less motion.
- Specs section and spec board: specs in closed folders no longer disappear and come back while other files in the workspace are created or deleted. They also show sooner if many files change during the start.
- File list: **Home** in the folder path now has a name, stays in the same place at every level, and always goes to the top of the root list. Before, it did nothing if the root list was scrolled into a folder. With several workspace folders, the root is now called **Workspace**, not the name of the first folder.
- Spec board: the search field is now on the right. **Collapse all** and **Expand all** are now one entry in the **(...)** menu.
- Specs: epics, features and stories no longer need an exact `type` field. A type such as `Technical User Story` counts, and an unknown type no longer hides a file with a clear name, such as `pay.us.md`. IDs such as `US001` and `us_001` count, also in an `epic-01-…` folder. So do names such as `pay-user-story.md`, and `us-pay.md`, `pay_us.md`, `epic-pay.md` or `feature-pay.md` if the text or the folder also shows it. A file with one "As a …, I want …" sentence and acceptance criteria is a story, whatever its name.
- The web app and the right-click menu of the VS Code Explorer now use the name **Ultimate Spec Explorer**, as everywhere else.
- Spec board: a spec now always shows in the sheet over the board first, also from a title, an ID, a row of the list, and a "Depends on" ID. **Open** in the sheet opens the full page. Ctrl+click, a middle-click and Ctrl+Enter still open a new tab.
- Spec board: in the list, a click on the empty space of a row now opens its item, and only the arrow opens and closes the row. Rows no longer have a **Visuals** button, so long names have more room. The status of a story is now a small dot, as in the sidebar.
- Spec board: the sort order and **Columns** are now in a **(...)** menu.
- The sheet at the bottom now grows to 95% of the window. After **Open** in the sheet, Back returns to the same scroll position.
- Security: if a link puts the `assets` folder outside the workspace, the app now asks before it saves a pasted image there. It asks once per folder until you close the window.
- Security: the app now asks before it opens an Office file that can contain macros (`.xlsm`) in its own app, also when a link with another name leads to that file.
- Copying a folder no longer changes the original file behind a symbolic link in that folder. Before, the app updated the links inside that file, also when it was outside the workspace.
- An HTML page shows its local styles, pictures, fonts, media and scripts again, also those that a style sheet loads. Before, the preview blocked them. This now works too for a page inside a spec, in the visuals sheet and in the preview of a link. A page can load up to 25 MB of local files.
- Spec board: the column of an initiative, epic or feature now comes from its own status and its stories: **Closed** if its status is closed or all its stories are closed, **In progress** if its status is in progress or one story has started, and else **Open**.
- Spec board: each initiative, epic or feature is now one card, also when it has stories. The board no longer has epic rows. A click on the card opens its board, and a click on the title opens its Markdown file. The card shows the closed stories, a list of its stories, and a list of its files, each with a count.
- New file types open in the text editor of the spec browser, with colors: `.jsonl`, `.ndjson`, `.jsonc`, `.toml`, `.ini`, `.feature` and `.sql`. Text search finds them too.
- File list: JSON, settings, log, Gherkin and SQL files now have their own icons.
- The right-click menu of the VS Code Explorer now offers **Open with Ultimate Spec Explorer** for every supported file type, such as HTML, PDF, Word, PowerPoint, Excel and CSV.
- Specs now show faster after a window reload and in a new tab. The specs that were found are saved, without the text of your files. They are shown only if no Markdown file looks changed, and a background check compares them with the real files after each start.
- **Reload** in the **(...)** menu of a page and **Refresh** in the **(...)** menu of the sidebar now always scan the folders and read the files again, for all open tabs.
- Spec board: the status below the title is now a colored pill, as in the metadata of a file.
- Spec board: a click anywhere on the summary of an initiative, epic or feature now opens the full spec. The box around it shows only on hover. The top of the board has more space, and the metadata has colons, such as "Author: Ann".
- Spec board: the folder items of a card are now at the right end, and the visuals are to the left of them. They share a line with "Blocked by" or the ID if there is room.
- Spec board: a click on a card now shows the story in a sheet over the board. A click on its title or ID, which get an underline when you point at them, opens the full page as before. A click on a "Blocked by" ID on a card shows the blocking story in the sheet.
- An HTML page in the visuals sheet or inside a spec now shows on a white background and can run its own scripts, as in the full page view. Before, such a page could look empty in the dark theme.
- Spec board: a card without a status is now in the **Open** column. Before, it was in **Uncategorized**.
- Spec board: an initiative, epic or feature without stories now shows as a card in the column of its own status. Before, the board did not show it. The items below it and the files in its folder open inside the card.
- Spec board: one search box now finds epics, features and stories. It replaces the separate filter box. You can mix words, such as a word from the epic and a word from the story.
- Spec board: the **Visuals** and **Files** buttons of a card now have an icon, have no number, and are together on their own line.
- Spec board: the folder items of a card or an epic now show all files at once, without a **Show all** button.
- Spec board: the board of an initiative, epic or feature now shows its path in the title line, such as **All specs › Epic › Feature**. Click a part to go back to it. The ID is now next to the title, and the folder items are next to the visuals.
- Spec board: when you point at a card, a row or the title, a copy button shows. It copies the path from the workspace folder. The title no longer has an icon next to it, but changes color on hover to show that it opens the file.
- Spec board: all arrows now show the hand cursor, and the arrow of a row has no background on hover.
- Home page: if the folder has specs, a **story map** shows each epic as a row and each story as a small tile, with the latest change first. The color of a tile shows its status, and a dot on its corner means that it changed. Click a tile to open the story, or an epic to open its board. A list of changed specs and a large **Open board** button are new too.
- Home page: the title is now the name of your project: the saved VS Code workspace, else the root folder of the Git repo, else the open folder.
- The **Cite for Chat** button is now called **Cite to AI**. The home page no longer shows it, because there is nothing to cite there.
- Specs sidebar: the **All / Changes** tabs stay visible when the specs fill the sidebar, and a click on one brings the files back. The arrow always opens the section at half of the height. A click on the empty part of the title row also opens or folds it. The button that fills the sidebar is smaller and shows when you point at the section.
- Open tabs list: you can now close a tab with the keyboard. Press Delete, or press the right arrow to reach the close button. The focus stays in the list after a tab closes. The down arrow now starts at the current tab, and the name of the current tab is easier to read.
- Esc in the preview sheet now returns the keyboard focus to the button or link that opened it.
- Spec board: the board of an initiative, epic or feature now has a box with a short summary, metadata such as the owner and tags, and links to read the full spec or show its visuals over the board.
- The path above an open spec now shows an icon for the level of each item: initiative, epic, feature or story.
- Specs sidebar: a click on an item now also goes into its folder in the file list above.
- Spec board: a card now says **Visuals** in words, in place of the picture icon, also for linked Markdown files with ASCII wireframes. In the sheet, each visual now says if it is a linked file or a drawing in the story, and has a button that opens exactly that. Before, the only button opened the story.
- Word files (`.docx`) now look like they do in Word: pages with their size and margins, headers, footers, page numbers, fonts, numbered lists, tables and pictures next to the text. Pictures from Visio and Excel (EMF and WMF), grouped pictures and text boxes now show. A chart or picture that has no preview shows a note in its place.
- PDF preview: you can now select and copy text. A scanned PDF that holds only pictures has no text to select.
- The side panel now touches the toolbar, the right edge and the bottom of the window. In a narrow window it starts closed, and Esc or a click on the page closes it. All buttons that are switched on have the same look.
- Sidebar: the file list has normal file and folder icons again. Only the Specs section shows the icons of epics, features and stories. The icon of an epic is a lightning bolt.
- Text inside custom tags is now readable. Plan files from tools such as GSD wrap their text in tags like `<objective>` and `<task type="auto">`, and before, only the front matter showed. The tag name shows as a quiet label. A click on the text opens its source, so the tags stay as they are. HTML comments, scripts, styles and embedded frames stay hidden.
- The back and forward buttons on a mouse now work in every spec tab, on the board, and in the preview sheet.
- The spec browser button at the top right of an editor now opens the file in a new tab. Before, it could replace the file in another spec tab. If a spec tab already shows the file, you go to that tab.
- Spec board: a middle-click or Ctrl+click (Cmd+click on a Mac) opens a card, row or epic in a new tab. A right-click shows **Open in New Tab** and **Copy Path**. A click on a story in the sidebar opens it in the tab of the board, if there is one, so Back returns to the board.
- An open spec now shows its path above the text, such as "All specs / Room booking / Pick a date". A file with several stories shows its file name last. Click an item to open its board. This bar replaces the bar with the headings, and it no longer covers text.
- Outline: dots at the left edge of a Markdown file show the headings (H1 to H4) and your place in the file. Point at the dots to see the outline over the text, and click a heading to go there. This replaces the Outline section below the file list.
- Specs sidebar: each item now has one line. The count of closed stories moved to the hover hint, and a long ID shows only its last part.
- Spec board: the List view has more room for names, and the state icon of a story is in the Status column. A click on an epic opens its board. The title of an epic has the heading color and an icon that shows that it opens the file.
- A jump to a heading now stops directly below the top bar. Before, it stopped too low in VS Code and in the browser version.
- Sidebar: files and specs now show together. A **Specs** section below the files replaces the **Files / Specs** switch. You can fold it, and drag it up to the full height. In a folder without specs, **Set up specs…** lets you say which folders hold epics, features, or stories.
- Folder menu: **Open as Specs** shows only the specs of that folder, in the sidebar and on the board. If the app is not sure, it asks what each folder holds. **Change levels…** corrects a wrong result. You can bookmark a folder as specs.
- Spec board: it now finds stories and epics inside one file, such as a Spec Kit spec or a BMAD epics file. It also finds OpenSpec, Superpowers, Agent OS, Conductor, GSD, and Backlog.md items, and bugs, spikes, and tasks with a type label.
- Spec board: large repos load faster. In VS Code, the board also reads known spec folders that Git ignores, such as `_bmad-output` and `.planning`.
- Spec board: a file in a `features` folder that has only a title and normal text is no longer a card. To bring it back, use **Open as Specs…** or **Change levels…**.
- Split view: a folder split is not available while the Specs section is open and has specs.
- Demos: the web app has a sample project for BMAD, OpenSpec, Spec Kit, Kiro, AI-DLC, Superpowers, GSD, and Backlog.md. The links are in the README.
- Spec board: new and changed specs now have the same marks as in the file list, on cards, rows, and in the List view. A dot on an epic shows that something below it changed, so you also see it when the row is closed. A deleted story stays for five seconds, crossed out in red, and then fades away. A moved file does not show as deleted.
- Spec board: a picture icon with a count shows which specs have wireframes, diagrams or images. A click shows them all in one preview, without opening the spec. This includes ASCII wireframes and Mermaid diagrams in the text, and linked HTML pages, diagram files and images. If a linked wireframe changes, the icon shows it in VS Code.
- The line with the names of the wireframes, diagrams and images above an open spec is gone, so the text starts higher. In the outline, a small diagram icon now marks each heading that has one in its section.
- If you close **Details** at the top of a file, it now stays closed in the next files.
- Browser version: spec paragraphs have the normal text color instead of grey.
- Spec board: stories are now in one row for each parent, and cards no longer repeat the epic name. The rows are the level below the item you opened. Rows with work in progress start open, and a click on a row title opens its board. The "same ID" icon now shows only for stories in the same epic.
- Spec board: the board now also updates after an edit that you save in the app, and after a whole folder is replaced, for example by a Git branch switch. A background update keeps your place.
- Spec board: a new **List** view next to **Board** shows epics, features and stories as rows that open in place, with status, priority, progress and dependencies. Your last view is saved for each workspace. Cards no longer run over the next column, and the epic icon has softer shapes.
- Spec board: a blocked story shows a red stop sign with the ID only. Point at the ID to outline the card that blocks it. While the sidebar shows Specs, a search result for an epic opens its board, and a story opens in the same tab, so Back returns to the board.
- All menus and the board's sort list now share one look: the same corners, row height, hover and check mark.
- Text files (`.json`, `.yaml`, `.txt`, `.log`, `.xml`) now show the same warning as Markdown when the file changes on disk while you have unsaved edits: Review changes, Merge both, Keep mine or Use theirs. Before, Save stopped without a message.
- Top bar: Discard now shows "Changes discarded" with an Undo button for 8 seconds. The arrow that lists open tabs sits next to the address bar. Format JSON moved to the "..." menu (Shift+Alt+F still works). Save stays easy to see in themes with pale buttons, and a line separates Discard and Save from the other tools. The citation button is called "Cite for Chat" again, and "Exit citing" while it is on.
- Spec tabs you are not looking at now free their memory, so many open tabs no longer add up to gigabytes. When you come back to a tab it reloads for a moment and returns to where you left it: the same file, scroll position, collapsed sections, unsaved edits and Cite for Chat notes. If the file changed on disk while you were away, you are asked what to keep, as with any outside change. Undo and Redo history is not kept across this reload. The Focus Mode tab and the Spec Files sidebar stay loaded.
- The Spec Files sidebar and file drawer start much faster and stay responsive in code repositories. Folders that Git ignores (as in `.gitignore`, for example `node_modules`, `bin`, `obj`, `dist`) are still listed, but their contents are read only when you open them, and changes inside them (for example during `npm install` or a build) no longer make the list reload. Spec folders kept in Git are always read in full, whatever their name. Outside Git, a built-in list of common dependency and build folder names is used.
- Files that arrive through Git (pull, merge, checkout, rebase, reset) no longer show up in the Changes list or as highlights to review. This also covers pulls made while VS Code was closed. A local commit does not clear changes: those are still yours to review. A file you edited on top of a pull lists only your own edits.
- Bookmarks now follow a file or folder you move or rename in the Spec Files list, so they keep working instead of greying out.
- Updating links after a move no longer shows the link fix as a change in an open spec or in the Changes list.
- Bookmarks, Home page, and browser-style address bar:
  - Collapsible **Bookmarks** section in the file browser (sidebar and drawer) with nested folders, create/rename/delete/drag-to-move, right-click "Bookmark" on files and folders, and greyed-out state for targets outside the current workspace.
  - Browser-style **address bar** (`Ctrl+L` / `Cmd+L`) with grouped fuzzy suggestions (Bookmarks, Files, Headings, and full-text matches across non-code files) plus a **star button** that toggles bookmarks (including selected blocks/headings) and copies the full path to the clipboard.
  - **Home page** showing the search box, recent bookmarks, bookmarks tree, and recent files; opens automatically in VS Code when the Spec Files view becomes visible with no spec tab open, or anytime via **Ultimate Spec Explorer: Home**.
- The link bar (Open in Tab, Quick Popup, Expand Below, Edit Link) now uses the same look as the text-selection toolbar. Right-clicking a link selects it and shows only the selection toolbar (which has the link button), not the link bar. The link bar for links inside tables uses icons too. The colour tint on menu icons (lists, table, code, diagram) now also shows in the edit toolbar's menus, not just Add block. The Text style, List and Block buttons in the toolbar use the same colour as their menu icons.
- Top bar: Undo / Redo now always sit on the left, next to Back / Forward. Find and the raw-file `<>` button moved to the left of "Cite for Chat", which keeps its label while editing. The side-panel button keeps its slot when it is not offered, so nothing shifts.
- Table lines and header rows are darker and easier to see on light themes. Tables show their outer border without clicking them. The shadow beside frozen columns only shows after the table is scrolled sideways.
- Content width now defaults to Full (a width you already chose is kept). Outside change highlights already defaulted to Keep.
- Comments reworked. A comment on a whole paragraph now highlights the whole paragraph (it was cut off after about 240 characters). You can comment on text that runs across paragraphs, lists and other blocks; it no longer ends up as "orphaned". Once the file is committed in Git, each comment shows who wrote it and when. In the comment box, Shift+Enter or Alt+Enter adds a line break. In the Comments panel, Edit is a pencil that shows when you hover the text, "Close" is now "Resolve" (and "Closed" is "Resolved"), and Delete is an icon.
- Markdown files now open in Ultimate Spec Explorer by default after install. To see the source, use "Reopen Editor With… → Text Editor"; a choice you already made for `.md` is kept. HTML files stay opt-in through "Open With".
- The link toolbar now appears above the link (below only when there is no room) and uses icons instead of text labels; hover an icon for its name.
- The Fit button is gone from the top bar while editing a table. "Fit table to width" is still in the table's menu.
- Toolbars: Comment and Cite to Chat now sit at the end of the text-selection bar; on a block, Add below and Delete are icons (the "..." menu is gone). Heading collapse arrow moved to the right edge without a border, and the + and drag handles sit closer to the text.
- The full-screen table view now really fills the window and stretches the columns to fit. The "Edit as Markdown" buttons are gone everywhere, the TSV button is removed, and Fit no longer shows in full screen, where it did nothing.
- Table controls rebuilt so nothing overlaps: the column ⋯ sits inside its header cell (above it for narrow columns), the row ⋯ in a strip left of the table, Expand beside the table's top-right corner. The Insert + sits outside the table, exactly centred on a guide line that shows where the new row or column goes; the row ⋯ steps aside while it shows. You can now resize a column by dragging any cell's border, not just the header, and the whole border lights up.
- The preview sheet (Quick Popup) shows text files in the same editor view as the main page, read-only, and has Back / Forward buttons to retrace the links you followed inside it.
- Text files (`.txt`, `.log`, `.json`, `.yaml`, `.xml`) open in the spec browser in an editor: edit and Save, line numbers, fold / unfold sections, find, colour-coding, and a Format JSON button in the top bar. Select text with Cite for Chat on to add a note with its line numbers. If the file is in Git, changes since the last commit show as green / red lines.
- File info now holds History as an accordion under File metadata; the separate History tab is gone. Both start expanded in the side panel; the File metadata copy shown inside the document starts collapsed.
- Plain text files (`.txt`, `.log`, `.json`, `.yaml`) now open in the spec browser as a read-only text view, and in the file list and right-click menu.
- File list: folder icons get their own colour, the copy-link button matches the row text, and the folder guide line now starts right under its chevron.
- Hover or right-click a link to get a toolbar: for local links, Open in Tab, Quick Popup, Expand Below and Edit Link; for web links, Edit Link only. Click and middle-click work as before.
- Inline `code` now uses your theme's editor colour for Markdown code (for example soft orange in Dark Modern) instead of the flat grey preformat colour.
- Editor: clicking to the right of a numbered or bulleted item that has sub-points now puts the cursor at the end of its text, not next to the number.
- The text cursor (I-beam) shows anywhere over the page, including empty space, like Word. Links, buttons, checkboxes and pictures keep their usual cursor.
- Changes list (bottom left) is simpler: one row per file with a pill showing how many sections changed, Accept / Reject for the whole file, and the folder on a second line, shortened from the front so the part nearest the file stays visible. Accept and reject single changes on the page.
- Change marks beside the scrollbar show where each change is (green added, red removed, orange edited). Click one to jump there.
- Change bars now mark only the changed lines and table rows, not the whole table or list.
- Accept buttons turn green and reject buttons red on hover.
- One button style across the top bar, format bar and menus: top bar icons lose their boxes, and each area has at most one filled button (Save while you have unsaved changes, otherwise Cite for Chat).
- In dark mode the top bar, format bar and menus sit on a slightly lighter panel with a faint edge so they stand out from the page. In light mode menus use a shadow instead of a border.
- Sparing colour: Comment is soft amber and Cite soft blue in the format bar, Delete is red, and the add-block menu tints list, table, callout, code and diagram icons.
- With text selected, the format bar shows formatting buttons first, then Comment and Cite, then the block-type menus. In the block menu (⋯), Delete sits apart behind a divider.
- PDF preview: JPEG 2000 pictures now show. Before, their place stayed blank.

## 1.0.0

First stable release.

```mermaid
flowchart LR
---
title: "Mermaid Diagram"
---
flowchart LR
  %% @swimlanes false
  %% @icon lane_main users
  subgraph lane_main["Process"]
    A["Start"]
    B["End"]
  end
  A --> B
  class lane_main c1
  classDef c1 fill:#e0f2fe

- Changes list: a label at the bottom-left shows when other Markdown files are changing or have changed (by an AI, a script or by hand). Open it (`Alt+Shift+C`) to see each changed file with its number of changes, lines added and removed, and one-line summaries. Accept or reject per change, per file or for everything (rejecting asks first and can be undone for 5 seconds), and step through files with Previous / Next (`Alt+]` / `Alt+[`). Reject waits until a file has stopped changing for 5 seconds. When a folder opens, every Markdown file's current text is remembered, so later changes show full details.
- HTML files: diagrams made with Ultimate Diagram 1.7.0 or later save straight back to their file when you click Save (or press `Ctrl/⌘+S`) inside the diagram. Other HTML pages show as a normal page preview, with their own styles and images, working links, and **Open in text editor**.
- Mermaid and HTML diagrams warn before you lose unsaved diagram edits: Save / Discard / Cancel when you switch files, and a banner when the file changes on disk.
- Cite for Chat works in HTML pages (select text, click a table row or any part of the page, or box an area) and on single shapes and lines in diagrams.
- `.html` files can be opened with **Open With → Ultimate Spec Explorer**.
- Table changes: an edited row now shows its changed cells even when its first cell was edited or the first column repeats (e.g. an Actor column), instead of showing as one row deleted and another added.
- Changes made while a spec was closed (by an AI, a script or by hand) are now highlighted when you open it, in every folder, Git or not. The spec browser remembers each file as you last reviewed it, in its own storage outside your workspace.
- Removed paragraphs, tables and other blocks now appear where they used to be in the change view, instead of all at the top of the page.
- Version History: a History tab in the right panel lists the commits that changed the open Markdown file. Pick one (or "Changes since last commit") to compare the file with that version using the visual diff; **Hide** a difference or **Restore** the old part as an unsaved edit.
- Fix "Webview is disposed" errors piling up in the extension's Runtime Status after a spec browser tab or the Spec Files view was closed.
- Find and replace inside the open file: `Ctrl/⌘+F` to find, `Ctrl+H` (`⌘+⌥+F` on Mac) to replace, or the search button in the toolbar.
- Rename the extension listing to Ultimate Spec Explorer. The extension ID remains `KhanhChu.ultimate-spec-browser`.

## 0.2.40

- Browse and edit Markdown specifications with structured tables.
- Review external changes and collect notes with file references.
- Navigate workspace files and preview supported reference materials.
