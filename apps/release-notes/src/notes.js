/*
 * Release Notes Formatter: the model and every rule, with no DOM.
 *
 * It reads a list of finished work items (plain lines, or rows from a
 * backlog export with id, title and type columns), sorts each one into
 * New, Improved, Fixed or Internal, rewrites the title into a line a reader
 * can follow, flags lines that still look too technical, and builds the
 * notes as Markdown, a plain text email, an HTML snippet and CSV.
 *
 * Everything here is plain rules. Nothing is sent anywhere and no AI is used.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Notes = Object.assign(root.Notes || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const CATEGORIES = ["new", "improved", "fixed", "internal"];
  const LABEL = { new: "New", improved: "Improved", fixed: "Fixed", internal: "Behind the scenes" };
  const AUDIENCES = ["customers", "team"];
  const MAX_ITEMS = 300;
  const STORAGE_KEY = "avinashba.release-notes.v1";
  const STORAGE_VERSION = 1;

  // Words that sort an item when no type column settles it. Checked in this
  // order: Internal first (so "Fix the build pipeline" stays internal), then
  // Fixed, New and Improved.
  const WORDS = {
    internal: ["refactor", "refactoring", "upgrade", "upgraded", "tech debt", "technical debt", "bump", "dependency", "dependencies",
      "ci", "pipeline", "lint", "linting", "unit test", "unit tests", "test coverage", "cleanup", "clean up", "chore", "logging", "monitoring",
      "build script", "migrate", "migration", "rename variable", "internal"],
    fixed: ["fix", "fixed", "fixes", "fixing", "bug", "bugs", "crash", "crashes", "broken", "error", "errors", "resolve", "resolved",
      "wrong", "incorrect", "not working", "doesn't", "does not", "failed", "fails", "failing", "hotfix", "defect", "regression"],
    new: ["add", "added", "adds", "new", "introduce", "introduced", "launch", "launched", "support for", "allow", "allows", "enable",
      "enables", "create", "let users", "users can", "customers can"],
    improved: ["improve", "improved", "improves", "improvement", "faster", "speed", "speed up", "update", "updated", "updates", "better",
      "enhance", "enhanced", "enhancement", "performance", "optimise", "optimize", "optimised", "optimized", "tweak", "redesign",
      "redesigned", "simplify", "simplified", "clearer", "easier", "polish", "reduce", "quicker"],
  };

  // Type column values from backlog tools.
  const TYPES = {
    fixed: ["bug", "defect", "fix", "issue", "incident", "hotfix", "problem"],
    internal: ["task", "chore", "tech debt", "technical debt", "spike", "refactor", "maintenance", "internal", "devops", "infrastructure", "test"],
    new: ["feature", "new", "new feature", "epic"],
    improved: ["improvement", "enhancement", "change", "change request", "improved"],
  };

  // Conventional commit prefixes, like "feat(search): ...".
  const CONVENTIONAL = { feat: "new", feature: "new", fix: "fixed", bugfix: "fixed", hotfix: "fixed", perf: "improved",
    refactor: "internal", chore: "internal", ci: "internal", build: "internal", test: "internal", tests: "internal", docs: "internal", style: "internal" };

  // Words a customer may not follow. A line with one of these is flagged
  // so someone can rewrite it in plain words.
  const JARGON = ["api", "apis", "endpoint", "endpoints", "null", "nullpointer", "null pointer", "exception", "exceptions", "stack trace",
    "regex", "payload", "schema", "database", "db", "sql", "query", "queries", "cache", "caching", "backend", "back end", "frontend",
    "front end", "json", "xml", "500", "404", "timeout", "config", "configuration", "env", "deploy", "deployment", "sdk", "oauth",
    "token", "tokens", "css", "dom", "async", "race condition", "cron", "webhook", "webhooks", "component", "props", "npm", "uuid",
    "guid", "http", "https", "ssl", "tls", "dto", "orm", "microservice", "lambda", "repo", "branch", "merge", "staging", "prod",
    "refactor", "dependency", "pipeline", "stored procedure", "index", "idempotent", "serialization", "serialisation", "mutex", "thread"];

  // Words kept in capitals when a title is put in sentence case.
  const KEEP_CAPS = ["PDF", "CSV", "API", "URL", "SMS", "UI", "ID", "IDs", "FAQ", "VAT", "PIN", "QR", "SSO", "OK", "AM", "PM", "UK", "US", "EU", "iOS", "Android", "Excel"];

  // Leading verbs put into the past tense for a release note.
  const PAST = { add: "Added", adds: "Added", fix: "Fixed", fixes: "Fixed", improve: "Improved", improves: "Improved", update: "Updated",
    updates: "Updated", remove: "Removed", removes: "Removed", make: "Made", makes: "Made", change: "Changed", changes: "Changed",
    allow: "Allowed", show: "Showed", hide: "Hid", rename: "Renamed", support: "Supported", speed: "Sped", resolve: "Resolved",
    enable: "Enabled", introduce: "Introduced", create: "Created", simplify: "Simplified", reduce: "Reduced", redesign: "Redesigned" };

  // ---------------------------------------------------------------------------
  // Model

  function blankWork() {
    return { title: "", version: "", date: "", audience: "customers", showInternal: false, youCanNow: false, intro: "", items: [] };
  }

  function blankItem() {
    return { ref: "", original: "", type: "", category: "new", text: "", edited: true };
  }

  function normalizeItem(x) {
    const it = isObject(x) ? x : {};
    return {
      ref: text(it.ref, 40),
      original: text(it.original, 300),
      type: text(it.type, 40),
      category: CATEGORIES.includes(it.category) ? it.category : "new",
      text: text(it.text, 300),
      edited: it.edited === true,
    };
  }

  function normalize(x) {
    const w = isObject(x) ? x : {};
    return {
      title: text(w.title, 120),
      version: text(w.version, 40),
      date: /^\d{4}-\d{2}-\d{2}$/.test(w.date) ? w.date : "",
      audience: AUDIENCES.includes(w.audience) ? w.audience : "customers",
      showInternal: w.showInternal === true,
      youCanNow: w.youCanNow === true,
      intro: text(w.intro, 400),
      items: (Array.isArray(w.items) ? w.items : []).slice(0, MAX_ITEMS).map(normalizeItem),
    };
  }

  // ---------------------------------------------------------------------------
  // Reading titles

  // Pulls a ticket id off the front or end of a title.
  // "ABC-123 Fix login", "[ABC-123] Fix login", "#45 Fix login",
  // "Fix login (#45)", "Fix login - ABC-123".
  function extractRef(title) {
    let s = text(title, 300);
    let ref = "";
    const front = s.match(/^\[?\(?((?:[A-Z][A-Z0-9]{1,9}-\d+)|(?:#\d+)|(?:\d{3,}))\]?\)?\s*[:\-–|.]?\s+(.+)$/);
    if (front) {
      ref = front[1];
      s = front[2];
    } else {
      const back = s.match(/^(.+?)(?:\s+[-–|]\s+|\s*[[(]|\s+)((?:[A-Z][A-Z0-9]{1,9}-\d+)|(?:#\d+))[\])]?$/);
      if (back && back[1].trim()) {
        ref = back[2];
        s = back[1].trim();
      }
    }
    return { ref, rest: s };
  }

  // Removes team and area prefixes: "FE:", "BE -", "[API]", "(UI)",
  // "feat(search):", "Story:". Returns what it removed, too, because a
  // conventional commit prefix says which group the item belongs to.
  function stripPrefixes(title) {
    let s = text(title, 300);
    let hint = "";
    for (let i = 0; i < 4; i++) {
      const conv = s.match(/^([a-z]+)(?:\([^)]*\))?!?:\s*(.+)$/i);
      if (conv && CONVENTIONAL[conv[1].toLowerCase()]) {
        if (!hint) hint = CONVENTIONAL[conv[1].toLowerCase()];
        s = conv[2];
        continue;
      }
      const bracket = s.match(/^[[(][^\])]{1,20}[\])]\s*[:\-–]?\s*(.+)$/);
      if (bracket) {
        s = bracket[1];
        continue;
      }
      const tag = s.match(/^([A-Za-z][A-Za-z0-9 /&]{0,14}?)\s*:\s+(.+)$/);
      if (tag && (tag[1].length <= 4 || /^(story|task|bug|feature|epic|front ?end|back ?end|mobile|web|ios|android|ui|ux|api|db|infra|ops|docs?)$/i.test(tag[1]))) {
        s = tag[2];
        continue;
      }
      const dash = s.match(/^([A-Z]{2,4})\s+[-–]\s+(.+)$/);
      if (dash) {
        s = dash[2];
        continue;
      }
      break;
    }
    return { rest: s.trim(), hint };
  }

  function hasWord(s, word) {
    const esc = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`, "i").test(s);
  }

  function typeCategory(type) {
    const t = text(type, 40).toLowerCase().replace(/[_-]+/g, " ");
    if (!t) return "";
    for (const cat of ["fixed", "internal", "new", "improved"]) if (TYPES[cat].includes(t)) return cat;
    return "";
  }

  function wordCategory(title) {
    for (const cat of ["internal", "fixed", "new", "improved"]) if (WORDS[cat].some((w) => hasWord(title, w))) return cat;
    return "";
  }

  // The group for an item: the type column first, then a conventional
  // commit prefix, then the words in the title, then New.
  function classify(title, type) {
    const byType = typeCategory(type);
    if (byType) return { category: byType, why: "type" };
    const { rest, hint } = stripPrefixes(extractRef(title).rest);
    if (hint) return { category: hint, why: "prefix" };
    const byWord = wordCategory(rest);
    if (byWord) return { category: byWord, why: "words" };
    return { category: "new", why: "default" };
  }

  // ---------------------------------------------------------------------------
  // Rewriting

  function sentenceCase(s) {
    let out = text(s, 300);
    if (!out) return "";
    const letters = out.replace(/[^A-Za-z]/g, "");
    if (letters.length > 3 && letters === letters.toUpperCase()) out = out.toLowerCase();
    out = out.replace(/\b[A-Za-z]+\b/g, (w) => KEEP_CAPS.find((k) => k.toLowerCase() === w.toLowerCase()) || w);
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  function cleanTitle(title) {
    let s = stripPrefixes(extractRef(title).rest).rest;
    s = s.replace(/\s+/g, " ").replace(/[\s.;,:]+$/, "").replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
    return s;
  }

  // Turns a title into a reader-friendly line: no ticket id or prefix,
  // sentence case, a past-tense first verb, and a full stop. With
  // youCanNow, a New item that says who can do what reads
  // "You can now ...".
  function rewrite(title, category, opts) {
    const o = opts || {};
    let s = cleanTitle(title);
    if (!s) return "";
    const lower = s.toLowerCase();
    if (category === "new" && o.youCanNow) {
      const who = s.match(/^(?:allow|allows|let|lets|enable|enables)\s+(?:users?|customers?|people|admins?|you)\s+(?:to\s+)?(.+)$/i)
        || s.match(/^(?:users?|customers?|people|admins?|you)\s+can\s+(?:now\s+)?(.+)$/i)
        || s.match(/^(?:as an? [^,]+,\s*)?i\s+(?:want|can|need)\s+to\s+(.+?)(?:\s*,?\s*so that .*)?$/i);
      if (who) return `You can now ${lowerFirst(who[1])}.`;
      const add = s.match(/^(?:add|adds|added|introduce|introduces|new)\s+(.+)$/i);
      if (add) return `You can now use ${/^(a|an|the|your|my) /i.test(add[1]) ? "" : "the "}${lowerFirst(add[1])}.`;
      if (!/^you can now/i.test(s)) return `You can now ${lowerFirst(s)}.`;
    }
    const first = lower.split(/\s+/)[0];
    if (PAST[first]) {
      let rest = s.slice(first.length).trim();
      if (first === "speed" && /^up\b/i.test(rest)) rest = "up" + rest.slice(2);
      s = rest ? `${PAST[first]} ${rest}` : PAST[first];
    }
    s = sentenceCase(s);
    return /[.!?]$/.test(s) ? s : `${s}.`;
  }

  function lowerFirst(s) {
    const t = String(s).trim().replace(/[.!?]+$/, "");
    if (/^[A-Z]{2,}\b/.test(t) || KEEP_CAPS.some((k) => t.startsWith(k + " ") || t === k)) return t;
    return t.charAt(0).toLowerCase() + t.slice(1);
  }

  // The jargon words found in a line, so it can be flagged for a rewrite.
  function jargonIn(line) {
    const s = String(line || "");
    const found = [];
    for (const w of JARGON) if (hasWord(s, w) && !found.includes(w)) found.push(w);
    if (/[a-z][A-Z][a-z]/.test(s.replace(/\biOS\b/g, ""))) found.push("camelCase name");
    if (/\b\w+_\w+\b/.test(s)) found.push("code_name");
    if (/\b\w+\.\w+\(\)|`/.test(s)) found.push("code");
    return found;
  }

  // Whether a line should carry a "too technical" flag for this audience.
  function technicalFlags(item, audience) {
    if (audience !== "customers" || item.category === "internal") return [];
    return jargonIn(item.text);
  }

  // ---------------------------------------------------------------------------
  // Importing

  function splitRow(line, delim) {
    if (delim === "\t") return line.split("\t").map((c) => c.trim());
    const out = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"' && cur.trim() === "") {
        quoted = true;
        cur = "";
      } else if (ch === delim) {
        out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  const HEADS = {
    ref: ["id", "key", "issue key", "issue id", "ticket", "ticket id", "work item id", "number", "#", "ref", "reference"],
    title: ["title", "summary", "name", "description", "item", "work item", "subject", "story"],
    type: ["type", "issue type", "work item type", "kind", "category", "item type"],
  };

  function findColumns(cells) {
    const lower = cells.map((c) => c.toLowerCase().replace(/^\uFEFF/, "").trim());
    const pick = (names) => lower.findIndex((c) => names.includes(c));
    const cols = { ref: pick(HEADS.ref), title: pick(HEADS.title), type: pick(HEADS.type) };
    return cols.title >= 0 ? cols : null;
  }

  function detectDelimiter(lines) {
    const first = lines[0] || "";
    if (first.includes("\t")) return "\t";
    for (const d of [",", ";"]) {
      const head = splitRow(first, d);
      if (head.length > 1 && findColumns(head)) return d;
    }
    return "";
  }

  // Reads pasted text: rows from a backlog export with a header row (id,
  // title and type columns, tab or comma separated), or one item per line.
  function parseInput(raw, opts) {
    const o = opts || {};
    const notes = [];
    const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim());
    if (!lines.length) return { items: [], notes: ["There's nothing to read. Paste one item per line, or rows from a backlog export."] };
    const delim = detectDelimiter(lines);
    let rows;
    if (delim) {
      const head = splitRow(lines[0], delim);
      const cols = findColumns(head);
      if (cols) {
        rows = lines.slice(1).map((l, i) => {
          const c = splitRow(l, delim);
          return { line: i + 2, ref: cols.ref >= 0 ? c[cols.ref] || "" : "", title: c[cols.title] || "", type: cols.type >= 0 ? c[cols.type] || "" : "" };
        });
        notes.push(`Read ${count(rows.length, "row")} using the columns ${joinList([cols.ref >= 0 ? `“${head[cols.ref]}”` : "", `“${head[cols.title]}”`, cols.type >= 0 ? `“${head[cols.type]}”` : ""].filter(Boolean))}.`);
      } else {
        rows = lines.map((l, i) => {
          const c = splitRow(l, delim).filter(Boolean);
          return { line: i + 1, ref: "", title: c.length > 1 && /^([A-Z][A-Z0-9]*-\d+|#?\d+)$/.test(c[0]) ? c[1] : c.join(" "), type: "", lead: c[0] };
        }).map((r) => (r.title !== r.lead && r.lead ? { ...r, ref: r.lead } : r));
      }
    } else {
      rows = lines.map((l, i) => ({ line: i + 1, ref: "", title: l.replace(/^\s*(?:[-*•+]|\d+[.)]|\[[ xX]\])\s+/, ""), type: "" }));
    }
    const items = [];
    for (const r of rows) {
      if (!r.title.trim()) {
        notes.push(`Skipped line ${r.line}: it has no title.`);
        continue;
      }
      if (items.length >= MAX_ITEMS) {
        notes.push(`Only the first ${MAX_ITEMS} items were read.`);
        break;
      }
      items.push(makeItem(r.title, r.type, r.ref, o));
    }
    if (!items.length && !notes.length) notes.push("No items were found.");
    return { items, notes };
  }

  function makeItem(title, type, ref, opts) {
    const cat = classify(title, type).category;
    const own = extractRef(title).ref;
    return {
      ref: text(ref || own, 40),
      original: text(title, 300),
      type: text(type, 40),
      category: cat,
      text: rewrite(title, cat, opts),
      edited: false,
    };
  }

  // After a change of group or of the "You can now" choice, untouched lines
  // are rewritten; lines the user has edited are left alone.
  function setCategory(work, i, category) {
    const w = normalize(work);
    const it = w.items[i];
    if (!it || !CATEGORIES.includes(category)) return w;
    it.category = category;
    if (!it.edited && it.original) it.text = rewrite(it.original, category, w);
    return w;
  }

  function setText(work, i, value) {
    const w = normalize(work);
    if (!w.items[i]) return w;
    w.items[i].text = text(value, 300);
    w.items[i].edited = true;
    return w;
  }

  function resetText(work, i) {
    const w = normalize(work);
    const it = w.items[i];
    if (!it || !it.original) return w;
    it.text = rewrite(it.original, it.category, w);
    it.edited = false;
    return w;
  }

  function setYouCanNow(work, on) {
    const w = normalize(work);
    w.youCanNow = Boolean(on);
    w.items.forEach((it) => {
      if (!it.edited && it.original) it.text = rewrite(it.original, it.category, w);
    });
    return w;
  }

  function addItem(work, category) {
    const w = normalize(work);
    if (w.items.length >= MAX_ITEMS) return w;
    w.items.push({ ...blankItem(), category: CATEGORIES.includes(category) ? category : "new" });
    return w;
  }

  function removeItem(work, i) {
    const w = normalize(work);
    w.items.splice(i, 1);
    return w;
  }

  function moveItem(work, i, by) {
    const w = normalize(work);
    const j = i + by;
    if (i < 0 || j < 0 || i >= w.items.length || j >= w.items.length) return w;
    [w.items[i], w.items[j]] = [w.items[j], w.items[i]];
    return w;
  }

  // ---------------------------------------------------------------------------
  // Building the notes

  function includeInternal(work) {
    return work.audience === "team" || work.showInternal;
  }

  // The notes as sections in order. Empty lines and empty sections are left out.
  function sections(work) {
    const w = normalize(work);
    const internal = includeInternal(w);
    return CATEGORIES.filter((c) => c !== "internal" || internal).map((c) => ({
      category: c,
      label: LABEL[c],
      lines: w.items.filter((it) => it.category === c && it.text).map((it) => (w.audience === "team" && it.ref ? `${it.text} (${it.ref})` : it.text)),
    })).filter((s) => s.lines.length);
  }

  function hiddenCount(work) {
    const w = normalize(work);
    return includeInternal(w) ? 0 : w.items.filter((it) => it.category === "internal" && it.text).length;
  }

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function formatDate(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return "";
    return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  }

  function heading(work) {
    const w = normalize(work);
    const name = [w.title, w.version].filter(Boolean).join(" ");
    return name ? `What's new in ${name}` : "What's new";
  }

  function intro(work) {
    const w = normalize(work);
    if (w.intro) return w.intro;
    const date = formatDate(w.date);
    return date ? `Released ${date}.` : "";
  }

  function toMarkdown(work) {
    const out = [`# ${mdEscape(heading(work))}`];
    const i = intro(work);
    if (i) out.push("", mdEscape(i));
    for (const s of sections(work)) {
      out.push("", `## ${s.label}`, "");
      for (const l of s.lines) out.push(`- ${mdEscape(l)}`);
    }
    if (!sections(work).length) out.push("", "_Nothing to announce yet._");
    return out.join("\n") + "\n";
  }

  function toPlainText(work) {
    const head = heading(work);
    const out = [`Subject: ${head}`, "", "Hello,", ""];
    const i = intro(work);
    out.push(i ? `${i} Here's what changed.` : "Here's what changed.");
    for (const s of sections(work)) {
      out.push("", s.label.toUpperCase(), "");
      for (const l of s.lines) out.push(`  * ${l}`);
    }
    if (!sections(work).length) out.push("", "Nothing to announce yet.");
    out.push("", normalize(work).audience === "team" ? "Questions? Reply to this email." : "Thank you for using it. If anything looks wrong, just reply to this email.");
    return out.join("\n") + "\n";
  }

  function toHTML(work) {
    const out = [`<h2>${htmlEscape(heading(work))}</h2>`];
    const i = intro(work);
    if (i) out.push(`<p>${htmlEscape(i)}</p>`);
    for (const s of sections(work)) {
      out.push(`<h3>${htmlEscape(s.label)}</h3>`, "<ul>");
      for (const l of s.lines) out.push(`  <li>${htmlEscape(l)}</li>`);
      out.push("</ul>");
    }
    return out.join("\n") + "\n";
  }

  // Every item, shown or hidden, for a spreadsheet.
  function toCSV(work) {
    const w = normalize(work);
    const rows = [["Group", "Line", "Ticket", "Original title", "Type", "Shown", "Looks technical"]];
    for (const it of w.items) {
      const shown = it.text && (it.category !== "internal" || includeInternal(w));
      rows.push([LABEL[it.category], it.text, it.ref, it.original, it.type, shown ? "Yes" : "No", technicalFlags(it, w.audience).join("; ")]);
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function mdEscape(s) {
    return String(s).replace(/([\\`*_[\]<>|])/g, "\\$1");
  }

  function htmlEscape(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function counts(work) {
    const w = normalize(work);
    const c = { new: 0, improved: 0, fixed: 0, internal: 0, technical: 0 };
    for (const it of w.items) {
      c[it.category]++;
      if (technicalFlags(it, w.audience).length) c.technical++;
    }
    return c;
  }

  function summaryLine(work) {
    const w = normalize(work);
    if (!w.items.length) return "No items yet";
    const c = counts(w);
    const parts = [`${c.new} new`, `${c.improved} improved`, `${c.fixed} fixed`, `${c.internal} internal${includeInternal(w) ? "" : " (hidden)"}`];
    const tech = c.technical ? `, ${count(c.technical, "line")} to make less technical` : "";
    return `${parts.join(", ")}${tech}`;
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(work) {
    return JSON.stringify({ version: STORAGE_VERSION, work: normalize(work) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work) || !Array.isArray(data.work.items)) return null;
    return normalize(data.work);
  }

  function loadWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    if (raw === null || raw === undefined) return null;
    const work = parseWork(raw);
    if (!work) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return work;
  }

  function saveWork(storage, work) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(work));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(work) {
    return JSON.stringify(normalize(work)) === JSON.stringify(normalize(blankWork()));
  }

  // A sample turned into work: its pasted lines read by the same rules.
  function fromSample(sample) {
    const s = isObject(sample) ? sample : {};
    const w = normalize({ ...s.work, items: [] });
    w.items = parseInput(s.input || "", w).items;
    return w;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", work: fromSample(sample), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: fromSample(example), sampleId: example.id };
    return { from: "empty", work: blankWork(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function text(v, max) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 200);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function joinList(items) {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  return {
    CATEGORIES, LABEL, AUDIENCES, MAX_ITEMS, STORAGE_KEY, STORAGE_VERSION, JARGON,
    blankWork, blankItem, normalize, normalizeItem,
    extractRef, stripPrefixes, classify, typeCategory, wordCategory, sentenceCase, cleanTitle, rewrite, jargonIn, technicalFlags,
    splitRow, detectDelimiter, parseInput, makeItem,
    setCategory, setText, resetText, setYouCanNow, addItem, removeItem, moveItem,
    sections, hiddenCount, formatDate, heading, intro, toMarkdown, toPlainText, toHTML, toCSV, counts, summaryLine,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, fromSample, startingPoint,
    joinList, count,
  };
});
