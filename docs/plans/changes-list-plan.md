# Plan: Changes List (review outside changes across files)

Status: **Ready to build** (2026-12-04). Decisions recorded in section 11 (answers to Q1–Q12).
Packages: `packages/ui-core` (label, list, review logic), `packages/ide-ext` (folder scan, file events already exist), `packages/web` (folder scan, change polling).
Builds on: the remembered "last reviewed" copies (`getReviewedCopy` / `saveReviewedCopy`), the diff engine (`computeSpecDiff`, `acceptBlockDiff` / `rejectBlockDiff`, `acceptTableRowDiff` / `rejectTableRowDiff`), file activity tracking (`ui/fileActivity.ts`, `onFileActivity`), the Jump pill and the Review tray.
Roadmap: new row in `project-summary.md` §3 (Inline Diffs area).

## 1. Goal

An AI agent (or a colleague, or a script) edits several specs while the BA has one file open — maybe while they are editing it. Today the file browser only puts a dot on changed files; to see what changed the BA must open each file.

The Changes List answers *"What changed, where, and do I keep it?"* without leaving the file they are on:

- A small floating **label** says files are changing / have changed.
- Clicking it opens a floating **Changes list**: every file changed since it was last reviewed, with counts and one-line summaries.
- **Accept / Reject** each change, each file, or everything — for open and closed files.
- **Previous / Next file** to walk through the changes one file at a time.
- Works alongside Review mode (notes) and editing.

## 2. Guiding rules

- **One baseline.** "Changed" always means "differs from the file's last reviewed copy". The list, the page highlights and the Jump pill always agree.
- **Accept is always safe; Reject never fights a writer.** (Section 6.)
- **Never lose the user's unsaved edits.** Changes to the open file go through the open page.
- **No new libraries.**

## 3. What counts as a changed file

A Markdown file (`.md`, same rule as reviewed copies) whose text on disk differs from its reviewed copy, or that is new / deleted:

| State | Shown as | Accept | Reject |
|---|---|---|---|
| Changed | `4 changes · +12 −3 lines` | Reviewed copy = current text | Disk text = reviewed copy (one change: opens the file first; see section 8) |
| New file (no copy, created while watched) | `New file · 40 lines` | Keep it (store copy) | Delete the file (asks first: "Delete new-flow.md?"; to the Trash where the host supports it) |
| Deleted file (copy exists) | `Deleted` | Forget the copy | Restore the file from the copy |

Files with a copy equal to the disk text are not listed.

## 4. Knowing every file's baseline (folder scan)

So files never opened can still show details:

- **On folder open** (and when a folder is added), scan Markdown files in the background, after the first file is shown:
  - No copy yet → store the current text as the copy (baseline).
  - Copy exists and differs → the file joins the Changes list (this catches edits made while the spec browser was closed).
- Same skips as the file browser (hidden / dependency folders) and the existing limits (2 MB per file, 5,000 copies in total, least recently used dropped first). Past the limit, the list notes "Some files are not tracked (limit reached)".
- **VS Code:** the scan runs in the extension (reads files directly, no round trip per file) and sends one result.
- **Browser version:** runs in the page with the folder handle; small batches during idle time.
- Edits made **before** a file ever had a copy cannot be shown as changes — that file just starts from its current text.

## 5. Noticing changes while open

- **VS Code:** the existing file watcher already reports every write (`onFileActivity`). On each event for a Markdown file, re-read it and recompute its entry (debounced per file, ~300 ms).
- **Browser version:** today it only checks the open file and added / removed files. Add: every poll, compare each tracked file's last-modified time and re-read only those that changed.
- The open file keeps its live in-page diff as today; its list entry is computed from the in-memory text (so unsaved edits are not counted as outside changes once they are made by the user).

## 6. When is a change "complete"?

Nothing tells us when an agent is done, so:

- A file is **changing** while writes keep arriving, and **settled** after `UPDATING_WINDOW_MS` with no new write. That constant drops from 8 s to **5 s** and stays the single rule for both the file browser's pulsing dot and the list.
- Changing files show a pulsing **Updating…** tag; their counts update live.
- **Accept** is allowed at any time: it stores what is there now. Later writes show up as new changes only.
- **Reject** is disabled while the file is changing (tooltip "Still being changed"), so it never races the writer.
- **Accept all** on a changing file asks: "Still being changed. Accept what's there now?"
- A change is complete once it is accepted or rejected; anything written after that is a new change.

## 7. The floating label

- Appears only when at least one file is listed. Hidden when the list is empty.
- Text: `3 files changing` (pulsing dot) while any is changing, else `3 files changed`.
- Click → opens the Changes list. Keyboard: focusable button; shortcut (section 11).
- Position: **bottom-left** of the page (the Review tray and the Jump pill are bottom-right), moving right when the file drawer is open. The list opens above the label.
- Never opens the list by itself: only the label appears when changes arrive.

## 8. The Changes list

