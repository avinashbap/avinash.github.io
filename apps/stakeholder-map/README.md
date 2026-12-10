# Stakeholder Map

Place stakeholders on a power/interest grid, spot resistant people with high influence, and get an engagement plan for each one.

List the people or roles your work affects. Give each one an influence and an interest score from 1 to 5, and say whether they are supportive, neutral or resistant. New people start as not rated, so nobody lands in a quadrant until you score them. Stakeholder Map shows:

- **A power/interest grid** drawn as an accessible SVG, with four quadrants: Manage closely, Keep satisfied, Keep informed and Monitor. A score of 3 or more counts as high. Each dot is a button that takes you to that person's row. People not rated yet, or rated with no name, stay off the grid, and a note takes you to them.
- **A table of who is in each quadrant**, so the grid is never the only way to read the map.
- **An engagement plan**: a suggested approach and how often to get in touch, for each quadrant.
- **Watch closely**: everyone who is resistant with influence of 3 or more.
- **Exports** you can copy or download: CSV for Excel, and Markdown with the table and the engagement plan. Copy formatted puts the table and plan on the clipboard as HTML for Word, Outlook, Confluence, Jira or Teams, with tab-separated text for Excel. Print gives a clean page with the grid, table and plan.
- **Paste or open rows** from a spreadsheet, Jira, Azure DevOps or a CSV file. Columns such as Name or Role, Influence, Interest, Attitude and Notes are matched for you, and you can change the match. Scores can be 1 to 5, High/Medium/Low or a percentage; attitudes such as champion or blocker become supportive or resistant. Add to my list keeps everyone already there; Replace my list can be undone. This tool's own CSV download reads back in.
- **Next step**: send the named stakeholders, one per line, to [RACI Chart Maker](../raci-chart/) as roles or to [Interview Question Builder](../interview-questions/) as the people who will be there. The hand-off goes through this browser's storage only (see [`../shared/README.md`](../shared/README.md)).
- **Undo** for Start over, Remove, adding a row, loading a sample, an import and each field you change, while the page is open.

## Your data never leaves your computer

Stakeholder Map is one static web page with no server behind it.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`, so your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics and no build step. What you read in `src/` is exactly what runs.
- It works offline: open `apps/stakeholder-map/index.html` and switch off your Wi-Fi.
- Your map is saved only in this browser's own storage. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/stakeholder-map/
- Offline: download the repository and open `apps/stakeholder-map/index.html`.
- The first time you open it, it shows the `ordering-system` sample as a worked example. Press Start over to clear it.
- After that, it opens with the map saved in this browser under the key `avinashba.stakeholder-map.v1`.
- Link straight to a sample with `#sample=<id>`. The ids are `ordering-system`, `office-move` and `expense-claims`, defined in [`src/samples.js`](src/samples.js). A sample is never saved by itself: Back to my work returns to your saved map, and the first change to the sample keeps a copy of your earlier map under `avinashba.stakeholder-map.v1.backup` (Undo brings it back). Start over removes that copy too.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server. The page also loads `../shared/import.js` and `../shared/handoff.js`; without them it still works, minus the import panel and the Next step box.

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/map.js` | The model, quadrants, risks, grid layout, engagement plan, exports, reading imported rows and the hand-off payloads. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample maps that use roles, not names |
| `src/storage.js` | Saving the map in this browser, and choosing what the page opens with |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, including the print view, light theme only |
| `test/map.test.js` | Tests for `src/map.js`, the samples and the page |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `test/import.test.js` | Column matching for spreadsheet, Jira and Azure DevOps headers, reading scores and attitudes, Add and Replace, the CSV round trip, the hand-off payloads and the page |
| `scripts/serve.mjs` | A small local server for development, on port 4311 by default |

## About the samples

The samples are made up and use roles, not real people.

## License

[MIT](LICENSE)
