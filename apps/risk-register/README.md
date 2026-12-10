# Risk Register

Keep a risk register, score each risk by likelihood and impact, see it on a heat map, and check it for missing owners, overdue actions and accepted high risks.

Each risk has a title, a cause, a likelihood and an impact from 1 to 5, an owner, a response (avoid, reduce, transfer or accept), an action, a due date and a status (open or closed). Risk Register works out the rest:

- **Score** = likelihood × impact, in four bands: 1–4 low, 5–9 medium, 10–16 high, 20–25 critical. A risk can be left Not rated: it has no score, stays off the heat map, ranks last and gets a check until both are chosen.
- **Heat map**: a 5 × 5 grid with the number of risks in each square, drawn as an SVG with a table of the same counts next to it.
- **Ranked list**: highest score first, then bigger impact, then earlier due date.
- **Checks** on open risks: risks not rated yet, high or critical risks with no owner or no action, actions past their due date (compared with today on your computer), and high or critical risks you've chosen to accept. Notes also point out missing titles, responses and due dates.
- **Paste or open rows**, under the risks, brings in rows copied from a spreadsheet, a CSV file, or a CSV export from Jira or Azure DevOps, with the shared import panel ([`../shared/import.js`](../shared/import.js)). It matches columns such as Risk, Summary or Title; Cause or Description; Likelihood or Probability; Impact, Severity or Priority; Owner, Assignee or Assigned to; Response or Strategy; Action, Mitigation or Mitigation plan; Due, Due date or Target date; Status or State; and you can change what it picked. Levels can be 1 to 5, High, Medium or Low, percentages, or Azure DevOps's "2 - High"; a bare probability such as 60 is read as a percentage. Responses such as Mitigate or Share, statuses such as Done or Resolved, and dates as Jira and Azure DevOps write them are read too. Add to my list keeps your risks; Replace my list swaps them (Undo brings them back). Blank or unreadable levels come in as Not rated.
- **The CSV download reads back in** as the same register: it has a Risk no. column with each risk's place in the register, so the rows come back in your order rather than ranked. An untitled risk comes back under its label, such as "Risk 2".
- **Filter** by open, closed or all risks. The filter applies to the heat map and the ranked list.
- **Exports** you can copy or download: CSV for Excel and Markdown, with their own choice of open, closed or all risks (all by default) and a line saying what's included. Copy formatted pastes a bordered, band-coloured table into Word, Outlook, Confluence or Excel. Print gives a clean page with the heat map, the ranked list (with each cause and action) and the checks.
- **Download PNG** saves the heat map as a picture for slides, at twice its size on screen, with the register's name and which risks it counts (the Show choice) on top. The file is named after the register.
- **Go to the risk** on a check, or a flag on a card, puts the cursor in the field to fix: the owner or action, the due date or the response.

## Your data never leaves your computer

Risk Register is one static web page with no server behind it. Your register stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/risk-register/index.html` in a browser, and switch off your Wi-Fi.
- Your register is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.
- Share, in the project bar, puts a copy of your register in a link only when you ask. The register travels after the `#`, which browsers never send to a server, but anyone you give the link to can see it.

## Use it

- Online: https://avinashba.com/apps/risk-register/
- Offline: download the repository (Code, then Download ZIP) and open `apps/risk-register/index.html`.
- The first time you open it, it shows the `system-migration` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the register you were working on, saved in this browser under the key `avinashba.risk-register.v1` (in My work; another project adds its id to the key).
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=office-move`. A sample link wins over saved work and leaves it alone until you change the sample. Back to my work, in the note above the tool, returns to your saved work; once you change a sample, your earlier work is kept as a backup and Undo brings it back. Undo also reverses Start over, removing an item, an import, a template and loading a sample. The ids are `system-migration`, `office-move` and `finance-upgrade` (upgrading a finance system), defined in [`src/samples.js`](src/samples.js).
- **Start from a template**, in the same list, loads Common project risks as your own register, saved straight away: a key person leaving, a supplier delivering late, data quality, scope creep, low adoption and the budget, each with a cause and a suggested response, not rated yet and with no owner. While an example is showing, an import or a template works on your own saved register, not the example.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js).

- **Projects.** The register is saved in the project chosen in the bar. My work is where a register saved before projects existed already is. My workspace lists the register's name and a count such as “6 risks, 1 critical, 2 high, 1 closed” (critical, high and not rated count open risks).
- **Share** puts a copy of your saved register in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your register. A share link comes before a sample link, saved work and the example.
- **Comments** can be about the whole register or one risk. A risk is known by its title (by its number while it has none), so its comments stay with it when it's moved. Go to puts the cursor in the risk's title.
- **Project pack.** `Risk.pack(saved, today)` gives every risk, ranked, as a table with the checks, the same as the Markdown export without the register's name (the pack shows it above).
- **Damaged saved work** (from an old file or a broken copy) opens as an empty register with a note, rather than breaking the page.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/risk.js` | The register model, scoring and bands, heat map counts, ranking, the checks, the exports, reading imported rows, saving in this browser and the project pack. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample registers and the template |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `../shared/import.js` | The import panel and its column matching, shared by the tools |
| `../shared/image.js` | Draws the heat map to a PNG for Download PNG, shared by the tools |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/risk.test.js` | Tests for scoring, editing, the heat map, ranking, checks, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/import.test.js` | Tests for Not rated, Jira and Azure DevOps columns, reading levels, responses, statuses and dates, adding and replacing, the CSV read back in, the template and the finance sample |
| `test/workspace.test.js` | Tests for the project's storage key, the note for My workspace, the project pack, comment items, share links and damaged saved work |
| `scripts/serve.mjs` | A small local server for development, on port 4326 by default |

Contributions are welcome. Please keep the logic in `src/risk.js` and add a test for each change.

## About the samples

The samples are made up. Their risks only illustrate how a risk register works.

## License

[MIT](LICENSE)
