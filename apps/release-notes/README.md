# Release Notes Formatter

Turn a list of finished work items into release notes grouped as New, Improved and Fixed, with plain wording and flags for lines that are too technical.

Paste one item per line, or rows from a backlog export with id, title and type columns. Release Notes Formatter uses plain rules, not AI:

- **Sorting.** A type column decides first (Bug is Fixed; Feature, Story, User Story, Product Backlog Item and Requirement are New; Improvement, Enhancement and Change Request are Improved; Task, Sub-task, Test Case or Tech Debt is Internal). Conventional commit prefixes such as `feat:` and `fix:` come next, then words in the title: refactor, upgrade or tech debt mean Internal; fix, bug or error mean Fixed; add or new mean New; improve, faster or update mean Improved. Anything else is New.
- **Rewriting.** Ticket ids (`ABC-123`, `#45`, or a number from an id column) and prefixes (`FE:`, `[API]`) are removed; a bare number such as “2024 tax forms” is kept. The line is put in sentence case (Title Case is lowered), the first verb goes into the past tense (“Now shows…” for show, hide and support), and it ends with a full stop. Optionally, new items become “You can now…”.
- **Too technical.** Lines for customers that use words such as API, endpoint, cache or exception, or code-like names, are flagged for a rewrite. Words like merge, query or token are flagged only in technical phrases, and “Not technical” stops flagging a line.
- **Audience.** For customers, ticket ids are left out and internal items are hidden unless you include them. For the internal team, everything is shown with its ticket id.
- **Your edits stay.** Change any line's group or text. Edited lines are never rewritten; ↺ brings back the rewritten original.
- **Jira and Azure DevOps exports** paste in as they are: Issue key, Summary and Issue Type, or ID, Title and Work Item Type (Requirement, Feature and Task work as a title column too). Jira's `Custom field (…)` and `Fix Version/s` names are read as the plain name, and a Fix Version (or Version, Release) column with one value fills in an empty version.
- **Add or replace.** Make the notes replaces the list (Undo brings it back); Add new items adds only items that aren't there yet. While an example is showing, both work on your own saved notes, not the example.
- **The CSV download pastes back in** as the same items: each line as edited, its group, ticket, original title and type, and the words you marked Not technical (the Marked not technical column).
- **Exports** you can copy or download: Markdown, a plain text email, an HTML page and CSV with every item (with a byte order mark so Excel reads it as UTF-8). Copy formatted pastes the notes with their headings and lists into Outlook, Word or Confluence. Print gives a clean page with just the notes.

## Your data never leaves your computer

Release Notes Formatter is one static web page with no server behind it. Your items stay in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/release-notes/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.
- Share, in the project bar, puts a copy of your notes in a link only when you ask. The notes travel after the `#`, which browsers never send to a server, but anyone you give the link to can see them.

## Use it

- Online: https://avinashba.com/apps/release-notes/
- Offline: download the repository (Code, then Download ZIP) and open `apps/release-notes/index.html`.
- The first time you open it, it shows the `customer-portal-2-4` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the notes you were working on, saved in this browser under the key `avinashba.release-notes.v1` (in My work; another project adds its id to the key).
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=internal-sprint-12`. A sample link wins over saved work and leaves it alone until you change the sample. Back to my work, in the note above the tool, returns to your saved work; once you change a sample, your earlier work is kept as a backup and Undo brings it back. Undo also reverses Start over, removing an item, an import and loading a sample. The ids are `customer-portal-2-4`, `internal-sprint-12` and `hr-portal-3-1` (an Azure DevOps export for an internal HR portal), defined in [`src/samples.js`](src/samples.js). Their release dates are set from today.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js).

- **Projects.** The notes are saved in the project chosen in the bar. My work is where notes saved before projects existed already are. My workspace lists the release's name and a count such as “10 lines: 3 new, 3 improved, 2 fixed, 2 internal”.
- **Share** puts a copy of your saved notes in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your notes. A share link comes before a sample link, saved work and the example.
- **Comments** can be about the whole notes, a group (New, Improved, Fixed or Behind the scenes) or a line. A line is known by its ticket, or its original title, so its comments stay with it when it's moved or reworded. Go to puts the cursor in the line (for a group, its first line).
- **Project pack.** `Notes.pack(saved)` gives the notes as they'd be published, under the release's heading, with a line saying how many internal items were left out.
- **Damaged saved work** (from an old file or a broken copy) opens as an empty list with a note, rather than breaking the page.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/notes.js` | Reading pasted items, the sorting and rewriting rules, the jargon list, the exports, saving in this browser and the project pack. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample lists |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/notes.test.js` | Tests for the rules, the import, editing, the exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/import.test.js` | Tests for Jira and Azure DevOps columns, the Fix Version, the CSV read back in and the HR portal sample |
| `test/workspace.test.js` | Tests for the project's storage key, the note for My workspace, the project pack, comment items, share links and damaged saved work |
| `scripts/serve.mjs` | A small local server for development, on port 4329 by default |

Contributions are welcome. Please keep the logic in `src/notes.js` and add a test for each change.

## About the samples

The samples are made up. Their items only illustrate how the rules work.

## License

[MIT](LICENSE)
