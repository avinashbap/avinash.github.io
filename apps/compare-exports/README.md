# Compare Two Exports

Compare two CSV exports row by row, privately, in your browser. Made for data migrations and system cutovers.

Load an export from the old system (Before) and the same export from the new system (After), and Compare Two Exports shows:

- **A summary**: rows in each file, rows matched, rows only in Before, rows only in After, changed and unchanged rows, and duplicate keys.
- **Changes per column**, so you can see at a glance which columns changed most.
- **Every difference**, with each changed cell shown as old value, an arrow, then new value. Filter by kind (changed, only in Before, only in After, key problems), by column, or by key, and export the differences as CSV.
- **A summary to copy** into a sign-off or cutover report: file names, row counts, the totals, changes per column, the key, the rules switched on and the date. It pastes as tables into Word, Outlook, Confluence, Jira or Teams, and into columns in Excel.

It's built for reconciliation: proving that the new system holds the same data as the old one, and explaining every difference before the old system is switched off.

## Your data never leaves your computer

Compare Two Exports is one static web page with no server behind it. Your files are read by JavaScript in your own browser tab.

You don't have to take that on trust:

- The page sets a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your data anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/compare-exports/index.html` in a browser, and switch off your Wi-Fi.
- Nothing you load is saved. Exports often hold customer data, so when you close the tab, it's gone. The only thing the page remembers, in this browser's own storage, is that you pressed Start over, so it opens empty next time instead of showing the example.

## What it does

| Step | What happens |
| --- | --- |
| Reading | Comma, semicolon, tab and pipe delimiters, detected automatically or chosen by hand. Quoted values with commas, quote marks and line breaks inside. Windows or Unix line endings, and a UTF-8 byte-order mark. Tab-separated text pasted from a spreadsheet. Files that aren't UTF-8 are read as Windows-1252. |
| Pairing columns | Columns are paired by name, ignoring case, spaces and punctuation, so `Customer ID` pairs with `customer_id`. You can change any pairing or leave a column out. |
| Pairing rows | Rows are paired by a key: the column, or columns, that identify each row. The tool suggests a key that's unique in both files. Repeated or blank keys are reported as key problems, never paired by guesswork. |
| Comparing | By default every character counts. Rules can trim spaces, ignore case, compare numbers as numbers (`1.0` equals `1`, and optionally `1,234.50` equals `1234.5`), treat empty and missing values as equal, and compare dates written in different formats. Changes that a rule would hide are tagged as formatting, so real changes stand out. |
| Results | Counts, changes per column, a paged table of differences, a CSV export of the differences, and Copy summary. 100,000 rows of 20 columns compare in a few seconds. |
| Safety | Each side has a Clear button. Clear, Start over, a sample or a file that replaces a side can be undone while the tab is open. Your own file in one side clears the example from the other. Warnings about a row have a Go to row button. An Excel workbook gets a message asking for CSV or a paste. |

## Use it

- Online: https://avinashba.com/apps/compare-exports/
- Offline: download the repository (Code, then Download ZIP) and open `apps/compare-exports/index.html`.
- A first visit opens with the Customer list sample, so you can see how it works. Press Start over to clear it and load your own exports.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=customers`. The ids are in [`src/samples.js`](src/samples.js).
- The `hr-migration` sample is an HR system migration check: the old system writes month/day/year dates, thousands separators, whole numbers and empty cells, the new one ISO dates, plain amounts and NULL. Each matching rule hides one kind of difference, and three real changes are left with them all on. Its dates are worked out from today, so it never looks old.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js) (see [`../shared/README.md`](../shared/README.md)). This tool still saves nothing you load, so it takes part only through comments:

- **Comments.** A comment can be about the whole comparison, a kind of difference (changed rows, rows only in Before or After, key problems), a column with changes, a rule, or a row that differs, by its key (200 things at most). Go to sets the filters to show it, or moves to the rule. A comment is saved in this browser, in the project, with the name of what it's about, so a row's key is kept with it. Go to works again when the same files are compared.
- **Projects.** Switching project reloads the page, so the files you loaded are gone afterwards, as when you close the tab.
- **Share** has nothing to share, and a shared link opens the tool empty with a message saying so. Send the two files instead.
- **Project pack.** `pack` in [`src/state.js`](src/state.js) always gives nothing, because a project holds no exports.
- With the bar, the Start over flag moves from `avinashba.compare-exports.v1` to its own key, `avinashba.compare-exports.v1.cleared`, so the tool's place in "My work" stays empty and nothing that looks like work shows on My workspace.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

The server listens on http://localhost:4304. Pass another port as an argument if you need one.

| File | What it does |
| --- | --- |
| `src/csv.js` | Reads CSV (quotes, line breaks, delimiter detection, row numbers) and writes it, with a guard against spreadsheet formula injection |
| `src/compare.js` | Pairs columns, suggests a key, normalizes values under the rules, finds the differences and builds the export |
| `src/samples.js` | Made-up sample files |
| `src/state.js` | Decides what the page shows when it opens: a linked sample, the example, or the empty tool after Start over. The only thing it stores is a flag that you started over, never your data. Also the things a comment can be about, for the project bar. |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because the files are untrusted text. Big files are processed in slices so the page stays responsive. |
| `test/workspace.test.js` | The Start over flag's key with the project bar, a shared link, comment items and the project pack |

Contributions are welcome, especially more date and number formats, and real-world CSV quirks that trip the reader up. Please add a test with each change.

The sample files are made up. Any resemblance to real companies, people or numbers is a coincidence.

## License

[MIT](LICENSE)
