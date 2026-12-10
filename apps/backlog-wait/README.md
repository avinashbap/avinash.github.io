# Backlog Wait Calculator

See how long a new item will wait in your backlog, and what would actually shorten it.

Enter how many items are waiting, how many you finish in a week, sprint or month, and (if you know it) how many new ones arrive. Backlog Wait Calculator shows:

- **The wait, in a sentence.** For example: "A new item joining now will wait about 3 weeks (1.5 sprints) before it's picked up." It shows the sum behind it, and reminds you it's an average.
- **Where the queue is heading.** Whether it's growing, shrinking or steady, by how much each period, when it would clear, and a chart of the queue and the wait over the next 12 periods, with a data table.
- **What would shorten the wait.** Three levers: finish more each period, let fewer items in, and remove stale items now. It compares each one on its own and all together, and says which helps most. It also shows why adding people who *prepare* work (such as more analysts) usually makes a decision queue longer, not shorter.

## Your data never leaves your computer

Backlog Wait Calculator is one static web page with no server behind it. The sums run in JavaScript in your own browser tab.

You don't have to take that on trust:

- The page sets a [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make, so even a bug couldn't send your numbers anywhere. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/backlog-wait/index.html` in a browser, and switch off your Wi-Fi.
- Your numbers are saved only in this browser's own storage, so a refresh doesn't lose them. They never leave your computer. On a shared computer, press Start over when you're done.

To make links shareable, the numbers are kept in the address after the `#` sign, for example `index.html#q=30&done=10&per=week&in=12`. Browsers never send that part of an address to a server. Anyone you share a link with can see the numbers in it.

## How it works

It uses [Little's Law](https://avinashba.com/glossary/littles-law/), proved by John Little in 1961. In a stable queue, over the long run:

> **Average wait ≈ items waiting ÷ items finished per period**

If 30 stories are waiting for sign-off and about 10 are signed off a week, a new story waits about 3 weeks. If 12 arrive each week, the queue grows by 2 a week, and after 12 weeks the wait is about 5.5 weeks.

The calculator also:

- Rounds sensibly: days under 10 days, then weeks, months and years, to the nearest half below 10 and whole numbers above. It shows the exact sum next to the rounded answer.
- Accepts a week, a two-week sprint, a month, or any number of days from 1 to 366.
- Projects the next 12 periods as a smooth flow, so a shrinking queue stops at empty.
- Compares the levers by the wait at the end of those 12 periods, because a lever that only helps today (removing stale items) can be overtaken by a growing queue.

Its limits, also explained on the page: it works with long-run averages, assumes a roughly stable system and first in, first out, and is not a promise for any single item. The article [Why BA backlogs keep growing](https://avinashba.com/why-our-ba-backlog-kept-growing/) explains the thinking behind it.

## Use it

- Online: https://avinashba.com/apps/backlog-wait/
- Offline: download the repository (Code, then Download ZIP) and open `apps/backlog-wait/index.html`.
- The first time you open it, it shows the `sign-off` sample as an example. After that it opens with your own numbers from last time. Start over clears the form.
- A link that carries numbers or names a sample always wins over your saved numbers, and opening one doesn't change what's saved until you edit it.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=sign-off`. The ids are `sign-off`, `triage`, `access` and `invoices` (supplier invoices waiting for approval, a finance queue counted by the month), defined in [`src/samples.js`](src/samples.js).
- Link to your own numbers with the keys `q` (waiting), `done` (finished per period), `per` (`week`, `sprint`, `month` or `custom` with `days`), `in` (arriving per period), `more`, `fewer`, `stale` (the what-if levers) and `name`.

## Projects, sharing and comments

- **Projects.** The bar at the top shows which project these numbers belong to. Each project has its own numbers; "My work" is the one you had before projects, saved under the same key, `avinashba.backlog-wait.v1` (another project adds its id: `avinashba.backlog-wait.v1.<project id>`). Switching project saves first, and nothing is lost. [My workspace](../workspace/) lists every project and what's in it, using the queue's name and a summary such as "30 waiting, wait about 3 weeks, growing".
- **Share** puts a copy of your numbers in a link, the same way Copy link does, plus the queue's name and project. It opens as a shared copy, like an example: it isn't saved until you change it, and the bar offers Save as a new project or Replace. Sharing is off while an example or shared copy is on screen.
- **Comments** can be about the whole calculation or one of the queue figures: the backlog (items waiting now), the finishes, the arrivals or the forecast. Go to puts the cursor in that field, or moves to the answer for the forecast.
- **Project pack**: My workspace can put these numbers in one document with the rest of the project: the wait, the sum behind it, the numbers, the trend, the what-if changes and the 12-period table (`BacklogWait.pack` in `src/state.js`, worded with `src/explain.js`).
- A page opened with a share link shows the shared copy first, then a link with numbers or a sample, then your saved numbers, then the example. Saved numbers that can't be read open a blank form with a note, not the example.

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

The server listens on port 4302 by default; pass another port as an argument.

| File | What it does |
| --- | --- |
| `src/queue.js` | The maths: wait, trend, clearing time, the 12-period projection, what-if levers, and turning days into words |
| `src/explain.js` | The sentences the page shows, built from the maths, so the wording is tested too |
| `src/state.js` | Reads and checks what you type, with friendly messages, keeps it in the address and in this browser's storage, decides what the page opens with, and gives My workspace its summary, the figures to comment on and the project pack |
| `src/samples.js` | Made-up samples |
| `src/app.js` | The page, including the SVG charts. It builds everything with DOM methods, never `innerHTML`, because the queue name and the address can contain anything. |
| `../shared/workspace.js` | Projects, share links and comments (shared by the tools; loads first) |
| `test/` | Tests for the maths, the sentences, the form checks and every sample; `test/workspace.test.js` covers the project's storage key, the summary, the figures for comments, the project pack and damaged saved work |

Contributions are welcome, especially clearer wording, more ways to read the projection, and accessibility fixes.

The samples are made up. Any resemblance to a real team's numbers is a coincidence.

## License

[MIT](LICENSE)
