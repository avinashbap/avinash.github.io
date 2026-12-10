# Story Splitter

Split a big user story into smaller ones using well-known splitting patterns, and see why each split was suggested.

Paste a story in the As a / I want / So that form, with its acceptance criteria and any notes. Story Splitter reads it with simple rules, not AI, and proposes smaller stories using these patterns:

- **Workflow steps**: then, next, finally, after. One story per step, in order.
- **Business rule variations**: if, when, unless lines, and different customer or account types such as guest, returning or business.
- **Data variations**: lists like “card, gift voucher or bank transfer”. Start with one option, then add the others.
- **Operations**: “manage” becomes add, view, change and remove. Two named operations are also split.
- **Interface variations**: website, phone or tablet, email, text message, API, paper. A channel that only says how a confirmation, notification, receipt, reminder, alert or message is sent ("a confirmation by email") isn't counted.
- **Simple case first**: error cases (fails, invalid, retry …) or six or more criteria. Happy path first, then each error case.
- **Defer performance**: fast, at scale, thousands, within 2 seconds … move into one later story.

Each proposed story shows its pattern and the reason. Keep, edit or drop each one, and add your own. A story gets a warning when it may give no value alone: a technical layer (database, API endpoint, server …) with no “so that”, an activity such as design or testing, or text too short to say who gets what. Each kept story with a warning gets a "Go to story N" button above the list.

Your edits to a suggestion are kept while you keep changing the original story. An edit is found by the suggestion it was made to, or, when the story's wording changes, by the suggestion in the same place (same pattern, same position). If that suggestion has gone, your edited text stays as one of your own stories, marked "Kept your edited version".

Undo, in the toolbar, brings back what Start over, loading a sample, removing a story or "Undo my edits" took away, and steps back through your edits.

Exports you can copy or download: Markdown (the original, the kept stories with pattern, reason and warning, and the dropped ones), CSV for Excel (downloaded with a UTF-8 byte order mark, so Excel shows every character) and a **backlog CSV for Jira or Azure DevOps**, with the columns their CSV import expects: a story per kept story, its "I want" part as the summary or title, and the original story (its title, or the start of its "I want" part) as the parent. The For choice, Jira or Azure DevOps, is saved with your work. The backlog CSV comes from the shared [`../shared/backlog.js`](../shared/backlog.js). **Copy formatted** puts the kept stories on the clipboard as a table (HTML for Word, Outlook, Confluence, Jira and Teams, plus tab-separated text, so a paste into Excel fills columns). Print gives a clean list of the kept stories.

## Pass the stories on

The hand-offs go through this browser's storage only, with the shared [`../shared/handoff.js`](../shared/handoff.js). Nothing is uploaded, and the other tool reads a hand-off once.

- **Write criteria**, on each kept story, opens that story in [Acceptance Criteria Generator](https://avinashba.com/apps/acceptance-criteria-generator/), which drafts Given/When/Then scenarios for it.
- **Lay them out in User Story Map**, under the export, sends the kept stories to [User Story Map](https://avinashba.com/apps/story-map/) as a CSV with the columns Activity, Step, Story and Release: the original story is the activity, the pattern that found each one is the step, and each story's "I want" part is a card. The release is left for you to choose there. It's greyed out until a story is kept.
- **From Story Checker**: Split this story, on a story card in [Story Checker](https://avinashba.com/apps/story-checker/), opens the story here with its title, criteria and notes, in place of the story you had. Your earlier work is copied to `avinashba.story-splitter.v1.backup` first, and Undo brings it back.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js).

- **Projects.** The story and its splits are saved in the project chosen in the bar. My work is where work saved before projects existed already is. My workspace lists the story's ID and short name and a count such as “10 smaller stories, 8 kept”.
- **Story ID.** A story sent from Story Checker keeps its ID (such as `S-1` from Notes to Stories), shown in the optional Story ID field. A story pasted with the ID in front (“S-1: As a …”) gets it too. The ID and the short name, such as “S-1 Start a return”, are the parent of the kept stories in the backlog CSV and the activity in User Story Map. The smaller stories are new, so they have no ID of their own.
- **Share** puts a copy of your saved work in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your work. A share link comes before a hand-off, a sample link, saved work and the example.
- **Comments** can be about the original story or any smaller story. Go to puts the cursor in its text.
- **Project pack.** `Splitter.pack(saved)` gives the original story with its criteria and notes, the kept stories with their patterns, and the dropped ones. The pack shows the story's ID and short name above it.
- **Damaged saved work** opens as an empty story with a message, rather than breaking the page or showing the example.

## Your data never leaves your computer

Story Splitter is one static web page with no server behind it. Your story stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no AI service, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/story-splitter/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/story-splitter/
- Offline: download the repository (Code, then Download ZIP) and open `apps/story-splitter/index.html`.
- The first time you open it, it shows the `online-checkout` sample as a worked example. Press Start over to clear it and use your own.
- After that, it opens with the story you were working on, saved in this browser under the key `avinashba.story-splitter.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=manage-customer-accounts`. The ids are `online-checkout`, `manage-customer-accounts`, `expense-claims` (internal: submit, approve and pay an expense claim) and `customer-returns`, defined in [`src/samples.js`](src/samples.js).
- A sample, linked or picked from the list, is never saved by itself. While one is showing, "Back to my work" in the note opens your saved work again. When you change a sample, it becomes your work: your earlier saved work is first copied to `avinashba.story-splitter.v1.backup`, and Undo brings it back.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/splitter.js` | Reading the story, the splitting patterns, value warnings, edits, the exports and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample stories |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because the story is typed or pasted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/splitter.test.js` | Tests for reading the story, every pattern, warnings, edits, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/exchange.test.js` | Tests for the hand-offs both ways, the backlog CSV and the new samples |
| `scripts/serve.mjs` | A small local server for development, on port 4325 by default |

Contributions are welcome. Please keep the logic in `src/splitter.js` and add a test for each change.

## About the samples

The samples are made up. They only illustrate how story splitting works. The customer returns sample shares its story line (a customer and a returns desk agent, returns within 30 days of delivery, a $4.95 label fee, refunds within 5 working days and approval for refunds over $500) with the customer returns samples in Notes to Stories, Story Checker and Acceptance Criteria Generator.

## License

[MIT](LICENSE)
