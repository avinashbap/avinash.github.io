/*
 * The roadmap model, the checks, the exports and saving in this browser.
 * Pure functions with no DOM.
 *
 * A roadmap is:
 *   { name: "",
 *     themes: [{ id: "t1", name: "Faster self-service" }],
 *     items:  [{ title: "Online returns", column: "now", theme: "t1",
 *                outcome: "customers can return an order without calling us",
 *                confidence: "high" }] }
 * column is "now", "next" or "later". theme is a theme id or "".
 * confidence is "high", "medium" or "low". outcome is stored without the
 * leading "so that".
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

  const STORAGE_KEY = "avinashba.roadmap.v1";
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
    return { name: text(src.name, 120), themes, items };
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

  function toCSV(map) {
    const m = normalize(map);
    const rows = [["Column", "Theme", "Item", "Outcome", "Confidence"]];
    const b = board(m);
    for (const c of COLUMNS) {
      for (const it of b[c]) {
        rows.push([COLUMN_LABEL[c], it.theme ? themeLabel(m, it.theme) : "", it.title || itemLabel(m, it.index), withSoThat(it.outcome), cap(it.confidence)]);
      }
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toMarkdown(map, options) {
    const m = normalize(map);
    const grouped = Boolean(options && options.grouped);
    const md = (s) => String(s).replace(/([\\`*_[\]|<>#])/g, "\\$1").replace(/\r?\n/g, " ");
    const lines = [`# ${md(m.name || "Roadmap")}`, ""];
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
      lines.push(`## ${COLUMN_LABEL[c]}`, "");
      if (!b[c].length) {
        lines.push("_Nothing here yet._", "");
        continue;
      }
      if (grouped) {
        for (const g of groupByTheme(m, b[c])) {
          lines.push(`### ${md(g.label)}`, "");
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
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.roadmap)) return null;
    if (!Array.isArray(data.roadmap.themes) || !Array.isArray(data.roadmap.items)) return null;
    return normalize(data.roadmap);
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

  function isBlankWork(map) {
    return JSON.stringify(normalize(map)) === JSON.stringify(normalize(blankRoadmap()));
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", roadmap: normalize(sample.roadmap), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", roadmap: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", roadmap: normalize(example.roadmap), sampleId: example.id };
    return { from: "empty", roadmap: blankRoadmap(), sampleId: null };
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
    MAX_THEMES, MAX_ITEMS, PALETTE_SIZE, STORAGE_KEY, STORAGE_VERSION,
    blankRoadmap, column, confidence, outcomeText, normalize,
    addTheme, removeTheme, moveTheme, addItem, removeItem, moveItem, setItem,
    isUsed, themeOf, themeLabel, themeSlot, itemLabel, withSoThat,
    board, groupByTheme, looksLikeFeatureList, describesOutput, check, summaryLine, columnCounts,
    toCSV, toMarkdown,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
  };
});
