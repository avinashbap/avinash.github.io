// Turns a short Markdown file into a LinkedIn carousel: a PDF of 1080 x 1350
// slides in the site's index-card style, ready to upload as a LinkedIn
// "document" post.
//
//   node tools/carousel.mjs _carousels/decision-bottleneck.md
//   node tools/carousel.mjs _carousels/decision-bottleneck.md --png   (also saves one PNG per slide)
//
// The PDF goes to _carousels/out/, which git ignores. See _carousels/README.md
// for the file format.

import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import matter from "gray-matter";
import { marked } from "marked";
import { printPdf, screenshot, dumpDom } from "./lib/chrome.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const W = 1080;
const H = 1350;

const args = process.argv.slice(2);
const wantPng = args.includes("--png");
const files = args.filter((a) => !a.startsWith("--"));
if (files.length === 0) {
  console.error("Usage: node tools/carousel.mjs _carousels/<name>.md [--png]");
  process.exit(1);
}

const site = readSiteSettings();

for (const file of files) build(resolve(file));

function build(file) {
  const { data, content } = matter(readFileSync(file, "utf8"));
  const slug = data.slug || basename(file, ".md");
  const parts = content.split(/^\s*---\s*$/m).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error(`${file} has no slides`);

  const slides = parts.map((md, i) => (i === 0 ? coverSlide(md, data) : contentSlide(md)));
  slides.push(closingSlide(data));

  const total = slides.length;
  const html = resolveImages(
    page(
      data.title || slug,
      slides.map((s, i) => frame(s, i + 1, total, i === total - 1)).join("\n"),
      data.theme,
    ),
    dirname(file),
  );

  const outDir = join(root, "_carousels", "out");
  mkdirSync(outDir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "carousel-"));
  const htmlFile = join(work, `${slug}.html`);
  writeFileSync(htmlFile, html);

  // Check that every slide's text fit before making the PDF.
  const dom = dumpDom(htmlFile, { width: W, height: H });
  const overflow = [...dom.matchAll(/data-slide="(\d+)"[^>]*data-overflow="true"/g)].map((m) => m[1]);
  if (overflow.length) {
    console.warn(`  Warning: text is too long on slide ${overflow.join(", ")}. Shorten it, or split the slide.`);
  }

  const pdf = join(outDir, `${slug}.pdf`);
  printPdf(htmlFile, pdf);
  console.log(`Carousel: ${pdf} (${total} slides)`);

  if (wantPng) {
    for (let n = 1; n <= total; n++) {
      const one = join(work, `${slug}-${n}.html`);
      writeFileSync(one, html.replace("<body>", `<body data-only="${n}">`));
      const png = join(outDir, `${slug}-${String(n).padStart(2, "0")}.png`);
      screenshot(one, png, { width: W, height: H });
    }
    console.log(`Slide images: ${outDir}`);
  }
  rmSync(work, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
// Slides

function coverSlide(md, data) {
  const tokens = marked.lexer(md);
  const heading = tokens.find((t) => t.type === "heading");
  const rest = tokens.filter((t) => t !== heading);
  return {
    kind: "cover",
    aside: escapeHtml(data.kicker || ""),
    body: `<h1 class="cover__title">${marked.parseInline(heading ? heading.text : data.title || "")}</h1>
           <div class="cover__sub">${marked.parser(rest)}</div>`,
  };
}

function contentSlide(md) {
  const tokens = marked.lexer(md);
  const heading = tokens.find((t) => t.type === "heading");
  const rest = tokens.filter((t) => t !== heading);
  return {
    kind: "content",
    body: `${heading ? `<h2>${marked.parseInline(heading.text)}</h2>` : ""}
           <div class="text">${marked.parser(rest)}</div>`,
  };
}

function closingSlide(data) {
  const link = data.article ? `${site.host}${data.article}` : site.host;
  const question = data.question ? `<p class="closing__question">${marked.parseInline(data.question)}</p>` : "";
  return {
    kind: "closing",
    body: `<h2>${escapeHtml(data.closing_title || "Read the full article")}</h2>
           <div class="text">
             ${data.title ? `<p>${marked.parseInline(data.article_title || data.title)}</p>` : ""}
             <p class="closing__url">${escapeHtml(link)}</p>
             <p>Follow <strong>${escapeHtml(site.author)}</strong> on LinkedIn for more on business analysis and product ownership.</p>
             ${question}
           </div>`,
  };
}

function frame(slide, n, total, last) {
  return `<section class="slide desk slide--${slide.kind}" data-slide="${n}">
  <div class="card">
    <header class="card__head">
      <span class="card__name">${escapeHtml(site.author)}</span>
      <span class="card__aside">${slide.aside || `${n} / ${total}`}</span>
    </header>
    <div class="slide__body ruled">
      ${slide.body}
    </div>
    <footer class="card__foot">
      <a>${escapeHtml(site.host)}</a>
      <span>${last ? "" : "Swipe &rarr;"}</span>
    </footer>
  </div>
</section>`;
}

function page(title, slides, theme) {
  const css = pathToFileURL(join(here, "templates", "base.css")).href;
  return `<!doctype html>
<html lang="en"${theme ? ` class="theme-${escapeHtml(theme)}"` : ""}>
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="${css}">
<style>
  @page { size: ${W}px ${H}px; margin: 0; }
  .slide {
    width: ${W}px; height: ${H}px; padding: 64px;
    break-after: page; overflow: hidden;
  }
  .slide:last-child { break-after: auto; }
  body[data-only] .slide { display: none; }
  .card { height: 100%; padding: 0 72px; border-width: 2px; border-radius: 24px; }
  .card__head { margin: 0 -72px; padding: 36px 72px 24px; }
  .card__name { font-size: 40px; }
  .card__aside { font-size: 24px; }
  .slide__body {
    --lh: 80px;
    flex: 1; overflow: hidden;
    /* A margin, not padding, so the ruled lines start where the text starts. */
    margin-top: calc(var(--lh) * 0.3);
    font-family: var(--serif); font-size: calc(var(--lh) * 0.55);
  }
  .slide__body h2 {
    font-size: calc(var(--lh) * 0.72); font-weight: 700; letter-spacing: -0.01em;
    margin-bottom: var(--lh);
  }
  .slide__body p, .slide__body ul, .slide__body ol { margin: 0 0 var(--lh); }
  .slide__body ul, .slide__body ol { padding-left: 1.1em; }
  .slide__body li::marker { color: var(--heading-rule); }
  .cover__title {
    font-size: calc(var(--lh) * 0.84); font-weight: 700; letter-spacing: -0.015em;
    margin-bottom: var(--lh);
  }
  .slide--cover .slide__body { --lh: 104px; }
  .cover__sub { font-size: 44px; color: var(--muted); }
  .cover__sub p { margin: 0; }
  /* Models: pictures, tables and trees sit on white so the ruled lines don't show through. */
  .slide__body img {
    display: block; width: 100%; height: auto; max-height: 680px; object-fit: contain;
    background: var(--card); border: 2px solid var(--line); border-radius: 16px;
    padding: 6px; margin: 0 0 calc(var(--lh) * 0.4);
  }
  .slide__body table {
    width: 100%; border-collapse: collapse; background: var(--card);
    font-family: var(--sans); font-size: 30px; line-height: 1.3;
    margin: 0 0 calc(var(--lh) * 0.5);
  }
  .slide__body th, .slide__body td {
    text-align: left; vertical-align: top; padding: 16px 14px;
    border-bottom: 2px solid var(--line);
  }
  .slide__body th { border-bottom: 3px solid var(--ink); font-weight: 700; }
  .slide__body td strong, .tree strong { background: none; }
  .tree, .tree ul { list-style: none; margin: 0; padding: 0; }
  .slide__body ul.tree { padding-left: 0; margin: 0 0 calc(var(--lh) * 0.4); }
  .tree ul { margin-left: 34px; padding-left: 30px; border-left: 4px solid var(--rule); }
  .tree li { margin: 0; padding: 0 0 12px; }
  .tree li::marker { content: none; }
  .node {
    display: inline-block; font-family: var(--sans); font-size: 30px; line-height: 1.25;
    padding: 12px 20px; border-radius: 12px; background: var(--card);
    border: 3px solid var(--link); color: var(--ink);
  }
  .node b { display: block; font-size: 21px; letter-spacing: 0.02em; color: var(--muted); font-weight: 700; }
  .node--outcome { background: var(--tag); }
  .node--solution { border-color: var(--muted); border-width: 2px; }
  .node--test { border: 2px dashed var(--heading-rule); background: #FDF1F0; }

  /* Graphic building blocks: stat bars, icon tiles and tags. */
  .bars { display: grid; gap: 44px; font-family: var(--sans); margin: 0 0 calc(var(--lh) * 0.4); }
  .bar__top { display: flex; justify-content: space-between; align-items: baseline; gap: 24px; font-size: 32px; line-height: 1.2; }
  .bar__value { font-family: var(--serif); font-size: 84px; font-weight: 700; color: var(--link); line-height: 1; }
  .bar__track { height: 40px; margin-top: 14px; border-radius: 20px; background: var(--tag); overflow: hidden; }
  .bar__fill { height: 100%; border-radius: 20px; background: var(--story); }
  .bar--low .bar__fill { background: var(--bar-low, #8FA6C6); }
  .bar--low .bar__value { color: var(--bar-low-text, #5B6F8C); }
  .source { font-family: var(--sans); font-size: 24px; color: var(--muted); margin: 0 0 calc(var(--lh) * 0.3); }
  .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin: 0 0 calc(var(--lh) * 0.4); }
  .tiles:not(.tiles--rows) .tile { min-height: 330px; }
  .tiles--rows { grid-template-columns: 1fr; gap: 18px; }
  .tile {
    background: var(--card); border: 2px solid var(--line); border-radius: 22px;
    padding: 32px 30px; font-family: var(--sans); line-height: 1.25;
  }
  .tiles--rows .tile { display: flex; align-items: center; gap: 28px; padding: 24px 28px; }
  .tile__icon {
    width: 96px; height: 96px; flex: none; border-radius: 24px; display: grid; place-items: center;
    background: var(--tag); color: var(--link); margin-bottom: 16px;
  }
  .tiles--rows .tile__icon { margin-bottom: 0; }
  .tile__icon svg { width: 56px; height: 56px; }
  .tile__title { font-size: 40px; font-weight: 700; color: var(--ink); }
  .tile__text { font-size: 30px; color: var(--muted); margin-top: 8px; }
  .ask {
    font-family: var(--serif); font-size: 46px; font-weight: 700; line-height: 1.2; color: var(--ink);
    background: var(--card); border: 3px solid var(--link); border-radius: 24px; padding: 30px 34px;
    margin: 0 0 30px;
  }
  .tag {
    display: inline-block; font-family: var(--sans); font-size: 20px; font-weight: 700; letter-spacing: 0.04em;
    padding: 4px 12px; border-radius: 999px; background: #E6EAF0; color: #4A5568; margin-top: 6px;
  }
  .tag--ai { background: var(--tag); color: var(--link); }
  .tag--person { background: #E3F4F1; color: #0F6B5C; }
  .versus { display: grid; grid-template-columns: 1fr 64px 1fr; align-items: center; gap: 12px; margin-top: 40px; font-family: var(--sans); }
  .versus__arrow { font-size: 56px; color: var(--link); text-align: center; }
  .mini {
    background: var(--card); border: 2px solid var(--line); border-radius: 20px; padding: 22px;
    font-size: 28px; line-height: 1.3; min-height: 280px;
  }
  .mini__label { font-size: 20px; font-weight: 700; letter-spacing: 0.05em; color: var(--muted); margin-bottom: 12px; }
  .mini--faded { opacity: 0.55; }
  .mini__bubble { background: #EEF0F4; border-radius: 16px; padding: 12px 16px; margin-top: 10px; color: #5B6577; }
  .mini--decision { border: 3px solid var(--link); }
  .mini__q { font-weight: 700; color: var(--ink); }
  .mini__why { font-size: 22px; color: var(--muted); margin: 8px 0 14px; }
  .mini__btns { display: flex; gap: 10px; }
  .mini__btn { flex: 1; text-align: center; border-radius: 12px; padding: 8px 0; font-weight: 700; font-size: 24px; border: 2px solid var(--link); color: var(--link); }
  .mini__btn--yes { background: var(--link); color: #fff; }

  .tile__icon--num { font-family: var(--serif); font-size: 52px; font-weight: 700; }
  .tile--faded { opacity: 0.6; }
  .tiles--tight { gap: 14px; }
  .tiles--tight .tile { padding: 16px 24px; }
  .tiles--tight .tile__icon { width: 84px; height: 84px; }
  .mini__text { margin-top: 10px; color: var(--ink); }
  .slide__body .versus { margin-bottom: 48px; }
  .mini__bubble--alert { background: var(--tag); color: var(--link); font-weight: 700; }
  .slide__body table.compact { font-size: 29px; }
  .slide__body table.compact td, .slide__body table.compact th { padding: 13px 12px; }
  .slide__body table.compact td:first-child { font-weight: 700; color: var(--ink); }
  .slide__body table.checklist td:first-child { width: 52%; }

  /* Blue theme: no red or pink anywhere. */
  .theme-blue {
    --story: linear-gradient(90deg, #1E4E8C, #3567B8 55%, #0E7C86);
    --heading-rule: #3567B8;
    --mark: #D8E7FF;
    --tag: #EAF1FC;
  }
  .theme-blue .desk {
    background:
      radial-gradient(60% 45% at 6% -4%, rgba(14, 124, 134, 0.14), transparent 70%),
      radial-gradient(65% 50% at 96% -2%, rgba(53, 103, 184, 0.22), transparent 68%),
      var(--desk);
  }
  .theme-blue .card {
    background:
      linear-gradient(var(--card), var(--card)) padding-box,
      linear-gradient(140deg, rgba(14, 124, 134, 0.55), rgba(255, 255, 255, 0.9) 40%, rgba(53, 103, 184, 0.6)) border-box;
  }
  .theme-blue .node--test { border-color: #0E7C86; background: #E8F5F6; }
  /* No ruled notebook lines in this theme: in the PDF they can land on the text. */
  .theme-blue .ruled { background-image: none; }
  /* No highlighter either: the PDF draws a hairline at its edge. Bold text is blue instead. */
  .theme-blue strong { background: none; color: var(--link); }
  .theme-blue .slide__body h2 { padding-bottom: 18px; border-bottom: 3px solid var(--tag); }
  .closing__url { font-family: var(--sans); color: var(--link); }
  .closing__question { font-style: italic; }
  .card__foot {
    display: flex; justify-content: space-between;
    padding: 28px 0 40px; font-size: 32px; color: var(--link);
  }
</style>
</head>
<body>
${slides}
<script>
  // Fit each slide: shrink the line height a little at a time until the text fits.
  const only = document.body.dataset.only;
  if (only) document.querySelector('[data-slide="' + only + '"]').style.display = 'block';
  document.fonts.ready.then(() => {
    for (const slide of document.querySelectorAll('.slide')) {
      const body = slide.querySelector('.slide__body');
      const hidden = getComputedStyle(slide).display === 'none';
      if (hidden) slide.style.display = 'block';
      let lh = parseFloat(getComputedStyle(body).getPropertyValue('--lh'));
      while (body.scrollHeight > body.clientHeight + 1 && lh > 56) {
        lh -= 2;
        body.style.setProperty('--lh', lh + 'px');
      }
      if (body.scrollHeight > body.clientHeight + 1) slide.dataset.overflow = 'true';
      if (hidden) slide.style.display = '';
    }
  });
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------

function readSiteSettings() {
  const config = readFileSync(join(root, "_config.yml"), "utf8");
  const url = (config.match(/^url:\s*"?([^"\n]+)"?/m) || [])[1] || "";
  const author = (config.match(/^author:\s*\n\s+name:\s*(.+)$/m) || [])[1] || "";
  return { host: url.replace(/^https?:\/\//, "").replace(/\/$/, ""), author: author.trim() };
}

// Pictures: "/assets/..." is read from the site folder, anything else from the
// folder the carousel's .md file is in. The slide HTML is built in a temp folder,
// so relative paths would otherwise break.
function resolveImages(html, mdDir) {
  return html.replace(/<img([^>]*?) src="([^"]+)"/g, (all, pre, src) => {
    if (/^(https?:|file:|data:)/.test(src)) return all;
    const path = src.startsWith("/") ? join(root, src) : resolve(mdDir, src);
    return `<img${pre} src="${pathToFileURL(path).href}"`;
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
