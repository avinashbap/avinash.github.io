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
 *
 * Projects (see ../shared/workspace.js): the work is saved under the page's
 * project, workInfo(work) is its title and summary for My workspace,
 * commentItems(work) the groups and lines a comment can be about, and
 * pack(saved) the notes for the project pack.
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
  const TOOL_ID = "release-notes";
  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL_ID) : "avinashba.release-notes.v1";
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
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

  // Type column values from backlog tools. A user story, backlog item or
  // requirement is new work for the reader, so it's New; a sub-task is
  // internal, like a task.
  const TYPES = {
    fixed: ["bug", "defect", "fix", "issue", "incident", "hotfix", "problem"],
    internal: ["task", "sub task", "subtask", "chore", "tech debt", "technical debt", "spike", "refactor", "maintenance", "internal", "devops",
      "infrastructure", "test", "test case", "test plan", "test suite"],
    new: ["feature", "new", "new feature", "epic", "user story", "story", "product backlog item", "backlog item", "pbi", "requirement"],
    improved: ["improvement", "enhancement", "change", "change request", "improved"],
  };

  // Conventional commit prefixes, like "feat(search): ...".
  const CONVENTIONAL = { feat: "new", feature: "new", fix: "fixed", bugfix: "fixed", hotfix: "fixed", perf: "improved",
    refactor: "internal", chore: "internal", ci: "internal", build: "internal", test: "internal", tests: "internal", docs: "internal", style: "internal" };

  // Words a customer may not follow. A line with one of these is flagged
  // so someone can rewrite it in plain words. Everyday words that are only
  // technical in some phrases (merge, branch, query, index, thread,
  // component, token, pipeline, a number such as 500) are in PHRASES.
  const JARGON = ["api", "apis", "endpoint", "endpoints", "null", "nullpointer", "null pointer", "exception", "exceptions", "stack trace",
    "regex", "payload", "schema", "database", "db", "sql", "cache", "caching", "backend", "back end", "frontend",
    "front end", "json", "xml", "timeout", "config", "configuration", "env", "deploy", "deployment", "sdk", "oauth", "jwt",
    "css", "dom", "async", "race condition", "cron", "webhook", "webhooks", "props", "npm", "uuid",
    "guid", "http", "https", "ssl", "tls", "dto", "orm", "microservice", "lambda", "repo", "staging", "prod",
    "refactor", "dependency", "stored procedure", "idempotent", "serialization", "serialisation", "mutex", "reindex", "multithreading"];

  // Phrases that make an everyday word technical.
  const PHRASES = ["merge request", "merge conflict", "pull request", "feature branch", "git branch", "main branch", "master branch",
    "release branch", "sql query", "database query", "query string", "query parameter", "query param", "search index", "database index",
    "thread pool", "main thread", "thread safe", "thread safety", "access token", "auth token", "refresh token", "bearer token", "csrf token",
    "ui component", "react component", "component library", "build pipeline", "ci pipeline", "deployment pipeline", "release pipeline", "data pipeline"];

  // Words kept in capitals when a title is put in sentence case.
  const KEEP_CAPS = ["PDF", "CSV", "API", "URL", "SMS", "UI", "ID", "IDs", "FAQ", "VAT", "PIN", "QR", "SSO", "OK", "AM", "PM", "UK", "US", "EU", "iOS", "Android", "Excel"];

  // Leading verbs for a release note: [past tense, present tense]. Most
  // take the past tense (Fix becomes Fixed). A past tense of show, hide,
  // support, allow, let or display reads oddly ("Showed totals"), so those
  // say what the product does now: "Now shows totals".
  const VERBS = {
    add: ["Added", "adds"], fix: ["Fixed", "fixes"], improve: ["Improved", "improves"], update: ["Updated", "updates"],
    remove: ["Removed", "removes"], make: ["Made", "makes"], change: ["Changed", "changes"], rename: ["Renamed", "renames"],
    speed: ["Sped", "speeds"], resolve: ["Resolved", "resolves"], enable: ["Enabled", "enables"], introduce: ["Introduced", "introduces"],
    create: ["Created", "creates"], simplify: ["Simplified", "simplifies"], reduce: ["Reduced", "reduces"], redesign: ["Redesigned", "redesigns"],
    show: ["", "shows"], hide: ["", "hides"], support: ["", "supports"], allow: ["", "allows"], let: ["", "lets"], display: ["", "displays"],
  };
  // The same verbs written as "adds", "fixes", "shows" and so on.
  for (const forms of Object.values(VERBS)) if (!VERBS[forms[1]]) VERBS[forms[1]] = forms;

  // Short words that stay lower case in a Title Case title, so they don't
  // count when deciding whether a title is in Title Case.
  const SMALL_WORDS = ["with", "from", "into", "onto", "over", "when", "your", "that", "than", "this"];

  // ---------------------------------------------------------------------------
  // Model

  function blankWork() {
    return { title: "", version: "", date: "", audience: "customers", showInternal: false, youCanNow: false, intro: "", items: [] };
  }

  // notTechnical lists the flagged words someone said are fine for this
  // line, so a new technical word added later is still flagged.
  function blankItem() {
    return { ref: "", original: "", type: "", category: "new", text: "", edited: true, notTechnical: [] };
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
      notTechnical: (Array.isArray(it.notTechnical) ? it.notTechnical : []).slice(0, 20).map((w) => text(w, 40)).filter(Boolean),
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
  // "[12345] Fix login", "Fix login (#45)", "Fix login - ABC-123".
  // A bare number is part of the sentence ("2024 tax forms", "100 most
  // recent orders"); it's an id only in square brackets, or when it comes
  // from an id column.
  function extractRef(title) {
    let s = text(title, 300);
    let ref = "";
    const id = "[A-Z][A-Z0-9]{1,9}-\\d+";
    const front = s.match(new RegExp(`^(?:\\[(${id}|#?\\d+)\\]|\\((${id}|#\\d+)\\)|(${id}|#\\d+))\\s*[:\\-–|.]?\\s+(.+)$`));
    if (front) {
      ref = front[1] || front[2] || front[3];
      s = front[4];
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
    let out = untitle(text(s, 300));
    if (!out) return "";
    const letters = out.replace(/[^A-Za-z]/g, "");
    if (letters.length > 3 && letters === letters.toUpperCase()) out = out.toLowerCase();
    out = out.replace(/\b[A-Za-z]+\b/g, (w) => KEEP_CAPS.find((k) => k.toLowerCase() === w.toLowerCase()) || w);
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  // A title written in Title Case ("Add Order Tracking Page") has its
  // capitalised words put in lower case, apart from the first word and the
  // words in KEEP_CAPS. Short words, which Title Case often leaves in lower
  // case, and words in capitals (PDF) don't count when deciding.
  function isTitleCase(s) {
    const words = String(s).split(/\s+/).slice(1).map((w) => w.replace(/[^A-Za-z]/g, ""))
      .filter((w) => w.length > 3 && !SMALL_WORDS.includes(w.toLowerCase()) && w !== w.toUpperCase() && !KEEP_CAPS.includes(w));
    if (words.length < 2) return false;
    return words.filter((w) => /^[A-Z][a-z]/.test(w)).length / words.length >= 0.75;
  }

  function untitle(s) {
    const str = String(s);
    if (!isTitleCase(str)) return str;
    let first = true;
    return str.replace(/[A-Za-z][A-Za-z']*/g, (w) => {
      if (first) {
        first = false;
        return w;
      }
      return /^[A-Z][a-z']+$/.test(w) && !KEEP_CAPS.includes(w) ? w.toLowerCase() : w;
    });
  }

  function cleanTitle(title) {
    let s = stripPrefixes(extractRef(title).rest).rest;
    s = s.replace(/\s+/g, " ").replace(/[\s.;,:]+$/, "").replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
    return s;
  }

  // Turns a title into a reader-friendly line: no ticket id or prefix,
  // sentence case, a past-tense first verb (or "Now shows…" for show,
  // hide, support, allow, let and display), and a full stop. A second verb
  // joined by "and" takes the same tense. With youCanNow, a New item that
  // says who can do what reads "You can now ...".
  function rewrite(title, category, opts) {
    const o = opts || {};
    let s = untitle(cleanTitle(title));
    if (!s) return "";
    if (category === "new" && o.youCanNow) {
      const who = s.match(/^(?:allow|allows|let|lets|enable|enables)\s+(?:users?|customers?|people|admins?|you)\s+(?:to\s+)?(.+)$/i)
        || s.match(/^(?:users?|customers?|people|admins?|you)\s+can\s+(?:now\s+)?(.+)$/i)
        || s.match(/^(?:as an? [^,]+,\s*)?i\s+(?:want|can|need)\s+to\s+(.+?)(?:\s*,?\s*so that .*)?$/i);
      if (who) return `You can now ${lowerFirst(who[1])}.`;
      const add = s.match(/^(?:add|adds|added|introduce|introduces|new)\s+(.+)$/i);
      if (add) return `You can now use ${/^(a|an|the|your|my) /i.test(add[1]) ? "" : "the "}${lowerFirst(add[1])}.`;
      if (!/^you can now/i.test(s)) return `You can now ${lowerFirst(s)}.`;
    }
    const first = s.toLowerCase().split(/\s+/)[0];
    const verb = Object.prototype.hasOwnProperty.call(VERBS, first) ? VERBS[first] : null;
    if (verb) {
      let rest = s.slice(first.length).trim();
      if (first === "speed" && /^up\b/i.test(rest)) rest = "up" + rest.slice(2);
      const past = Boolean(verb[0]);
      rest = sameTense(rest, past);
      const lead = past ? verb[0] : `Now ${verb[1]}`;
      s = rest ? `${lead} ${rest}` : lead;
    }
    s = sentenceCase(s);
    return /[.!?]$/.test(s) ? s : `${s}.`;
  }

  // "Fix login and update the flow" becomes "Fixed login and updated the
  // flow". Only a known verb followed by a word such as "the" is changed,
  // so a noun after "and" ("and change requests") is left alone.
  function sameTense(rest, past) {
    return rest.replace(/\b(and|then)\s+([A-Za-z]+)(?=\s+(?:the|a|an|your|their|its|our|my|all|any|some|this|that|these|those|more|new)\b)/gi, (m, join, word) => {
      const v = Object.prototype.hasOwnProperty.call(VERBS, word.toLowerCase()) ? VERBS[word.toLowerCase()] : null;
      if (!v) return m;
      return `${join} ${past ? (v[0] ? v[0].toLowerCase() : `now ${v[1]}`) : v[1]}`;
    });
  }

  function lowerFirst(s) {
    const t = String(s).trim().replace(/[.!?]+$/, "");
    if (/^[A-Z]{2,}\b/.test(t) || KEEP_CAPS.some((k) => t.startsWith(k + " ") || t === k)) return t;
    return t.charAt(0).toLowerCase() + t.slice(1);
  }

  // The jargon words found in a line, so it can be flagged for a rewrite.
  // A number is only flagged as an error code ("500 error", "HTTP 404"), so
  // "orders over 500" is fine.
  function jargonIn(line) {
    const s = String(line || "");
    const found = [];
    for (const w of [...JARGON, ...PHRASES]) if (hasWord(s, w) && !found.includes(w)) found.push(w);
    const code = s.match(/\b(?:http|error|status|code)\s+([45]\d\d)\b|\b([45]\d\d)\s+(?:error|errors|status|response|page|code)\b/i);
    if (code) found.push(`${code[1] || code[2]} error`);
    if (/[a-z][A-Z][a-z]/.test(s.replace(/\biOS\b/g, ""))) found.push("camelCase name");
    if (/\b\w+_\w+\b/.test(s)) found.push("code_name");
    if (/\b\w+\.\w+\(\)|`/.test(s)) found.push("code");
    return found;
  }

  // Whether a line should carry a "too technical" flag for this audience.
  // Words someone marked as not technical for this line are left out.
  function technicalFlags(item, audience) {
    if (audience !== "customers" || item.category === "internal") return [];
    const ok = Array.isArray(item.notTechnical) ? item.notTechnical : [];
    return jargonIn(item.text).filter((w) => !ok.includes(w));
  }

  // "Not technical": the words flagged now are fine for this line.
  function markNotTechnical(work, i) {
    const w = normalize(work);
    const it = w.items[i];
    if (!it) return w;
    for (const word of jargonIn(it.text)) if (!it.notTechnical.includes(word)) it.notTechnical.push(word);
    it.notTechnical = it.notTechnical.slice(0, 20);
    return w;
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

  // Column names, best first: a Jira export has both Summary and
  // Description, and both Issue key and Issue id. Azure DevOps calls them
  // ID, Title and Work Item Type.
  const HEADS = {
    ref: ["issue key", "key", "id", "work item id", "ticket", "ticket id", "issue id", "ref", "reference", "number", "#"],
    title: ["title", "summary", "name", "work item", "item", "subject", "story", "requirement", "feature", "task", "description"],
    type: ["issue type", "work item type", "type", "item type", "kind", "category"],
    release: ["fix version", "fix versions", "version", "release", "target version"],
  };

  // This tool's own CSV (toCSV): every item with its group, its line as
  // edited, the ticket, the original title and the type. It reads back in
  // as the same items, edits and groups included.
  const OWN = { group: "group", line: "line", ref: "ticket", original: "original title", type: "type", notTechnical: "marked not technical" };

  // A column name as it's compared: lower case, no byte order mark, and
  // Jira's "Custom field (Story Points)" and "Fix Version/s" read as the
  // plain name.
  function headKey(cell) {
    return String(cell == null ? "" : cell).replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ")
      .replace(/^custom field\s*\((.*)\)$/, "$1").replace(/\/s\b/g, "").replace(/[\s:*]+$/, "");
  }

  function findColumns(cells) {
    const lower = cells.map(headKey);
    const pick = (names) => {
      for (const n of names) if (lower.includes(n)) return lower.indexOf(n);
      return -1;
    };
    if (lower.includes(OWN.group) && lower.includes(OWN.line)) {
      const own = {};
      for (const [k, name] of Object.entries(OWN)) own[k] = lower.indexOf(name);
      return { ref: own.ref, title: own.line, type: own.type, own };
    }
    const cols = { ref: pick(HEADS.ref), title: pick(HEADS.title), type: pick(HEADS.type) };
    const release = pick(HEADS.release);
    if (release >= 0) cols.release = release;
    return cols.title >= 0 ? cols : null;
  }

  // Splits pasted text into rows of cells. A quoted cell may hold the
  // delimiter, doubled quotes and line breaks, as in a CSV saved by Excel
  // or exported from Jira, so a multi-line Description stays one cell.
  // Each row keeps the line it starts on. If a quote is never closed, the
  // text is read line by line instead.
  function parseRows(raw, delim) {
    const s = String(raw == null ? "" : raw).replace(/\r\n?/g, "\n");
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    let line = 1;
    let rowLine = 1;
    const endRow = () => {
      row.push(cell.trim());
      if (row.some((c) => c !== "")) rows.push({ cells: row, line: rowLine });
      row = [];
      cell = "";
    };
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else {
          if (ch === "\n") line++;
          cell += ch;
        }
      } else if (ch === '"' && cell.trim() === "") {
        quoted = true;
        cell = "";
      } else if (ch === delim) {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\n") {
        endRow();
        line++;
        rowLine = line;
      } else cell += ch;
    }
    if (quoted) {
      return s.split("\n").map((l, i) => ({ cells: splitRow(l, delim), line: i + 1 })).filter((r) => r.cells.some((c) => c !== ""));
    }
    if (cell !== "" || row.length) endRow();
    return rows;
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
  // title and type columns, tab or comma separated), this tool's own CSV,
  // or one item per line. With a Fix Version (or Version, Release) column
  // that holds one value, that value comes back as release.
  function parseInput(raw, opts) {
    const o = opts || {};
    const notes = [];
    const all = String(raw || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const lines = all.split("\n").filter((l) => l.trim());
    if (!lines.length) return { items: [], notes: ["There's nothing to read. Paste one item per line, or rows from a backlog export."] };
    const delim = detectDelimiter(lines);
    let rows;
    let release = "";
    if (delim) {
      const table = parseRows(all, delim);
      const head = table[0].cells;
      const cols = findColumns(head);
      if (cols && cols.own) return readOwnCSV(table, cols.own, o);
      if (cols) {
        if (cols.release >= 0) {
          const values = [...new Set(table.slice(1).map((r) => text(r.cells[cols.release], 40)).filter(Boolean))];
          if (values.length === 1) release = values[0];
        }
        rows = table.slice(1).map((r) => {
          const c = r.cells;
          return { line: r.line, ref: cols.ref >= 0 ? c[cols.ref] || "" : "", title: c[cols.title] || "", type: cols.type >= 0 ? c[cols.type] || "" : "" };
        });
        notes.push(`Read ${count(rows.length, "row")} using the columns ${joinList([cols.ref >= 0 ? `“${head[cols.ref]}”` : "", `“${head[cols.title]}”`, cols.type >= 0 ? `“${head[cols.type]}”` : ""].filter(Boolean))}.`);
      } else {
        rows = table.map((r) => {
          const c = r.cells.filter(Boolean);
          return { line: r.line, ref: "", title: c.length > 1 && /^([A-Z][A-Z0-9]*-\d+|#?\d+)$/.test(c[0]) ? c[1] : c.join(" "), type: "", lead: c[0] };
        }).map((r) => (r.title !== r.lead && r.lead ? { ...r, ref: r.lead } : r));
      }
    } else {
      rows = all.split("\n").map((l, i) => ({ line: i + 1, ref: "", title: l.replace(/^\s*(?:[-*•+]|\d+[.)]|\[[ xX]\])\s+/, ""), type: "", raw: l }))
        .filter((r) => r.raw.trim());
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
    return release ? { items, notes, release } : { items, notes };
  }

  // This tool's CSV read back in: each row's group, line, ticket, original
  // title, type and the words marked not technical come back as they were.
  // A line differs from what the rules would write when it was edited, so
  // it's kept as typed. Shown and Looks technical are worked out again.
  function readOwnCSV(table, cols, opts) {
    const get = (r, k) => (cols[k] >= 0 ? unguard(r.cells[cols[k]] || "") : "");
    const byLabel = {};
    for (const c of CATEGORIES) {
      byLabel[LABEL[c].toLowerCase()] = c;
      byLabel[c] = c;
    }
    const notes = [];
    const items = [];
    for (const r of table.slice(1)) {
      const line = text(get(r, "line"), 300);
      const original = text(get(r, "original"), 300);
      if (!line && !original) {
        notes.push(`Skipped line ${r.line}: it has no text.`);
        continue;
      }
      if (items.length >= MAX_ITEMS) {
        notes.push(`Only the first ${MAX_ITEMS} items were read.`);
        break;
      }
      const type = text(get(r, "type"), 40);
      const category = byLabel[get(r, "group").trim().toLowerCase()] || classify(original || line, type).category;
      const auto = original ? rewrite(original, category, opts) : "";
      items.push(normalizeItem({
        ref: get(r, "ref"),
        original,
        type,
        category,
        text: line,
        edited: !original || line !== auto,
        notTechnical: get(r, "notTechnical").split(/\s*;\s*/).filter(Boolean),
      }));
    }
    notes.unshift(`Read ${count(items.length, "item")} from a Release Notes Formatter CSV, with their groups and edits.`);
    return { items, notes };
  }

  // A leading apostrophe was added on export so a spreadsheet doesn't run
  // the cell as a formula; it comes off again here.
  function unguard(v) {
    return String(v).replace(/^'(?=[=+\-@])/, "");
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
      notTechnical: [],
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

  // "Add new items": keeps every line there is and adds only the items that
  // aren't there yet. An item is already there when its ticket id matches,
  // or its title or line matches another one's, ignoring case and
  // punctuation.
  function addNewItems(work, items) {
    const w = normalize(work);
    const key = (s) => text(s, 300).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const refs = new Set();
    const seen = new Set();
    const remember = (it) => {
      if (it.ref) refs.add(it.ref.toLowerCase());
      for (const k of [key(it.original), key(it.text)]) if (k) seen.add(k);
    };
    w.items.forEach(remember);
    let added = 0;
    let duplicates = 0;
    let over = 0;
    for (const raw of Array.isArray(items) ? items : []) {
      const it = normalizeItem(raw);
      const dup = (it.ref && refs.has(it.ref.toLowerCase())) || [key(it.original), key(it.text)].some((k) => k && seen.has(k));
      if (dup) duplicates++;
      else if (w.items.length >= MAX_ITEMS) over++;
      else {
        w.items.push(it);
        remember(it);
        added++;
      }
    }
    return { work: w, added, duplicates, over };
  }

  function removeItem(work, i) {
    const w = normalize(work);
    w.items.splice(i, 1);
    return w;
  }

  // Lines show in the notes by group, so a line moves past the lines of
  // other groups to swap with the next line of its own group. Moving it
  // past a line of another group would change nothing in the notes.
  function moveTarget(work, i, by) {
    const items = work && Array.isArray(work.items) ? work.items : [];
    const it = items[i];
    if (!it || !by) return -1;
    let j = i + by;
    while (j >= 0 && j < items.length && items[j].category !== it.category) j += by;
    return j >= 0 && j < items.length ? j : -1;
  }

  function moveItem(work, i, by) {
    const w = normalize(work);
    const j = moveTarget(w, i, by);
    if (j < 0) return w;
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

  // level is the heading level of the title (1 by default); the groups are
  // one level below it. The project pack uses 3.
  function toMarkdown(work, level) {
    const top = "#".repeat(level >= 1 && level <= 5 ? Math.round(level) : 1);
    const out = [`${top} ${mdEscape(heading(work))}`];
    const i = intro(work);
    if (i) out.push("", mdEscape(i));
    for (const s of sections(work)) {
      out.push("", `${top}# ${s.label}`, "");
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

  // A whole web page around the snippet, for the HTML download.
  function toHTMLDocument(work) {
    return ["<!doctype html>", '<html lang="en">', "<head>", '<meta charset="utf-8">', `<title>${htmlEscape(heading(work))}</title>`, "</head>", "<body>",
      toHTML(work).trimEnd(), "</body>", "</html>"].join("\n") + "\n";
  }

  // "Copy formatted" puts both of these on the clipboard. Word, Outlook,
  // Confluence, Jira and Teams paste the HTML with its headings and
  // bullets; anything else gets the plain text.
  function toClipboardHTML(work) {
    return toHTML(work);
  }

  function toClipboardText(work) {
    const out = [heading(work)];
    const i = intro(work);
    if (i) out.push("", i);
    for (const s of sections(work)) {
      out.push("", s.label);
      for (const l of s.lines) out.push(`- ${l}`);
    }
    if (!sections(work).length) out.push("", "Nothing to announce yet.");
    return out.join("\n") + "\n";
  }

  // What the Download button saves for each format. The CSV starts with a
  // byte order mark so Excel reads its accents and dashes as UTF-8.
  const FILES = {
    md: { make: toMarkdown, ext: "md", type: "text/markdown;charset=utf-8" },
    txt: { make: toPlainText, ext: "txt", type: "text/plain;charset=utf-8" },
    html: { make: toHTMLDocument, ext: "html", type: "text/html;charset=utf-8" },
    csv: { make: (w) => `﻿${toCSV(w)}`, ext: "csv", type: "text/csv;charset=utf-8" },
  };

  function exportFile(work, format) {
    const f = FILES[format] || FILES.md;
    const w = normalize(work);
    const name = [w.title, w.version].join(" ").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "release-notes";
    return { text: f.make(w), type: f.type, name: `${name}.${f.ext}` };
  }

  // Every item, shown or hidden, for a spreadsheet. It pastes back in as the
  // same items: Marked not technical keeps the words someone said were fine.
  const CSV_COLUMNS = ["Group", "Line", "Ticket", "Original title", "Type", "Shown", "Looks technical", "Marked not technical"];

  function toCSV(work) {
    const w = normalize(work);
    const rows = [CSV_COLUMNS];
    for (const it of w.items) {
      const shown = it.text && (it.category !== "internal" || includeInternal(w));
      rows.push([LABEL[it.category], it.text, it.ref, it.original, it.type, shown ? "Yes" : "No", technicalFlags(it, w.audience).join("; "), it.notTechnical.join("; ")]);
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
    return workFrom(data);
  }

  // The work in a value as it's stored ({ version, work }), already parsed:
  // from storage, a project file or a share link, so untrusted. Returns the
  // work, or null when it isn't release notes this version can read.
  function workFrom(data) {
    try {
      if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work) || !Array.isArray(data.work.items)) return null;
      return normalize(data.work);
    } catch (e) {
      return null;
    }
  }

  // What's saved under the key, as text, or null when nothing is.
  function rawWork(storage) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" ? raw : null;
    } catch (e) {
      return null;
    }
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

  // The saved work, when there is some that isn't blank.
  function savedWork(storage) {
    const saved = loadWork(storage);
    return saved && !isBlankWork(saved) ? saved : null;
  }

  // Before a changed sample is saved over it, the saved work is copied to
  // BACKUP_KEY. Returns that work, or null when there was nothing to keep.
  function backupWork(storage) {
    const saved = savedWork(storage);
    if (!saved) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(saved));
    } catch (e) {
      // The work is still on the Undo list in the page.
    }
    return saved;
  }

  // A sample turned into work: its pasted lines read by the same rules. Its
  // release date is given as days from today (dateIn), so it's always recent.
  function fromSample(sample, today) {
    const s = isObject(sample) ? sample : {};
    const work = { ...s.work };
    if (typeof work.dateIn === "number") work.date = addDays(isoDay(today) || todayString(), work.dateIn);
    const w = normalize({ ...work, items: [] });
    w.items = parseInput(s.input || "", w).items;
    return w;
  }

  // Shared work from a #share= link (the value it carries, as stored) wins;
  // then a #sample=<id> link; then saved work; then the default sample as a
  // worked example. Saved work that can't be read opens as an empty list
  // ("damaged"), so the page can say so, not as the example.
  function startingPoint(hash, storage, samples, defaultId, today, shared) {
    const fromLink = shared === undefined || shared === null ? null : workFrom(shared);
    if (fromLink) return { from: "shared", work: fromLink, sampleId: null };
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", work: fromSample(sample, today), sampleId: sample.id };
    const raw = rawWork(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", work: blankWork(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: fromSample(example, today), sampleId: example.id };
    return { from: "empty", work: blankWork(), sampleId: null };
  }

  function isoDay(v) {
    const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return "";
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.toISOString().slice(0, 10) === v ? v : "";
  }

  function addDays(iso, n) {
    return new Date(Date.parse(`${iso}T00:00:00Z`) + Math.round(Number(n) || 0) * 86400000).toISOString().slice(0, 10);
  }

  // Today on this computer, as YYYY-MM-DD.
  function todayString(d) {
    const x = d instanceof Date ? d : new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments (see ../shared/workspace.js)

  // The release's name and a short count for My workspace:
  // "Customer portal 2.4", "10 lines: 4 new, 2 improved, 2 fixed, 2 internal".
  function workInfo(work) {
    const w = normalize(work);
    const title = [w.title, w.version].filter(Boolean).join(" ");
    if (!w.items.length) return { title, summary: "No lines yet" };
    const c = counts(w);
    const parts = CATEGORIES.filter((k) => c[k]).map((k) => `${c[k]} ${k}`);
    const summary = `${count(w.items.length, "line")}: ${parts.join(", ")}`;
    return { title, summary: summary.length > 60 ? `${summary.slice(0, 59)}…` : summary };
  }

  // What a comment can be about: each group, then each line with words in
  // it. A line's id comes from its ticket, or its original title (its text
  // when it was added by hand), so a comment stays with its line when lines
  // are moved or edited. index is where the line is now (-1 for a group).
  function commentItems(work) {
    const w = normalize(work);
    const out = CATEGORIES.map((c) => ({ id: `group:${c}`, label: `The ${LABEL[c]} group`, index: -1, group: c }));
    const seen = new Map();
    w.items.forEach((it, i) => {
      const words = it.text || it.original;
      if (!words) return;
      let id = (it.ref ? `ref:${it.ref}` : `line:${it.original || it.text}`).toLowerCase().slice(0, 190);
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      if (n > 1) id = `${id}~${n}`;
      out.push({ id, label: it.ref ? `${words} (${it.ref})` : words, index: i, group: it.category });
    });
    return out;
  }

  // The notes for the project pack, as they'd be published: the heading,
  // the opening line and each group, with a line on any internal items left
  // out. saved is the value stored for this tool (untrusted). Returns
  // { title, markdown }, or null when there are no lines. Never throws.
  function pack(saved) {
    try {
      const w = workFrom(saved);
      if (!w || !w.items.length) return null;
      let markdown = toMarkdown(w, 3);
      const hidden = hiddenCount(w);
      if (hidden) markdown += `\n_${count(hidden, "internal line")} ${hidden === 1 ? "is" : "are"} left out for customers._\n`;
      return { title: workInfo(w).title, markdown };
    } catch (e) {
      return null;
    }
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
    CATEGORIES, LABEL, AUDIENCES, MAX_ITEMS, TOOL_ID, STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION, JARGON, PHRASES,
    blankWork, blankItem, normalize, normalizeItem,
    extractRef, stripPrefixes, classify, typeCategory, wordCategory, sentenceCase, isTitleCase, untitle, cleanTitle, rewrite,
    jargonIn, technicalFlags, markNotTechnical,
    splitRow, parseRows, detectDelimiter, headKey, findColumns, parseInput, readOwnCSV, makeItem, CSV_COLUMNS,
    setCategory, setText, resetText, setYouCanNow, addItem, addNewItems, removeItem, moveTarget, moveItem,
    sections, hiddenCount, formatDate, heading, intro, toMarkdown, toPlainText, toHTML, toHTMLDocument, toClipboardHTML, toClipboardText,
    toCSV, exportFile, counts, summaryLine,
    openStorage, serializeWork, parseWork, workFrom, rawWork, loadWork, saveWork, isBlankWork, savedWork, backupWork, fromSample, startingPoint, todayString, addDays,
    workInfo, commentItems, pack,
    joinList, count,
  };
});
