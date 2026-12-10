// Makes the 1200 x 630 link-preview picture for each tool hosted on the site
// (the tools in _data/tools.yml that have a share_image): the index card with
// the tool's name and tagline, and its screenshot beside it. LinkedIn and
// others show it when a tool's link is shared.
//
//   node tools/tool-cards.mjs              cards for tools that don't have one yet
//   node tools/tool-cards.mjs --force      remake every card
//   node tools/tool-cards.mjs --only <id>  one tool
//
// Cards go where share_image says, usually assets/images/tools/share/<id>.png.
// Then run node tools/apps-chrome.mjs so the tool pages point to them.
//
// It also makes a 400 x 300 WebP copy of each tool's 1200 x 900 PNG screenshot
// (image), in assets/images/tools/webp/<id>-400.webp, for the small pictures on
// the home page (about 15 KB instead of about 40 KB). Larger WebP copies came out
// bigger than the PNGs, because flat app screenshots compress very well as PNG,
// so the Tools page keeps the PNGs.

import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import yaml from "js-yaml";
import { screenshot, dumpDom } from "./lib/chrome.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const W = 1200;
const H = 630;
const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const force = args.includes("--force");

const tools = yaml.load(readFileSync(join(root, "_data", "tools.yml"), "utf8"));
// The name and address on the card, from _config.yml.
const config = readFileSync(join(root, "_config.yml"), "utf8");
const site = {
  host: ((config.match(/^url:\s*"?([^"\n]+)"?/m) || [])[1] || "").replace(/^https?:\/\//, "").replace(/\/$/, ""),
  author: ((config.match(/^author:\s*\n\s+name:\s*(.+)$/m) || [])[1] || "").trim(),
};
let made = 0;
for (const tool of tools) {
  if (!tool.share_image || (only && tool.id !== only)) continue;
  const out = join(root, tool.share_image);
  if (existsSync(out) && !force) continue;
  mkdirSync(dirname(out), { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "tool-card-"));
  const html = join(work, "card.html");
  writeFileSync(html, page(tool));
  if (/data-overflow="true"/.test(dumpDom(html, { width: W, height: H }))) {
    console.warn(`  Warning: the text for ${tool.name} doesn't fit. Shorten the tagline.`);
  }
  screenshot(html, out, { width: W, height: H });
  rmSync(work, { recursive: true, force: true });
  console.log(`Card: ${out}`);
  made++;
}
if (!made) console.log("Every tool already has a card. Use --force to remake them.");

// The card page: the index card on the left (name, "Free tool", tool name and
// tagline) and the tool's screenshot tilted slightly behind it on the right.
function page(tool) {
  const css = pathToFileURL(join(here, "templates", "base.css")).href;
  const shot = "data:image/png;base64," + readFileSync(join(root, tool.image)).toString("base64");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="${css}">
<style>
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  .shot { position: absolute; left: 600px; top: 95px; width: 560px; border-radius: 12px;
    box-shadow: 0 30px 60px -30px rgba(29, 36, 51, 0.45); transform: rotate(1.5deg); }
  .card { position: absolute; left: 64px; top: 64px; width: 600px; height: 502px; padding: 0 44px; z-index: 2; }
  .card__head { margin: 0 -44px; padding: 30px 44px 16px; }
  .card__name { font-size: 27px; }
  .card__aside { font-size: 17px; }
  .body { flex: 1; display: flex; flex-direction: column; justify-content: center; overflow: hidden; }
  .kicker { margin: 0 0 14px; font-family: var(--mono); font-size: 18px; letter-spacing: 0.18em; color: var(--heading-rule); text-transform: uppercase; }
  .name { margin: 0; font-family: var(--serif); font-weight: 700; font-size: 56px; line-height: 1.08; letter-spacing: -0.01em; }
  .tagline { margin: 16px 0 0; font-family: var(--sans); font-size: 25px; line-height: 1.35; color: var(--muted); }
  .card__foot { display: flex; justify-content: space-between; align-items: center; padding: 20px 0 30px; border-top: 1px solid var(--line); font-size: 18px; }
  .card__link { font-weight: 700; font-size: 21px; }
</style>
</head>
<body class="desk">
  <img class="shot" src="${shot}" alt="">
  <div class="card">
    <header class="card__head">
      <span class="card__name">${esc(site.author)}</span>
      <span class="card__aside">${esc(site.host)}</span>
    </header>
    <div class="body">
      <p class="kicker">Free tool</p>
      <h1 class="name">${esc(tool.name)}</h1>
      <p class="tagline">${esc(tool.tagline)}</p>
    </div>
    <footer class="card__foot"><span>Runs in your browser. Nothing is uploaded.</span><span class="card__link">Try it &rarr;</span></footer>
  </div>
<script>
  document.fonts.ready.then(() => {
    const b = document.querySelector('.body');
    if (b.scrollHeight > b.clientHeight + 1) document.body.dataset.overflow = 'true';
  });
</script>
</body>
</html>`;
}

const WEBP_WIDTHS = [400];

for (const tool of tools) {
  if (only && tool.id !== only) continue;
  for (const width of WEBP_WIDTHS) {
    const out = join(root, webpImage(tool.image, width));
    if (existsSync(out) && !force) continue;
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, toWebp(join(root, tool.image), width, Math.round(width * 0.75)));
    console.log(`WebP ${width}: ${out}`);
  }
}

// assets/images/tools/x.png -> assets/images/tools/webp/x-400.webp
export function webpImage(image, width) {
  return image.replace(/\/([^/]+)\.png$/, `/webp/$1-${width}.webp`);
}

// Headless Chrome draws the PNG on a canvas at the new size and encodes it as
// WebP. The PNG goes in as a data: address, so the canvas can be read back.
function toWebp(pngFile, width, height) {
  const png = readFileSync(pngFile).toString("base64");
  const work = mkdtempSync(join(tmpdir(), "tool-webp-"));
  const html = join(work, "webp.html");
  writeFileSync(html, `<!doctype html><html><body>
<img id="src" src="data:image/png;base64,${png}" alt="">
<script>
  const img = document.getElementById("src");
  // A data: image is usually ready at once; headless Chrome may never settle
  // img.decode() before it dumps the page, so draw straight away when it can.
  function draw() {
    const canvas = document.createElement("canvas");
    canvas.width = ${width};
    canvas.height = ${height};
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, ${width}, ${height});
    const out = document.createElement("pre");
    out.id = "out";
    out.textContent = canvas.toDataURL("image/webp", 0.86);
    document.body.appendChild(out);
  }
  if (img.complete && img.naturalWidth) draw();
  else img.onload = draw;
</script></body></html>`);
  try {
    const dom = dumpDom(html, { width: 400, height: 300 });
    const match = dom.match(/<pre id="out">data:image\/webp;base64,([A-Za-z0-9+/=]+)<\/pre>/);
    if (!match) throw new Error(`Chrome did not make a WebP for ${pngFile}`);
    return Buffer.from(match[1], "base64");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
