# RACI Chart Maker

Make a RACI chart of who is Responsible, Accountable, Consulted and Informed, and check it for missing owners and overloaded roles.

A RACI chart lists tasks or decisions down the side and roles across the top. Each cell says what a role does for a task: **R** does the work, **A** owns the result and signs it off, **C** is asked before, **I** is told after. RACI Chart Maker lets you build one and checks it:

- **Exactly one A per task.** No A means nobody owns it. Two or more means nobody really does.
- **At least one R per task**, so someone does the work.
- **Too many C's**: more than 3 roles to consult on a task slows the decision down.
- **Roles with no R or A** anywhere, which may not need to be on the chart.
- **Busy roles** that are A on more than 4 tasks and may become a bottleneck.
- **Each role at a glance**: how many R, A, C and I each role has.
- **Exports** you can copy or download: CSV for Excel and a Markdown table. **Copy formatted** puts the chart on the clipboard as a table with the letters in colour, for Word, Outlook, Confluence, Jira or Teams, and as tab-separated text, so a paste into Excel fills the columns. Print gives a clean page with just the chart and the checks.
- **Checks take you to the fix**: each one has a button that goes to the cell, task or role to change.
- **Undo** brings back anything removed, replaced, imported over or cleared with Start over, while the tab is open.

Click a cell to go through R, A, C, I and blank (Shift-click goes back). With the keyboard, Tab into the grid, move with the arrow keys, type R, A, C or I, and press Delete to clear a cell. You can paste a chart from a spreadsheet, or open a CSV file: roles in the first row, one task per row below. The chart's own CSV opens again as the same chart. A task column can be called Task, Summary or Title (as in a Jira or Azure DevOps export), and columns such as Issue key, Status or Priority that hold no letters are left out with a note.

- **People from Stakeholder Map.** Stakeholder Map can send its names here ("Use them as roles in RACI Chart"). Each name not already a role becomes a new role column on your saved chart, or the whole chart starts with them if you have none yet. Undo takes them out again.
- **Templates** under Start from a template in the sample list: Scrum team, Project team and Vendor roll-out. Each has its roles and five or six tasks with no letters yet, so you fill them in. Unlike a sample, a template loads as your own chart and is saved straight away.

## Your data never leaves your computer

RACI Chart Maker is one static web page with no server behind it. Your chart stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/raci-chart/index.html` in a browser, and switch off your Wi-Fi.
- Your chart is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/raci-chart/
- Offline: download the repository (Code, then Download ZIP) and open `apps/raci-chart/index.html`.
- The first time you open it, it shows the `feature-release` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the chart you were working on, saved in this browser under the key `avinashba.raci-chart.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=monthly-reporting`. A sample link wins over saved work and leaves it alone: a sample is never saved by itself, and "Back to my work" in the example note brings your chart back. When you change a sample it becomes your chart, and the chart you had is copied to `avinashba.raci-chart.v1.backup` first, so Undo can bring it back. The ids are `feature-release`, `monthly-reporting` and `new-hire-onboarding`, defined in [`src/samples.js`](src/samples.js), along with the templates.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/raci.js` | The chart model, the checks, the role summary, the exports, the paste import, the names from Stakeholder Map and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample charts and the templates |
| `../shared/import.js`, `../shared/handoff.js` | Shared with the other tools: column names and the Excel check, and hand-offs between tools. See [`../shared/README.md`](../shared/README.md). |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/raci.test.js` | Tests for the model, checks, exports, import and every sample |
| `test/import.test.js` | Tests for Jira and Azure DevOps columns, the own-CSV round trip of every sample and template, the hand-off from Stakeholder Map, the templates and the onboarding sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4312 by default. It serves this folder only, so the shared scripts need a server started in `apps/` instead. |

Contributions are welcome. Please keep the logic in `src/raci.js` and add a test for each change.

## About the samples

The samples are made up. Their tasks and roles only illustrate how RACI charts work.

## License

[MIT](LICENSE)
