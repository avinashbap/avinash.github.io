# AI Accuracy Explainer

Turn an AI feature's test results into plain English, so the business can decide if it's good enough.

It's for business analysts, product owners and stakeholders who aren't data scientists. Describe the feature in a few words, enter how it did on a test set, and every number comes with a sentence:

- **The short answer.** For example: "When it flags an order, it's right 8 times in 10. It catches 6 of every 10 orders that were late; it misses 4."
- **Every number, explained.** Precision, recall, false alarm rate, accuracy and F1, each with a plain sentence, the exact counts behind it and how sure you can be given the size of the test.
- **A 100-dot picture and a 2×2 table** of what happens to 100 typical cases.
- **The accuracy trap.** When real cases are rare, it shows what an AI that never flags anything would score, and why accuracy alone misleads.
- **The cost of mistakes.** Put a cost on a false alarm and on a miss, in any unit, and compare the AI with "review everything" and "review nothing".
- **A trade-off explorer.** Move a threshold slider and watch precision and recall move in opposite directions. This part is an illustration built on made-up bell curves, not your data.
- **A draft acceptance criterion**, such as "Given the evaluation set of 500 past orders, when the model flags orders likely to ship late, then at least 80% of flags are correct and at least 70% of orders that were late are flagged", checked against today's results.

## Your data never leaves your computer

AI Accuracy Explainer is one static web page with no server behind it. Everything you type is worked out by JavaScript in your own browser tab.

You don't have to take that on trust:

- The page sets a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your data anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/ai-accuracy-explainer/index.html` in a browser, and switch off your Wi-Fi.
- Your work is saved only in this browser's own storage, so a refresh doesn't lose it. It never leaves your computer. On a shared computer, press Start over when you're done.
- Share links (Share, in the project bar) keep a copy of your work inside the link, after the `#`. Browsers never send that part to a server. Anyone with the link can see everything in it.

## What it understands

| Input | What it takes |
| --- | --- |
| The feature | What the AI flags, what a flag leads to, what one item is called (and more than one), and what a real case was. These words are reused in every sentence. |
| Test results | The four counts: flagged and really was a case, flagged but wasn't (a false alarm), not flagged but was (a miss), and not flagged and wasn't. |
| Pasted answers | Two columns, the real answer then the AI's answer, as yes/no, y/n, true/false or 1/0, separated by tabs, commas, semicolons or spaces. A header row is skipped and unreadable rows are listed. |
| Costs | What a false alarm and a miss cost, in one unit of your choice: dollars, minutes, points. |
| Targets | The precision and recall the business wants, in percent. |

Rates that can't be worked out, because the test had nothing to count, are shown as "n/a" with a sentence saying why, never as 0%. Rates near the ends are given per 100 rather than per 10, so 5% reads "5 in 100", not "1 in 10".

## Use it

- Online: https://avinashba.com/apps/ai-accuracy-explainer/
- Offline: download the repository (Code, then Download ZIP) and open `apps/ai-accuracy-explainer/index.html`.
- The first visit shows a worked example. Press Start over to clear it and use your own numbers. Start over clears the words too, so nothing from an example carries over into your own model.
- Try a sample has five made-up tests: late orders, invoices flagged for review, help desk tickets routed to billing, duplicate supplier invoices caught before payment (rare cases, so the accuracy trap shows), and a 40-ticket pilot of IT tickets routed to the network team, where both targets are met on the test but not for certain, because 40 tickets is too few to be sure.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=late-orders`. The ids are in [`src/samples.js`](src/samples.js). A sample, or a `#data=` link from the Copy link button this page used to have, wins over saved work when the page opens, and nothing is saved until you change something. While it shows, Back to my work brings your own numbers back. Your first change makes it your work; what was saved before is copied to `avinashba.ai-accuracy-explainer.v1.backup`, and Undo brings it back.
- Undo takes back Start over, loading a sample, Count them and Back to my work. Inside a box, Ctrl+Z is the browser's own undo, as usual.
- Copy formatted puts the explanation on the clipboard with headings and tables, for Word, Outlook, Confluence, Jira or Teams. Printing the page gives a clean handout of the results, without the boxes and sliders.

