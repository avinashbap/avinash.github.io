# Notes to Stories

Turn meeting notes into draft user stories, decisions, action items and open questions.

Paste raw notes, bullets or plain text. Notes to Stories reads them one line at a time with plain rules, not AI, so the same notes always give the same result and nothing is made up. It finds:

- **User stories**: lines where someone needs, wants, should be able to or must do something become "As a role, I want goal, so that benefit". Words after *so that*, *so they can* or *because* become the benefit. Roles come from a list you can edit (customer, admin, manager and so on). When a line names no role or reason, the story shows a clear `[role]` or `[benefit]` placeholder. See [user story](https://avinashba.com/glossary/user-story/).
- **Decisions**: lines with *decided* or *agreed*.
- **Action items**: lines like "Sam to …", "Alex will …", "Action:" or "TODO", with the name as the owner. An `(owner: Name)` tag or `@Name` works too.
- **Open questions**: lines with a question mark, *TBD* or *not sure*. Questions are checked first, so "Should admins approve refunds?" is a question, not a story.

You can edit every item, change its type, merge it with the one above, or delete it. Undo brings back the last change.

Exports you can copy or download:

- **Markdown** with a section per type and action items as checkboxes.
- **CSV for a backlog tool**: Work Item Type, Title, Description, Role, Goal, Benefit and Owner. Cells that start with `=`, `+`, `-` or `@` get a leading `'` so a spreadsheet doesn't run them as formulas.
- **Plain text**, numbered per section.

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
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=booking-kickoff`. A sample link wins over saved work. The ids are `returns-workshop` and `booking-kickoff`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/notes.js` | Splitting and sorting the lines, building stories, actions and the rest, reclassify, merge and the three exports. Pure functions with no DOM. |
| `src/samples.js` | Made-up meeting notes |
| `src/storage.js` | Saving the work in this browser, and choosing what the page opens with: a sample link, saved work or the example |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted notes are untrusted text. |
| `styles.css` | The page's styles, light theme only |
| `test/notes.test.js` | Tests for `src/notes.js`, the samples and the page |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4311 by default |

Contributions are welcome. Please keep the logic in `src/notes.js` and add a test for each change.

## About the samples

The samples are made up. Any resemblance to a real meeting is a coincidence.

## License

[MIT](LICENSE)
