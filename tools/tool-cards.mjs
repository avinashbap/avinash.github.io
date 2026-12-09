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
