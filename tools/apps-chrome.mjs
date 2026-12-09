// Writes the shared parts of every tool page in apps/<id>/index.html from
// _data/tools.yml, so they stay the same in all of them:
//
//   - the link-preview and search tags in <head> (canonical, Open Graph, JSON-LD)
//   - the shared stylesheet (apps/shared/tools.css) and the font-src rule it needs
//   - preloads for the site's fonts, so text doesn't jump when they arrive
//   - the bar at the top linking back to the site, plus a note on phones for
//     tools marked `wide`
//   - the feedback box and the "More free tools" list above the footer
//
//   node tools/apps-chrome.mjs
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

// The fonts apps/shared/tools.css uses for headings and text. Without a preload
// the browser finds them only after reading that stylesheet, and the page
// shifts when they swap in.
const FONT_PRELOADS = [
  "literata-latin-normal.woff2",
  "atkinson-hyperlegible-next-latin-400.woff2",
  "atkinson-hyperlegible-next-latin-700.woff2",
].map((f) => `<link rel="preload" href="../../assets/fonts/${f}" as="font" type="font/woff2" crossorigin>`).join("\n");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const abs = (u) => (u.startsWith("/") ? site + u : u);

let changed = 0;
for (const tool of hosted) {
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
  html = block(html, "more-tools", moreTools(tool), (h, b) =>
    h.replace(/(<footer class="site-footer">)/, `${b}\n\n$1`));

  if (html !== before) {
    writeFileSync(file, html);
    changed++;
    console.log(`Updated apps/${tool.id}/index.html`);
  }
}
console.log(changed ? `${changed} page(s) updated.` : "Every tool page is up to date.");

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
  const others = tools.filter((t) => t.id !== tool.id).map((t) => [
    `      <li><a href="${esc(abs(t.demo))}">`,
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
