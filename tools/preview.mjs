// A quick local preview of the site without installing Ruby or Jekyll.
// It is a stand-in, close enough to check layouts and new posts. GitHub Pages
// still builds the real site with Jekyll.
//
//   node tools/preview.mjs                  build into tools/.preview
//   node tools/preview.mjs --future         include posts dated in the future
//   node tools/preview.mjs --serve 4000     build, then serve at http://localhost:4000

import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, cpSync, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import yaml from "js-yaml";
import { marked } from "marked";
import { Liquid, Tag } from "liquidjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const out = join(here, ".preview");
const args = process.argv.slice(2);
const includeFuture = args.includes("--future");
const port = args.includes("--serve") ? Number(args[args.indexOf("--serve") + 1] || 4000) : 0;

const config = yaml.load(readFileSync(join(root, "_config.yml"), "utf8"));
const site = { ...config, time: new Date(), posts: [], tags: {} };

// _data/*.yml becomes site.data.<name>, as in Jekyll.
site.data = {};
if (existsSync(join(root, "_data"))) {
  for (const name of readdirSync(join(root, "_data")).filter((n) => /\.ya?ml$/.test(n))) {
    site.data[name.replace(/\.ya?ml$/, "")] = yaml.load(readFileSync(join(root, "_data", name), "utf8"));
  }
}

const engine = new Liquid({
  root: [join(root, "_includes")],
  extname: ".html",
  jekyllInclude: true,
  dynamicPartials: false,
  strictFilters: false,
});
engine.registerFilter("relative_url", (u) => `${site.baseurl || ""}${u}`);
engine.registerFilter("absolute_url", (u) => `${site.url}${site.baseurl || ""}${u}`);
engine.registerFilter("date_to_xmlschema", (d) => new Date(d).toISOString());
engine.registerFilter("slugify", (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));
engine.registerFilter("number_of_words", (s) => String(s).split(/\s+/).filter(Boolean).length);
engine.registerFilter("smartify", (s) => String(s ?? "").replace(/(\w)'(\w)/g, "$1’$2"));
class SeoTag extends Tag {
  *render(ctx) {
    const page = ctx.getSync(["page"]);
    const title = page.title && page.title !== site.title ? `${page.title} | ${site.title}` : `${site.title} | ${site.tagline}`;
    return `<title>${title}</title>`;
  }
}
engine.registerTag("seo", SeoTag);
engine.registerTag("feed_meta", class extends Tag { *render() { return ""; } });

// Posts
const now = Date.now();
for (const name of readdirSync(join(root, "_posts")).filter((n) => n.endsWith(".md")).sort().reverse()) {
  const { data, content } = matter(readFileSync(join(root, "_posts", name), "utf8"));
  const date = jekyllDate(data.date) || new Date(`${name.slice(0, 10)}T00:00:00+05:30`);
  if (!includeFuture && date.getTime() > now) continue;
  const slug = name.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.md$/, "");
  const post = { ...data, layout: data.layout || "post", date, url: `/${slug}/`, slug, source: content };
  if (data.last_modified_at) post.last_modified_at = jekyllDate(data.last_modified_at);
  site.posts.push(post);
}
site.posts.sort((a, b) => b.date - a.date);
for (const post of site.posts) {
  post.content = marked.parse(await engine.parseAndRender(post.source, { site, page: post }));
  post.excerpt = (post.content.match(/<p>[\s\S]*?<\/p>/) || [""])[0];
  for (const tag of post.tags || []) (site.tags[tag] ||= []).push(post);
}

// Glossary collection (_glossary/*.md, served at /glossary/<name>/)
site.glossary = [];
const glossaryDir = join(root, "_glossary");
if (existsSync(glossaryDir)) {
  for (const name of readdirSync(glossaryDir).filter((n) => n.endsWith(".md"))) {
    const { data, content } = matter(readFileSync(join(glossaryDir, name), "utf8"));
    site.glossary.push({ ...data, layout: data.layout || "term", url: `/glossary/${basename(name, ".md")}/`, source: content });
  }
  for (const term of site.glossary) term.content = marked.parse(await engine.parseAndRender(term.source, { site, page: term }));
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(root, "assets"), join(out, "assets"), { recursive: true });
// The browser tools in apps/ are plain files, copied as they are.
if (existsSync(join(root, "apps"))) cpSync(join(root, "apps"), join(out, "apps"), { recursive: true });

for (const post of site.posts) await writePage(post, post.content);
for (const term of site.glossary) await writePage(term, term.content);

// Pages: every top-level .md or .html file with front matter, plus templates/*.md
const pageFiles = readdirSync(root).filter((n) => /\.(md|html|json)$/.test(n) && n !== "README.md");
for (const dir of ["play"]) {
  if (existsSync(join(root, dir))) pageFiles.push(...readdirSync(join(root, dir)).filter((n) => /\.(md|html)$/.test(n)).map((n) => `${dir}/${n}`));
}
if (existsSync(join(root, "templates"))) {
  pageFiles.push(...readdirSync(join(root, "templates")).filter((n) => n.endsWith(".md")).map((n) => `templates/${n}`));
}
// site.pages, front matter and address only (enough for the search page)
site.pages = pageFiles.map((file) => {
  const raw = readFileSync(join(root, file), "utf8");
  if (!raw.startsWith("---")) return null;
  const { data } = matter(raw);
  return { ...data, url: data.permalink || (file === "index.html" ? "/" : `/${file.replace(/\.(md|html)$/, "")}/`) };
}).filter(Boolean);
let pageCount = 0;
for (const file of pageFiles) {
  const raw = readFileSync(join(root, file), "utf8");
  if (!raw.startsWith("---")) continue; // Jekyll only processes files with front matter
  const { data, content } = matter(raw);
  const url = data.permalink || (file === "index.html" ? "/" : `/${file.replace(/\.(md|html)$/, "")}/`);
  const page = { ...data, layout: data.layout === null ? null : data.layout || "default", url };
  try {
    let body = await engine.parseAndRender(content, { site, page });
    if (file.endsWith(".md")) body = marked.parse(body);
    await writePage(page, body);
    pageCount++;
  } catch (e) {
    console.warn(`Skipped ${file}: ${e.message}`);
  }
}
console.log(`Preview built in ${out} (${site.posts.length} posts${includeFuture ? ", including future ones" : ""}, ${site.glossary.length} glossary terms, ${pageCount} pages)`);

if (port) {
  const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
  createServer((req, res) => {
    let path = join(out, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
    if (!path.startsWith(out) || !existsSync(path)) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("Not found");
    }
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" });
    res.end(readFileSync(path));
  }).listen(port, () => console.log(`Serving at http://localhost:${port}`));
}

async function writePage(page, content) {
  let html = content;
  let layout = page.layout;
  while (layout) {
    const file = join(root, "_layouts", `${layout}.html`);
    const { data, content: tpl } = matter(readFileSync(file, "utf8"));
    html = await engine.parseAndRender(tpl, { site, page, content: html, layout: data });
    layout = data.layout;
  }
  // A page with an address such as /search.json is a file, not a folder
  if (/\.[a-z]+$/.test(page.url)) {
    mkdirSync(dirname(join(out, page.url)), { recursive: true });
    writeFileSync(join(out, page.url), html);
    return;
  }
  const dir = join(out, page.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
}

function jekyllDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const m = String(value).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*([+-]\d{2}):?(\d{2})$/);
  return m ? new Date(`${m[1]}T${m[2]}${m[3]}:${m[4]}`) : new Date(value);
}
