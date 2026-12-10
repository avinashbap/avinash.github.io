# Prioritization Calculator

Rank backlog items with RICE, WSJF, MoSCoW, Value vs Effort or weighted scoring with your own criteria, with each score explained, ties and missing values flagged, and the methods compared side by side.

List your items, pick a method and fill in the values. The ranking updates as you type:

- **RICE**: Reach × Impact × Confidence ÷ Effort. Impact uses 3, 2, 1, 0.5 or 0.25; other values are flagged. Confidence can be typed as 80, 80% or 0.8. A 1 is 100% when every confidence is a share like 0.8, and 1% (flagged) when the others are percentages.
- **WSJF**: (business value + time criticality + risk reduction or opportunity) ÷ job size. Values off the 1, 2, 3, 5, 8, 13, 20 scale are flagged.
- **MoSCoW**: Must, Should, Could and Won't, with a check that Musts stay under 60% of the planned effort (Must + Should + Could).
- **Value vs Effort**: value ÷ effort, and a 2×2 chart of quick wins, big bets, fill-ins and money pits. Value is high above 5; effort is split at the median of your items. The chart has a table of the same items beside it.
- **Weighted scoring**: your own criteria, each with a name, a weight and whether higher or lower is better. Each item is scored 1 to 5 on every criterion; the total is the sum of weight × score, with lower-is-better scores (such as cost) turned round, so 1 counts as 5. It starts with Value 40, Urgency 25, Effort 20 (lower is better) and Risk 15 (lower is better); weights show as a share of the total. Adding, removing, renaming, reweighing and turning a criterion round can all be undone. Up to 8 criteria.
- **Choose from the scale.** RICE impact (3, 2, 1, 0.5, 0.25) and confidence (100%, 80%, 50%), WSJF's 1, 2, 3, 5, 8, 13, 20, Value vs Effort's value (1 to 10) and weighted scores (1 to 5) are lists. A value saved before, or pasted, that isn't on the scale is kept as it is and shows as its own choice ("1.5 (not on the scale)"); a value that means the same as a choice (80 or 0.8 for 80%) selects it.
- **Compare methods** ranks the same items under every method that can rank at least two of them, side by side, with the current method first. It says whether the methods agree on what comes first, and highlights the items that move most between methods.
- **Ties and gaps.** Equal scores (to 2 decimal places) share a rank and are flagged. Items missing a value go to the bottom, unranked, with the missing field outlined.
- **Flags take you to the fix.** Each flag in the ranking is a button that focuses the value at fault.
- **Exports** you can copy or download: a Markdown table and CSV for Excel (with a UTF-8 marker, so Excel shows accents correctly). Item notes are in a Notes column; what the checks found is in Checks. Copy formatted puts an HTML table and tab-separated text on the clipboard, for Word, Outlook, Confluence, Jira, Teams or a spreadsheet. Print gives a clean page with the ranking under the backlog's name.
- **Next step**: send the ranked items on, in this browser, to the [Now, Next, Later Roadmap](../roadmap/) or the [Sprint Capacity Planner](../sprint-capacity/). The roadmap gets Must as Now, Should as Next and Could as Later with MoSCoW, or the top, middle and bottom thirds of the ranking with the other methods (items that share a rank stay together; items not ranked yet go to Later). The sprint planner gets the items in rank order as planned stories, with the job size (WSJF) or effort (the other methods) as their points. Won't have items stay here.
- **Undo** brings back what Start over, Remove, an import, a hand-off or a sample replaced.

Your values for every method are kept, so you can switch methods and compare. Weighted scoring criteria travel in the CSV as columns named with their weight, such as `Cost (weight 20, lower is better)`, so a CSV from here reads back with the same criteria and scores (criteria with the same name as yours keep matching; rows with criteria switch the method to weighted scoring). The Markdown, Copy formatted and the project pack list the criteria and their shares. You can paste items from a spreadsheet: with column names in the first row they're matched by name; without, the columns are read as the item, then the current method's values. Jira and Azure DevOps exports work: Summary or Title is the item, the Issue key, ID or # is kept as its Ref, Story Points (Jira's "Custom field (Story Points)" or "Story point estimate" too) are the job size, a Notes or Comment column is kept as each item's notes, and a Priority column counts as MoSCoW only when it holds Must, Should, Could or Won't. A CSV downloaded from here reads back in with the same items: Rank, Score, Group, Quadrant and Checks are worked out again, and the apostrophe the CSV puts before a value starting with =, +, - or @ is taken off. Replace the list or Add to the list; while an example is showing, the rows start a list of your own rather than joining the example.

