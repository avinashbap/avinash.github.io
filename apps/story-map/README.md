# User Story Map

Build a user story map of activities, steps and stories, slice it into releases, and check the first release for holes.

A story map lays a backlog out in the order people use the product. The big **activities** run left to right as the backbone, **steps** break each activity down, and **stories** sit under each step, most important at the top. Horizontal **release slices** (MVP, Release 2 and so on) say what ships when. User Story Map lets you build one and checks it:

- **Holes in the walking skeleton.** Any activity with no story in the first release is flagged on the map and in the checks, because people would get stuck there.
- **Stories in each release**: how many stories each release has, its share, and how many activities it covers.
- **Smaller checks**: unnamed activities and steps, empty steps, empty releases, stories not in a release yet and duplicate stories.
- **Exports** you can copy or download: Markdown grouped by release, and CSV (activity, step, story, release) that opens in Excel with the right characters. **Copy formatted** puts a table on the clipboard for Word, Outlook, Confluence, Jira and Teams, and tab-separated text that Excel pastes into columns. Print gives a clean landscape page with the map, the checks and the summary, with every story printed in full.
- **Backlog CSV** for Jira or Azure DevOps (choose which next to the format; the choice is kept with the map): one row per story, with its activity as the parent (an epic) and its release as a label or tag. A story not planned yet gets no label.
- **Paste or open rows** under the map: rows from a spreadsheet, a Jira or Azure DevOps export, or this map's own CSV. The columns are Activity, Step, Story and Release, and only Story is needed. Jira's Summary, Epic Link and Fix Version, and Azure DevOps's Title, Parent and Iteration Path are recognised too. A row with no activity goes under "Not sorted yet", with no step under "Stories", and with no release under "Not planned yet". Activities, steps and releases are matched by name and added when they're new. Add to my list keeps everything you have; Replace my list starts the map again from the rows. Undo takes either back.
- **Stories from other tools.** Notes to Stories and Story Splitter can send their stories here ("Lay them out in User Story Map"). They join your saved map, or become the whole map if you have none yet, and Undo takes them out again.
- **A template**, "Blank journey: 4 activities", under Start from a template in the sample list: four activities of two steps each, with MVP, Release 2 and Later. Unlike a sample, it loads as your own map and is saved straight away.
- **Checks that take you to the fix.** Each check about one place has a "Go to" button that jumps to the control to change, such as the first release's "+ Story" for an activity with a hole.
- **Undo** for every change: removing an activity, step, release or story, Start over, loading a sample, and each edited field.

Everything can be done without dragging. Each activity, step, release and story has arrow buttons to move it. In a story, Alt plus an arrow key moves it up and down within its step, or left and right to the next step. A story's release list moves it to another slice.

## Your data never leaves your computer

User Story Map is one static web page with no server behind it. Your map stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/story-map/index.html` in a browser, and switch off your Wi-Fi.
- Your map is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/story-map/
- Offline: download the repository (Code, then Download ZIP) and open `apps/story-map/index.html`.
- The first time you open it, it shows the `online-grocery` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the map you were working on, saved in this browser under the key `avinashba.story-map.v1` for the project "My work"; other projects add their id (`avinashba.story-map.v1.p-…`). If the saved map can't be read, the page says so and starts with an empty map.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=customer-returns`. The ids are `online-grocery`, `appointment-booking`, `customer-returns` and `new-hire-onboarding`, defined in [`src/samples.js`](src/samples.js). The Customer returns sample tells the same story as the Customer returns samples in Notes to Stories, Story Checker, Story Splitter and Acceptance Criteria Generator, so a hand-off from one to the next makes sense.
- A sample is never saved by itself. While one is showing, "Back to my work" in the note above the map brings your saved map back. The first change to a sample makes it your work: your earlier map is copied to the backup key (the map's key plus `.backup`) first, and Undo brings it back.

## Projects, sharing and comments

The bar above the map shows which project you're working in. Your map belongs to that project: switch projects there, or start a new one, and each has its own map. My workspace lists every project and what's in it.

- **Share** puts a copy of your map in a link. The map travels inside the link itself, after the `#`, so it never goes to a server, but anyone you give the link to can see everything in it. Someone who opens it sees a shared copy: it isn't saved until they change it, and they can save it as a new project or put it in place of their own map. Share can also download the whole project as a file.
- **Comments** can be about the whole map or about one activity, step or story; "Go to" takes you to it. A comment stays with a story when the story moves, and a story whose words change starts fresh. Download the comments to send them back to whoever shared the map with you.
- **The project pack** on My workspace includes the map: a line with its counts, the backbone, and each release's stories by activity and step, with the first release's holes.
- Stories sent from Notes to Stories or Story Splitter can carry an ID such as S-1. A story map has no place for IDs, so they're left out; the story's words come in as before.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/storymap.js` | The map model, the moves, the checks, the release summary, the exports, the Backlog CSV, reading and merging rows (the import panel and hand-offs), saving in this browser, and the project parts: the summary line, the comment items and the project pack. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample maps and the template |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `../shared/workspace.js`, `../shared/import.js`, `../shared/handoff.js`, `../shared/backlog.js` | Shared with the other tools: projects, share links and comments, the import panel, hand-offs between tools and the Backlog CSV. See [`../shared/README.md`](../shared/README.md). |
| `test/storymap.test.js` | Tests for the model, moves, checks, summary, exports and every sample |
| `test/import.test.js` | Tests for reading rows (own CSV, Jira and Azure DevOps headers), merging them, the own-CSV round trip, the hand-offs from Notes to Stories and Story Splitter, the Backlog CSV, the template and the Customer returns sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/workspace.test.js` | Tests for projects: the storage key in a project, the summary line, comment items, the project pack for every sample and for bad data, share links, and a saved map that can't be read |
| `scripts/serve.mjs` | A small local server for development, on port 4321 by default. It serves this folder only, so the shared scripts need a server started in `apps/` instead. |

The map's own CSV opens again as the same map. It lists stories, so the map's name, steps with no stories and releases with no stories aren't in it, and releases come back in the order their first story appears.

Contributions are welcome. Please keep the logic in `src/storymap.js` and add a test for each change.

## About the samples

The samples are made up. Their activities and stories only illustrate how story maps work.

## License

[MIT](LICENSE)
