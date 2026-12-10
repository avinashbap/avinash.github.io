# Shared files for the tools

The tools in `apps/` share a stylesheet and four small scripts. Each script is a plain `<script src>` file with no dependencies: it works on the site and from a downloaded copy opened as a file and makes no network requests. Only `workspace.js` saves anything itself (the list of projects, notes on each tool's work, and comments). Each defines one global in the browser and `module.exports` in Node, so the tools' tests can `require` it.

| File | Global | What it does |
| --- | --- | --- |
| `tools.css` | | The site's fonts and colours, the bar, notes, feedback box and More free tools list, the import panel (`.imp-`), the Next step box (`.handoff-`), the project bar (`.ws-`), and an accessibility floor for every tool: form fields edged at 3:1 contrast, the focus of a file input shown on its button-like label, and on phones and touch screens buttons, lists and button-like labels at least 44px with 16px text in fields |
| `workspace.js` | `AvinashWorkspace` | Projects, share links and comments: which project a page saves to, the project bar, and the files that carry a project, every project or a set of comments |
| `image.js` | `AvinashImage` | Pictures for slides: `toPng(svgElementOrMarkup, { scale, background })` draws an SVG to a PNG (the page styles are written onto a clone first, fonts fall back to system fonts), `download(blob, name)`, `copy(blob)` (false when the browser will not copy images: offer the download), `canCopy()`, plus `size`, `standalone` and `fileName`. Load it only in tools with a picture button. |
| `import.js` | `AvinashImport` | Reads pasted or opened rows, matches columns to a tool's fields, reads levels such as High or 80%, and draws the import panel |
| `handoff.js` | `AvinashHandoff` | Sends a result from one tool to another in the same browser |
| `backlog.js` | `AvinashBacklog` | Writes stories and tasks as a CSV that Jira or Azure DevOps can import |
| `markdown.js` | `AvinashMarkdown` | `toHtml(md)` turns the small Markdown the tools write (headings from `###`, paragraphs, lists, tables with a header row, bold, italic, code, fences, quotes) into HTML for the project pack on My workspace. Everything is escaped: no raw HTML, no links; it never throws. Tested in `test/markdown.test.js`, with escaping and injection cases |

Load them before the tool's own scripts:

```html
<script src="../shared/workspace.js"></script>
<script src="../shared/import.js"></script>
<script src="../shared/handoff.js"></script>
<script src="../shared/backlog.js"></script>
<script src="src/app.js"></script>
```

`workspace.js` must come first: a tool's storage key depends on the page's project, and the page's project is settled when `workspace.js` loads. `tools/apps-chrome.mjs` writes that line (the `workspace-script` block) and the bar's placeholder (`workspace-bar`) into every tool page. The pages' Content Security Policy (`script-src 'self'`) already allows them.

## import.js

- `parseTable(text)` returns `{ rows, delimiter, lines }`. It strips a byte-order mark and picks the delimiter: tab, then semicolon, then comma, whichever splits the first row and most of the next rows. Quoted cells can hold the delimiter, doubled quotes and line breaks. Cells are trimmed. Blank rows at the start and end are dropped; blank rows in between stay, so line numbers are right. `lines[i]` is the line of the text where row `i` starts. A quote that's never closed makes it read the text again one line at a time.
- `isExcelFile(bytesOrName)` is true for an Excel workbook, from its name (`.xlsx`, `.xls`, `.xlsm`, `.xlsb`) or its first bytes. Show `EXCEL_MESSAGE` when it is.
- `FIELD_ALIASES` maps common field keys (`title`, `id`, `type`, `description`, `criteria`, `status`, `priority`, `points`, `owner`, `due`, `start`, `end`, `parent`, `release`, `theme`, `notes`) to the lower-case column names they go by, including Jira's and Azure DevOps's.
- `guessColumns(header, fields, hasHeader?)` returns `{ hasHeader, map }`, where `map` is `{ fieldKey: columnIndex }` and `-1` means not used. `fields` is `[{ key, label, aliases?, required? }]`. A field answers to its label, its extra aliases, its key and the `FIELD_ALIASES` for its key. Exact names win, then names that contain an alias as whole words ("Risk title"); each column is used once. Jira's `Custom field (Story Points)` and `Fix Version/s` read as `story points` and `fix version`. The first row is a header when it names a field and isn't mostly numbers; pass `hasHeader` to decide yourself. With no header, the fields take the columns in order.
- `toRecords(rowsOrTable, map, hasHeader, fields?)` returns `{ records, skipped, lines }`. Each record has every field key, with `""` when the column isn't used. Blank rows are passed over; rows missing a required field go in `skipped` as `{ line, reason }`, such as `{ line: 4, reason: "no name" }`. Pass `parseTable`'s result as the first argument and `line` is the line in the text; pass plain rows and it's the row number. `lines[i]` is the line of `records[i]`.
- `readLevel(value, max)` returns a whole number from 1 to `max`, or `null`. It reads numbers, H/M/L, high/medium/low, very high/very low, critical/major/minor, likelihood words such as rare and almost certain, and percentages (on a 1 to 5 scale, 0–20% is 1 and 81–100% is 5; 0.8 counts as 80%).
- `panel(container, options)` draws an import panel in `container` and returns `{ open(text?), clear() }`. Browser only.

### The import panel

```js
const importer = AvinashImport.panel(document.getElementById("import-box"), {
  idPrefix: "risk-import",        // ids start with this; default "imp"
  fields: [
    { key: "title", label: "Risk", aliases: ["risk"], required: true },
    { key: "description", label: "Cause" },
    { key: "likelihood", label: "Likelihood", aliases: ["probability"] },
  ],
  title: "",                      // optional line above the box
  hint: "",                       // optional; the default names the fields
  allowReplace: true,             // false hides Replace my list
  onImport({ records, skipped, mode }) {
    // mode is "add" or "replace". Push an Undo step, change the work,
    // save it, and return the message to show in the panel.
    return `Added ${records.length} risks. Undo takes them out again.`;
  },
});
```

The panel has a box to paste into and an Open a CSV file button (Excel files get `EXCEL_MESSAGE`; a file dropped on the box opens too). Once there's text, it shows a checkbox for whether the first row holds column names, a table with a column picker for each field (prefilled by `guessColumns`, with Not used and required fields marked), a line such as "12 rows ready, 1 skipped (line 4: no name)", and Add to my list and Replace my list. The buttons are off until a row is ready. After an import the box is emptied and the message from `onImport` shows in the panel's status line; return `false` from `onImport` to keep the text. `open(text)` opens a surrounding `<details>`, puts the text in and focuses the box. Everything is written with `textContent`; the panel saves nothing.

Put it in a `<details class="imp-details">` with a `<summary>`, near the list it fills. Its look comes from `tools.css` and the tool's own button and select styles.

## handoff.js: sending work to another tool

A tool can hand its result to another tool. The contract:

1. The sender calls `AvinashHandoff.send({ from, to, label, format, text, data })`. It writes `make(…)`, which is `{ v: 1, from, to, label, format, text, data, at }`, to this browser's storage under `KEY` (`"avinashba.handoff"`), then opens `../<to>/#from=<from>` (or `../<to>/index.html#from=<from>` from a downloaded copy). It returns `false`, and stays on the page, when storage is blocked or `to` isn't a tool in `TOOL_NAMES`.
2. The receiver calls `AvinashHandoff.receive("<its id>")` at start-up, before choosing between a sample and saved work. Only an address starting `#from=` makes it look. It reads the payload, removes it, takes `#from=…` out of the address with `history.replaceState`, and returns the payload, or `null` when there's none, it's for another tool, the sender doesn't match the address, or it's more than `MAX_AGE` (30 minutes) old.
3. The receiver merges `payload.text` (and `payload.data`) into the work according to `payload.format`, pushes an Undo step with what was there before, hides the example note, saves, and says where it came from with `TOOL_NAMES[payload.from]`, for example "Brought in 5 stories from Notes to Stories. Undo takes them out again."

`text` is always a string. `format` says how to read it; the formats in use are `"stories"` (Story Checker's text), `"story"` (one story with its criteria lines), `"csv"` (a header row, then rows), `"lines"` (one value per line) and `"notes"` (plain note lines). `data` is optional extra JSON, such as `{ title }`.

`accept(json, toolId, now)` is the pure check behind `receive`, and `url(to, from, protocol)` the address `send` opens, for tests. The payload never leaves the browser: it's in local storage for the moment between two pages of the same site.

## workspace.js: projects, share links and comments

Everything stays in this browser. A share link carries a copy of one tool's work after the `#`, which browsers never send to a server; a file only leaves the computer when the person downloads it.

### Storage

All keys start `avinashba.`.

| Key | What it holds |
| --- | --- |
| `avinashba.workspace.v1` (`INDEX_KEY`) | `{ v: 1, active, author, backupAt, projects: [{ id, uid, name, created }] }` |
| `dataKey(tool, id)` | The tool's own saved work, in its own shape |
| `dataKey(tool, id) + ".backup"` | Earlier work, kept when something replaced it |
| `dataKey(tool, id) + ".meta"` | `{ updated, title, summary, from: [{ tool, at }] }` (the last five hand-offs) |
| `dataKey(tool, id) + ".comments"` | `[{ id, about: { id, label } \| null, text, author, at, resolved, resolvedAt }]` |

- `dataKey(tool, "default")` is `avinashba.<tool>.v1`, the key every tool used before projects, so work saved then is simply in the project "My work". Other projects add their id: `avinashba.<tool>.v1.<id>`.
- `id` is the local id used in keys: `"default"`, or `"p-"` and 8 letters and digits. `uid` is the project's identity in files and links, so comments sent back find the right project. New projects have `id === uid`; "My work" gets a random uid when the index is first made.
- `readIndex` never throws. A missing or garbled index becomes a fresh one with "My work"; projects with bad ids are left out; work, a backup or comments saved under an id the index doesn't list comes back as "Recovered project". The repaired index is written back, so the "My work" uid stays the same. No work is deleted.
- `author` is the name last typed in a comment form. `backupAt` is when every project was last downloaded.
- `resolvedAt` is when a comment was last resolved or reopened; merging takes the newer state.
- A tool has work in a project when its data key exists and isn't blank. Deleting a project removes all four keys for every tool; "My work" can only be cleared.

### Pure functions

They take a `storage` object like `localStorage` (`getItem`, `setItem`, `removeItem`, `key`, `length`) and an optional `now` (a number, a `Date` or an ISO date), so the tests run them in Node with a stand-in. Bad stored data is read as empty, never thrown. Functions that change something throw an `Error` with a plain message when they can't (for example "Give the project a name." or "This browser didn't let the page save…").

- `INDEX_KEY`, `DEFAULT_ID` (`"default"`), `DEFAULT_NAME` (`"My work"`), `LIMITS` (the caps below).
- `TOOLS`: the 22 hosted tools, frozen, in stage order: `{ id, name, stage, global, scripts }`. `global` is the tool's browser global (`StoryMap`, `Prio`, …) and `scripts` its own files as listed in its `index.html`, in order, without `src/app.js`, so a page can load a tool's core code. `STAGES`: `{ id, label, hint }` for discover, define, plan and deliver. `toolById(id)` returns a tool or `null`.
- `dataKey(tool, projectId)`, `readIndex(storage, now?)`, `writeIndex(storage, index)` (cleans the index, saves it and returns it).
- `createProject(storage, name, now?)` returns `{ id, uid, name, created }`. The name is trimmed to one line of at most 80 characters; a name already used gets " (2)", " (3)" and so on. It doesn't switch to the new project.
- `renameProject(storage, id, name)`, `deleteProject(storage, id)` and `clearProject(storage, id)` (both return how many keys were removed), `setActive(storage, id)` (`true`, or `false` for an unknown project).
- `toolState(storage, tool, id)` returns `{ hasWork, bytes, meta, comments }`. `projectSummary(storage, id)` returns `{ project, active, updated, bytes, withWork, openComments, tools }`, where `tools` has all 22 as `{ id, name, stage, hasWork, bytes, meta, comments, openComments }` (the last two are counts), or `null` for an unknown project. `readMeta(storage, tool, id)` returns the clean meta or `null`.
- `recordSaved(storage, tool, id, { title, summary }, now?)` writes the meta and keeps `from`. `recordArrival(storage, tool, id, fromTool, now?)` adds a hand-off to `from`.
- `comments(storage, tool, id)`, `addComment(storage, tool, id, { about, text, author }, now?)`, `setResolved(storage, tool, id, commentId, resolved, now?)` (the comment, or `null`), `deleteComment(storage, tool, id, commentId)` (`true` when it was there).
- `toProjectFile(storage, id, now?)` returns `{ format: "avinashba-project", v: 1, exported, project: { uid, name }, tools: { <tool>: { data, meta, comments } } }` with the tools that have work or comments (`data` is `null` for comments only, and for work that can't be read).
- `toWorkspaceFile(storage, now?)` returns `{ format: "avinashba-workspace", v: 1, exported, projects: [<project file>] }` and sets `backupAt` in the index.
- `toCommentsFile(storage, id, now?)` returns `{ format: "avinashba-comments", v: 1, exported, project: { uid, name }, author, comments: { <tool>: [ … ] } }`.
- `parseFile(text)` returns `{ kind: "project" | "workspace" | "comments", value }` or throws a plain `Error`. It refuses text over 10 MB, anything that isn't one of the three formats, a newer `v`, a tool these pages don't have, and data, notes or comments of the wrong type (data must be an object, an array or `null`). Text is capped (names 80 characters, titles 200, summaries 120, comments 2,000, 500 comments a tool), broken comments are dropped and unknown fields are left out.
- `importProject(storage, projectFile, mode, now?)` returns `{ project, tools, backups }`. `"new"` adds the project with the file's uid when no project here has it, otherwise with a new one (a repeated name gets " (2)"). `"update"` finds the project with the file's uid and replaces its work tool by tool, keeping each tool's old work as its `.backup`; tools not in the file are left alone and comments are merged. It throws when there's no project to update.
- `mergeComments(storage, commentsFile, now?)` returns `{ project, added, updated }`: it adds comments it hasn't got (by comment id, so the same file twice adds nothing) and takes a resolved or reopened state that's newer than its own. It throws when no project here has the file's uid.
- `encodeShare(object)` resolves to `"z."` and base64url of the deflate-raw JSON, or `"j."` and base64url of the JSON where the browser has no `CompressionStream`. `decodeShare(text)` resolves to the object, or rejects with a plain `Error` for a damaged or cut link, more than 3 MB once unpacked, more than 200,000 characters, or a browser that can't unpack it. A full stop or bracket pasted on the end is ignored.
- `makeShare({ tool, data, title, project, author }, now?)` is what a link carries: `{ format: "avinashba-share", v: 1, tool, title, project: { uid, name }, author, at, data }`. `readShare(value)` checks it: a known tool and `data` an object or array, or `null`.
- `usage(storage)` returns `{ bytes, keys }` for the `avinashba.` keys, at two bytes a character. `shortDate(iso, withYear?)` gives "10 Dec", or "4 Mar 2025" outside this year.

### The page

In the browser the page's project is settled when the script loads, before anything else:

1. `?project=<id>` in the address makes that project active and leaves the address (`history.replaceState`). An unknown id leaves the active project as it was, and the bar says so.
2. `#from=<tool>` with a fresh hand-off payload (`avinashba.handoff`) for this page that carries `project` uses that project and makes it active, so a hand-off never lands in another project. The payload stays for `AvinashHandoff.receive`.

Then:

- `key(tool)`: the data key for this page's project. Use it for the tool's `STORAGE_KEY`; the backup key stays `STORAGE_KEY + ".backup"`.
- `project()`: `{ id, uid, name }` of this page's project. `storage()`: `localStorage`, or `null` when it's blocked.
- `saved(tool, { title, summary })`: call after every save. It writes the meta at most once a second, always after the last call, and when the page is hidden or left.
- `register(tool, { items, focusItem, isSample, flush, saves })`: shows the project bar; returns `{ refresh }`, or `null` when storage is blocked or the tool isn't in `TOOLS`. `items()` lists `[{ id, label }]` a comment can be about (500 at most); `focusItem(id)` scrolls to one and focuses it; `openShared(data, info)` shows shared work as an unsaved copy (the tool's sample mode); `isSample()` is true while an example or shared copy is on screen; `flush()` saves anything pending (called before switching project and before sharing). Every callback is optional and wrapped, so a throwing callback doesn't break the bar. `saves: false` is for a tool that keeps nothing it loads (Compare Two Exports): the Share panel and the switch messages say so, and only comments are kept. The tool itself reads a `#share=` link at start-up with `receiveShare` and shows it in its sample mode; `openShared` is not called by the bar. A `#share=` link pasted into a page that is already open reloads it.
- `refresh()`: draws the bar again. The bar also looks again after clicks, edits, `saved()` and changes in other tabs, so tools rarely need it.
- `hasShare()`: `true` when the address has `#share=`. `receiveShare(tool)` takes `#share=…` out of the address and resolves to `{ data, title, project: { uid, name }, author, at }`, or `null` when the link is damaged or for another tool; the bar says which, with a link to the right tool.
- `noteArrival(fromTool, toTool)`: `AvinashHandoff.receive` calls it, for the "Came from" link.
- `requestPersist()`: asks the browser to keep the site's storage (`navigator.storage.persist()`), without waiting.

Loaded on a page that never calls `register`, the script only settles the project (and writes the index the first time); the bar stays hidden.

### The project bar

`register` fills `<div class="ws-bar" id="ws-bar">` and gives it `role="region"` and the label "Project". Everything is built with `textContent`.

| Part | id / class | What it does |
| --- | --- | --- |
| Project list | `#ws-project` (`.ws-select`), label "Project" | The projects, then "New project…". Choosing another project asks first (`#ws-switch`: "Switch this page to “X”? Nothing is lost…", `#ws-switch-go`, `#ws-switch-cancel`), so moving through the list with the keyboard doesn't reload the page. Switching saves, makes it active and reloads without the `#` part. |
| New project form | `#ws-new`, `#ws-new-name`, `#ws-new-create`, `#ws-new-cancel`, `#ws-new-status` | Creates the project, asks the browser to keep the storage, saves, switches and reloads. |
| Came from | `#ws-from` (`.ws-from`) | "Came from Notes to Stories · 10 Dec", a link to that tool in this project; only after a hand-off. |
| Share | `#ws-share-button` (`aria-expanded`), panel `#ws-share` | The link in a read-only field (`#ws-share-link`), Copy link (`#ws-share-copy`; without clipboard access it selects the link and says to press Ctrl+C), the length (`#ws-share-length`), a warning over 8,000 characters and no link over 200,000 (`#ws-share-warn`), and Download the project file (`#ws-share-file`). While an example or shared copy is on screen, or nothing is saved, the panel says why instead of showing a link (`#ws-share-reason`). |
| Comments | `#ws-comments-button` ("Comments (n)", n open), panel `#ws-comments` | Open comments first, newest first, each with About (and Go to when the item is still there), text, author, date, Resolve or Reopen, and Delete with a confirm step. The add form (`#ws-comment-about`, `#ws-comment-text`, `#ws-comment-author`, `#ws-comment-add`); Download comments to send back (`#ws-comments-download`) and Open a comments file (`#ws-comments-open`). Off while an example or shared copy is on screen (`#ws-comments-reason`). |
| My workspace | `#ws-home` | `../workspace/` |
| Notes | `#ws-status` (`role="status"`), `#ws-notice`, `#ws-tab-note`, `#ws-shared-note` | Results, including the one after a reload; a link that couldn't be opened or an unknown project; "You switched to “X” in another tab…" with Switch here too (`#ws-tab-switch`); "Shared with you: …" with Save as a new project (`#ws-shared-new`) and Replace my … (`#ws-shared-replace`, with a confirm step when there's work to replace). |

Escape closes a panel (focus goes back to its button), the new project form or the switch question. Opening a panel moves focus to its heading. The look is in `tools.css` (`.ws-`): one row that wraps on narrow screens, 44-pixel controls on phones and touch screens, and nothing in print.

Shared work: after `receiveShare` gives data and the tool shows it with `openShared`, the bar's note offers Save as a new project (a project with the link's uid and name when that uid is free here, otherwise a new uid and the name with " (shared)"; it's made active and the page reloads) and Replace my … in “project” (the current work goes to `.backup`, the shared work is saved and the page reloads, saying Undo isn't available but the backup is kept). The note shows while `isSample()` is true.

