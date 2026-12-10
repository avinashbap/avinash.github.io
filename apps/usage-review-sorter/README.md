# Usage Review Sorter

Sort every screen, report and job of an old system into migrate, redesign, automate or retire, before you rebuild it.

Paste the inventory from a usage review and Usage Review Sorter shows:

- **A suggested group for each item**, with the reasons in plain words. For example: "Suggested Retire: used Never; nobody is named as a user; if it disappeared: “Nothing. We stopped taking fax orders”."
- **Not decided, with what's missing**, when the answers are too thin to judge, instead of a guess.
- **A confidence level and weak-evidence flags**, such as an Unknown frequency, documentation as the only source, or a single source for an item you might retire.
- **Your own choices, untouched.** A group you already filled in stays as it is, and the sorter notes when its rules disagree, so you can discuss it.
- **A board, a list and a summary**: the four groups plus Not decided, a filterable list, and counts and shares by group and by type, like the template's Summary sheet.

The suggestions are a starting point for the conversation with the business owner, who confirms each decision. The rules match words; they don't understand them.

## Your data never leaves your computer

Usage Review Sorter is one static web page with no server behind it. Your rows are read by JavaScript in your own browser tab.

You don't have to take that on trust:

- The page sets a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your data anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/usage-review-sorter/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it: your rows, the groups you picked and any changes to the rules. It never leaves your computer. On a shared computer, press **Start over** when you're done.

## What it works with

It's made for the free [usage review template](https://avinashba.com/templates/usage-review/). Its Inventory sheet has these columns, in this order:

Item · Type · Who uses it · How often · Decision or task it supports · What happens if it disappears · Evidence · Group · Confirmed by · Notes

- **Paste** rows copied from Excel (tab-separated), with or without the header row. Without a header, the columns are read in the template's order.
- **Open a CSV** in the same layout, with commas or semicolons.
- **Add and edit rows** in a table on the page.
- Columns can be missing or in another order when there's a header row. Extra columns are kept. Two optional number columns are used when a header names them: **Uses in last 90 days** and **Users**.
- An inventory kept as Jira or Azure DevOps items reads too: **Summary** or **Title** is the Item, **Issue Type** or **Work Item Type** the Type, **Description** the decision or task it supports, and **Comment** the Notes. Columns the sorter has no use for, such as Issue key, ID or State, are kept as extra columns.
- Opening the sorter's own CSV download brings back the same rows. Its Suggested group, Confidence, Why and Checks columns are worked out again, so they aren't kept as columns.
- List answers are read loosely: "every day" is Daily, "batch job" is Scheduled job, "logs and interviews" is Several sources.
- The template's example row is left out of the sorting and the summary, as the Summary sheet does, but stays in the export so the rows line up.

## How the suggestions work

Each answer adds points to one side: **Retire** (used Never or Rarely, no uses in the logs, nobody named, "nothing would happen"), **Need** (regular use, a named role, a described task, a serious effect if it disappeared), **Automate** (manual work that repeats: "re-keys", "by hand", "copies the list into a spreadsheet") or **Redesign** (complaints and workarounds: "slow", "confusing", "rebuilds it in Excel"). Then:

1. Fewer than 2 of the 4 questions answered: **Not decided**, with the missing answers.
2. **Retire** when its points reach 3 and beat the Need points by 2.
3. Both sides strong: **Not decided**, because the answers point both ways.
4. **Automate** or **Redesign** when either reaches 2 points and the need is real.
5. **Migrate** when the need is clear, the task is described and the frequency is known.
6. Otherwise **Not decided**.

Every point and phrase is in [`src/rules.js`](src/rules.js), and the page's Rules view lets you change them to fit the words your team uses. Those changes are saved in your browser with your rows.

## Export

- **Copy rows for the Inventory sheet**: tab-separated rows in the template's column order, with Group filled in. Click the cell you copied from in Excel and paste. Type, How often and Evidence are written with the template's exact list values when the sorter recognizes them, so the Summary sheet can count them. Optionally, the reasons are added to Notes after "Sorter:", and replaced rather than repeated on the next export.
- **Download CSV**: every column exactly as you have it, plus Suggested group, Confidence, Why and Checks. Group holds only the groups you chose; the rules' suggestion is in Suggested group, so opening the file here again brings back the same rows and nothing turns into your choice on the way.
- **Copy meeting summary**: a short Markdown summary for a steering meeting, with counts, the items in each group and what's left to discuss.
- **Copy formatted**: the same summary with headings and real tables, for pasting into Word, Outlook, Confluence, Jira or Teams. Plain-text boxes get the tables as tab-separated rows.
- **Print the board**: the headline and the board on paper, landscape, without the input or the buttons. Printing from the browser does the same.
- **Next step: Rank what you're keeping in Prioritization Calculator**: sends every item in Migrate, Redesign or Automate to [Prioritization Calculator](../prioritization/), in the sheet's order, with the group and a short reason in its Notes, for example "Redesign (suggested): complaints or workarounds (“slow”, “times out”)" or "Migrate (your choice, confirmed by Finance controller)". Retire, Not decided and groups the template doesn't list stay here. The items travel through this browser's own storage, for the moment it takes to open the other tool, and never leave your computer. The button is off while nothing is in those three groups.

