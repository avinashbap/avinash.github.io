# Interview Question Builder

Pick requirements interview questions by meeting type, audience and topic, build an agenda, take notes during the meeting and export it.

The built-in bank has about 150 questions written for this tool, across 13 topics: goals and success, current process, pain points, users and roles, data, business rules, exceptions and errors, integrations, speed, security and availability, compliance, reporting, change and training, and acceptance and sign-off. Each question is tagged with the people it suits: sponsor, end user, subject matter expert, or IT and support.

- **Choose the meeting**: kickoff, process walkthrough, requirements workshop or review, and who you're talking to.
- **Add suggested questions**: the first few questions of each topic the meeting usually covers, for that audience.
- **Filter and search the bank**, then add questions one by one.
- **Build the agenda**: reorder, remove, add your own questions, and reword any question, including ones from the bank (they keep their topic and are marked edited).
- **Note the date and who will be there**; both go into the Markdown agenda and the printed copy.
- **Several audiences in one agenda**: each question says who it's for (everyone, or sponsor, end user, subject matter expert, IT or support). Questions you add are for the people chosen in step 1, so choose others there to add their questions too; Show questions for then shows one group's questions (and the ones for everyone) at a time.
- **Meeting mode**: one question at a time, large, with its notes box, Asked, Skipped and Follow up later (each moves on; press again to take it off), Previous, Next, Go to question and Undo. It shows progress ("Question 4 of 12, 3 asked") and has keys: A, S, F, N or →, P or ←, Esc; none of them work while you type in the notes, where Esc leaves the box. The statuses show in the editor (a Status choice on each question) and go into every export; questions to follow up are listed under Actions and follow-ups.
- **Copy invite**: a plain-text meeting invite with the subject, date, length, attendees, purpose and the agenda's sections (one per topic) with timings, to paste into an email or a calendar. No notes go in it.
- **Duplicate for another interview**: a new agenda with the same questions, with the notes, statuses, date and people cleared. The agenda it replaces is kept as the backup (`….backup`) and Undo brings it back.
- **Undo** brings back anything you remove, clear or start over, while the tab is open.
- **Take notes** under each question during the meeting. They're saved as you type.
- **Spot gaps**: the agenda lists the meeting's usual topics that have no question yet.
- **Next step**: Turn these notes into stories sends every line you typed under a question (not the questions) to [Notes to Stories](../notes-to-stories/), with the meeting's name as its title.
- **Bring in attendees** from [Stakeholder Map](../stakeholder-map/): its Plan an interview with them button opens this tool with the names in Who will be there. They replace what the field held, in your saved work (never in a sample); your earlier work is kept in the backup and Undo brings it back. Hand-offs go through this browser's storage only (see [`../shared/README.md`](../shared/README.md)).
- **Exports** you can copy or download: a Markdown agenda with space for answers, and CSV for Excel (with For and Status columns). Copy formatted keeps headings and lists (or the table) when you paste into Word, Outlook, Confluence, Jira or Teams. Print gives a clean page with the agenda and notes.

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
- After that, it opens with the agenda you were working on, saved in this browser for the project you're in. In "My work" that's the key `avinashba.interview-questions.v1`, as before projects; other projects add their id, such as `avinashba.interview-questions.v1.p-k3j9x2ab`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=reporting-interview`. A sample link wins over saved work and leaves it alone: Back to my work returns to it, and the first change to the sample keeps a copy of your earlier work under `avinashba.interview-questions.v1.backup` (Undo brings it back). Start over removes that copy too. The ids are `returns-workshop` (questions for the experts and for IT support, some asked and two to follow up), `reporting-interview` and `invoice-walkthrough` (a walkthrough held yesterday, with notes and statuses, ready to send on), defined in [`src/samples.js`](src/samples.js).

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js) (see [`../shared/README.md`](../shared/README.md)).

- **Projects.** The agenda belongs to the project chosen in the bar. Switching project saves first and reloads the page with that project's agenda; nothing is lost. My workspace lists every project, with the agenda's title and a line such as "Requirements workshop: 11 questions, 4 with notes".
- **From Stakeholder Map.** Plan an interview with them brings the names into the agenda of the same project, and the bar says which tool they came from.
- **Share.** Share puts a copy of the saved agenda, notes included, in a link, after the `#`, so it never reaches a server. Opening the link shows it as a shared copy: like a sample, it isn't saved until you change it, and Back to my work returns to your own agenda. The bar offers Save as a new project, or Replace your agenda in the current project (yours is kept as a backup).
- **Comments.** Comments can be about the whole agenda, one question (its label shows its status, such as "Question 4 (asked)"), or one line of a question's notes; Go to takes you to the question, or selects that line. A comment on a bank question stays with it when the order changes or the wording is edited.
- **Project pack.** My workspace can put every tool's work in a project into one document. This tool's part is the meeting details, the questions in order with who each is for and its status, the questions to follow up and the notes under each question (`pack` in [`src/interview.js`](src/interview.js)).
- A saved agenda that can't be read (damaged, or from a newer version) is cleared, and the page opens with an empty agenda and a note saying so, instead of breaking.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server. The page also loads `../shared/workspace.js` and `../shared/handoff.js`; without them the tool still works, minus the project bar, the Next step box and bringing in attendees.

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/questions.js` | The question bank, with a topic and audiences for each question |
| `src/interview.js` | The agenda model, filtering, suggested sets, the exports, saving in this browser, the hand-offs (attendees in, notes out), and the comment items, summary and project pack for the workspace. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample agendas |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because notes are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/interview.test.js` | Tests for the bank, filters, suggestions, editing, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/workspace.test.js` | The project's storage key, the note on My workspace, comment items, the project pack, share links and saved work that can't be read |
| `test/meeting.test.js` | Statuses, several audiences, meeting mode's progress, Copy invite, Duplicate for another interview, work saved before these, and the page's new controls |
| `test/handoff.test.js` | Attendees from Stakeholder Map (through the shared contract), the notes payload for Notes to Stories, the business sample and the page |
| `scripts/serve.mjs` | A small local server for development, on port 4328 by default |

Contributions are welcome. Add new questions at the end of a topic's list so saved agendas keep pointing at the right ones, and add a test for each change.

## About the samples

The samples are made up and only illustrate how the tool works.

## License

[MIT](LICENSE)
