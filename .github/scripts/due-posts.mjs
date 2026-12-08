// Lists posts whose date has passed (in the last 7 days) but whose page isn't
// live on the site yet. Used by .github/workflows/publish-scheduled-posts.yml.
//
//   node .github/scripts/due-posts.mjs              report, and set `count` for the workflow
//   node .github/scripts/due-posts.mjs --wait 900   wait up to 900 seconds for them to go live
//
// No dependencies: runs on the Node.js that GitHub's runners already have.

import { readFileSync, readdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";

const RECENT_DAYS = 7;
const config = readFileSync("_config.yml", "utf8");
const siteUrl = ((config.match(/^url:\s*"?([^"\n]+)"?/m) || [])[1] || "").replace(/\/$/, "");
if (!siteUrl) throw new Error("No url: in _config.yml");

const now = Date.now();
const due = [];

for (const name of readdirSync("_posts").filter((n) => /\.(md|markdown|html)$/.test(n))) {
  const text = readFileSync(join("_posts", name), "utf8");
  const front = (text.match(/^---\s*\n([\s\S]*?)\n---/) || [])[1] || "";
  const field = (key) => {
    const m = front.match(new RegExp(`^${key}:\s*(.+)$`, "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : undefined;
  };
  if (field("published") === "false") continue;

  const fileDate = name.slice(0, 10);
  const date = parseDate(field("date") || `${fileDate} 00:00:00 +0530`);
  if (Number.isNaN(date) || date > now || now - date > RECENT_DAYS * 864e5) continue;

  const slug = field("slug") || name.replace(/^\d{4}-\d{2}-\d{2}-/, "").replace(/\.\w+$/, "");
  const path = field("permalink") || `/${slug}/`;
  due.push({ name, url: `${siteUrl}${path}` });
}

const waitArg = process.argv.indexOf("--wait");
const waitSeconds = waitArg > -1 ? Number(process.argv[waitArg + 1] || 900) : 0;
const deadline = now + waitSeconds * 1000;

let pending = await notLive(due);
if (!waitSeconds) {
  for (const p of pending) console.log(`Due but not live: ${p.url} (${p.name})`);
  if (pending.length === 0) console.log("No posts waiting to be published.");
  output("count", String(pending.length));
} else {
  while (pending.length && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 30_000));
    pending = await notLive(pending);
  }
  const live = due.filter((d) => !pending.includes(d));
  for (const p of live) console.log(`Live: ${p.url}`);
  summary(live, pending);
  if (pending.length) {
    for (const p of pending) console.error(`Still not live after ${waitSeconds} seconds: ${p.url}`);
    process.exit(1);
  }
}

async function notLive(list) {
  const result = [];
  for (const p of list) {
    // A query string skips the CDN's cached copy of an earlier "not found".
    const res = await fetch(`${p.url}?published-check=${Date.now()}`, { redirect: "follow" }).catch(() => null);
    if (!res || res.status !== 200) result.push(p);
  }
  return result;
}

function parseDate(value) {
  // Jekyll dates look like 2026-12-10 10:00:00 +0530
  const m = value.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?))?\s*([+-]\d{2}):?(\d{2})?$/);
  if (!m) return Date.parse(value);
  const [, day, time = "00:00:00", tzH = "+05", tzM = "30"] = m;
  return Date.parse(`${day}T${time.length === 5 ? `${time}:00` : time}${tzH}:${tzM}`);
}

function output(key, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
}

function summary(live, pending) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const lines = ["### Scheduled posts", ""];
  for (const p of live) lines.push(`- Live: ${p.url}`);
  for (const p of pending) lines.push(`- **Not live yet:** ${p.url}`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