Cells that start with `=`, `+`, `-` or `@` get a leading apostrophe in exports, so a spreadsheet can't run them as formulas.

## Use it

- Online: https://avinashba.com/apps/usage-review-sorter/
- Offline: download the repository (Code, then Download ZIP) and open `apps/usage-review-sorter/index.html`.
- The first visit shows the made-up order system as a worked example. Try a sample also has a reporting portal with 50 finance and operations reports to clean up before a new BI tool, and a thin HR inventory. **Start over** clears it so you can use your own. Start over keeps your rules; **Reset the rules** in the Rules view puts them back to the defaults.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=order-system`. The ids are in [`src/samples.js`](src/samples.js). A sample, from the link or from Try a sample, isn't saved until you change it. While it shows, **Back to my work** brings your rows back. Your first change makes it your work; what was saved before is copied to `avinashba.usage-review-sorter.v1.backup`, and Undo brings it back.
- **Undo** takes back Start over, loading a sample, opening a file, Remove, Reset the rules, a group change and each field edited in Edit rows or Rules. In the box at the top, Ctrl+Z is the browser's own undo, as usual.
- In the List, sort by any column heading, and tick **Only items not confirmed yet** to see what still needs the business owner. Each check on a card or in the List has a **Go to** button that opens Edit rows at the field to fix.

Learn more about the method in [Before AI rewrites your legacy app, find out how people actually use it](https://avinashba.com/legacy-modernization-usage-review/) and the glossary entry for [usage review](https://avinashba.com/glossary/usage-review/).

## Projects, sharing and comments

The bar at the top of the page (from [`../shared/workspace.js`](../shared/README.md)) groups your work into projects and adds sharing and comments. The page only tells it a few things:

- **Projects.** Your work is saved under the key for the project chosen in the bar: `avinashba.usage-review-sorter.v1` for "My work", the key every earlier version used, so nothing moves, and `avinashba.usage-review-sorter.v1.<project id>` for the others. A new project starts with the worked example. After each save the bar notes a line such as "15 items: 4 migrate, 3 redesign, 3 automate, 3 retire" for My workspace.
- **Share** puts a copy of your saved rows, groups and rule changes in a link (`#share=…`). Opening it shows them like a sample, with "This is a shared copy. It isn't saved until you change it."; the bar offers Save as a new project or Replace. A share link wins over a sample link, which wins over saved work, then the worked example. Sharing is off while a sample or a shared copy is on screen.
- **Comments** can be about the whole review, one group, or one item. Go to opens the Board at the group's column or the item's card.
- **The project pack** on My workspace calls `UsageReviewSorter.pack(saved)` (in [`src/store.js`](src/store.js)): the meeting summary, as Copy meeting summary gives it, with its headings one level down.
- Saved data that can't be read (not JSON, another version, or the wrong shape) is removed, and the tool starts empty with a note saying so instead of showing the example.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/rules.js` | The editable part: template columns and lists, points for each signal, phrase lists and thresholds |
| `src/sorter.js` | Reads rows, normalizes list answers, applies the rules with reasons, and builds the summary and exports |
| `src/samples.js` | Made-up sample inventories |
| `src/store.js` | Saves your work in this browser's own storage, checks it on the way back, and decides what the page shows when it opens. Also what the project bar and the project pack need: the summary, the items to comment on, and `pack()` |
| `../shared/workspace.js` | Shared with the other tools: projects, the project bar, share links and comments |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `../shared/handoff.js` | Shared with the other tools: hands the items being kept to Prioritization Calculator |
| `test/` | Tests for the rules, the sorter, every sample, the saved work, reading Jira and Azure DevOps columns, the CSV download reading back as the same rows (`roundtrip.test.js`), the Next step payload (`handoff.test.js`) and the project bar's side (`workspace.test.js`) |
| `scripts/serve.mjs` | A small local server on port 4305 |

Contributions are welcome, especially phrases that teams really use for manual work, workarounds and "nobody needs this", in any field.

The sample inventories are made up. Any resemblance to real systems, companies or people is a coincidence.

## License

[MIT](LICENSE)
