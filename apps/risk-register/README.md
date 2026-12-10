# Risk Register

Keep a risk register, score each risk by likelihood and impact, see it on a heat map, and check it for missing owners, overdue actions and accepted high risks.

Each risk has a title, a cause, a likelihood and an impact from 1 to 5, an owner, a response (avoid, reduce, transfer or accept), an action, a due date and a status (open or closed). Risk Register works out the rest:

- **Score** = likelihood × impact, in four bands: 1–4 low, 5–9 medium, 10–16 high, 20–25 critical.
- **Heat map**: a 5 × 5 grid with the number of risks in each square, drawn as an SVG with a table of the same counts next to it.
- **Ranked list**: highest score first, then bigger impact, then earlier due date.
- **Checks** on open risks: high or critical risks with no owner or no action, actions past their due date (compared with today on your computer), and high or critical risks you've chosen to accept. Notes also point out missing titles, responses and due dates.
- **Filter** by open, closed or all risks. The filter applies to the heat map and the ranked list.
- **Exports** you can copy or download: CSV for Excel and Markdown, with their own choice of open, closed or all risks (all by default) and a line saying what's included. Copy formatted pastes a bordered, band-coloured table into Word, Outlook, Confluence or Excel. Print gives a clean page with the heat map, the ranked list (with each cause and action) and the checks.
- **Go to the risk** on a check, or a flag on a card, puts the cursor in the field to fix: the owner or action, the due date or the response.

## Your data never leaves your computer

Risk Register is one static web page with no server behind it. Your register stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/risk-register/index.html` in a browser, and switch off your Wi-Fi.
- Your register is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/risk-register/
- Offline: download the repository (Code, then Download ZIP) and open `apps/risk-register/index.html`.
- The first time you open it, it shows the `system-migration` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the register you were working on, saved in this browser under the key `avinashba.risk-register.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=office-move`. A sample link wins over saved work and leaves it alone until you change the sample. Back to my work, in the note above the tool, returns to your saved work; once you change a sample, your earlier work is kept as a backup and Undo brings it back. Undo also reverses Start over, removing an item, a replacing import and loading a sample. The ids are `system-migration` and `office-move`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/risk.js` | The register model, scoring and bands, heat map counts, ranking, the checks, the exports and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample registers |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/risk.test.js` | Tests for scoring, editing, the heat map, ranking, checks, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4326 by default |

Contributions are welcome. Please keep the logic in `src/risk.js` and add a test for each change.

## About the samples

The samples are made up. Their risks only illustrate how a risk register works.

## License

[MIT](LICENSE)
