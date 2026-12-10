/*
 * The roadmap model, the checks, the exports and saving in this browser.
 * Pure functions with no DOM.
 *
 * A roadmap is:
 *   { name: "",
 *     themes: [{ id: "t1", name: "Faster self-service" }],
 *     items:  [{ title: "Online returns", column: "now", theme: "t1",
 *                outcome: "customers can return an order without calling us",
 *                confidence: "high" }],
 *     grouped: false }
 * column is "now", "next" or "later". theme is a theme id or "".
 * grouped is the "Group by theme" choice for the board and the Markdown,
 * saved with the roadmap so the export reads the same after a reload.
 * confidence is "high", "medium" or "low". outcome is stored without the
 * leading "so that".
 *
 * Importing rows (pasted, opened from a CSV, or sent by another tool) uses
 * ../shared/import.js for reading the text and matching the columns:
 *   IMPORT_FIELDS, columnFromStatus(value), importRecords(map, records, mode)
 *   fromHandoff(saved, payload)   an "Item,Column,Theme,Outcome" CSV sent
 *                                 by another tool, such as Prioritization
 *
 * Projects (see ../shared/workspace.js): workInfo(map) is the title and
 * summary for My workspace, commentItems(map) the themes and items a comment
 * can be about, and pack(saved) the roadmap for the project pack.
 *
 * Runs in the browser (window.Roadmap) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Roadmap = Object.assign(root.Roadmap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const COLUMNS = ["now", "next", "later"];
  const COLUMN_LABEL = { now: "Now", next: "Next", later: "Later" };
  const COLUMN_HINT = {
    now: "Being worked on, or starting very soon",
    next: "Coming up once Now is done",
    later: "Ideas we want, but haven't shaped yet",
  };
  const CONFIDENCE = ["high", "medium", "low"];
  const CONFIDENCE_LABEL = { high: "High confidence", medium: "Medium confidence", low: "Low confidence" };
  const DEFAULTS = { maxNow: 5 };
  const MAX_THEMES = 8;
  const MAX_ITEMS = 200;
  const PALETTE_SIZE = 8;

  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key("roadmap") : "avinashba.roadmap.v1";
  const BACKUP_KEY = STORAGE_KEY + ".backup";
  const STORAGE_VERSION = 1;

  // Words that start a piece of work rather than a result. An outcome that
  // starts with one of these usually describes the feature again.
  const OUTPUT_VERBS = [
    "add", "adding", "build", "building", "create", "creating", "implement", "implementing",
    "develop", "developing", "ship", "shipping", "release", "releasing", "launch", "launching",
    "deliver", "delivering", "integrate", "integrating", "migrate", "migrating", "deploy", "deploying",
    "set up", "setup", "install", "installing", "rebuild", "redesign", "refactor", "upgrade", "introduce",
    "we add", "we build", "we ship", "we launch", "we release",
  ];

  // ---------------------------------------------------------------------------
  // Model

  function blankRoadmap() {
    return {
      name: "",
      themes: [{ id: "t1", name: "" }],
      items: [{ title: "", column: "now", theme: "t1", outcome: "", confidence: "medium" }],
      grouped: false,
    };
  }

  function column(v) {
    const s = String(v == null ? "" : v).trim().toLowerCase();
    return COLUMNS.includes(s) ? s : "later";
  }

  function confidence(v) {
    const s = String(v == null ? "" : v).trim().toLowerCase();
    if (s === "h" || s === "hi") return "high";
    if (s === "m" || s === "med") return "medium";
    if (s === "l" || s === "lo") return "low";
    return CONFIDENCE.includes(s) ? s : "medium";
  }

  // "so that customers can..." and "So that: ..." both become "customers can...".
  function outcomeText(v) {
    return text(v, 300).replace(/^so\s+that\b[\s:,.-]*/i, "").trim();
  }

  function normalize(input) {
    const src = isObject(input) ? input : {};
    const themes = [];
    const seen = new Set();
    for (const t of Array.isArray(src.themes) ? src.themes : []) {
      if (themes.length >= MAX_THEMES) break;
      if (!isObject(t)) continue;
      let id = String(t.id == null ? "" : t.id).replace(/[^\w-]/g, "").slice(0, 20);
      if (!id || seen.has(id)) id = nextThemeId({ themes }, seen);
      seen.add(id);
      themes.push({ id, name: text(t.name, 80) });
    }
    const ids = new Set(themes.map((t) => t.id));
    const items = [];
    for (const it of Array.isArray(src.items) ? src.items : []) {
      if (items.length >= MAX_ITEMS) break;
      if (!isObject(it)) continue;
      const theme = String(it.theme == null ? "" : it.theme);
      items.push({
        title: text(it.title, 160),
        column: column(it.column),
        theme: ids.has(theme) ? theme : "",
        outcome: outcomeText(it.outcome),
        confidence: confidence(it.confidence),
      });
    }
    // Saved roadmaps from before the choice was kept have no grouped field.
    return { name: text(src.name, 120), themes, items, grouped: src.grouped === true };
  }

  function nextThemeId(map, extra) {
    const used = new Set((map.themes || []).map((t) => t.id));
    if (extra) for (const x of extra) used.add(x);
    let n = 1;
    while (used.has(`t${n}`)) n++;
    return `t${n}`;
  }

  function addTheme(map, name) {
    const m = normalize(map);
    if (m.themes.length >= MAX_THEMES) return m;
    m.themes.push({ id: nextThemeId(m), name: text(name, 80) });
    return m;
  }

  // Items in a removed theme keep their place, with no theme.
  function removeTheme(map, index) {
    const m = normalize(map);
    const gone = m.themes[index];
    if (!gone) return m;
    m.themes.splice(index, 1);
    for (const it of m.items) if (it.theme === gone.id) it.theme = "";
    return m;
  }

  function moveTheme(map, index, by) {
    const m = normalize(map);
    const to = index + by;
    if (!m.themes[index] || to < 0 || to >= m.themes.length) return m;
    const [t] = m.themes.splice(index, 1);
    m.themes.splice(to, 0, t);
    return m;
  }

  function addItem(map, fields) {
    const m = normalize(map);
    if (m.items.length >= MAX_ITEMS) return m;
    const f = isObject(fields) ? fields : {};
    m.items.push(normalize({
      themes: m.themes,
      items: [{ column: "now", theme: m.themes.length ? m.themes[0].id : "", confidence: "medium", ...f }],
    }).items[0]);
    return m;
  }

  function removeItem(map, index) {
    const m = normalize(map);
    if (m.items[index]) m.items.splice(index, 1);
    return m;
  }

  function moveItem(map, index, by) {
    const m = normalize(map);
    const to = index + by;
    if (!m.items[index] || to < 0 || to >= m.items.length) return m;
    const [it] = m.items.splice(index, 1);
    m.items.splice(to, 0, it);
    return m;
  }

  function setItem(map, index, field, value) {
    const m = normalize(map);
    if (!m.items[index] || !["title", "column", "theme", "outcome", "confidence"].includes(field)) return m;
    m.items[index][field] = value;
    return normalize(m);
  }

  function isUsed(item) {
    return Boolean(item && (item.title || item.outcome));
  }

  function themeOf(map, id) {
    return (map.themes || []).find((t) => t.id === id) || null;
  }

  function themeIndex(map, id) {
    return (map.themes || []).findIndex((t) => t.id === id);
  }

  function themeLabel(map, id) {
    const i = themeIndex(map, id);
    if (i < 0) return "No theme";
    return map.themes[i].name || `Theme ${i + 1}`;
  }

  // A colour slot for each theme, by its place in the list. The page always
  // shows the theme name next to the colour, so colour is never the only cue.
  function themeSlot(map, id) {
    const i = themeIndex(map, id);
    return i < 0 ? 0 : (i % PALETTE_SIZE) + 1;
  }

  function itemLabel(map, index) {
    const it = map.items[index];
    return (it && it.title) || `Item ${index + 1}`;
  }

  function withSoThat(outcome) {
    return outcome ? `so that ${outcome}` : "";
  }

  // ---------------------------------------------------------------------------
  // The board: the items in each column, in list order, optionally grouped
  // by theme (themes in their list order, then items with no theme).

  function board(map) {
    const m = normalize(map);
    const cols = {};
    for (const c of COLUMNS) cols[c] = [];
    m.items.forEach((it, i) => {
      if (isUsed(it)) cols[it.column].push({ ...it, index: i });
    });
    return cols;
  }

  function groupByTheme(map, cards) {
    const m = normalize(map);
    const groups = [];
    for (const t of m.themes) {
      const list = cards.filter((c) => c.theme === t.id);
      if (list.length) groups.push({ theme: t.id, label: themeLabel(m, t.id), cards: list });
    }
    const loose = cards.filter((c) => !c.theme);
    if (loose.length) groups.push({ theme: "", label: "No theme", cards: loose });
    return groups;
  }

  // ---------------------------------------------------------------------------
  // Checks

  function looksLikeFeatureList(title) {
    const t = String(title || "");
    const parts = t.split(/\s*(?:,|;|\/|\+|&|\band\b)\s*/i).filter((p) => p.trim());
    return parts.length >= 3;
  }

  function describesOutput(outcome, title) {
    const o = String(outcome || "").trim().toLowerCase();
    if (!o) return false;
    if (title && o === String(title).trim().toLowerCase()) return true;
    return OUTPUT_VERBS.some((v) => o === v || o.startsWith(v + " "));
  }

  function check(map, options) {
    const m = normalize(map);
    const opts = { ...DEFAULTS, ...(isObject(options) ? options : {}) };
    const issues = [];
    const byItem = m.items.map(() => []);
    const used = m.items.map((it, i) => ({ it, i })).filter((x) => isUsed(x.it));
    const add = (issue, itemIndexes) => {
      issues.push(issue);
      for (const i of itemIndexes || []) byItem[i].push(issue);
    };

    for (const { it, i } of used) {
      const label = itemLabel(m, i);
      const where = `${label} (${COLUMN_LABEL[it.column]})`;
      if (!it.title) {
        add({ level: "warning", kind: "no-title", item: i, title: `Item ${i + 1} has no name`,
          text: "Give it a short name, so people can talk about it." }, [i]);
      }
      if (!it.outcome) {
        add({ level: "warning", kind: "no-outcome", item: i, title: `${where} has no outcome`,
          text: "Say what changes for people when it's done: “so that …”. Without it, the roadmap is just a list of features." }, [i]);
      } else if (describesOutput(it.outcome, it.title)) {
        add({ level: "warning", kind: "output-outcome", item: i, title: `The outcome of ${label} describes the work, not the result`,
          text: `“so that ${it.outcome}” says what will be built. Say what will be better for customers or the business instead.` }, [i]);
      }
      if (looksLikeFeatureList(it.title)) {
        add({ level: "info", kind: "feature-list", item: i, title: `${label} reads like a list of features`,
          text: "Several things in one name. Split them into separate items, or name the one problem they solve together." }, [i]);
      }
      if (it.title && !it.theme && m.themes.length) {
        add({ level: "info", kind: "no-theme", item: i, title: `${label} has no theme`,
          text: "Link it to a theme, so it's clear which goal it serves." }, [i]);
      }
      if (it.column === "now" && it.confidence === "low") {
        add({ level: "info", kind: "low-now", item: i, title: `${label} is in Now with low confidence`,
          text: "Work in Now should be well understood. Find out more first, or move it to Next." }, [i]);
      }
    }

    const nowItems = used.filter((x) => x.it.column === "now");
    if (nowItems.length > opts.maxNow) {
      add({ level: "warning", kind: "too-many-now", title: `${nowItems.length} items in Now`,
        text: `More than ${opts.maxNow} at once usually means nothing finishes. Move the least urgent ones to Next.` });
    }

    m.themes.forEach((t, ti) => {
      const name = t.name || `Theme ${ti + 1}`;
      const mine = used.filter((x) => x.it.theme === t.id);
      if (!mine.length) {
        add({ level: "info", kind: "empty-theme", theme: t.id, title: `${name} has no items`,
          text: "Add something for it, or remove the theme if it's no longer a goal." });
      } else if (!mine.some((x) => x.it.column !== "later")) {
        add({ level: "warning", kind: "idle-theme", theme: t.id, title: `${name} has nothing in Now or Next`,
          text: "Everything for this goal is in Later, so nothing is moving it forward. Bring one item forward, or say it's paused." });
      }
      if (!t.name && mine.length) {
        add({ level: "info", kind: "unnamed-theme", theme: t.id, title: `Theme ${ti + 1} has no name`,
          text: "Name the goal, for example “Fewer support calls”." });
      }
    });

    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level]);
    return { issues, byItem, counted: used.length, now: nowItems.length };
  }

  // The id of the field to fix for a check: the item's name, outcome, theme
  // or confidence, or the theme's name. Checks about the whole roadmap
  // (too many in Now) have none.
  const ISSUE_FIELD = { "no-outcome": "outcome", "output-outcome": "outcome", "no-theme": "theme", "low-now": "confidence" };

  function issueTarget(map, issue) {
    if (!issue) return null;
    if (typeof issue.item === "number") return ISSUE_FIELD[issue.kind] ? `item-${issue.item}-${ISSUE_FIELD[issue.kind]}` : `item-${issue.item}`;
    if (issue.theme) {
      const i = themeIndex(normalize(map), issue.theme);
      return i < 0 ? null : `theme-${i}`;
    }
    return null;
  }

  function summaryLine(result) {
    if (!result.counted) return "Nothing to check yet";
    const warn = result.issues.filter((x) => x.level !== "info").length;
    const notes = result.issues.length - warn;
    if (!result.issues.length) return "All clear";
    const parts = [];
    if (warn) parts.push(count(warn, "thing") + " to fix");
    if (notes) parts.push(count(notes, "note"));
    return parts.join(", ");
  }

  function columnCounts(map) {
    const b = board(map);
    const out = {};
    for (const c of COLUMNS) out[c] = b[c].length;
    return out;
  }

  // ---------------------------------------------------------------------------
  // Exports

  // One row per item on the board, Now first, with a header row. The CSV,
  // the tab-separated copy and the formatted copy's table all use these.
  function exportRows(map) {
    const m = normalize(map);
    const rows = [["Column", "Theme", "Item", "Outcome", "Confidence"]];
    const b = board(m);
    for (const c of COLUMNS) {
      for (const it of b[c]) {
        rows.push([COLUMN_LABEL[c], it.theme ? themeLabel(m, it.theme) : "", it.title || itemLabel(m, it.index), withSoThat(it.outcome), cap(it.confidence)]);
      }
    }
    return rows;
  }

  function toCSV(map) {
    return exportRows(map).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  function guardFormula(v) {
    const s = String(v);
    return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  }

  function csvCell(v) {
    const s = guardFormula(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // Tab-separated rows for the clipboard, so Excel pastes into columns.
  function toTSV(map) {
    return exportRows(map).map((r) => r.map((v) => guardFormula(String(v).replace(/[\t\r\n]+/g, " "))).join("\t")).join("\r\n") + "\r\n";
  }

  function esc(v) {
    return String(v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  // The roadmap as a small HTML fragment for pasting into Word, Outlook,
  // Confluence, Jira or Teams: the name, then Now, Next and Later, each a
  // list of items (under theme headings when grouped). Every piece of text
  // is escaped, so nothing typed can become markup.
  function toHTML(map, options) {
    const m = normalize(map);
    const grouped = options && typeof options.grouped === "boolean" ? options.grouped : m.grouped;
    const b = board(m);
    const out = [`<h2>${esc(m.name || "Roadmap")}</h2>`];
    if (m.themes.some((t) => t.name)) {
      out.push(`<p><strong>Themes:</strong> ${m.themes.map((t, i) => esc(t.name || `Theme ${i + 1}`)).join(", ")}</p>`);
    }
    const li = (it, showTheme) => {
      const bits = [];
      if (showTheme) bits.push(it.theme ? themeLabel(m, it.theme) : "No theme");
      bits.push(`${cap(it.confidence)} confidence`);
      const so = it.outcome ? `, ${esc(withSoThat(it.outcome))}` : " (no outcome yet)";
      return `<li><strong>${esc(it.title || itemLabel(m, it.index))}</strong>${so}. <em>${esc(bits.join(", "))}</em></li>`;
    };
    for (const c of COLUMNS) {
      out.push(`<h3>${COLUMN_LABEL[c]}</h3>`);
      if (!b[c].length) {
        out.push("<p><em>Nothing here yet.</em></p>");
      } else if (grouped) {
        for (const g of groupByTheme(m, b[c])) out.push(`<h4>${esc(g.label)}</h4>`, `<ul>${g.cards.map((it) => li(it, false)).join("")}</ul>`);
      } else {
        out.push(`<ul>${b[c].map((it) => li(it, true)).join("")}</ul>`);
      }
    }
    return out.join("\n") + "\n";
  }

  // options: grouped (default: the roadmap's own choice), level (the name's
  // heading level, default 1; columns and themes go one and two below it)
  // and title (false leaves the name out, for the project pack).
  function toMarkdown(map, options) {
    const m = normalize(map);
    const o = isObject(options) ? options : {};
    const grouped = typeof o.grouped === "boolean" ? o.grouped : m.grouped;
    const level = Number.isInteger(o.level) && o.level >= 1 && o.level <= 4 ? o.level : 1;
    const hashes = (n) => "#".repeat(Math.min(6, n));
    const md = (s) => String(s).replace(/([\\`*_[\]|<>#])/g, "\\$1").replace(/\r?\n/g, " ");
    const lines = o.title === false ? [] : [`${hashes(level)} ${md(m.name || "Roadmap")}`, ""];
    const named = m.themes.filter((t) => t.name);
    if (named.length) {
      lines.push("**Themes:** " + m.themes.map((t, i) => md(t.name || `Theme ${i + 1}`)).join(", "), "");
    }
    const b = board(m);
    const line = (it, showTheme) => {
      const bits = [];
      if (showTheme) bits.push(it.theme ? themeLabel(m, it.theme) : "No theme");
      bits.push(`${cap(it.confidence)} confidence`);
      const so = it.outcome ? `, ${md(withSoThat(it.outcome))}` : " (no outcome yet)";
      return `- **${md(it.title || itemLabel(m, it.index))}**${so}. _${md(bits.join(", "))}_`;
    };
    for (const c of COLUMNS) {
      lines.push(`${hashes(level + 1)} ${COLUMN_LABEL[c]}`, "");
      if (!b[c].length) {
        lines.push("_Nothing here yet._", "");
        continue;
      }
      if (grouped) {
        for (const g of groupByTheme(m, b[c])) {
          lines.push(`${hashes(level + 2)} ${md(g.label)}`, "");
          for (const it of g.cards) lines.push(line(it, false));
          lines.push("");
        }
      } else {
        for (const it of b[c]) lines.push(line(it, true));
        lines.push("");
      }
    }
    return lines.join("\n").replace(/\n+$/, "\n");
  }

  // ---------------------------------------------------------------------------
  // Importing rows

  const TOOL_ID = "roadmap";

  // The columns the import panel looks for. A Jira or Azure DevOps status
  // can stand in for the column; an epic or parent can stand in for the
  // theme.
  const IMPORT_FIELDS = [
    { key: "title", label: "Item", required: true },
    { key: "status", label: "Column or status", aliases: ["column", "status", "state", "now next later", "horizon", "timeframe"] },
    // Jira's Parent and Epic Link columns hold keys such as "CP-12", not
    // names, so only the named ones stand in for a theme.
    { key: "theme", label: "Theme", aliases: ["theme", "goal", "parent summary", "epic name", "epic", "initiative"] },
    { key: "outcome", label: "Outcome", aliases: ["outcome", "so that", "benefit", "expected outcome", "result"] },
    { key: "confidence", label: "Confidence", aliases: ["confidence", "certainty"] },
  ];

  // Tracker statuses and the column they mean. Done, closed or removed work
  // isn't on a roadmap, so it's left out.
  const STATUS_WORDS = {
    now: ["now", "in progress", "doing", "active", "in development", "in dev", "development", "in review", "review",
      "code review", "in test", "in testing", "testing", "in qa", "qa", "committed", "started", "building"],
    next: ["next", "to do", "todo", "selected", "selected for development", "ready", "ready for development", "ready for dev",
      "new", "approved", "planned", "up next", "reopened", "refined"],
    later: ["later", "backlog", "product backlog", "open", "proposed", "idea", "ideas", "someday", "parked", "on hold",
      "future", "icebox", "draft", "funnel"],
    done: ["done", "closed", "removed", "completed", "complete", "resolved", "released", "shipped", "cancelled", "canceled",
      "won't do", "wont do", "rejected", "abandoned"],
  };
  const STATUS = {};
  for (const [col, words] of Object.entries(STATUS_WORDS)) for (const w of words) STATUS[w] = col;

  // "now", "next", "later" or "done"; "" for a blank; null when it isn't a
  // column or status this knows.
  function columnFromStatus(value) {
    const v = unguard(value).toLowerCase().replace(/[’`]/g, "'").replace(/[-_/]+/g, " ").replace(/[.!:]+$/, "").replace(/\s+/g, " ").trim();
    if (!v) return "";
    if (STATUS[v]) return STATUS[v];
    if (/\b(done|closed|complete|completed|removed|cancell?ed|rejected)\b/.test(v)) return "done";
    if (/\b(progress|doing|active|review|testing|development)\b/.test(v)) return "now";
    if (/\b(to ?do|ready|selected|next)\b/.test(v)) return "next";
    if (/\b(backlog|later|idea|ideas|someday|hold)\b/.test(v)) return "later";
    return null;
  }

  // High, Medium and Low as words, letters, numbers 1 to 3 or percentages.
  // Anything else is medium.
  function readConfidence(value) {
    const s = unguard(value).trim().toLowerCase().replace(/\s+confidence$/, "");
    if (!s) return "medium";
    if (CONFIDENCE.includes(s) || ["h", "hi", "m", "med", "l", "lo"].includes(s)) return confidence(s);
    const Imp = importer();
    const level = Imp ? Imp.readLevel(s, 3) : null;
    return level === 3 ? "high" : level === 1 ? "low" : "medium";
  }

  // The CSV export puts an apostrophe before a value starting with =, +, -
  // or @, so a spreadsheet doesn't run it. Reading the CSV back takes it off.
  function unguard(v) {
    const s = String(v == null ? "" : v);
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // Adds records ({ title, status, theme, outcome, confidence }) to the
  // roadmap, or replaces its items with them. Themes are matched by name,
  // and new names become new themes while there's room. Add never removes
  // anything but empty rows; on a blank roadmap the empty starter theme
  // goes too. Returns { roadmap, added, done, dropped, noRoom, unknown,
  // newThemes }: done items left out, rows that didn't fit, items whose
  // theme didn't fit, and the statuses that weren't recognised.
  function importRecords(map, records, mode) {
    const m = normalize(map);
    const base = isBlankWork(m) ? { ...m, themes: [], items: [] } : { ...m, items: mode === "replace" ? [] : m.items.filter(isUsed) };
    const byName = new Map();
    for (const t of base.themes) if (t.name && !byName.has(t.name.toLowerCase())) byName.set(t.name.toLowerCase(), t.id);
    const res = { added: 0, done: 0, dropped: 0, noRoom: 0, unknown: [], newThemes: [] };
    for (const rec of Array.isArray(records) ? records : []) {
      if (!isObject(rec)) continue;
      const title = text(unguard(rec.title), 160);
      const outcome = outcomeText(unguard(rec.outcome));
      if (!title && !outcome) continue;
      const col = columnFromStatus(rec.status);
      if (col === "done") {
        res.done++;
        continue;
      }
      if (base.items.length >= MAX_ITEMS) {
        res.dropped++;
        continue;
      }
      if (col === null) {
        const raw = text(rec.status, 40);
        if (!res.unknown.includes(raw)) res.unknown.push(raw);
      }
      let theme = "";
      const themeName = text(unguard(rec.theme), 80);
      if (themeName && themeName.toLowerCase() !== "no theme") {
        const key = themeName.toLowerCase();
        if (byName.has(key)) theme = byName.get(key);
        else if (base.themes.length < MAX_THEMES) {
          theme = nextThemeId(base);
          base.themes.push({ id: theme, name: themeName });
          byName.set(key, theme);
          res.newThemes.push(themeName);
        } else res.noRoom++;
      }
      base.items.push({ title, column: col || "later", theme, outcome, confidence: readConfidence(rec.confidence) });
      res.added++;
    }
    return { roadmap: normalize(base), ...res };
  }

  // What an import did besides adding items, as sentences for the page.
  function importNotes(res) {
    const out = [];
    if (res.done) out.push(`${count(res.done, "done item")} ${res.done === 1 ? "was" : "were"} left out.`);
    if (res.newThemes && res.newThemes.length) out.push(`New ${res.newThemes.length === 1 ? "theme" : "themes"}: ${res.newThemes.join(", ")}.`);
    if (res.unknown && res.unknown.length) out.push(`${res.unknown.map((u) => `“${u}”`).join(", ")} ${res.unknown.length === 1 ? "isn't a column or status" : "aren't columns or statuses"} this knows, so ${res.unknown.length === 1 ? "it went" : "they went"} to Later.`);
    if (res.noRoom) out.push(`A roadmap can have up to ${MAX_THEMES} themes, so ${count(res.noRoom, "item")} ${res.noRoom === 1 ? "has" : "have"} no theme.`);
    if (res.dropped) out.push(`${count(res.dropped, "row")} didn't fit: a roadmap can have up to ${MAX_ITEMS} items.`);
    return out;
  }

  // The shared reader, in the browser or in Node.
  function importer() {
    const g = typeof globalThis !== "undefined" ? globalThis : {};
    if (g.AvinashImport) return g.AvinashImport;
    if (typeof module === "object" && module.exports && typeof require === "function") {
      try {
        return require("../../shared/import.js");
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  // Reads delimited text into records with the import fields.
  function readRows(textValue) {
    const Imp = importer();
    if (!Imp) return [];
    const table = Imp.parseTable(textValue);
    const guess = Imp.guessColumns(table.rows[0] || [], IMPORT_FIELDS);
    return Imp.toRecords(table, guess.map, guess.hasHeader, IMPORT_FIELDS).records;
  }

  // Adds the items another tool sent (format "csv": Item, Column, Theme,
  // Outcome) to the saved roadmap. When nothing is saved, or only a blank
  // roadmap is, they become the whole roadmap, named after the sender's
  // title. Returns importRecords' result with fresh, or null when the
  // payload isn't one this tool reads.
  function fromHandoff(saved, payload) {
    if (!isObject(payload) || payload.format !== "csv") return null;
    const fresh = !saved || isBlankWork(saved);
    let base = saved ? normalize(saved) : blankRoadmap();
    if (fresh) {
      const title = isObject(payload.data) && typeof payload.data.title === "string" ? payload.data.title : "";
      base = { name: text(title, 120), themes: [], items: [], grouped: base.grouped };
    }
    return { ...importRecords(base, readRows(payload.text), "add"), fresh };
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

  function serializeWork(map) {
    return JSON.stringify({ version: STORAGE_VERSION, roadmap: normalize(map) });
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

  // The roadmap in a saved value that's already been read: what's stored,
  // or what a share link or project file carries. null when it isn't one.
  function workFrom(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.roadmap)) return null;
    if (!Array.isArray(data.roadmap.themes) || !Array.isArray(data.roadmap.items)) return null;
    return normalize(data.roadmap);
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
    const map = parseWork(raw);
    if (!map) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return map;
  }

  function saveWork(storage, map) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(map));
      return true;
    } catch (e) {
      return false;
    }
  }

  // The "Group by theme" choice alone doesn't make a roadmap.
  function isBlankWork(map) {
    const m = { ...normalize(map), grouped: false };
    return JSON.stringify(m) === JSON.stringify(normalize(blankRoadmap()));
  }

  // Copies non-blank saved work to the backup key, so a sample that becomes
  // the person's work never loses what they had. Returns that saved work, or
  // null when there's none. Never throws.
  function backupWork(storage) {
    const saved = loadWork(storage);
    if (!saved || isBlankWork(saved)) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(saved));
    } catch (e) {
      // The Undo step still has it.
    }
    return saved;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example. Saved work that can't be read opens
  // as an empty roadmap ("damaged"), so the page can say so, not as the
  // example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", roadmap: normalize(sample.roadmap), sampleId: sample.id };
    const raw = rawWork(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", roadmap: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", roadmap: blankRoadmap(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", roadmap: normalize(example.roadmap), sampleId: example.id };
    return { from: "empty", roadmap: blankRoadmap(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments (see ../shared/workspace.js)

  // The roadmap's name and a short count for My workspace:
  // "9 items in 3 themes, 3 in Now".
  function workInfo(map) {
    const m = normalize(map);
    const n = m.items.filter(isUsed).length;
    const themes = m.themes.filter((t) => t.name || m.items.some((it) => isUsed(it) && it.theme === t.id)).length;
    let summary = "No items yet";
    if (n) {
      summary = count(n, "item");
      if (themes) summary += ` in ${count(themes, "theme")}`;
      summary += `, ${columnCounts(m).now} in Now`;
    }
    return { title: m.name, summary };
  }

  // The themes and items a comment can be about. A theme's id is its own
  // ("theme:t1"); an item's comes from its name, so a comment stays with it
  // when the list is reordered. index is where it is now.
  function commentItems(map) {
    const m = normalize(map);
    const out = m.themes.map((t, i) => ({ id: `theme:${t.id}`, label: `Theme: ${t.name || `Theme ${i + 1}`}`, kind: "theme", index: i }));
    const seen = new Map();
    m.items.forEach((it, i) => {
      if (!isUsed(it)) return;
      let id = (it.title ? `item:${it.title.toLowerCase()}` : `row:${i + 1}`).slice(0, 190);
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      if (n > 1) id = `${id}~${n}`;
      out.push({ id, label: `${itemLabel(m, i)} (${COLUMN_LABEL[it.column]})`, kind: "item", index: i });
    });
    return out;
  }

  // The roadmap for the project pack: the themes, then Now, Next and Later
  // (### headings, themes as #### when grouped), then what the checks found.
  // saved is the value stored for this tool (untrusted). Returns { title,
  // markdown }, or null when there's nothing to show. Never throws.
  function pack(saved) {
    try {
      const m = workFrom(saved);
      if (!m || isBlankWork(m)) return null;
      const result = check(m);
      const checks = result.counted ? `Checks: ${summaryLine(result)}.\n` : "";
      return { title: m.name, markdown: `${toMarkdown(m, { level: 2, title: false })}\n${checks}`.replace(/\n{3,}/g, "\n\n") };
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // The board as a picture: an SVG string of the name, the theme key and the
  // three columns, drawn from the model (not the page) so it looks the same
  // on every screen. Every piece of text is escaped and long text wraps; the
  // height grows with the tallest column. image.js turns it into a PNG.

  // The page's theme colours (styles.css .theme-0 to .theme-8).
  const THEME_COLOURS = ["#6B7385", "#23508A", "#1F6E43", "#9B2C24", "#6A3D8F", "#8A5300", "#0F6670", "#A3305E", "#3F4A5C"];
  const COLUMN_EDGE = { now: "#1D2433", next: "#596173", later: "#BFD0E6" };
  const SVG_FONT = "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";
  const LETTERS = "ABCDEFGH";

  // Splits text into lines of at most max characters, at spaces where it
  // can; a word longer than a line is cut.
  function wrapText(value, max) {
    const limit = Math.max(1, Math.floor(max) || 1);
    const words = text(value, 2000).split(" ").filter(Boolean);
    const lines = [];
    let line = "";
    for (let w of words) {
      while (w.length > limit) {
        if (line) { lines.push(line); line = ""; }
        lines.push(w.slice(0, limit));
        w = w.slice(limit);
      }
      if (!w) continue;
      if (!line) line = w;
      else if (line.length + 1 + w.length <= limit) line += ` ${w}`;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines;
  }

  function boardSvg(map) {
    const m = normalize(map);
    const cols = board(m);
    const PAD = 24;
    const COL_W = 300;
    const GAP = 16;
    const CARD_PAD = 10;
    const EDGE = 5;
    const width = PAD * 2 + COL_W * 3 + GAP * 2;
    const textW = COL_W - 24 - EDGE - CARD_PAD * 2;
    // Rough character widths for a sans-serif font, kept on the safe side.
    const chars = (size, bold) => Math.floor(textW / (size * (bold ? 0.6 : 0.54)));
    const out = [];
    const t = (x, y, value, attrs) => out.push(`<text x="${x}" y="${y}"${attrs ? ` ${attrs}` : ""}>${esc(value)}</text>`);

    let y = PAD + 22;
    const nameLines = wrapText(m.name || "Roadmap", Math.floor((width - PAD * 2) / 12));
    nameLines.forEach((line, i) => t(PAD, y + i * 28, line, 'font-size="22" font-weight="700" fill="#1D2433"'));
    y += (nameLines.length - 1) * 28 + 14;

    // Theme key: a coloured letter and the name, wrapping onto new rows.
    if (m.themes.length) {
      y += 12;
      let x = PAD;
      const rowH = 26;
      t(x, y + 13, "Themes:", 'font-size="13" font-weight="700" fill="#596173"');
      x += 64;
      m.themes.forEach((th, i) => {
        const label = themeLabel(m, th.id).slice(0, 60);
        const w = 26 + label.length * 7 + 18;
        if (x + w > width - PAD && x > PAD + 64) { x = PAD + 64; y += rowH; }
        out.push(`<rect x="${x}" y="${y}" width="18" height="18" rx="3" fill="${THEME_COLOURS[themeSlot(m, th.id)]}"/>`);
        t(x + 9, y + 13, LETTERS[i] || "", 'font-size="11" font-weight="700" fill="#FFFFFF" text-anchor="middle"');
        t(x + 24, y + 13, label, 'font-size="13" fill="#1D2433"');
        x += w;
      });
      y += rowH;
    }
    const top = y + 10;

    const badge = (x, yy, themeId) => {
      const i = themeIndex(m, themeId);
      out.push(`<rect x="${x}" y="${yy}" width="16" height="16" rx="3" fill="${THEME_COLOURS[themeId ? themeSlot(m, themeId) : 0]}"/>`);
      t(x + 8, yy + 12, i < 0 ? "–" : LETTERS[i] || "", 'font-size="10" font-weight="700" fill="#FFFFFF" text-anchor="middle"');
    };

    // Each column is drawn into its own list first, so the backgrounds can
    // all be as tall as the tallest one.
    const bodies = [];
    let bottom = top;
    COLUMNS.forEach((c, ci) => {
      const body = [];
      const x0 = PAD + ci * (COL_W + GAP);
      const cx = x0 + 12;
      const ct = (x, yy, value, attrs) => body.push(`<text x="${x}" y="${yy}"${attrs ? ` ${attrs}` : ""}>${esc(value)}</text>`);
      let cy = top + 4 + 26;
      const over = c === "now" && cols[c].length > DEFAULTS.maxNow;
      ct(cx, cy, COLUMN_LABEL[c], 'font-size="18" font-weight="700" fill="#1D2433"');
      ct(cx + COLUMN_LABEL[c].length * 12 + 12, cy, String(cols[c].length), `font-size="15" ${over ? 'font-weight="700" fill="#9B2C24"' : 'fill="#596173"'}`);
      for (const line of wrapText(COLUMN_HINT[c], Math.floor((COL_W - 24) / 6.6))) {
        cy += 17;
        ct(cx, cy, line, 'font-size="12" fill="#596173"');
      }
      cy += 14;

      const drawCard = (it, showTheme) => {
        const lines = [];
        if (showTheme) lines.push({ kind: "theme", text: themeLabel(m, it.theme) });
        for (const l of wrapText(it.title || `Item ${it.index + 1}`, chars(14, true))) lines.push({ kind: "title", text: l });
        if (it.outcome) {
          for (const l of wrapText(withSoThat(it.outcome), chars(13, false))) lines.push({ kind: "outcome", text: l });
        } else {
          lines.push({ kind: "missing", text: "No outcome yet" });
        }
        lines.push({ kind: "conf", text: `${{ high: "●●●", medium: "●●○", low: "●○○" }[it.confidence]} ${CONFIDENCE_LABEL[it.confidence]}` });
        const lh = { theme: 20, title: 19, outcome: 18, missing: 18, conf: 20 };
        const h = CARD_PAD * 2 + lines.reduce((s, l) => s + lh[l.kind], 0);
        const colour = THEME_COLOURS[it.theme ? themeSlot(m, it.theme) : 0];
        body.push(`<rect x="${cx}" y="${cy}" width="${COL_W - 24}" height="${h}" rx="4" fill="#FFFFFF" stroke="#E1E5EB"/>`);
        body.push(`<rect x="${cx}" y="${cy}" width="${EDGE}" height="${h}" fill="${colour}"/>`);
        const tx = cx + EDGE + CARD_PAD;
        let ly = cy + CARD_PAD;
        for (const l of lines) {
          ly += lh[l.kind];
          if (l.kind === "theme") {
            const before = out.length;
            badge(tx, ly - 15, it.theme);
            body.push(...out.splice(before));
            ct(tx + 22, ly - 3, l.text.slice(0, 40), 'font-size="12" font-weight="600" fill="#596173"');
          } else if (l.kind === "title") ct(tx, ly - 4, l.text, 'font-size="14" font-weight="700" fill="#1D2433"');
          else if (l.kind === "outcome") ct(tx, ly - 4, l.text, 'font-size="13" font-style="italic" fill="#1D2433"');
          else if (l.kind === "missing") ct(tx, ly - 4, l.text, 'font-size="13" font-style="italic" fill="#9B2C24"');
          else ct(tx, ly - 4, l.text, `font-size="12" fill="${it.confidence === "low" ? "#9B2C24" : "#596173"}"`);
        }
        cy += h + 8;
      };

      if (!cols[c].length) {
        cy += 16;
        ct(cx, cy, "Nothing here yet.", 'font-size="13" font-style="italic" fill="#596173"');
        cy += 8;
      } else if (m.grouped) {
        for (const g of groupByTheme(m, cols[c])) {
          cy += 4;
          const before = out.length;
          badge(cx, cy, g.theme);
          body.push(...out.splice(before));
          ct(cx + 22, cy + 13, g.label.slice(0, 40), 'font-size="13" font-weight="700" fill="#1D2433"');
          cy += 24;
          for (const it of g.cards) drawCard(it, false);
          cy += 4;
        }
      } else {
        for (const it of cols[c]) drawCard(it, true);
      }
      bottom = Math.max(bottom, cy + 6);
      bodies.push({ x0, c, body });
    });

    const colH = bottom - top;
    for (const { x0, c, body } of bodies) {
      out.push(`<rect x="${x0}" y="${top}" width="${COL_W}" height="${colH}" rx="4" fill="#F4F6F9" stroke="#E1E5EB"/>`);
      out.push(`<rect x="${x0}" y="${top}" width="${COL_W}" height="4" fill="${COLUMN_EDGE[c]}"/>`);
      out.push(...body);
    }
    const height = Math.ceil(bottom + PAD);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${SVG_FONT}">` +
      `<rect width="${width}" height="${height}" fill="#FFFFFF"/>${out.join("")}</svg>`;
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function text(v, max) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 200);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function cap(s) {
    return s ? s[0].toUpperCase() + s.slice(1) : "";
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  return {
    COLUMNS, COLUMN_LABEL, COLUMN_HINT, CONFIDENCE, CONFIDENCE_LABEL, DEFAULTS,
    MAX_THEMES, MAX_ITEMS, PALETTE_SIZE, STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION,
    blankRoadmap, column, confidence, outcomeText, normalize,
    addTheme, removeTheme, moveTheme, addItem, removeItem, moveItem, setItem,
    isUsed, themeOf, themeLabel, themeSlot, itemLabel, withSoThat,
    board, groupByTheme, looksLikeFeatureList, describesOutput, check, issueTarget, summaryLine, columnCounts,
    exportRows, toCSV, toTSV, toHTML, esc, toMarkdown, wrapText, boardSvg,
    TOOL_ID, IMPORT_FIELDS, STATUS_WORDS, columnFromStatus, readConfidence, unguard, importRecords, importNotes, readRows, fromHandoff,
    openStorage, serializeWork, parseWork, workFrom, rawWork, loadWork, saveWork, isBlankWork, backupWork, startingPoint,
    workInfo, commentItems, pack,
  };
});
