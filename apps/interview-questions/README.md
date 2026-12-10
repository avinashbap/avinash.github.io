# Interview Question Builder

Pick requirements interview questions by meeting type, audience and topic, build an agenda, take notes during the meeting and export it.

The built-in bank has about 150 questions written for this tool, across 13 topics: goals and success, current process, pain points, users and roles, data, business rules, exceptions and errors, integrations, speed, security and availability, compliance, reporting, change and training, and acceptance and sign-off. Each question is tagged with the people it suits: sponsor, end user, subject matter expert, or IT and support.

- **Choose the meeting**: kickoff, process walkthrough, requirements workshop or review, and who you're talking to.
- **Add suggested questions**: the first few questions of each topic the meeting usually covers, for that audience.
- **Filter and search the bank**, then add questions one by one.
- **Build the agenda**: reorder, remove, add your own questions, and reword any question, including ones from the bank (they keep their topic and are marked edited).
- **Note the date and who will be there**; both go into the Markdown agenda and the printed copy.
- **Undo** brings back anything you remove, clear or start over, while the tab is open.
- **Take notes** under each question during the meeting. They're saved as you type.
- **Spot gaps**: the agenda lists the meeting's usual topics that have no question yet.
- **Next step**: Turn these notes into stories sends every line you typed under a question (not the questions) to [Notes to Stories](../notes-to-stories/), with the meeting's name as its title.
- **Bring in attendees** from [Stakeholder Map](../stakeholder-map/): its Plan an interview with them button opens this tool with the names in Who will be there. They replace what the field held, in your saved work (never in a sample); your earlier work is kept in the backup and Undo brings it back. Hand-offs go through this browser's storage only (see [`../shared/README.md`](../shared/README.md)).
- **Exports** you can copy or download: a Markdown agenda with space for answers, and CSV for Excel. Copy formatted keeps headings and lists (or the table) when you paste into Word, Outlook, Confluence, Jira or Teams. Print gives a clean page with the agenda and notes.

## Your data never leaves your computer

Interview Question Builder is one static web page with no server behind it. Your agenda and notes stay in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/interview-questions/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/interview-questions/
- Offline: download the repository (Code, then Download ZIP) and open `apps/interview-questions/index.html`.
- The first time you open it, it shows the `returns-workshop` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the agenda you were working on, saved in this browser under the key `avinashba.interview-questions.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=reporting-interview`. A sample link wins over saved work and leaves it alone: Back to my work returns to it, and the first change to the sample keeps a copy of your earlier work under `avinashba.interview-questions.v1.backup` (Undo brings it back). Start over removes that copy too. The ids are `returns-workshop`, `reporting-interview` and `invoice-walkthrough` (a walkthrough held yesterday, with notes ready to send on), defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server. The page also loads `../shared/handoff.js`; without it the tool still works, minus the Next step box and bringing in attendees.

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/questions.js` | The question bank, with a topic and audiences for each question |
| `src/interview.js` | The agenda model, filtering, suggested sets, the exports, saving in this browser, and the hand-offs (attendees in, notes out). Pure functions with no DOM. |
| `src/samples.js` | Made-up sample agendas |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because notes are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/interview.test.js` | Tests for the bank, filters, suggestions, editing, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/handoff.test.js` | Attendees from Stakeholder Map (through the shared contract), the notes payload for Notes to Stories, the business sample and the page |
| `scripts/serve.mjs` | A small local server for development, on port 4328 by default |

Contributions are welcome. Add new questions at the end of a topic's list so saved agendas keep pointing at the right ones, and add a test for each change.

## About the samples

The samples are made up and only illustrate how the tool works.

## License

[MIT](LICENSE)