## backlog.js

- `TARGETS` is `[{ id: "jira", label: "Jira" }, { id: "azure-devops", label: "Azure DevOps" }]`.
- `toCSV(items, target)` returns the CSV text without a byte-order mark (the tool's download adds it). `items` is `[{ title, story, description, criteria: [string], type: "story" | "task", parent, priority, labels: [string] }]`. `toRows` returns the same as rows.
  - Jira: Summary, Issue Type (Story or Task), Description (the story sentence, the description, then "Acceptance criteria:" and a "- " line per criterion), Priority (Highest, High, Medium, Low or Lowest), Labels (space-separated; spaces in a label become "-"), Parent (a name; Jira's importer maps it to Epic or Parent).
  - Azure DevOps: Work Item Type (User Story or Task), Title, Description (the story sentence and the description), Acceptance Criteria (one line per criterion), Priority (1 to 4), Tags (separated by "; "), Parent (a name).
  - Priority reads words such as High or Must and numbers 1 to 5 (1 highest); anything else is left blank. Must is Highest or 1, Should High or 2, Could Medium or 3, Won't Lowest or 4.
  - Titles are one line, at most 120 characters, with no leading "to " and no trailing period. With no title, the "I want …" part of the story is used. Items with nothing to call them are left out. A value starting with =, +, - or @ gets a leading apostrophe, so a spreadsheet doesn't run it as a formula.
- `shortTitle(text)` and `titleFor(item)` are the title rules on their own.

## Develop

```
node --test
```

| File | What it tests |
| --- | --- |
| `test/import.test.js` | Reading tab, comma and semicolon text, quotes, line breaks, the byte-order mark, unclosed quotes; Jira and Azure DevOps headers; records and skipped rows; levels |
| `test/handoff.test.js` | Payloads, the age and tool checks, sending and receiving with a stand-in window, and that `TOOL_NAMES` matches the folders in `apps/` |
| `test/backlog.test.js` | Both CSV shapes, quoting, criteria, labels and tags, priorities, titles, and reading a backlog CSV back with `import.js` |
| `test/workspace.test.js` | `TOOLS` against `_data/tools.yml` and each tool page's scripts and bar, keys, index repair, projects, notes, comments and merging, the three files, `parseFile` refusals, `importProject`, share links (both kinds, damaged and oversized) |

`test/handoff.test.js` also checks that a payload carries the sender's project and that `receive` tells the workspace where it came from.

The import panel and the project bar need a browser. Check the panel by opening a tool that uses it. For the bar, serve the `apps/` folder with any static file server and open `/shared/test/bar.html`: a stand-in tool (`test/bar-fixture.js`) that registers as User Story Map with a few made-up stories. `node --test` also runs that file; outside a browser it does nothing.