Read more about the ideas in the glossary on avinashba.com: [precision and recall](https://avinashba.com/glossary/precision-and-recall/) and [human in the loop](https://avinashba.com/glossary/human-in-the-loop/).

## Projects, sharing and comments

The bar at the top of the page (from [`../shared/workspace.js`](../shared/README.md)) groups your work into projects and adds sharing and comments. The page only tells it a few things:

- **Projects.** Your work is saved under the key for the project chosen in the bar: `avinashba.ai-accuracy-explainer.v1` for "My work", the key every earlier version used, so nothing moves, and `avinashba.ai-accuracy-explainer.v1.<project id>` for the others. A new project starts with the worked example. After each save the bar notes what the AI flags and a line such as "500 tested: precision 80%, recall 60%" for My workspace.
- **Share** puts a copy of your saved work in a link (`#share=…`): the words, counts, costs, targets, pasted rows and sliders. Opening it shows the results like a sample, with "This is a shared copy. It isn't saved until you change it."; the bar offers Save as a new project or Replace. A share link wins over an older `#data=` link, which wins over a sample link, then saved work, then the worked example. Sharing is off while a sample or a shared copy is on screen. The Copy link button is gone, so there's one Share; `#data=` links made with it still open.
- **Comments** can be about the whole explanation or one figure: each of the four counts, precision, recall, and each target. Go to puts the cursor in the box, or moves to the card that explains the number.
- **The project pack** on My workspace calls `AccuracyExplainer.pack(saved)` (in [`src/state.js`](src/state.js)): the feature, the test results table, every number with its sentence, the accuracy trap, the cost of mistakes and the draft criterion.
- Saved data that can't be read (not JSON, another version, or the wrong shape) is removed, and the tool starts empty with a note saying so instead of showing the example.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

The server listens on port 4306. Pass another port as an argument if you need one.

| File | What it does |
| --- | --- |
| `src/metrics.js` | All the maths and wording: counts to rates with safe handling of zero denominators, the "N in 10" sentences, the likely range, the 100-dot shares, the accuracy trap, the cost comparison, the acceptance criterion, the threshold simulation, and the text and HTML that the copy buttons copy |
| `src/samples.js` | Made-up sample test results |
| `src/share.js` | Turning a small object into base64url text for an older `#data=` link and back, so those links keep opening |
| `src/state.js` | Saving your work in this browser's storage, checking saved data and links, and choosing what the page shows when it opens. Also what the project bar and the project pack need: the summary, the figures to comment on, and `pack()` |
| `src/app.js` | The page. It builds everything with DOM methods and `textContent`, never HTML strings, because whatever you type is untrusted text. |
| `styles.css` | The look, shared with the other free tools on avinashba.com |
| `test/metrics.test.js` | Tests for the maths, the sentences and every sample, run with `node --test` |
| `test/state.test.js` | Tests for saving and restoring your work, including broken data and blocked storage |
| `test/workspace.test.js` | Tests for the project bar's side: the storage key, the note after a save, the figures to comment on, share links and the project pack |
| `scripts/serve.mjs` | A tiny local server for development. Opening `index.html` directly works too. |

Contributions are welcome, especially clearer wording for the sentences and more edge cases in the tests.

## Good to know

- The trade-off explorer assumes the AI gives every case a score and that the scores form two bell curves. It starts matched to your recall and false alarm rate, but real models rarely produce perfect bell curves, so treat it as a picture of the idea, not a forecast.
- The likely range is a 95% Wilson interval. It shows how far the true figure could be from the test result just because the test was a sample.
- The cost comparison counts only mistakes. Reviewing a real case is work you'd want done anyway, so correct calls count as zero.

The sample data is made up. Any resemblance to real companies, people or numbers is a coincidence.

## License

[MIT](LICENSE)