```
┌ Changes · 3 files ───────── Accept all  Reject all  ✕ ┐
│ ◀ Prev file   2 / 3   Next file ▶                      │
│ ▾ specs/refunds.md        3 changes · +12 −3   ✓ ✗    │
│     Table “Refund rules”: 1 row added, 1 changed ✓ ✗  │
│     Paragraph under “Scope” edited             ✓ ✗    │
│     “Old limits” section removed               ✓ ✗    │
│ ▸ specs/payments.md  Updating…  2 changes · +5 −0  ✓  │
│ ▸ specs/new-flow.md       New file · 40 lines   ✓ ✗    │
└────────────────────────────────────────────────────────┘
```

- **Files:** sorted by folder then name (open file first). Each row: path, Updating tag, counts, Accept all / Reject all for that file. Click the name → open the file (in this tab).
- **Counts:** number of changes = number of change entries the page would show; lines = lines added / removed between copy and current text.
- **Summaries:** one line per change, built from the diff entry:
  - Prose: `Paragraph under “<nearest heading>” edited / added / removed`
  - Heading: `Heading “<text>” renamed / added / removed`
  - Table: one line per table — `Table “<nearest heading>”: 1 row added, 2 rows changed`; Accept / Reject applies to the whole table (row-level choices stay on the page)
  - Diagram: `Diagram “<name>” updated`
  - Click a summary → open the file and scroll to that change (same highlight as the Jump pill).
- **Prev / Next file:** open the previous / next listed file and jump to its first change.
- **Accept on a closed file:** applied to the stored copy directly, using the same engine functions the page uses (`acceptBlockDiff`, …) on (copy, disk text). Nothing on disk changes.
- **Reject one change on a closed file:** opens the file and jumps to that change; the user rejects it there (with the page's normal buttons).
- **Reject all for a closed file, or for the whole list:** one confirmation ("Reject all changes in 3 files?"), then the files are written back from their copies with `saveFile`. An **Undo** toast for **5 s** puts every file back as it was before.
- **On the open file:** the list calls the page's existing accept / reject, so dirty edits are kept and the page updates at once.
- Works with Review mode on: notes can still be added on the page; the list and the Review tray sit apart (section 11). Editing stays possible while the list is open.
- Collapse / expand all; the list remembers expanded files while open.

## 9. Code layout

- `diff/changeSummary.ts` (new, pure): `summarizeChanges(copy, current) → { entries, lineAdds, lineRemoves, lines: ChangeLine[] }` and `applyChange(copy, current, lineId, 'accept'|'reject') → { copy, current }`.
- `ui/changesList.ts` (new): label + list rendering and events (no app state).
- `ui/changesTracker.ts` (new): per-file entries, settle timers (reuses `fileActivity` timing), scan results.
- `app.ts`: wiring (open file goes through existing accept / reject; others through `applyChange` + adapter).
- Adapter: optional `scanReviewedCopies?(): Promise<{ changed: string[]; untracked: number }>` (VS Code host-side scan; browser version implements it in `webAdapter`). `deleteFile` / restore use the existing `fileOp`.
- Adapter: optional `onReviewedCopyChanged?(cb: (relativePath) => void)`. VS Code: the host tells every other spec browser tab when a copy is saved, so their lists and page highlights refresh (several tabs stay in sync). Browser version: single tab, not needed.
- CSS: `spec-browser.css` (label, list), reusing the Review tray card style.

## 10. Tests and work order

Tests: `changeSummary.test.ts` (summaries per block type, line counts, accept / reject per line on a closed file, new / deleted files), `changesTracker.test.ts` (settle timing, Reject disabled while changing, scan results), `changesList.test.ts` (render, buttons, Prev / Next), ide-ext scan test (baseline vs changed, limits), web adapter polling test.

Order:
1. `changeSummary.ts` + tests.
2. Folder scan (VS Code host + browser version) + tests.
3. Tracker + live updates.
4. Label + list UI, Accept / Reject, Undo toast.
5. Prev / Next, jump to change, Review-mode layout.
6. Docs.

Rough size: ~500 lines logic, ~500 lines UI, ~500 lines tests. One PR, or two (logic + scan, then UI) if review is easier.

## 11. Decisions (2026-12-04)

| # | Question | Decision |
|---|---|---|
| Q1 | Where the label and list float | Bottom-left (Review tray and Jump pill stay bottom-right). |
| Q2 | Table changes in the list | One line per table; Accept / Reject the whole table. Row-level choices on the page. |
| Q3 | Reject one change in a closed file | Open the file first, reject there. |
| Q4 | Reject a new file | Delete after asking (Trash where possible). |
| Q5 | Reject all (per closed file / whole list) | Ask once, then write directly. |
| Q6 | Settle time | 5 s; the file browser dot moves to 5 s too (one rule). |
| Q7 | Browser version, closed files | Poll last-modified times every 5 s; re-read only changed files. |
| Q8 | Auto-open the list | No; the label only. |
| Q9 | User's own edits in VS Code's text editor | Count as outside changes. |
| Q10 | Undo after Reject all | Undo toast for 5 s. |
| Q11 | Several spec browser tabs | Shared and in sync (host broadcasts copy changes). |
| Q12 | Keyboard shortcuts | `Alt+Shift+C` opens / closes the list; `Alt+]` / `Alt+[` next / previous changed file (not asked; recommended default, easy to change). |
