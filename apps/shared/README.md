# Shared files for the tools

The tools in `apps/` share a stylesheet and three small scripts. Each script is a plain `<script src>` file with no dependencies: it works on the site and from a downloaded copy opened as a file, makes no network requests and saves nothing by itself. Each defines one global in the browser and `module.exports` in Node, so the tools' tests can `require` it.

| File | Global | What it does |
| --- | --- | --- |
| `tools.css` | | The site's fonts and colours, the bar, notes, feedback box and More free tools list, the import panel (`.imp-`) and the Next step box (`.handoff-`) |
| `import.js` | `AvinashImport` | Reads pasted or opened rows, matches columns to a tool's fields, reads levels such as High or 80%, and draws the import panel |
| `handoff.js` | `AvinashHandoff` | Sends a result from one tool to another in the same browser |
| `backlog.js` | `AvinashBacklog` | Writes stories and tasks as a CSV that Jira or Azure DevOps can import |

Load them before the tool's own scripts:

```html
<script src="../shared/import.js"></script>
<script src="../shared/handoff.js"></script>
<script src="../shared/backlog.js"></script>
<script src="src/app.js"></script>
```

The pages' Content Security Policy (`script-src 'self'`) already allows them.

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

The panel needs a browser; check it by opening a tool that uses it.
