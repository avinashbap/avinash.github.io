// Writes the shared parts of every tool page in apps/<id>/index.html from
// _data/tools.yml, so they stay the same in all of them:
//
//   - the link-preview and search tags in <head> (canonical, Open Graph, JSON-LD)
//   - the shared stylesheet (apps/shared/tools.css) and the font-src rule it needs
//   - preloads for the site's fonts, so text doesn't jump when they arrive
//   - the bar at the top linking back to the site, plus a note on phones for
//     tools marked `wide`
//   - the feedback box and the "More free tools" list above the footer
//   - the tool's icon beside its name at the top (.brand), and an icon for
//     each tool in the More free tools list. The icons come from
//     _includes/tool-icon.html, the same ones the site uses
//   - the place for the project bar (workspace-bar), right after the bar at
//     the top, and the script that fills it (workspace-script), before the
//     tool's own scripts so its storage key follows the page's project
//
// My workspace (apps/workspace/index.html) isn't a tool: it gets only the font
// preloads, the bar at the top (fonts, site-bar) and the icons script
// (icons-script), which loads apps/shared/icons.js for its project cards. It has no share tags
// (it isn't indexed), no More free tools list and no project bar.
//
//   node tools/apps-chrome.mjs                 every tool page and My workspace
//   node tools/apps-chrome.mjs --only <id>     one page, for example --only story-map
//   node tools/apps-chrome.mjs --only workspace
//
// It also writes apps/shared/icons.js from _includes/tool-icon.html.
//
// Each part sits between <!-- name:start --> and <!-- name:end --> comments
// and is replaced on every run. Everything else in the pages is left alone.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import yaml from "js-yaml";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const site = "https://avinashba.com";
const linkedin = "https://www.linkedin.com/in/avinash-palakurthy/";
const repo = "https://github.com/avinashbap/avinash.github.io";
const tools = yaml.load(readFileSync(join(root, "_data", "tools.yml"), "utf8"));
const hosted = tools.filter((t) => t.demo.startsWith("/apps/"));

// --only <id>: write one page and leave the others alone.
const onlyAt = process.argv.indexOf("--only");
const only = onlyAt >= 0 ? process.argv[onlyAt + 1] : null;
if (onlyAt >= 0 && (!only || only.startsWith("--"))) {
  console.error("--only needs a page id, for example: node tools/apps-chrome.mjs --only story-map");
  process.exit(1);
}
const WORKSPACE = { id: "workspace", name: "My workspace" };
const pages = only ? hosted.filter((t) => t.id === only) : hosted;
const withWorkspace = !only || only === WORKSPACE.id;
if (only && !pages.length && !withWorkspace) {
  console.error(`No tool page with the id "${only}". The ids are in _data/tools.yml, plus "workspace" for My workspace.`);
  process.exit(1);
}

// The fonts apps/shared/tools.css uses for headings and text. Without a preload
// the browser finds them only after reading that stylesheet, and the page
// shifts when they swap in.
const FONT_PRELOADS = [
  "literata-latin-normal.woff2",
  "atkinson-hyperlegible-next-latin-400.woff2",
  "atkinson-hyperlegible-next-latin-700.woff2",
].map((f) => `<link rel="preload" href="../../assets/fonts/${f}" as="font" type="font/woff2" crossorigin>`).join("\n");

// The project bar is filled in by ../shared/workspace.js when the tool calls
// AvinashWorkspace.register(); until then it stays hidden.
const WORKSPACE_BAR = `<div class="ws-bar" id="ws-bar" hidden></div>`;
const WORKSPACE_SCRIPT = `<script src="../shared/workspace.js"></script>`;

// Icons: the shapes inside each {% when "id" %} of the site's icon include.
const ICONS = parseIcons(readFileSync(join(root, "_includes", "tool-icon.html"), "utf8"));
const ICONS_SCRIPT = `<script src="../shared/icons.js"></script>`;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const abs = (u) => (u.startsWith("/") ? site + u : u);

