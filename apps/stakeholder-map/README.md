# Stakeholder Map

Place stakeholders on a power/interest grid, spot resistant people with high influence, and get an engagement plan for each one.

List the people or roles your work affects. Give each one an influence and an interest score from 1 to 5, and say whether they are supportive, neutral or resistant. Stakeholder Map shows:

- **A power/interest grid** drawn as an accessible SVG, with four quadrants: Manage closely, Keep satisfied, Keep informed and Monitor. A score of 3 or more counts as high.
- **A table of who is in each quadrant**, so the grid is never the only way to read the map.
- **An engagement plan**: a suggested approach and how often to get in touch, for each quadrant.
- **Watch closely**: everyone who is resistant with influence of 3 or more.
- **Exports** you can copy or download: CSV for Excel, and Markdown with the table and the engagement plan. Print gives a clean page with the grid, table and plan.

## Your data never leaves your computer

Stakeholder Map is one static web page with no server behind it.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`, so your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics and no build step. What you read in `src/` is exactly what runs.
- It works offline: open `apps/stakeholder-map/index.html` and switch off your Wi-Fi.
- Your map is saved only in this browser's own storage. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/stakeholder-map/
- Offline: download the repository and open `apps/stakeholder-map/index.html`.
- The first time you open it, it shows the `ordering-system` sample as a worked example. Press Start over to clear it.
- After that, it opens with the map saved in this browser under the key `avinashba.stakeholder-map.v1`.
- Link straight to a sample with `#sample=<id>`. The ids are `ordering-system` and `office-move`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/map.js` | The model, quadrants, risks, grid layout, engagement plan and exports. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample maps that use roles, not names |
| `src/storage.js` | Saving the map in this browser, and choosing what the page opens with |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, including the print view, light theme only |
| `test/map.test.js` | Tests for `src/map.js`, the samples and the page |
| `test/storage.test.js` | Tests for `src/storage.js`, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4311 by default |

## About the samples

The samples are made up and use roles, not real people.

## License

[MIT](LICENSE)
