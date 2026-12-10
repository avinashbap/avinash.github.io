# My workspace

Every project in the free tools, in one place. The tools save as you go, in this browser; My workspace shows what's saved where and lets you look after it.

- **Projects.** Each project keeps its own work in every tool. A card per project (the active one first) shows the tools with work, grouped by stage (Discover, Define, Plan, Deliver), with each one's title, a short summary, when it was last saved, open comments and where the work came from. Links open a tool in that project. The tools not started yet are listed under each stage, and "Suggested next" points at the first stage with no work.
- **Rename, make active, delete.** Rename a project in place. Make one active, so a tool opened from anywhere else starts in it. Delete a project (after a confirm step that names it and says what goes) with all its work, backups, notes and comments. "My work", where everything saved before projects existed lives, can't be deleted, only cleared.
- **Keep your work safe.** How much of the browser's space the tools use (about 5 MB is usual), whether the browser has agreed to keep it, and when you last downloaded everything. Download everything saves every project in one file; Open a file brings back a project file, an everything file or a comments file someone sent back, and says in plain words what each choice will do before anything changes.
- **Project files.** Download project file saves one project to send to someone or move to another computer. Opening it adds it as a new project, or updates the one you have, tool by tool, keeping your earlier work in each tool as a backup.
- **Project pack** (`#pack=<id>`): one document with the project's work from every tool, in stage order, to print, save as PDF, paste into Word, Outlook, Confluence or Teams, or download as Markdown. Each tool writes its own part through its `pack()`; a tool that doesn't have one yet is listed as "No summary yet".

## Your data never leaves your computer

My workspace is one static web page, like the tools, with no server behind it.

- The page sets a Content Security Policy with `connect-src 'none'` and `form-action 'none'`, so the browser blocks every network request it might try to make. The policy is at the top of [`index.html`](index.html).
- Everything it shows is read from this browser's own storage, where the tools save. Files are made in the page and downloaded; nothing is uploaded.
- It isn't indexed by search engines (`noindex`), and it isn't in the sitemap.

## Use it

- Online: https://avinashba.com/apps/workspace/ (also https://avinashba.com/workspace/), or "My workspace" in the project bar of any tool.
- Offline: download the repository and open `apps/workspace/index.html`. The tools' links then point at their `index.html` files.

## How it works

`../shared/workspace.js` (`AvinashWorkspace`) owns the storage: the list of projects, each tool's notes and comments, and the three kinds of file. This page only reads and changes them through it; see [`../shared/README.md`](../shared/README.md).

The project pack loads, for the tools with work in the project only, `../shared/import.js`, `handoff.js` and `backlog.js`, then each tool's own files listed in `AvinashWorkspace.TOOLS[].scripts` (never its `app.js`), and calls `<global>.pack(saved)` with what the tool saved. `pack()` returns `{ title, markdown }`, and Text to Diagram may add `svg`. The Markdown goes through `../shared/markdown.js`, which escapes everything and makes no links; the page then rebuilds the result from a short list of allowed tags. An SVG is shown as an image (`data:` URL), so nothing in it can run. A tool without `pack()`, or whose `pack()` throws or gives nothing, is listed as "No summary yet".

## Develop

No install needed. Node.js 18 or later runs the tests:

```
node --test
```

To try the page, serve the whole `apps/` folder with any static file server (the page uses `../shared/` and the tools' folders) and open `/workspace/`.

| File | What it does |
| --- | --- |
| `src/page.js` | What the page shows, without the DOM: the cards, the empty state, the space used, what an opened file holds and the choices for it, and the project pack (which scripts to load, calling `pack()`, the Markdown and the formatted copy). |
| `src/app.js` | The page. It builds everything with DOM methods, never `innerHTML`. |
| `styles.css` | The page's styles, light theme only, with a print layout for the pack |
| `test/page.test.js` | Tests for the cards, files, the pack with a stand-in tool, and the page's privacy rules |

The bar at the top and the font preloads are written by `tools/apps-chrome.mjs` (`node tools/apps-chrome.mjs --only workspace`).

## License

[MIT](LICENSE)
