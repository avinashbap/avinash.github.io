# Gantt Chart Maker

Turn a list of tasks into a Gantt chart with working-day dates, dependencies, the critical path and checks for tasks that start too early or wait for each other.

List each task with a start date or a task it waits for, a length in working days (or an end date), an optional group or phase, a milestone flag and how much is done. Gantt Chart Maker works out the dates and draws the plan:

- **Working days.** Lengths count Monday to Friday. A start on a weekend moves to the Monday. A task has working days or an end date: typing one clears the other. If both are given (for example in a pasted spreadsheet) and they disagree, the end date is used and the checks say so.
- **Dependencies.** A task that depends on another starts the working day after that one ends. Refer to tasks by name or row number (`#3`), several separated by commas. Row numbers follow their task when rows are moved, inserted or removed; a link to a removed row is taken out and the message says so. A task can start on the same day as a milestone it waits for.
- **Tasks that start too early** are moved after the task they wait for, and the checks say so.
- **Loops** of tasks that wait for each other are named, and the links in the loop are ignored so the rest still draws.
- **The critical path**: from the task that ends last, back through the task that set each start date. Those bars are red.
- **The chart** has a week scale, weekend shading, a today line, milestones as diamonds, progress inside each bar and arrows for the links. A table below it holds the same plan for screen readers and for copying.
- **Checks** each have a Go to the task button that puts the cursor in the field to fix.
- **Exports** you can copy or download: CSV for Excel (with a byte order mark so Excel reads it as UTF-8) and a Markdown table, the chart as an SVG image or a PNG picture (Download PNG, at twice its size on screen; a very long plan is drawn smaller to stay within what browsers can make), and a print layout in landscape. Copy formatted pastes a bordered table into Word, Outlook, Confluence or Excel. The CSV has each task as you set it (Task, Group, Start, Working days, End, Depends on, Milestone, % done) and then its Planned start, Planned end, Planned working days and Critical, so it pastes back in as the same plan. Empty rows are left out, with `#n` links renumbered to match.

You can paste tasks from a spreadsheet. A header row with any of Task, Group, Start, Working days, End, Depends on, Milestone and % done is matched by name, in any order. Jira and Azure DevOps CSV exports work too: Summary or Title for the task; Epic Link, Parent, Area Path or Sprint for the group; Start date, Due date, Target Date or Finish date; Original Estimate for the length (Jira's seconds or "1w 2d", Azure DevOps's hours, 8 hours to a working day); Status or State Done or Closed for 100% done. Jira's `Custom field (…)` names and dates such as `15/Jan/27 9:00 AM` are read too. Ids and types are left out quietly; other columns get one note. Replace the plan swaps in the pasted tasks (Undo brings the old ones back); Add to the plan puts them after yours. While an example is showing, both work on your own saved plan, not the example.

## Your data never leaves your computer

Gantt Chart Maker is one static web page with no server behind it. Your plan stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/gantt-chart/index.html` in a browser, and switch off your Wi-Fi.
- Your plan is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.
- Share, in the project bar, puts a copy of your plan in a link only when you ask. The plan travels after the `#`, which browsers never send to a server, but anyone you give the link to can see it.

## Use it

- Online: https://avinashba.com/apps/gantt-chart/
- Offline: download the repository (Code, then Download ZIP) and open `apps/gantt-chart/index.html`.
- The first time you open it, it shows the `website-relaunch` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the plan you were working on, saved in this browser under the key `avinashba.gantt-chart.v1` (in My work; another project adds its id to the key).
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=office-move`. A sample link wins over saved work and leaves it alone until you change the sample. Back to my work, in the note above the tool, returns to your saved work; once you change a sample, your earlier work is kept as a backup and Undo brings it back. Undo also reverses Start over, removing an item, an import, a template and loading a sample. The ids are `website-relaunch`, `office-move` and `month-end-close` (a finance team cutting its month-end close from eight days to five), defined in [`src/samples.js`](src/samples.js).
- **Start from a template**, in the same list, loads Software project as your own plan, saved straight away and starting next Monday: requirements, design, build, test, user acceptance testing and training, go-live and hypercare, each waiting for the one before.

Public holidays aren't skipped. Add a day to the tasks that cross one.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js). Download PNG uses [`../shared/image.js`](../shared/image.js).

- **Projects.** The plan is saved in the project chosen in the bar. My work is where a plan saved before projects existed already is. My workspace lists the plan's name and a count such as “10 tasks and 2 milestones, ends 12 Jan 2027”.
- **Share** puts a copy of your saved plan in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your plan. A share link comes before a sample link, saved work and the example.
- **Comments** can be about the whole plan, a task or a milestone. A task is known by its name (by its row number while it has none), so its comments stay with it when rows are moved. Go to puts the cursor in the task's name.
- **Project pack.** `Gantt.pack(saved)` gives the plan as scheduled: when it starts and ends, every task in a table, the critical path and the checks.
- **Damaged saved work** (from an old file or a broken copy) opens as an empty plan with a note, rather than breaking the page.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/gantt.js` | Working-day dates, the plan model, the schedule, the critical path, the chart layout and SVG, the exports, the paste import, saving in this browser and the project pack. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample plans and the template |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a landscape print layout |
| `test/gantt.test.js` | Tests for dates, the schedule, loops, the critical path, the layout, exports, import and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/import.test.js` | Tests for Jira and Azure DevOps columns, estimates and dates, the CSV read back in as the same plan, the template and the month-end close sample |
| `test/workspace.test.js` | Tests for the project's storage key, the note for My workspace, the project pack, comment items, share links and damaged saved work |
