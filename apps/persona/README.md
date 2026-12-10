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
- **Download PNG** saves the card of the persona you're editing, with its empathy map, as a picture for a slide or a wiki page. The picture is drawn from the persona itself (`cardSvg` in [`src/persona.js`](src/persona.js)), in the card's colours, with long text wrapped, and turned into a PNG by [`../shared/image.js`](../shared/image.js). The file is named after the set and the persona.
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
- After that, it opens with the personas you were working on, saved in this browser for the project you're in. In "My work" that's the key `avinashba.persona.v1`, as before projects; other projects add their id, such as `avinashba.persona.v1.p-k3j9x2ab`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=clinic-receptionist`. A sample link wins over saved work and leaves it alone: Back to my work returns to it, and when you change the sample your earlier work is kept in a backup (`avinashba.persona.v1.backup`) and on the Undo list. The ids are `shopper-and-manager`, `clinic-receptionist` and `invoice-approval`, defined in [`src/samples.js`](src/samples.js).

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js) (see [`../shared/README.md`](../shared/README.md)).

- **Projects.** The personas belong to the project chosen in the bar. Switching project saves first and reloads the page with that project's personas; nothing is lost. My workspace lists every project, with what these personas are for and a line such as "2 personas, 2 warnings".
- **Share.** Share puts a copy of the saved personas in a link, after the `#`, so it never reaches a server. Opening the link shows them as a shared copy: like a sample, it isn't saved until you change it, and Back to my work returns to your own personas. The bar offers Save as a new project, or Replace your personas in the current project (yours are kept as a backup).
- **Comments.** Comments can be about the whole set, one persona, or one of its sections, such as "Busy store manager: Goals"; Go to opens that persona at that field. A comment stays with its persona when the order changes.
- **Project pack.** My workspace can put every tool's work in a project into one document. This tool's part is each persona with its profile lists and empathy map (`pack` in [`src/persona.js`](src/persona.js)).
- Saved personas that can't be read (damaged, or from a newer version) are cleared, and the page opens with one empty persona and a note saying so, instead of breaking.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server. The page also loads `../shared/workspace.js`, `../shared/import.js`, `../shared/handoff.js` and `../shared/image.js`; without them it still works, minus the project bar, the import panel, the Next step box and Download PNG.

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/persona.js` | The persona model, the checks, the exports, saving in this browser, reading imported rows, the Story Checker hand-off, and the comment items, summary and project pack for the workspace. Pure functions with no DOM. `cardSvg` draws a persona card as a picture. |
| `src/samples.js` | Made-up sample personas |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout of one persona per page |
| `test/persona.test.js` | Tests for the model, checks, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/workspace.test.js` | The project's storage key, the note on My workspace, comment items, the project pack, share links and saved work that can't be read |
| `test/import.test.js` | Column matching for spreadsheet, Jira and Azure DevOps headers, section names, Add and Replace, the CSV round trip, the stories sent to Story Checker and the page |
| `scripts/serve.mjs` | A small local server for development, on port 4330 by default |

Contributions are welcome. Please keep the logic in `src/persona.js` and add a test for each change.

## About the samples

The samples are made up and describe no real people.

## License

[MIT](LICENSE)