let changed = 0;
for (const tool of pages) {
  const file = join(root, "apps", tool.id, "index.html");
  if (!existsSync(file)) {
    console.warn(`Skipped ${tool.id}: ${file} not found`);
    continue;
  }
  const before = readFileSync(file, "utf8");
  let html = before;

  // Content Security Policy: allow the site's own fonts.
  html = html.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?)(; connect-src)/, (m, a, b) =>
    a.includes("font-src") ? m : `${a}; font-src 'self'${b}`);

  // Shared stylesheet, after the tool's own.
  if (!html.includes('href="../shared/tools.css"')) {
    html = html.replace('<link rel="stylesheet" href="styles.css">', '<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="../shared/tools.css">');
  }

  // Tags written before this script existed.
  html = html.replace(/<link rel="canonical"[^>]*>\n(<meta (property="og:|name="twitter:)[^>]*>\n)+/, "");

  const title = unesc(html.match(/<title>([^<]*)<\/title>/)[1]);
  const description = unesc(html.match(/<meta name="description" content="([^"]*)">/)[1]);
  html = block(html, "share", shareTags(tool, title, description), (h, b) =>
    h.replace(/(<meta name="description" content="[^"]*">\n)/, `$1${b}\n`));
  html = block(html, "fonts", FONT_PRELOADS, (h, b) =>
    h.replace(/(<link rel="stylesheet" href="styles.css">\n)/, `${b}\n$1`));
  html = block(html, "site-bar", siteBar(tool), (h, b) =>
    h.replace(/(<a class="skip-link"[^>]*>[^<]*<\/a>\n)/, `$1${b}\n`));
  // The tool's icon before its name at the top.
  html = html.replace(/<p class="brand">(?:<svg[^>]*>[\s\S]*?<\/svg>)?/, `<p class="brand">${svg(tool.id, 18)}`);
  html = block(html, "more-tools", moreTools(tool), (h, b) =>
    h.replace(/(<footer class="site-footer">)/, `${b}\n\n$1`));
  html = block(html, "workspace-bar", WORKSPACE_BAR, (h, b) =>
    h.replace(/(<!-- site-bar:end -->\n)/, `$1${b}\n`));
  html = block(html, "workspace-script", WORKSPACE_SCRIPT, beforeFirstScript);

  if (html !== before) {
    writeFileSync(file, html);
    changed++;
    console.log(`Updated apps/${tool.id}/index.html`);
  }
}

// My workspace: the fonts and the bar at the top only.
if (withWorkspace) {
  const file = join(root, "apps", WORKSPACE.id, "index.html");
  if (!existsSync(file)) {
    console.warn(`Skipped ${WORKSPACE.id}: ${file} not found`);
  } else {
    const before = readFileSync(file, "utf8");
    let html = before;
    html = block(html, "fonts", FONT_PRELOADS, (h, b) =>
      h.replace(/(<link rel="stylesheet" href="styles.css">\n)/, `${b}\n$1`));
    html = block(html, "site-bar", siteBar(WORKSPACE), (h, b) =>
      h.replace(/(<a class="skip-link"[^>]*>[^<]*<\/a>\n)/, `$1${b}\n`));
    html = block(html, "icons-script", ICONS_SCRIPT, (h, b) =>
      h.replace(/(<script src="src\/app\.js"><\/script>)/, `${b}\n$1`));
    if (html !== before) {
      writeFileSync(file, html);
      changed++;
      console.log(`Updated apps/${WORKSPACE.id}/index.html`);
    }
  }
}
// apps/shared/icons.js: the same icons for pages that draw them with script.
if (!only) {
  const file = join(root, "apps", "shared", "icons.js");
  const js = iconsScript();
  if (!existsSync(file) || readFileSync(file, "utf8") !== js) {
    writeFileSync(file, js);
    changed++;
    console.log("Updated apps/shared/icons.js");
  }
}
console.log(changed ? `${changed} file(s) updated.` : "Every page is up to date.");

// Reads each {%- when "id" -%}<shapes> line of the icon include into
// { id: [[tag, { attr: value }], ...] }.
function parseIcons(source) {
  const icons = {};
  for (const m of source.matchAll(/\{%-? when "([^"]+)" -?%\}(.*)$/gm)) {
    icons[m[1]] = [...m[2].matchAll(/<(\w+)([^>]*?)\/>/g)].map(([, tag, attrs]) =>
      [tag, Object.fromEntries([...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]))]);
  }
  if (!icons["story-checker"]) throw new Error("No icons found in _includes/tool-icon.html");
  return icons;
}

// An inline icon, drawn with the text colour and hidden from screen readers.
function svg(id, size) {
  const shapes = ICONS[id] || [];
  const inner = shapes.map(([tag, a]) => `<${tag}${Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join("")}/>`).join("");
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

function iconsScript() {
  const ids = [...hosted.map((t) => t.id), "discover", "define", "plan", "deliver"];
  const data = Object.fromEntries(ids.filter((id) => ICONS[id]).map((id) => [id, ICONS[id]]));
  return `/*
 * Tool and stage icons for pages that draw with script (My workspace).
 * Written by tools/apps-chrome.mjs from _includes/tool-icon.html: don't edit
 * by hand, run \`node tools/apps-chrome.mjs\` instead.
 *
 *   AvinashIcons.make("story-checker", 18)  an <svg> element, or null
 */
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const ICONS = ${JSON.stringify(data, null, 0).replace(/\],"/g, '],\n    "')};

  function make(id, size) {
    const shapes = ICONS[id];
    if (!shapes) return null;
    const el = document.createElementNS(NS, "svg");
    const attrs = {
      class: "icon", viewBox: "0 0 24 24", width: size || 20, height: size || 20, fill: "none",
      stroke: "currentColor", "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round",
      "aria-hidden": "true", focusable: "false",
    };
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    for (const [tag, a] of shapes) {
      const shape = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(a)) shape.setAttribute(k, v);
      el.appendChild(shape);
    }
    return el;
  }

  window.AvinashIcons = Object.freeze({ make });
})();
`;
}

// Puts the block on its own line before the first <script src=…> in the body.
function beforeFirstScript(html, b) {
  const body = html.indexOf("<body");
  const at = body < 0 ? -1 : html.indexOf("<script src=", body);
  return at < 0 ? html : `${html.slice(0, at)}${b}\n${html.slice(at)}`;
}

// Replaces the block between the markers, or inserts it with `insert`.
function block(html, name, body, insert) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const full = `${start}\n${body}\n${end}`;
  const i = html.indexOf(start);
  if (i >= 0) {
    const j = html.indexOf(end, i);
    if (j < 0) throw new Error(`${name}: start marker without an end marker`);
    return html.slice(0, i) + full + html.slice(j + end.length);
  }
  const out = insert(html, full);
  if (out === html) throw new Error(`${name}: couldn't find where to insert the block`);
  return out;
}

