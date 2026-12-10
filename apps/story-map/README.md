# User Story Map

Build a user story map of activities, steps and stories, slice it into releases, and check the first release for holes.

A story map lays a backlog out in the order people use the product. The big **activities** run left to right as the backbone, **steps** break each activity down, and **stories** sit under each step, most important at the top. Horizontal **release slices** (MVP, Release 2 and so on) say what ships when. User Story Map lets you build one and checks it:

- **Holes in the walking skeleton.** Any activity with no story in the first release is flagged on the map and in the checks, because people would get stuck there.
- **Stories in each release**: how many stories each release has, its share, and how many activities it covers.
- **Smaller checks**: unnamed activities and steps, empty steps, empty releases, stories not in a release yet and duplicate stories.
- **Exports** you can copy or download: Markdown grouped by release, and CSV (activity, step, story, release). Print gives a clean page with the map, the checks and the summary.

Everything can be done without dragging. Each activity, step, release and story has arrow buttons to move it. In a story, Alt plus an arrow key moves it up and down within its step, or left and right to the next step. A story's release list moves it to another slice.

## Your data never leaves your computer

User Story Map is one static web page with no server behind it. Your map stays in your own browser.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`. Your browser blocks every network request the page might try to make. The policy is at the top of [`index.html`](index.html).
- There are no dependencies, no analytics, no fonts or scripts from other sites, and no build step. What you read in `src/` is exactly what runs.
- It works offline. Download this repository, open `apps/story-map/index.html` in a browser, and switch off your Wi-Fi.
- Your map is saved only in this browser's own storage, so a refresh doesn't lose it. On a shared computer, press Start over when you're done.

## Use it

- Online: https://avinashba.com/apps/story-map/
- Offline: download the repository (Code, then Download ZIP) and open `apps/story-map/index.html`.
- The first time you open it, it shows the `online-grocery` sample as a worked example. Press Start over to clear it and make your own.
- After that, it opens with the map you were working on, saved in this browser under the key `avinashba.story-map.v1`.
- Link straight to a sample with `#sample=<id>`, for example `index.html#sample=appointment-booking`. A sample link wins over saved work and leaves it alone until you change the sample. The ids are `online-grocery` and `appointment-booking`, defined in [`src/samples.js`](src/samples.js).

## Develop

No install needed. Node.js 18 or later runs the tests and a local server:

```
node --test
node scripts/serve.mjs
```

| File | What it does |
| --- | --- |
| `src/storymap.js` | The map model, the moves, the checks, the release summary, the exports and saving in this browser. Pure functions with no DOM. |
| `src/samples.js` | Made-up sample maps |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout |
| `test/storymap.test.js` | Tests for the model, moves, checks, summary, exports and every sample |
| `test/storage.test.js` | Tests for saving and choosing what the page opens with, including blocked storage |
| `scripts/serve.mjs` | A small local server for development, on port 4321 by default |

Contributions are welcome. Please keep the logic in `src/storymap.js` and add a test for each change.

## About the samples

The samples are made up. Their activities and stories only illustrate how story maps work.

## License

[MIT](LICENSE)
