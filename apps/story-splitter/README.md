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

Exports you can copy or download: Markdown (the original, the kept stories with pattern, reason and warning, and the dropped ones) and CSV for Excel (downloaded with a UTF-8 byte order mark, so Excel shows every character). **Copy formatted** puts the kept stories on the clipboard as a table (HTML for Word, Outlook, Confluence, Jira and Teams, plus tab-separated text, so a paste into Excel fills columns). Print gives a clean list of the kept stories.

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
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=manage-customer-accounts`. The ids are `online-checkout` and `manage-customer-accounts`, defined in [`src/samples.js`](src/samples.js).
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
| `scripts/serve.mjs` | A small local server for development, on port 4325 by default |

Contributions are welcome. Please keep the logic in `src/splitter.js` and add a test for each change.

## About the samples

The samples are made up. They only illustrate how story splitting works.

## License

[MIT](LICENSE)
