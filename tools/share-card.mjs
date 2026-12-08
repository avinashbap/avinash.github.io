// Makes the 1200 x 630 link-preview picture (share card) for each post: the
// index card with the post's title on ruled lines. LinkedIn, Medium and others
// show it when the post's link is shared.
//
//   node tools/share-card.mjs                 cards for posts that don't have one yet
//   node tools/share-card.mjs --force         remake every card
//   node tools/share-card.mjs --only <slug>   one post
//   node tools/share-card.mjs --title "Any title" --out card.png   a card for any title
//
// Cards go to assets/images/posts/<slug>.png. If a post has no `image:` line,
// one is added to its front matter so the post uses its card.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import matter from "gray-matter";
import { screenshot, dumpDom } from "./lib/chrome.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const W = 1200;
const H = 630;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const site = readSiteSettings();

if (value("--title")) {
  const out = resolve(value("--out") || "share-card.png");
  render(smartQuotes(value("--title")), out);
} else {
  const postsDir = join(root, "_posts");
  const only = value("--only");
  let made = 0;
  for (const name of readdirSync(postsDir).filter((n) => n.endsWith(".md"))) {
    const slug = basename(name, ".md").replace(/^\d{4}-\d{2}-\d{2}-/, "");
    if (only && only !== slug) continue;
    const file = join(postsDir, name);
    const out = join(root, "assets", "images", "posts", `${slug}.png`);
    if (existsSync(out) && !flag("--force")) continue;
    const { data } = matter(readFileSync(file, "utf8"));
    render(smartQuotes(data.title || slug), out);
    addImageLine(file, `/assets/images/posts/${slug}.png`);
    made++;
  }
  if (made === 0) console.log("Every post already has a card. Use --force to remake them.");
}

function render(title, out) {
  const work = mkdtempSync(join(tmpdir(), "share-card-"));
  const html = join(work, "card.html");
  writeFileSync(html, page(title));
  const dom = dumpDom(html, { width: W, height: H });
  if (/data-overflow="true"/.test(dom)) {
    console.warn(`  Warning: "${title}" is too long to fit. Consider a shorter title.`);
  }
  screenshot(html, out, { width: W, height: H });
  rmSync(work, { recursive: true, force: true });
  console.log(`Card: ${out}`);
}

function addImageLine(file, image) {
  const text = readFileSync(file, "utf8");
  if (/^image:/m.test(text.split(/^---\s*$/m)[1] || "")) return;
  // Insert just before the front matter's closing ---
  const close = text.indexOf("\n---", 3);
  writeFileSync(file, `${text.slice(0, close)}\nimage: ${image}${text.slice(close)}`);
  console.log(`  Added "image: ${image}" to ${basename(file)}`);
}

function page(title) {
  const css = pathToFileURL(join(here, "templates", "base.css")).href;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="${css}">
<style>
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  .card { position: absolute; left: 80px; top: 65px; width: 1040px; height: 500px; padding: 0 57px; }
  .card__head { margin: 0 -57px; padding: 28px 57px 16px; }
  .card__name { font-size: 36px; }
  .card__aside { font-size: 18px; }
  .title {
    --lh: 64px;
    flex: 1; overflow: hidden;
    margin: calc(var(--lh) * 0.1) 0 0;
    font-family: var(--serif); font-weight: 700; letter-spacing: -0.01em;
    font-size: calc(var(--lh) * 0.78);
  }
  .card__foot { padding: 14px 0 28px; text-align: right; font-size: 21px; font-weight: 700; color: var(--link); }
</style>
</head>
<body class="desk">
  <div class="card">
    <header class="card__head">
      <span class="card__name">${escapeHtml(site.author)}</span>
      <span class="card__aside">${escapeHtml(site.host)}</span>
    </header>
    <h1 class="title ruled">${escapeHtml(title)}</h1>
    <footer class="card__foot">Read the full article &rarr;</footer>
  </div>
<script>
  // Shrink long titles a step at a time until they fit on the card.
  document.fonts.ready.then(() => {
    const t = document.querySelector('.title');
    let lh = 64;
    while (t.scrollHeight > t.clientHeight + 1 && lh > 46) {
      lh -= 2;
      t.style.setProperty('--lh', lh + 'px');
    }
    if (t.scrollHeight > t.clientHeight + 1) document.body.dataset.overflow = 'true';
  });
</script>
</body>
</html>`;
}

function readSiteSettings() {
  const config = readFileSync(join(root, "_config.yml"), "utf8");
  const url = (config.match(/^url:\s*"?([^"\n]+)"?/m) || [])[1] || "";
  const author = (config.match(/^author:\s*\n\s+name:\s*(.+)$/m) || [])[1] || "";
  return { host: url.replace(/^https?:\/\//, "").replace(/\/$/, ""), author: author.trim() };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function smartQuotes(s) {
  return String(s)
    .replace(/(\w)'(\w)/g, "$1\u2019$2")
    .replace(/"([^"]*)"/g, "\u201C$1\u201D");
}
