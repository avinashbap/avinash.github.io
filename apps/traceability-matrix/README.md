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
- **Story ids from the other tools stay ids.** Notes to Stories numbers its stories S-1, S-2 and so on. Pasted as user stories, an ID column, or lines such as `S-1: As a customer, I want to reset my password, so that …`, keep S-1 as the story's id and the sentence as its text, commas and all.
- A list holds up to 2,000 entries and a matrix up to 50,000 links. Rows past that are left out, and the note under the box says how many.

## Use it

- Online: https://avinashba.com/apps/traceability-matrix/
- Offline: download the repository (Code, then Download ZIP) and open `apps/traceability-matrix/index.html`.
- The first time you open it, it shows the `customer-account` sample as a worked example. Press Start over to clear it.
- After that, it opens with the matrix you were working on, saved in this browser. In the project "My work" the key is `avinashba.traceability-matrix.v1`, the same as before projects; any other project adds its id, such as `avinashba.traceability-matrix.v1.p-k3j9x2ab`.
- If the saved matrix can't be read (damaged, or far bigger than a matrix holds), the page opens with an empty matrix and says so, instead of breaking.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=order-checkout`. The ids are `customer-account`, `order-checkout` and `expense-claims`, defined in [`src/samples.js`](src/samples.js).

## Projects, sharing and comments

The bar above the tool says which project this matrix belongs to. Each project has its own matrix, so you can keep one per piece of work; choose another project, or New project…, in the bar. My workspace shows every project and what's in it.

- **Share** puts a copy of the matrix in a link. Anyone you give the link to can open it and see everything in the matrix. It opens as a shared copy, shown like a sample: it isn't saved until they change it, or until they save it as a new project or put it in place of their own matrix from the bar. The bar can also download the whole project as a file.
- **Comments** can be about the whole matrix, or about one requirement, user story, test, design or release. Go to beside a comment jumps to that entry's text. Comments stay with an entry when the lists are reordered, because they follow its id. Download comments to send back, and open the file someone sends you, from the same panel.
- **The project pack** on My workspace puts this matrix in one document with the project's other work: the coverage line, the table, the gaps and each list with its text.

Everything stays in this browser. Nothing is sent anywhere; a link carries the matrix after the `#`, which browsers don't send to a server.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/trace.js` | The matrix model, links, coverage, filters, the exports and the import, plus the summary, the entries comments can be about and the project pack's Markdown. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample matrices |
| `../shared/import.js` | Shared with the other tools: column names, header matching and the Excel check. See [`../shared/README.md`](../shared/README.md). |
| `../shared/workspace.js` | Shared with the other tools: projects, the project bar, share links and comments. It loads first, so the matrix is saved under the page's project. |
| `src/storage.js` | Saving the matrix in this browser under the project's key, choosing what the page opens with, reading a shared copy, and the project pack (`pack`) |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/trace.test.js` | Tests for `src/trace.js`, the samples and the page |
| `test/import.test.js` | Tests for Jira and Azure DevOps columns, the whole-matrix CSV round trip of every sample, and the expense claims sample |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `test/workspace.test.js` | Tests for the project's key, the summary on the project bar, the entries comments can be about, the project pack, shared and damaged work, story ids in pasted rows and the size limits |
| `scripts/serve.mjs` | A small local server for development, on port 4319 by default. It serves this folder only, so the shared script needs a server started in `apps/` instead. |

## About the samples

The samples are made up. They only illustrate how a traceability matrix works.

## License

[MIT](LICENSE)
