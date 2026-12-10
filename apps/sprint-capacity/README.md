# Sprint Capacity Planner

Work out the hours your team really has this sprint, after days off, meetings and focus time, and forecast how many points fit from past velocity.

- **Hours for each person**: days present (sprint days minus days off) times hours per day, minus their share of the sprint's meeting hours, times their availability (focus factor).
- **Normal hours**: the same team in a normal-length sprint with nobody off.
- **Points forecast**: the average of the last three sprints' velocity, scaled by this sprint's hours divided by normal hours. The **range** scales the lowest and highest sprints the same way.
- **Warnings**: anyone with no hours, capacity below 70% of normal (you can change the threshold), fewer than three sprints of velocity, and planned stories above the forecast or above the top of the range.
- **Exports** you can copy or download: Markdown and CSV for Excel. Print gives a clean page with the plan, the forecast and the warnings.

## Your data never leaves your computer

Sprint Capacity Planner is one static web page with no server behind it. Your plan stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/sprint-capacity/index.html` in a browser, and switch off your Wi-Fi.
- Your plan is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/sprint-capacity/
- Offline: download the repository (Code, then Download ZIP) and open `apps/sprint-capacity/index.html`.
- The first time you open it, it shows the `five-person-team` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the plan you were working on, saved in this browser under the key `avinashba.sprint-capacity.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=holiday-sprint`. A sample link wins over saved work and leaves it alone until you change the sample. The ids are `five-person-team` and `holiday-sprint`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/capacity.js` | The plan model, the hours and points forecast, the warnings, the exports and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample plans |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/capacity.test.js` | Tests for the model, hours, forecast, warnings, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4324 by default |

Contributions are welcome. Please keep the logic in `src/capacity.js` and add a test for each change.

## About the samples

The samples are made up. Their people, stories and numbers only illustrate how capacity planning works.

## License

[MIT](LICENSE)
