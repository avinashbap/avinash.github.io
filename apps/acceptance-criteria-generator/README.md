# Acceptance Criteria Generator

Turn a user story and plain-language rules into Given/When/Then acceptance criteria.

Write a [user story](https://avinashba.com/glossary/user-story/) (As a, I want, So that) and its rules, one per line, in plain words. Acceptance Criteria Generator writes a first draft of the [acceptance criteria](https://avinashba.com/glossary/acceptance-criteria/):

- **Happy path**: one scenario where everything is right.
- **Limits**: a rule with a number, such as "orders over $500 need approval" or "at least 8 characters", gets three tests: just under, exactly at and just over the limit. Money uses a one-cent step.
- **Dates**: a rule about the past or the future gets yesterday, tomorrow, and a "check with the team" scenario for today.
- **Required details**: "the email address is required" gets an empty test and a spaces-only test.
- **If and when**: "if the customer is new, send a welcome email" gets a test for each side.
- **Edge cases**: missing or badly formatted details, and sending twice by mistake.
- **Vague words** such as fast, easy and user-friendly are flagged, with a suggestion for each.
- **Step checks**: each scenario is checked for a Given, a When and a Then, in that order.

You can edit, delete, move and add scenarios, then export Markdown, Gherkin (`.feature`), CSV, or a **backlog CSV for Jira or Azure DevOps**: one story, with the story sentence as its description and every scenario as an acceptance criterion on one line ("Refund at $500.01 (just over): Given … When … Then …"), in the columns their CSV import expects. It comes from the shared [`../shared/backlog.js`](../shared/backlog.js), and the For choice is saved with your work. Every CSV starts with a UTF-8 marker so Excel shows every character. **Copy formatted** puts headings, lists and bold Given/When/Then on the clipboard, for Word, Outlook, Confluence, Jira or Teams, with plain text alongside.

Paste a whole "As a …, I want … so that …" story into the As a field and it's split into the three fields; lines after it go into the rules. Each vague-word check has a "Go to" button that selects the word in the field to fix. Undo brings back anything that Start over, a sample, Generate, Delete or a paste replaced.

It's rule-based, not AI: it reads your rules with simple patterns, so it never makes up rules you didn't write. Always read the draft and fix the wording.

## Pass the story on

The hand-offs go through this browser's storage only, with the shared [`../shared/handoff.js`](../shared/handoff.js). Nothing is uploaded, and the other tool reads a hand-off once.

- **Check it in Story Checker**, under the export, sends the story to [Story Checker](https://avinashba.com/apps/story-checker/): the feature name as its title, the story sentence and every scenario as in the Markdown export. It's added after the stories there. The button is greyed out until I want is filled in.
- **From Story Checker or Story Splitter**: Write criteria, on a story card in [Story Checker](https://avinashba.com/apps/story-checker/) or a kept story in [Story Splitter](https://avinashba.com/apps/story-splitter/), opens that story here in place of yours. Plain criteria go into the rules; Given/When/Then scenarios come in as they are. When none came with it, the scenarios are generated from the story and rules. Your earlier work is copied to `avinashba.acceptance-criteria-generator.v1.backup` first, and Undo brings it back.

## Projects, sharing and comments

The project bar at the top of the page comes from [`../shared/workspace.js`](../shared/workspace.js).

- **Projects.** The story, rules and scenarios are saved in the project chosen in the bar. My work is where work saved before projects existed already is. My workspace lists the story's name and a count such as “15 scenarios, 5 rules”.
- **Story ID.** A story sent from Story Checker keeps its ID (such as `S-1` from Notes to Stories), shown in the optional Story ID field; a story pasted as “S-1: As a …” gets it too. The ID goes in front of the name in the Markdown and copied exports, as a tag (`@S-1`) on the Gherkin feature and as a label (a tag in Azure DevOps) in the backlog CSV, and back to Story Checker on the story's title line, where it's read as the key again.
- **Share** puts a copy of your saved work in a link. Opening the link shows a shared copy, the way a sample is shown: it isn't saved until you change it, and the bar offers to save it as a new project or in place of your work. A share link comes before a hand-off, a sample link, saved work and the example.
- **Comments** can be about any rule (Rule 1, Rule 2 …) or scenario (AC-1, AC-2 …). Go to selects the rule's line or puts the cursor in the scenario's title.
- **Project pack.** `AcGen.pack(saved)` gives the story, its rules and every scenario's Given/When/Then.
- **Damaged saved work** opens as an empty story with a message, rather than breaking the page or showing the example.

## Your data never leaves your computer

Acceptance Criteria Generator is one static web page with no server behind it.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`, so your browser blocks every network request it might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository and open `apps/acceptance-criteria-generator/index.html`.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. It never leaves your computer. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/acceptance-criteria-generator/
- Offline: download the repository (Code, then Download ZIP) and open `apps/acceptance-criteria-generator/index.html`.
- The first time you open it, it shows the `online-order` sample as a worked example. Press Start over to clear it.
- After that, it opens with your work, saved in this browser under the key `avinashba.acceptance-criteria-generator.v1`.
- Link straight to a sample with `#sample=<id>`. The ids are `online-order`, `password-reset`, `expense-claim` (internal: an expense claim with an approval limit) and `customer-returns`, defined in [`src/samples.js`](src/samples.js). A sample, from a link or the picker, is never saved by itself: while it's showing, "Back to my work" opens your saved work again. When you change the sample, it becomes your work, and the work saved before it is copied to `avinashba.acceptance-criteria-generator.v1.backup` first. Undo brings it back.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/criteria.js` | Reading rules, generating scenarios, vague words, step checks and the exports. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample stories |
| `src/storage.js` | Saving in this browser, and choosing what the page opens with |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only |
| `test/criteria.test.js` | Tests for `src/criteria.js`, the samples and the page |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked or full storage |
| `test/exchange.test.js` | Tests for the hand-offs both ways, the backlog CSV and the new samples |
| `scripts/serve.mjs` | A small local server for development, on port 4321 by default |

Contributions are welcome. Please keep the logic in `src/criteria.js` and add a test for each change.

## About the samples

The samples are made up. Their amounts and limits only illustrate how acceptance criteria work. The customer returns sample shares its story line (a 30-day window, a reason, a photo and no fee for damaged items, a $4.95 label fee, hygiene items, refunds over $500 approved by a returns desk agent, refunds within 5 working days) with the customer returns samples in Notes to Stories, Story Checker and Story Splitter.

## License

[MIT](LICENSE)
