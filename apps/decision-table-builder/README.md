# Decision Table Builder

Write business rules as a decision table, find the gaps and overlaps, and turn every row into a test.

A [decision table](https://avinashba.com/glossary/decision-table/) lists business rules as rows: the conditions on the left, what happens on the right. Decision Table Builder lets you build one and shows:

- **Gaps**: combinations of condition values that no rule covers, listed case by case. For example, an order 2 or more days late, worth $500 or more, from a new customer.
- **Overlaps**: cases that two or more rules match. If the rules agree, the overlap is redundant. If they disagree, it's a conflict.
- **Hit policy**: whether only one rule may match each case, or the first matching rule wins. Under "first match wins" it points out rules that are partly hidden by an earlier rule, or never apply at all.
- **Rules with no outcome**, and values a rule uses that the condition doesn't list.
- **Simplify**: merges rows into one that says Any, but only when the decision stays exactly the same for every case. You see a preview first.
- **Who handles what**: counts of rules handled by a plain Rule, by AI recommends, person decides, or by Person decides. See [human in the loop](https://avinashba.com/glossary/human-in-the-loop/).
- **Exports** you can copy or download: CSV in the template's layout, a Markdown table, and acceptance criteria with one Given/When/Then scenario per rule. Under "first match wins", a scenario adds the conditions that earlier rules take away, so it's true as written.
- **Copy formatted** puts the rules on the clipboard as a table (or the acceptance criteria with Given, When and Then in bold) for Word, Outlook, Confluence, Jira and Teams, with tab-separated text for Excel. Copy with the CSV format also copies tab-separated rows, so they paste into separate Excel columns.
- **Undo** for every change made with a button: Start over, removing a condition or rule, importing, generating, simplifying and loading a sample.

## Your data never leaves your computer

Decision Table Builder is one static web page with no server behind it. Your table stays in your own browser.

You don't have to take that on trust:

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your rules anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/decision-table-builder/index.html` in a browser, and switch off your Wi-Fi.
- Your table is saved only in this browser's own storage, so a refresh doesn't lose it. It never leaves your computer. On a shared computer, press Start over when you're done.

## What it works with

It fits the free [decision table template for Excel](https://avinashba.com/templates/decision-table/):

- The CSV export uses the template's columns: Rule, your conditions, the outcome, Handled by and Notes, followed by the hit policy.
- You can paste rows copied from the template's Example or Template sheet, or open a CSV. Commas, semicolons and tabs all work, with or without a header row. The table's own CSV opens again with the same rules, even on a blank page. An Excel workbook gets a note asking for a CSV instead.
- A rule column can also be called ID, Ref, Issue key or Work Item ID, and a notes column Comments or Remarks, as in a Jira or Azure DevOps export. Owner, Assignee and Assigned To aren't part of a decision table, so they're left out with a note.
- Any means the condition doesn't matter. Handled by is one of Rule, AI recommends, person decides, or Person decides.

"Generate all combinations" starts a blank table with one row per combination, up to 256 rows. The checks test up to 50,000 combinations.

## Use it

- Online: https://avinashba.com/apps/decision-table-builder/
- Offline: download the repository (Code, then Download ZIP) and open `apps/decision-table-builder/index.html`.
- The first time you open it, it shows the `late-orders` sample as a worked example. Press Start over to clear it and build your own table.
- After that, it opens with the table you were working on, saved in this browser. In the project "My work" the key is `avinashba.decision-table-builder.v1`, the key used before projects, so a table saved then is still there; other projects add their id, such as `avinashba.decision-table-builder.v1.p-k3j9x2ab`. Start over saves an empty table in its place. If the saved table can't be read, the page opens an empty table and says so.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=late-orders`. A sample, from a link or the sample list, is never saved by itself: your saved table stays as it was, and "Back to my work" in the note brings it back. Your first change to a sample makes it your work. The table saved before is then copied to the backup key (the same key with `.backup` on the end), and Undo brings it back. The ids are `late-orders`, `free-shipping`, `leave-requests` and `invoice-approval`, defined in [`src/samples.js`](src/samples.js).

## Projects, sharing and comments

The bar at the top of the page (from [`../shared/workspace.js`](../shared/README.md)) says which project the table belongs to. Each project keeps its own table, so switching projects never mixes them up, and My workspace lists every project with what's in it.

- **Share** puts a copy of your table in a link. The table travels in the part after `#`, which browsers never send to a server, but anyone you give the link to can see everything in it. Opening the link shows the table as a shared copy, like a sample: it isn't saved until you change it, or until you save it as a new project or in place of your own table from the note in the bar.
- **Comments** can be about the whole table, each condition, the outcome column or each rule, and Go to takes you to it. A rule is known by the values it covers, so its comments follow it when rules move; changing those values makes it a different rule.
- **The project pack** on My workspace includes this table: its counts, the conditions and their values, the rules as a table with the hit policy, and the result of the checks.
- Each save tells the project how many rules, conditions and outcomes the table has, such as "5 rules, 3 conditions, 4 outcomes".

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/table.js` | The table model, the checks (gaps, overlaps, hit policy), Simplify, the summary, the exports and the CSV import. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample tables |
| `../shared/workspace.js`, `../shared/import.js` | Shared with the other tools: projects, share links and comments, and the Excel check. See [`../shared/README.md`](../shared/README.md). |
| `src/storage.js` | Saving the table in this browser, choosing what the page opens with (a sample link, the saved table or the example), reading a shared table and the project pack |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because imported rows are untrusted text. |
| `styles.css` | The page's styles, light theme only |
| `test/table.test.js` | Tests for `src/table.js`, every sample and the page's links |
| `test/import.test.js` | Tests for the Jira and Azure DevOps column names, the own-CSV round trip of every sample and the supplier invoice sample |
| `test/storage.test.js` | Tests for `src/storage.js`, including storage that is blocked or full |
| `test/workspace.test.js` | Tests for the project's storage key, the counts saved with each table, what a comment can be about, the project pack, shared tables and saved work that can't be read |
| `scripts/serve.mjs` | A small local server for development, on port 4303 by default. It serves this folder only, so the shared script needs a server started in `apps/` instead. |

Contributions are welcome. Please keep the logic in `src/table.js` and add a test for each change.

## About the samples

The samples are made up. Their amounts, rules and policies only illustrate how decision tables work, and any resemblance to a real company's rules is a coincidence.

## License

[MIT](LICENSE)
