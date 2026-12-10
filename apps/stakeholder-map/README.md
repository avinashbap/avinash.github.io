# Stakeholder Map

Place stakeholders on a power/interest grid, spot resistant people with high influence, and get an engagement plan for each one.

List the people or roles your work affects. Give each one an influence and an interest score from 1 to 5, and say whether they are supportive, neutral or resistant. New people start as not rated, so nobody lands in a quadrant until you score them. Stakeholder Map shows:

- **A power/interest grid** drawn as an accessible SVG, with four quadrants: Manage closely, Keep satisfied, Keep informed and Monitor. A score of 3 or more counts as high. Each dot is a button that takes you to that person's row. People not rated yet, or rated with no name, stay off the grid, and a note takes you to them.
- **A table of who is in each quadrant**, so the grid is never the only way to read the map.
- **An engagement plan**: a suggested approach and how often to get in touch, for each quadrant.
- **Watch closely**: everyone who is resistant with influence of 3 or more.
- **Exports** you can copy or download: CSV for Excel, and Markdown with the table and the engagement plan. Copy formatted puts the table and plan on the clipboard as HTML for Word, Outlook, Confluence, Jira or Teams, with tab-separated text for Excel. Print gives a clean page with the grid, table and plan.
- **Download PNG** saves the grid as a picture for slides, at twice its size on screen, with a key of the numbered names under it. The file is named after the stakeholder map.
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
- After that, it opens with the map saved in this browser for the project you're in. In "My work" that's the key `avinashba.stakeholder-map.v1`, as before projects; other projects add their id, such as `avinashba.stakeholder-map.v1.p-k3j9x2ab`.
- Link straight to a sample with `#sample=<id>`. The ids are `ordering-system`, `office-move` and `expense-claims`, defined in [`src/samples.js`](src/samples.js). A sample is never saved by itself: Back to my work returns to your saved map, and the first change to the sample keeps a copy of your earlier map under `avinashba.stakeholder-map.v1.backup` (Undo brings it back). Start over removes that copy too.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js) (see [`../shared/README.md`](../shared/README.md)).

- **Projects.** The map belongs to the project chosen in the bar. Switching project saves first and reloads the page with that project's map; nothing is lost. My workspace lists every project, with this map's name and a line such as "8 stakeholders, 1 to watch".
- **Share.** Share puts a copy of the saved map in a link, after the `#`, so it never reaches a server. Opening the link shows the map as a shared copy: like a sample, it isn't saved until you change it, and Back to my work returns to your own map. The bar offers Save as a new project, or Replace your map in the current project (your map is kept as a backup).
- **Comments.** Comments can be about the whole map or about one person, by name; Go to takes you to that person's row. A comment stays with its person when rows move.
- **Project pack.** My workspace can put every tool's work in a project into one document. This map's part is the table, the engagement plan and the people to watch (`pack` in [`src/storage.js`](src/storage.js)).
- A saved map that can't be read (damaged, or from a newer version) is cleared, and the page opens with an empty map and a note saying so, instead of breaking.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server. The page also loads `../shared/workspace.js`, `../shared/import.js`, `../shared/handoff.js` and `../shared/image.js`; without them it still works, minus the project bar, the import panel, the Next step box and Download PNG.

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/map.js` | The model, quadrants, risks, grid layout, engagement plan, exports, reading imported rows and the hand-off payloads. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample maps that use roles, not names |
| `src/storage.js` | Saving the map in this browser, choosing what the page opens with (a share link, a sample, the saved map or the example), and the project pack |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, including the print view, light theme only |
| `test/map.test.js` | Tests for `src/map.js`, the samples and the page |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `test/workspace.test.js` | The project's storage key, the note on My workspace, comment items, the project pack, share links and saved work that can't be read |
| `test/import.test.js` | Column matching for spreadsheet, Jira and Azure DevOps headers, reading scores and attitudes, Add and Replace, the CSV round trip, the hand-off payloads and the page |
| `scripts/serve.mjs` | A small local server for development, on port 4311 by default |

## About the samples

The samples are made up and use roles, not real people.

## License

[MIT](LICENSE)
