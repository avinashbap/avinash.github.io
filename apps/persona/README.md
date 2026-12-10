# Persona and Empathy Map Maker

Make personas and empathy maps, and check them for goals that are really features, empty quadrants, frustrations no goal answers and personas with no research behind them.

A persona is a short, made-up profile of a kind of user, built from research. An empathy map sorts what you learned into **Says**, **Thinks**, **Does** and **Feels**, plus **Pains** and **Gains**. Persona and Empathy Map Maker lets you build several personas and checks each one:

- **A name**, and no two personas with the same name.
- **Based on**: the research the persona comes from. Without it, it's a guess.
- **Goals that are outcomes.** “Wants a dashboard” or “an app to rebook” names a thing to build, not what the person wants to achieve. Only feature-shaped wording counts, so ordinary goals such as “Send the board report on time” pass.
- **Frustrations with no matching goal**: a frustration that shares no word with any goal or gain.
- **Empty quadrants** in the empathy map, and missing pains, gains or quote.
- **Persona cards** with initials instead of photos, and a four-quadrant empathy map for each.
- **Exports** you can copy or download: Markdown and CSV (one row per item, UTF-8 for Excel). **Copy formatted** puts headings, lists and a table on the clipboard for Word, Outlook, Confluence, Jira or Teams. Print gives one persona per page.
- **Go to** on each check takes you to the field at fault, and selects the line for a goal or frustration.
- **Paste or open rows** from a spreadsheet, Jira, Azure DevOps or a CSV file, one row per item with Persona, Section and Item, as in this tool's CSV download (which reads back in). Section names are matched loosely: pain points are frustrations, quotes go to the quote, and says, thinks, does, feels, pains, gains, goals, tasks, tools, behaviours and context are all understood. Add to my list adds to the persona with the same name, or makes a new one; Replace my list can be undone.
- **Next step**: Write stories for this persona sends one story per goal of the persona you're editing to [Story Checker](../story-checker/), as “As a busy store manager, I want …”, so the team can add the “so that”. The hand-off goes through this browser's storage only (see [`../shared/README.md`](../shared/README.md)).
- **Undo** brings back anything a button threw away: Start over, removing a persona, loading a sample, an import.

## Your data never leaves your computer

Persona and Empathy Map Maker is one static web page with no server behind it. Your personas stay in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/persona/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/persona/
- Offline: download the repository (Code, then Download ZIP) and open `apps/persona/index.html`.
- The first time you open it, it shows the `shopper-and-manager` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the personas you were working on, saved in this browser under the key `avinashba.persona.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=clinic-receptionist`. A sample link wins over saved work and leaves it alone: Back to my work returns to it, and when you change the sample your earlier work is kept in a backup (`avinashba.persona.v1.backup`) and on the Undo list. The ids are `shopper-and-manager`, `clinic-receptionist` and `invoice-approval`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server. The page also loads `../shared/import.js` and `../shared/handoff.js`; without them it still works, minus the import panel and the Next step box.

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/persona.js` | The persona model, the checks, the exports, saving in this browser, reading imported rows and the Story Checker hand-off. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample personas |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout of one persona per page |
| `test/persona.test.js` | Tests for the model, checks, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/import.test.js` | Column matching for spreadsheet, Jira and Azure DevOps headers, section names, Add and Replace, the CSV round trip, the stories sent to Story Checker and the page |
| `scripts/serve.mjs` | A small local server for development, on port 4330 by default |

Contributions are welcome. Please keep the logic in `src/persona.js` and add a test for each change.

## About the samples

The samples are made up and describe no real people.

## License

[MIT](LICENSE)
