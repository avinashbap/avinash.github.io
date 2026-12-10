# Sprint Capacity Planner

Work out the hours your team really has this sprint, after days off, meetings and focus time, and forecast how many points fit from past velocity.

- **Hours for each person**: days present (sprint days minus days off) times hours per day, minus their share of the sprint's meeting hours, times their availability (focus factor).
- **Normal hours**: the same team in a normal-length sprint with nobody off.
- **Points forecast**: the average of the last three sprints' velocity, scaled by this sprint's hours divided by normal hours. The **range** scales the lowest and highest sprints the same way.
- **Warnings**: anyone with no hours, capacity below 70% of normal (you can change the threshold), fewer than three sprints of velocity, planned stories above the forecast or above the top of the range, and any field left blank or not a number. Each warning about a person or field has a "Go to" button that puts the cursor in that field.
- **Numbers as you type them**: "80%" reads as 80 and "1,5" as 1.5 (a comma with one or two digits after it is a decimal comma; "1,500" is still 1500). A cleared or odd value is never replaced quietly: the field says, for example, "Blank, so using 10".
- **Exports** you can copy or download: Markdown and CSV for Excel (with a UTF-8 marker, so Excel shows every character). **Copy formatted** puts a table on the clipboard for Word, Outlook, Confluence, Jira and Teams, and tab-separated rows for Excel. Print gives a clean page with the plan, the forecast and the warnings.
- **Paste or open planned stories** from a spreadsheet, a CSV file, Jira or Azure DevOps: Story (Summary or Title) and Points (Story Points, Jira's "Custom field (Story Points)" or "Story point estimate", or Azure DevOps's Effort). You can check which column holds what before adding. Points that aren't a number are left blank, and a total row isn't a story. Only the planned stories change: the sprint and the team stay as you typed them. Add to my list never removes a story; Replace my list swaps the planned stories.
- **Stories from other tools**: [Prioritization Calculator](../prioritization/) can send its ranked items here as planned stories. They're added to your saved plan, or start a new plan when nothing is saved.
- **Undo** brings back a removed person or story, the plan you had before Start over, an import, a hand-off or a sample, and your earlier work after you change a sample.

## Projects, sharing and comments

- **Projects.** The bar at the top shows which project this plan belongs to. Each project has its own plan; "My work" is the one you had before projects, under the same key. Switching project saves first, and nothing is lost. [My workspace](../workspace/) lists every project and what's in it, using the plan's name and a summary such as "5 people, 226.9 hours, forecast 31 points, 6 stories".
- **Share** puts a copy of the plan in a link (after the `#`, so it never reaches a server). The link opens as a shared copy, like an example: it isn't saved until you change it, and the bar offers Save as a new project or Replace. Sharing is off while an example or shared copy is on screen.
- **Comments** can be about the whole plan, a person or a planned story (by name, so a comment stays with them when the rows are reordered). Go to puts the cursor in that person's or story's name.
- **Project pack**: My workspace can put this plan in one document with the rest of the project: the summary, the team's hours, the planned stories and the warnings (`Capacity.pack` in `src/capacity.js`).
- A page opened with a share link shows the shared copy first, then stories sent from another tool, then a sample link, then your saved plan, then the example. Saved work that can't be read opens an empty plan with a note, not the example.

## Your data never leaves your computer

Sprint Capacity Planner is one static web page with no server behind it. Your plan stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/sprint-capacity/index.html` in a browser, and switch off your Wi-Fi.
- Your plan is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/sprint-capacity/
- Offline: download the repository (Code, then Download ZIP) and open `apps/sprint-capacity/index.html`.
- The first time you open it, it shows the `five-person-team` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the plan you were working on, saved in this browser under the key `avinashba.sprint-capacity.v1` (in another project, `avinashba.sprint-capacity.v1.<project id>`).
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=holiday-sprint`. A sample link wins over saved work and leaves it alone: "Back to my work" in the example note brings your plan back. When you change a sample, your earlier plan is copied to `avinashba.sprint-capacity.v1.backup` and Undo brings it back. The ids are `five-person-team`, `holiday-sprint` and `shared-team` (a part-time team shared with other work, with no past velocity yet), defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/capacity.js` | The plan model, the hours and points forecast, the warnings, the exports, importing planned stories (`importStories`, `fromHandoff`) and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample plans |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `../shared/workspace.js` | Projects, share links and comments (shared by the tools; loads first) |
| `../shared/import.js`, `../shared/handoff.js` | The import panel and reading rows, and receiving stories from another tool (shared by the tools) |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/capacity.test.js` | Tests for the model, hours, forecast, warnings, exports and every sample |
| `test/import.test.js` | Tests for Jira and Azure DevOps headers, Add and Replace, reading the CSV's stories back, stories sent by Prioritization, and the part-time team sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/workspace.test.js` | Tests for the project's storage key, the summary, the people and stories for comments, the project pack for every sample and for bad data, damaged saved work, and stories sent by Prioritization with an ID column |
| `scripts/serve.mjs` | A small local server for development, on port 4324 by default |

Contributions are welcome. Please keep the logic in `src/capacity.js` and add a test for each change.

## About the samples

The samples are made up. Their people, stories and numbers only illustrate how capacity planning works.

## License

[MIT](LICENSE)