Other tools can send items here: [Notes to Stories](../notes-to-stories/) and [Usage Review Sorter](../usage-review-sorter/) send an "Item,Notes" list (Notes to Stories adds an ID column, such as S-1, which is kept as each item's Ref). The items are added to your saved backlog (or become the backlog when nothing is saved), their notes show in a Notes column, and Undo takes them out again.

## Projects, sharing and comments

- **Projects.** The bar at the top shows which project this backlog belongs to. Each project has its own backlog; "My work" is the one you had before projects, under the same key. Switching project saves first, and nothing is lost. [My workspace](../workspace/) lists every project and what's in it, using the backlog's name and a count such as "8 items, 7 ranked with RICE".
- **Share** puts a copy of the backlog in a link (after the `#`, so it never reaches a server). The link opens as a shared copy, like an example: it isn't saved until you change it, and the bar offers Save as a new project or Replace. Sharing is off while an example or shared copy is on screen.
- **Comments** can be about the whole backlog or one item (by its Ref, or its name, so a comment stays with its item when the list is reordered), and with weighted scoring about a criterion. Go to puts the cursor in that item's name.
- **Project pack**: My workspace can put this backlog in one document with the rest of the project: the ranking as a table, with the method and the checks (`Prio.pack` in `src/prioritize.js`).
- A page opened with a share link shows the shared copy first, then items sent from another tool, then a sample link, then your saved backlog, then the example. Saved work that can't be read opens an empty backlog with a note, not the example.

## Your data never leaves your computer

Prioritization Calculator is one static web page with no server behind it. Your backlog stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/prioritization/index.html` in a browser, and switch off your Wi-Fi.
- Your backlog is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/prioritization/
- Offline: download the repository (Code, then Download ZIP) and open `apps/prioritization/index.html`.
- The first time you open it, it shows the `website-features` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the backlog you were working on, saved in this browser under the key `avinashba.prioritization.v1` (in another project, `avinashba.prioritization.v1.<project id>`).
- Link straight to a method with `#method=<id>`: `rice`, `wsjf`, `moscow`, `value-effort` or `weighted`, for example `https://avinashba.com/apps/prioritization/#method=wsjf`. On a first visit it opens that method's example (the first sample ranked with it; `value-effort` uses `website-features`). With saved work it switches your backlog to that method and keeps everything else. Pages about a method can link here.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=internal-tool-requests`. A sample link wins over saved work and leaves it alone: the note offers Back to my work. If you change a sample, your earlier backlog is copied to `avinashba.prioritization.v1.backup` and Undo brings it back. The ids are `website-features`, `internal-tool-requests`, `service-desk-requests` (IT service desk requests sorted with MoSCoW) and `customer-portal-ideas` (weighted scoring with its own criteria), defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/prioritize.js` | The methods, scoring, ranking, ties, weighted scoring criteria, the scales, Compare methods, the MoSCoW check, the chart layout, the exports, the paste import, the hand-offs to and from other tools (`handoffTo`, `mergeHandoff`) and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample backlogs |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`, because pasted rows are untrusted text. |
| `../shared/workspace.js` | Projects, share links and comments (shared by the tools; loads first) |
| `../shared/handoff.js` | Sends the ranked items to another tool and receives items sent here (shared by the tools) |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/prioritize.test.js` | Tests for the model, every method, ranking and ties, the chart layout, exports, import and every sample |
| `test/import-handoff.test.js` | Tests for Jira and Azure DevOps headers, notes, reading every sample's CSV back under every method, what's sent to the roadmap and the sprint planner (end to end with their receivers), and items sent here |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `test/weighted-compare.test.js` | Tests for weighted scoring and its criteria, a backlog saved before it, the scales and off-scale values, the criteria in the CSV, Markdown and pack and back, Compare methods and `#method=` links |
| `test/workspace.test.js` | Tests for the project's storage key, the summary, the items for comments, the project pack for every sample and for bad data, damaged saved work, and story IDs from Notes to Stories on to the roadmap and the sprint planner |
| `scripts/serve.mjs` | A small local server for development, on port 4322 by default |

Contributions are welcome. Please keep the logic in `src/prioritize.js` and add a test for each change.

## About the samples

The samples are made up. Their items and values only illustrate how the methods work.

## License

[MIT](LICENSE)
