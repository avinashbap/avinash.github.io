# Now, Next, Later Roadmap Maker

Make a Now, Next, Later roadmap grouped by theme, with an outcome for every item, and check it for missing outcomes, an overloaded Now and stalled goals.

A Now, Next, Later roadmap swaps dates for three columns: what you're working on, what comes after, and what you'd like to do one day. Each item belongs to a theme (a goal) and finishes the sentence "so that …" with the result it should bring. The roadmap is drawn as three columns, with each theme shown by a colour, a letter and its name, so colour is never the only cue. The checks look for:

- **Items with no outcome**, which turn the roadmap back into a feature list.
- **Outcomes that describe the work**, such as "so that we build a search box".
- **Too much in Now**: more than 5 items at once.
- **Themes with nothing in Now or Next**, so nothing is moving that goal forward, and themes with no items at all.
- **Names that list several features**, items with no theme, and low confidence in Now.
- **Exports** you can copy or download: Markdown (by column, or grouped by theme) and CSV for Excel. Copy formatted pastes the roadmap as headings and lists into Word, Outlook, Confluence, Jira or Teams, and as columns into Excel. Print gives a landscape page with the three columns, then the checks.
- **Paste or open rows** from a spreadsheet, a CSV file, Jira or Azure DevOps: Item, Column, Theme, Outcome and Confidence. You can check which column holds what before adding. A tracker status works as the column: In Progress, Doing or Active go to Now; To Do, Selected, Ready or New to Next; Backlog, Open or Proposed to Later; done, closed or removed items are left out, with a note. Now, Next and Later work too, and anything else goes to Later and is named. Themes are matched by name (Jira's Parent summary or Epic Name and Azure DevOps's Area Path can stand in), and new names become new themes. Confidence reads High, Medium, Low, H/M/L, 1 to 3 or a percentage. Add to my list never removes anything; Replace my list swaps the items and keeps the themes. A CSV downloaded from here reads back in with the same items and themes.
- **Items from other tools**: [Prioritization Calculator](../prioritization/) can send its ranked items here. They're added to your saved roadmap, or become the roadmap when nothing is saved.
- **Undo** brings back what Start over, Remove, an import, a hand-off or a sample replaced. A sample never replaces your saved roadmap until you change it.

## Your data never leaves your computer

Now, Next, Later Roadmap Maker is one static web page with no server behind it. Your roadmap stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/roadmap/index.html` in a browser, and switch off your Wi-Fi.
- Your roadmap is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/roadmap/
- Offline: download the repository (Code, then Download ZIP) and open `apps/roadmap/index.html`.
- The first time you open it, it shows the `customer-portal` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the roadmap you were working on, saved in this browser under the key `avinashba.roadmap.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=mobile-app`. A sample link wins over saved work and leaves it alone until you change the sample. The ids are `customer-portal`, `mobile-app` and `hr-system` (rolling out a new HR system), defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/roadmap.js` | The roadmap model, the board, the checks, the exports, importing rows (`columnFromStatus`, `importRecords`, `fromHandoff`) and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample roadmaps |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `../shared/import.js`, `../shared/handoff.js` | The import panel and reading rows, and receiving items from another tool (shared by the tools) |
| `styles.css` | The page's styles, light theme only, with a landscape print layout |
| `test/roadmap.test.js` | Tests for the model, checks, exports and every sample |
| `test/import.test.js` | Tests for statuses, Jira and Azure DevOps headers, Add and Replace, reading every sample's CSV back, items sent by Prioritization, and the HR system sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4323 by default |

Contributions are welcome. Please keep the logic in `src/roadmap.js` and add a test for each change.

## About the samples

The samples are made up. Their themes and items only illustrate how a roadmap works.

## License

[MIT](LICENSE)
