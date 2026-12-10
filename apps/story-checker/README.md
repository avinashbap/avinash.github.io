# Story Checker

Check user stories and acceptance criteria before refinement, privately, in your browser.

Paste one or more user stories, each with its acceptance criteria, and Story Checker shows:

- **A verdict for each story**: Ready for refinement, Needs a little work, or Needs rework.
- **Findings**, sorted into problems, things worth a look, and what's already good. Each one has a plain-English reason and a concrete suggestion, such as "Give a number someone can measure, for example 'within 2 seconds'".
- **The story with its weak spots marked**, such as vague words, a goal that joins two stories, or a mention of other work it depends on. Each kind of mark has its own underline style, so the marks don't rely on color.
- **An INVEST summary**: whether the story looks Independent, Negotiable, Valuable, Estimable, Small and Testable, as far as the text can show.
- **A report** you can copy or download as Markdown, ready to paste into a wiki, a ticket or a chat. **Copy formatted** puts the same report on the clipboard with its headings, lists and tables, for Word, Outlook, Confluence, Jira or Teams.
- **A "Go to" button on each finding**, which selects the lines at fault in the text box.
- **A next step for each story**: **Split this story** opens it in [Story Splitter](https://avinashba.com/apps/story-splitter/), and **Write criteria** opens it in [Acceptance Criteria Generator](https://avinashba.com/apps/acceptance-criteria-generator/). The one that fits the findings comes first, in bold: splitting for a goal that joins two stories or a story that's too big, criteria for a story with none or with no result to check.

Refinement is the session where a team talks through upcoming stories before they start work. The checks are rules, not AI, and they're prompts for that conversation, not a grade.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js).

- **Projects.** The stories are saved in the project chosen in the bar. My work is where stories saved before projects existed already are. My workspace lists a count such as “4 stories: 1 ready, 2 need work, 1 needs rework”.
- **Share** puts a copy of your saved stories in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your stories. A share link comes before a hand-off, a sample link, saved work and the example.
- **Comments** can be about any story. A story with an issue key (such as `PROJ-12`, or `S-1` from Notes to Stories) is known by its key, so its comments stay with it when stories are added above it; others by their number. Go to takes you to the story's card.
- **Project pack.** `StoryChecker.pack(saved)` gives the summary, a table of every story's verdict, and the first 50 stories in full with their criteria and findings.
- **Damaged saved work** opens as an empty page with a message, rather than breaking the page or showing the example.

## Your data never leaves your computer

Story Checker is one static web page with no server behind it. Your stories are read by JavaScript in your own browser tab.

You don't have to take that on trust:

- The page sets a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your stories anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/story-checker/index.html` in a browser, and switch off your Wi-Fi.
- Your stories are saved only in this browser's own storage, so a refresh doesn't lose them. They never leave your computer. On a shared computer, press Start over when you're done.

## What it checks

| Area | What it looks for |
| --- | --- |
| Story shape | A role ("As a …"), a goal ("I want …") and a reason ("so that …"); a role too general to picture, such as "user", "customer" or "admin"; a "so that" that only repeats the goal |
| Vague words | Words nobody can test, such as fast, easy, user-friendly, intuitive, seamless, some, several, appropriate, as needed, and/or, TBD and "should be able to", in the story and the criteria |
| Size | A goal that joins two actions with "and" or "or", more than 8 criteria, or a story sentence over 50 words |
| Design in the goal | Screen and technology words such as button, dropdown, click, page, field, database or API, which settle the design before the team has talked about the need |
| Dependencies | "Depends on", "blocked by", "after the … story", "once the … is done", and anything under a "Dependencies:" heading |
| Acceptance criteria | None at all; a Given/When/Then scenario with no "Then"; a criterion with no result someone could see or check; no unhappy path, meaning nothing about what happens when something goes wrong |

It reads stories written as "As a …, I want …, so that …", in any case, with commas or line breaks, and with variations such as "I need", "I'd like to", "so I can" and "In order to …, as a …, I want …". A title line just above "As a" is picked up as the story's title.

Separate stories with a blank line before the next "As a …", or with a line of three dashes (`---`). Stories that aren't written as "As a …" stay apart too when, after a blank line, they start with a "Story:" or "Title:" label, or with an issue key (`PROJ-13 The system shall …`). Rule labels such as `BR-1:` inside a story don't split it, and neither does a key under a heading such as "Dependencies:". Headings with no story under them, such as a document's title, are left out. Criteria can be bullets (`-`, `*`, `•`), numbered lines, checkboxes, `AC1:` labels, plain lines under an "Acceptance criteria:" heading, or Given/When/Then scenarios. An `AC-2: …` label straight above a "Given" names that scenario. Lines under headings such as "Notes:", "Out of scope:" or "Dependencies:" are kept as notes, not criteria.

The verdict is simple on purpose: **Needs rework** if there's at least one problem, **Needs a little work** if there are only things worth a look, and **Ready for refinement** if nothing is flagged.

## Bring stories in

- **Paste or open rows**: under the text box, paste rows from a spreadsheet or open a CSV export from Jira or Azure DevOps. It looks for the columns Summary or Title, Issue key or ID, Description and Acceptance criteria (Jira's "Custom field (Acceptance Criteria)" too), and lets you change the match. Each row becomes a story: the key and summary as its title, the story sentence from the Description when it says "As a …" (otherwise the Summary), and a criterion for each line of Acceptance criteria. HTML from Azure DevOps and Jira's wiki markup become plain lines. **Add to my list** puts the stories after yours and never removes any; **Replace my list** puts them in place of yours. Undo takes either back. This uses the shared [`../shared/import.js`](../shared/import.js).
- **From another tool**: [Notes to Stories](https://avinashba.com/apps/notes-to-stories/), [Acceptance Criteria Generator](https://avinashba.com/apps/acceptance-criteria-generator/) and [Persona and Empathy Map](https://avinashba.com/apps/persona/) can send their stories here with a Next step button. They're added after your saved stories (or become your stories when you have none), and Undo takes them out again. The hand-off goes through this browser's storage only, with the shared [`../shared/handoff.js`](../shared/handoff.js), and is read once.

## Use it

- Online: https://avinashba.com/apps/story-checker/
- Offline: download the repository (Code, then Download ZIP) and open `apps/story-checker/index.html`.
- The first time you open it, it shows a worked example so you can see the results straight away. Press Start over to clear it and use your own stories. After that, it brings back your last stories when you return.
- Start over, a sample, Open a file and Replace my list replace the stories on screen. **Undo** brings them back while the page is open.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=online-shop`. The ids are in [`src/samples.js`](src/samples.js). A link to a sample shows that sample, even if you have saved stories. A sample is never saved by itself: while one shows, **Back to my work** brings back your saved stories. Once you change a sample it becomes your work, and the stories saved before are kept in a backup copy in this browser and on the Undo list.

To learn more about the ideas behind the checks, see [what a user story is](https://avinashba.com/glossary/user-story/), [what acceptance criteria are](https://avinashba.com/glossary/acceptance-criteria/) and the [Definition of Ready checklist](https://avinashba.com/templates/definition-of-ready/).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

The server listens on port 4301. Pass another port as the first argument if you need to.

| File | What it does |
| --- | --- |
| `src/rules.js` | Every word list and limit the checks use. Edit this file to teach the checker new words. |
| `src/parse.js` | Splits pasted text into stories and reads each one: title, role, goal, reason, criteria and notes |
| `src/check.js` | Runs the checks and builds the findings, the INVEST summary and the verdict for each story, and finds the lines each finding points at |
| `src/exchange.js` | Turns imported rows into stories, adds stories handed over by another tool, and writes one story out for Story Splitter or Acceptance Criteria Generator |
| `src/report.js` | Builds the report as Markdown, as formatted HTML and as plain text |
| `src/samples.js` | Made-up sample stories: an online shop, a library loan, a leave request, supplier invoices (internal finance work) and customer returns |
| `src/state.js` | Saves your stories in this browser's own storage and decides what the page shows when it opens: a linked sample, your saved stories, or the worked example |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted text is untrusted. |

### Adding words and checks

Most improvements are a one-line change to [`src/rules.js`](src/rules.js):

- **A new vague word**: add it to the `words` list of the right group in `VAGUE`, for example `"blazing fast"` under `speed`. Matching ignores case and works on whole words, and a space in a phrase matches any spacing. List each form you want ("quick", "quickly"), because other forms aren't guessed.
- **A false alarm**: add the longer, harmless phrase to the group's `except` list. That's how "customer support" and "how many" are left alone.
- **A new kind of vagueness**: add a group to `VAGUE` with an `id`, a `title`, the `words`, a `why` (the reason shown to the user) and a `suggest` (what to do instead). Set `severity: "problem"` if it should block a story from being ready.
- **Generic roles, design words, dependency patterns, unhappy-path words and result words** each have their own list with a comment explaining it.

Then run `node --test`. One test checks that every word in every vague list is matched, so a typo shows up straight away. Please add a test in `test/` for any new kind of check.

Contributions are welcome, especially more vague words, better suggestions and story formats the parser doesn't read yet, such as job stories ("When …, I want …, so I can …").

## Limitations

The checks match words, so they can't tell what you meant. A "table" in a restaurant booking story isn't a design choice, and some flags will be wrong for your context. Some INVEST qualities, Independent, Negotiable and Estimable especially, really need the team's conversation; the marks only reflect what the text shows. Story Checker reads English only.

The sample stories are made up. Any resemblance to real products, companies or people is a coincidence. The customer returns sample shares its story line (roles, the 30-day window, the $4.95 label fee, refunds over $500 needing approval) with the customer returns samples in Notes to Stories, Story Splitter and Acceptance Criteria Generator.

## License

[MIT](LICENSE)
