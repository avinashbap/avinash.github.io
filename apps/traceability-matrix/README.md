# Traceability Matrix Builder

Link requirements to user stories and tests, and find the requirements with no story, no test, and the work that traces to nothing.

A [requirements traceability matrix](https://avinashba.com/glossary/requirements-traceability-matrix/) shows, for each requirement, the work that delivers it and the tests that prove it. Traceability Matrix Builder lets you build one and shows:

- **Requirements with no user story**, which may never be built.
- **Requirements with no test**, which may be built but never checked.
- **Orphans**: stories, tests, designs or releases that trace to no requirement.
- **Coverage**: the share of requirements with at least one story and at least one test, rounded down, plus the share with a story and the share with a test.
- **Filters** to show only the requirements with a gap, no story, no test, or full coverage.
- **Designs and releases** as optional extra columns. When they're on, the report also lists requirements with no design or no release.
- **Exports** you can copy or download: CSV for Excel, a Markdown table, and a printable view of the grid and report. Copy formatted puts a table on the clipboard that pastes cleanly into Word, Outlook, Confluence, Jira, Teams or Excel.
- **Undo** for every change made with a button, and for each field edit. Samples are never saved over your own work.

## Your data never leaves your computer

Traceability Matrix Builder is one static web page with no server behind it. Your matrix stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/traceability-matrix/index.html` in a browser, and switch off your Wi-Fi.
- Your matrix is saved only in this browser's own storage. On a shared computer, press Start over when you're done.

## Bringing rows in

Use Paste rows, pick where they go (requirements, user stories, tests, designs or releases) and paste rows from a spreadsheet or CSV. Tabs, commas and semicolons all work.

- Columns: the id, then the text. For anything but requirements, a third column can list the requirement ids it traces to, separated by semicolons or commas, such as `REQ-1; REQ-2`, and those links are made for you.
- A single column works too, as `REQ-1: text`, or just the text, which gets the next free id, so it's added and never replaces one already there.
- A header row names the columns, in any order: ID, Text and Traces to, or the names Jira and Azure DevOps use (Issue key or ID, Summary or Title, Epic Link or Parent). A header row it doesn't know is skipped. An id that's already there keeps its links and gets the new text.
- **Open a CSV file** puts the file in the box, so you can check it first. An Excel workbook gets a note asking for a CSV instead.
- **A whole matrix**, one row per requirement with columns for its user stories, tests, designs or releases, such as this tool's own CSV, comes in whole: requirements, items and the links between them, added to what you have. The CSV lists each linked item on a line of its own with its text, `US-1: Sign up with email`, so it opens again as the same matrix (all but its name). Ids separated by semicolons work too.

## Use it

- Online: https://avinashba.com/apps/traceability-matrix/
- Offline: download the repository (Code, then Download ZIP) and open `apps/traceability-matrix/index.html`.
- The first time you open it, it shows the `customer-account` sample as a worked example. Press Start over to clear it.
- After that, it opens with the matrix you were working on, saved in this browser under the key `avinashba.traceability-matrix.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=order-checkout`. The ids are `customer-account`, `order-checkout` and `expense-claims`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/trace.js` | The matrix model, links, coverage, filters, the exports and the import. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample matrices |
| `../shared/import.js` | Shared with the other tools: column names, header matching and the Excel check. See [`../shared/README.md`](../shared/README.md). |
| `src/storage.js` | Saving the matrix in this browser, and choosing what the page opens with |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/trace.test.js` | Tests for `src/trace.js`, the samples and the page |
| `test/import.test.js` | Tests for Jira and Azure DevOps columns, the whole-matrix CSV round trip of every sample, and the expense claims sample |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4319 by default. It serves this folder only, so the shared script needs a server started in `apps/` instead. |

## About the samples

The samples are made up. They only illustrate how a traceability matrix works.

## License

[MIT](LICENSE)
