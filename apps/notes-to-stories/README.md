# Notes to Stories

Turn meeting notes into draft user stories, decisions, action items and open questions.

Paste raw notes, bullets or plain text. Notes to Stories reads them one line at a time with plain rules, not AI, so the same notes always give the same result and nothing is made up. It finds:

- **User stories**: lines where someone needs, wants, should be able to or must do something become "As a role, I want goal, so that benefit". Words after *so that*, *so they can* or *because* become the benefit. Roles come from a list you can edit (customer, admin, manager and so on). When a line names no role or reason, the story shows a clear `[role]` or `[benefit]` placeholder. See [user story](https://avinashba.com/glossary/user-story/).
- **Decisions**: lines with *decided* or *agreed*.
- **Action items**: lines like "Sam to …", "Alex will …", "Action:" or "TODO", with the name as the owner. An `(owner: Name)` tag or `@Name` works too.
- **Open questions**: lines with a question mark, *TBD* or *not sure*. Questions are checked first, so "Should admins approve refunds?" is a question, not a story.

A speaker's name at the start of a line, such as "Sarah:" or "John (PM):", is left out of the item. Labels like "Action:" or "Decided:", role names and short topic lines such as "Shipping: TBD" are kept.

You can edit every item, change its type, merge it with the one above, or delete it. Undo brings back the last change, including Start over, a sample, sorting again, a merge or a delete. A gap such as a missing role has a "Go to" button that puts the cursor in the field to fill in.

User stories are numbered S-1, S-2 and so on, in the order they're listed. The number goes with the story into every export and to the other tools, so a story can be followed from the notes to the backlog.

Exports you can copy or download:

- **Markdown**: each user story in its own paragraph, starting with its ID ("S-1: As a …"), so [Story Checker](https://avinashba.com/apps/story-checker/) reads each one as a story. Decisions, action items (as checkboxes) and open questions follow under a Notes heading.
- **CSV with every column**: a row per story (Work Item Type "User Story") and per action item ("Task"), with ID (the story's S-1, S-2 …; empty for tasks), Title, Description, Role, Goal, Benefit, Owner and Notes columns. Titles drop a leading "to", and a story with no benefit leaves out the "so that" part. Decisions and open questions aren't work items, so they go in the Notes column of every row. The download starts with a UTF-8 byte order mark so Excel shows every character. Cells that start with `=`, `+`, `-` or `@` get a leading `'` so a spreadsheet doesn't run them as formulas.
- **Backlog CSV for Jira or Azure DevOps**: the columns their CSV import expects, made by the shared [`../shared/backlog.js`](../shared/backlog.js). For Jira: Summary, Issue Type, Description, Priority, Labels and Parent. For Azure DevOps: Work Item Type, Title, Description, Acceptance Criteria, Priority, Tags and Parent. Each user story is a Story (User Story in Azure DevOps) with the story sentence as its description and its ID (S-1 …) as a label (a tag in Azure DevOps), and each action item is a Task with its owner in the description. Decisions and open questions aren't work items, so they're left out, and the page says how many. The For choice is saved with your work, and the file name ends in `-jira` or `-azure-devops`.
- **Plain text**, numbered per section, with each story's ID in front.

Other notes are left out of every export, and the page says how many lines it left out.

**Copy formatted** puts HTML and plain text on the clipboard together, so Word, Outlook, Confluence, Jira and Teams keep the headings, lists and bold. With either CSV picked it copies a table, with tab-separated text that Excel pastes into columns. Browsers that can't copy formatting get the plain text.

## Pass the stories on

Under the export, **Next step** sends the user stories to another tool on this site, in this browser, through the shared [`../shared/handoff.js`](../shared/handoff.js). Nothing is uploaded: the stories wait in this browser's storage for up to 30 minutes, and the other tool reads them once.

- **Check these stories in Story Checker**: one story per paragraph, its ID first ("S-1: As a …"). Story Checker adds them after the stories it already has and keeps each ID as the story's key, which it sends on to Story Splitter and Acceptance Criteria Generator.
- **Lay them out in User Story Map**: a CSV with the columns ID, Activity, Step, Story and Release. Story is the "I want" part, such as "Approve refunds over $500"; you choose the activity, step and release there.
- **Rank them in Prioritization**: a CSV with the columns ID, Item and Notes. Item is the "I want" part and Notes is the whole story sentence.

Decisions, action items and questions stay here. The buttons are greyed out until there's at least one user story.

Notes can come the other way too. Notes typed in [Interview Question Builder](https://avinashba.com/apps/interview-questions/) are added after your notes (or become your notes when you have none), the meeting name fills an empty title, and the new lines are sorted into items after the ones you already have. Undo takes them out again.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js).

- **Projects.** The notes and items are saved in the project chosen in the bar. My work is where notes saved before projects existed already are. My workspace lists the meeting name and a count such as “7 stories, 2 decisions, 3 action items, 2 questions”.
- **Share** puts a copy of your saved notes in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your notes. A share link comes before a hand-off, a sample link, saved work and the example.
- **Comments** can be about any user story (by its ID, S-1 …), decision, action item or open question. Go to puts the cursor in that item. Other notes aren't exported, so there's nothing to comment on.
- **Project pack.** `NotesToStories.pack(saved)` gives the stories with their IDs, then the decisions, action items and open questions, and says how many other notes were left out.
- **Damaged saved work** opens as empty notes with a message, rather than breaking the page or showing the example.

## Your data never leaves your computer

Notes to Stories is one static web page with no server behind it. Your notes stay in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/notes-to-stories/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/notes-to-stories/
- Offline: download the repository (Code, then Download ZIP) and open `apps/notes-to-stories/index.html`.
- The first time you open it, it shows the `returns-workshop` sample as a worked example. Press Start over to clear it.
- After that, it opens with your saved work, stored in this browser under the key `avinashba.notes-to-stories.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=new-hire-onboarding`. The ids are `returns-workshop` (a customer returns workshop), `new-hire-onboarding` (an internal onboarding kickoff with the people team and service desk) and `booking-kickoff`, defined in [`src/samples.js`](src/samples.js).
- A sample, from the picker or a link, is never saved by itself, so your saved work stays as it was. While it shows, **Back to my work** brings your work back. Once you edit the sample it becomes your work: your earlier work is copied to `avinashba.notes-to-stories.v1.backup` first, and Undo brings it back. The edit also removes `#sample=` from the address, so a reload opens your work.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/notes.js` | Splitting and sorting the lines, building stories, actions and the rest, reclassify, merge, the exports and what Next step sends. Pure functions with no DOM. |
| `src/samples.js` | Made-up meeting notes |
| `src/storage.js` | Saving the work in this browser, choosing what the page opens with (a sample link, saved work or the example), and adding notes handed over by another tool |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted notes are untrusted text. |
| `styles.css` | The page's styles, light theme only |
| `test/notes.test.js` | Tests for `src/notes.js`, the samples and the page |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `test/exchange.test.js` | Tests for the hand-offs both ways, the backlog CSV and the customer returns story line |
| `scripts/serve.mjs` | A small local server for development, on port 4311 by default |

Contributions are welcome. Please keep the logic in `src/notes.js` and add a test for each change.

## About the samples

The samples are made up. Any resemblance to a real meeting is a coincidence.

The customer returns workshop shares its story line with the customer returns samples in Story Checker, Story Splitter and Acceptance Criteria Generator: a customer and a returns desk agent, returns within 30 days of delivery, a reason from a list, a photo for damaged items, a $4.95 label fee, refunds within 5 working days and approval for refunds over $500. So you can take a story from one tool to the next and it still makes sense.

## License

[MIT](LICENSE)