function shareTags(tool, title, description) {
  const url = abs(tool.demo);
  const image = abs(tool.share_image || tool.image);
  const big = Boolean(tool.share_image);
  const ld = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: tool.name,
    description,
    url,
    image,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any, in a web browser",
    browserRequirements: "A modern web browser. Works offline.",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    author: { "@type": "Person", name: "Avinash Palakurthy", url: `${site}/about/` },
    license: `${repo}/blob/main/apps/${tool.id}/LICENSE`,
  };
  return [
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Avinash Palakurthy">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="${big ? 630 : 900}">`,
    `<meta property="og:image:alt" content="${esc(`${tool.name}: ${tool.tagline}`)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    // A data block, not a script: the Content Security Policy doesn't apply to it.
    `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>`,
  ].join("\n");
}

function siteBar(tool) {
  const lines = [
    `<nav class="site-bar" aria-label="avinashba.com">`,
    `  <div class="site-bar__inner">`,
    `    <a class="site-bar__home" href="${site}/">avinashba.com <span>· Avinash Palakurthy</span></a>`,
    `    <a href="${site}/tools/">Free tools</a>`,
    `    <a href="${site}/">Articles</a>`,
    `    <a href="#feedback">Feedback</a>`,
    `  </div>`,
    `</nav>`,
  ];
  if (tool.wide) {
    lines.push(`<p class="phone-note">${esc(tool.name)} works best on a larger screen. On a phone, turn it sideways, or open it on a computer later.</p>`);
  }
  return lines.join("\n");
}

function moreTools(tool) {
  const issue = `${repo}/issues/new?title=${encodeURIComponent(`${tool.name}: `)}`;
  // "Was this useful?": each answer opens a pre-filled GitHub issue. The page
  // itself sends nothing; the visitor sees the issue and decides to post it.
  const vote = (verdict, question) => `${repo}/issues/new?${new URLSearchParams({
    title: `${tool.name}: ${verdict}`,
    labels: "tool feedback",
    body: [
      `Tool: ${tool.name}`,
      `Verdict: ${verdict}`,
      "",
      question,
      "",
      "",
      "(Please don't include real company or customer data.)",
    ].join("\n"),
  }).toString()}`;
  const yes = vote("useful", "What did you use it for? (one line is plenty)");
  const no = vote("not useful", "What were you trying to do, and where did it get in the way?");
  const others = tools.filter((t) => t.id !== tool.id).map((t) => [
    `      <li><a href="${esc(abs(t.demo))}">${svg(t.id, 22)}`,
    `        <span class="more-tools__name">${esc(t.name)}</span>`,
    `        <span class="more-tools__tagline">${esc(t.tagline)}</span>`,
    `      </a></li>`,
  ].join("\n"));
  return [
    `<div class="wrap">`,
    `  <section class="feedback" id="feedback" aria-labelledby="feedback-title">`,
    `    <h2 id="feedback-title">Feedback or an idea?</h2>`,
    `    <p>Tell me what worked, what didn't, or what you'd like ${esc(tool.name)} to do next.`,
    `      <a href="${linkedin}">Message me on LinkedIn</a>, or <a href="${esc(issue)}">open an issue on GitHub</a>.`,
    `      Please don't include real company data.</p>`,
    `    <p class="feedback__vote"><span id="feedback-vote">Was ${esc(tool.name)} useful?</span>`,
    `      <a class="feedback__answer" href="${esc(yes)}" aria-describedby="feedback-vote">Yes, it helped</a>`,
    `      <a class="feedback__answer" href="${esc(no)}" aria-describedby="feedback-vote">Not really</a></p>`,
    `  </section>`,
    ``,
    `  <nav class="more-tools" aria-labelledby="more-tools-title">`,
    `    <h2 id="more-tools-title">More free tools</h2>`,
    `    <ul class="more-tools__list">`,
    ...others,
    `    </ul>`,
    `    <p class="more-tools__all"><a href="${site}/tools/">See every tool, with screenshots</a></p>`,
    `  </nav>`,
    `</div>`,
  ].join("\n");
}
