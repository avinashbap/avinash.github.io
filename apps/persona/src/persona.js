/*
 * The persona model, the checks, the exports and saving in this browser.
 * Pure functions with no DOM.
 *
 * A set is:
 *   { name: "", personas: [persona, ...] }
 * A persona is:
 *   { label, role, basedOn, quote, context,
 *     goals: [], frustrations: [], tasks: [], tools: [], behaviours: [],
 *     says: [], thinks: [], does: [], feels: [], pains: [], gains: [] }
 * Every list holds short lines of text.
 *
 * Runs in the browser (window.Persona) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Persona = Object.assign(root.Persona || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TEXT_FIELDS = ["label", "role", "basedOn", "quote", "context"];
  const PROFILE_LISTS = ["goals", "frustrations", "tasks", "tools", "behaviours"];
  const QUADRANTS = ["says", "thinks", "does", "feels"];
  const EXTRA = ["pains", "gains"];
  const MAP_LISTS = QUADRANTS.concat(EXTRA);
  const LISTS = PROFILE_LISTS.concat(MAP_LISTS);
  const TITLES = {
    label: "Name", role: "Role", basedOn: "Based on", quote: "Quote", context: "Context",
    goals: "Goals", frustrations: "Frustrations", tasks: "Tasks", tools: "Tools used", behaviours: "Behaviours",
    says: "Says", thinks: "Thinks", does: "Does", feels: "Feels", pains: "Pains", gains: "Gains",
  };
  const MAX_PERSONAS = 12;
  const MAX_ITEMS = 40;
  const MAX_TEXT = 400;

  const STORAGE_KEY = "avinashba.persona.v1";
  const STORAGE_VERSION = 1;

  // Words that describe a thing to build rather than an outcome a person wants.
  const FEATURE_WORDS = [
    "dashboard", "app", "apps", "button", "screen", "feature", "portal", "widget", "chatbot", "bot",
    "notification", "notifications", "dropdown", "popup", "pop-up", "filter", "filters", "export",
    "integration", "api", "plugin", "tab", "menu", "page", "website", "report", "reports", "tool", "login",
    "checkbox", "form", "search bar", "ai", "alert", "alerts",
  ];
  const STOP = new Set(("a an the and or but to of in on for with at by from into than then that this these those it its is are was were be been " +
    "i me my we our you your they them their he she his her not no can cant cannot dont do does did have has had get gets got " +
    "very too so just only also more less much many some any all every each when what which who how why where while about " +
    "want wants need needs like would could should will make makes able feel feels being out up off over again still way").split(" "));

  // ---------------------------------------------------------------------------
  // Model

  function blankPersona(n) {
    const p = { label: n ? `Persona ${n}` : "", role: "", basedOn: "", quote: "", context: "" };
    for (const k of LISTS) p[k] = [];
    return p;
  }

  function blankSet() {
    return { name: "", personas: [blankPersona(1)] };
  }

  function text(v, max) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || MAX_TEXT);
  }

  // A list typed in a box, one item per line. Bullets and numbering are dropped.
  function toLines(value) {
    const raw = Array.isArray(value) ? value : String(value == null ? "" : value).split(/\r?\n/);
    return raw.map((x) => text(String(x == null ? "" : x).replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, "")))
      .filter(Boolean).slice(0, MAX_ITEMS);
  }

  function fromLines(list) {
    return (Array.isArray(list) ? list : []).join("\n");
  }

  function normalizePersona(p) {
    const src = isObject(p) ? p : {};
    const out = {};
    for (const k of TEXT_FIELDS) out[k] = text(src[k], k === "label" ? 80 : MAX_TEXT);
    for (const k of LISTS) out[k] = toLines(src[k]);
    return out;
  }

  function normalize(set) {
    const s = isObject(set) ? set : {};
    const personas = (Array.isArray(s.personas) ? s.personas : []).slice(0, MAX_PERSONAS).map(normalizePersona);
    return { name: text(s.name, 120), personas };
  }

  function addPersona(set) {
    const s = normalize(set);
    if (s.personas.length >= MAX_PERSONAS) return s;
    s.personas.push(blankPersona(s.personas.length + 1));
    return s;
  }

  function removePersona(set, i) {
    const s = normalize(set);
    if (i >= 0 && i < s.personas.length) s.personas.splice(i, 1);
    return s;
  }

  function movePersona(set, i, by) {
    const s = normalize(set);
    const j = i + by;
    if (i < 0 || j < 0 || i >= s.personas.length || j >= s.personas.length) return s;
    [s.personas[i], s.personas[j]] = [s.personas[j], s.personas[i]];
    return s;
  }

  function duplicatePersona(set, i) {
    const s = normalize(set);
    if (s.personas.length >= MAX_PERSONAS || !s.personas[i]) return s;
    const copy = normalizePersona(s.personas[i]);
    copy.label = text(`${copy.label || `Persona ${i + 1}`} (copy)`, 80);
    s.personas.splice(i + 1, 0, copy);
    return s;
  }

  function setField(set, i, key, value) {
    const s = normalize(set);
    const p = s.personas[i];
    if (!p) return s;
    if (TEXT_FIELDS.includes(key)) p[key] = text(value, key === "label" ? 80 : MAX_TEXT);
    else if (LISTS.includes(key)) p[key] = toLines(value);
    return s;
  }

  // "Busy store manager" -> "BS". One word -> its first two letters.
  function initials(label) {
    const words = text(label).replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    if (!words.length) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function personaName(p, i) {
    return (p && p.label) || `Persona ${i + 1}`;
  }

  function isEmptyPersona(p) {
    const n = normalizePersona(p);
    return TEXT_FIELDS.every((k) => k === "label" || !n[k]) && LISTS.every((k) => !n[k].length);
  }

  // ---------------------------------------------------------------------------
  // Checks

  function words(s) {
    return String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, " ").replace(/'/g, "").split(/[\s-]+/)
      .filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
  }

  // A rough stem, so "waiting", "waits" and "wait" match.
  function stem(w) {
    for (const end of ["ings", "ing", "ies", "ied", "ed", "ly", "s"]) {
      if (w.length - end.length >= 3 && w.endsWith(end)) return end === "ies" || end === "ied" ? w.slice(0, -end.length) + "y" : w.slice(0, -end.length);
    }
    return w;
  }

  // A goal that names a thing to build ("wants a dashboard") rather than
  // what the person is trying to achieve.
  function featureWord(goal) {
    const s = ` ${String(goal || "").toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ")} `;
    return FEATURE_WORDS.find((w) => s.includes(` ${w} `)) || null;
  }

  function isFeatureGoal(goal) {
    return featureWord(goal) !== null;
  }

  // A frustration matches a goal or gain when they share a meaningful word.
  function matchingGoal(frustration, p) {
    const f = new Set(words(frustration));
    if (!f.size) return null;
    for (const g of p.goals.concat(p.gains)) if (words(g).some((w) => f.has(w))) return g;
    return null;
  }

  function check(set) {
    const s = normalize(set);
    const issues = [];
    const byPersona = s.personas.map(() => []);
    const add = (i, level, kind, title, msg) => {
      const x = { persona: i, level, kind, title, text: msg };
      issues.push(x);
      if (i !== null) byPersona[i].push(x);
    };
    s.personas.forEach((p, i) => {
      const name = personaName(p, i);
      if (!p.label) add(i, "error", "no-name", `Persona ${i + 1} has no name`, "Give it a short label people will remember, like “Busy store manager”.");
      if (!p.basedOn) add(i, "warning", "no-evidence", `${name} isn't based on anything yet`, "Say what research it comes from: interviews, support tickets, a survey, site analytics. Without that it's a guess.");
      if (!p.goals.length) add(i, "warning", "no-goals", `${name} has no goals`, "Goals say what this person is trying to get done. Most design decisions start there.");
      p.goals.forEach((g) => {
        const w = featureWord(g);
        if (w) add(i, "warning", "feature-goal", `${name}: “${g}” sounds like a feature`, `It names a ${w} to build. Say what the person wants to achieve instead, and the ${w} can be one way to get there.`);
      });
      p.frustrations.forEach((f) => {
        if (!matchingGoal(f, p)) add(i, "info", "unmatched-frustration", `${name}: no goal answers “${f}”`, "Add a goal or a gain that shares a word with this frustration, or ask whether it matters for this persona.");
      });
      QUADRANTS.forEach((q) => {
        if (!p[q].length) add(i, "warning", "empty-quadrant", `${name}: ${TITLES[q]} is empty`, `Each of the four quadrants needs at least one note. Fill in what this person ${q === "feels" ? "feels" : q}.`);
      });
      EXTRA.forEach((q) => {
        if (!p[q].length) add(i, "info", "empty-extra", `${name}: no ${TITLES[q].toLowerCase()}`, q === "pains" ? "Pains are the fears and obstacles behind the frustrations." : "Gains are what success looks like for this person.");
      });
      if (!p.quote) add(i, "info", "no-quote", `${name} has no quote`, "A short line in their own words makes the persona easier to remember. Use a real one from research if you can.");
    });
    const seen = new Map();
    s.personas.forEach((p, i) => {
      const key = p.label.toLowerCase();
      if (!key) return;
      if (seen.has(key)) add(i, "warning", "duplicate-name", `Two personas are called “${p.label}”`, "Give each persona its own name so people know which one you mean.");
      else seen.set(key, i);
    });
    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => (a.persona - b.persona) || (order[a.level] - order[b.level]));
    return { issues, byPersona, counted: s.personas.length };
  }

  function summaryLine(result) {
    if (!result.counted) return "Add a persona to check it.";
    const e = result.issues.filter((x) => x.level === "error").length;
    const w = result.issues.filter((x) => x.level === "warning").length;
    const n = result.issues.filter((x) => x.level === "info").length;
    if (!e && !w && !n) return `${count(result.counted, "persona")}, all checks pass.`;
    const parts = [];
    if (e) parts.push(count(e, "problem"));
    if (w) parts.push(count(w, "warning"));
    if (n) parts.push(count(n, "note"));
    return `${count(result.counted, "persona")}: ${joinList(parts)}.`;
  }

  // ---------------------------------------------------------------------------
  // Exports

  function mdEscape(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/([*_`#|<>[\]])/g, "\\$1");
  }

  function toMarkdown(set) {
    const s = normalize(set);
    const out = [];
    if (s.name) out.push(`# ${mdEscape(s.name)}`, "");
    s.personas.forEach((p, i) => {
      out.push(`## ${mdEscape(personaName(p, i))}`, "");
      if (p.role) out.push(`**Role:** ${mdEscape(p.role)}  `);
      if (p.context) out.push(`**Context:** ${mdEscape(p.context)}  `);
      out.push(`**Based on:** ${p.basedOn ? mdEscape(p.basedOn) : "_not recorded yet_"}`, "");
      if (p.quote) out.push(`> “${mdEscape(p.quote)}”`, "");
      for (const k of PROFILE_LISTS) {
        if (!p[k].length) continue;
        out.push(`### ${TITLES[k]}`, "", ...p[k].map((x) => `- ${mdEscape(x)}`), "");
      }
      out.push("### Empathy map", "");
      out.push("| Says | Thinks |", "| --- | --- |", `| ${cellList(p.says)} | ${cellList(p.thinks)} |`, "");
      out.push("| Does | Feels |", "| --- | --- |", `| ${cellList(p.does)} | ${cellList(p.feels)} |`, "");
      out.push("| Pains | Gains |", "| --- | --- |", `| ${cellList(p.pains)} | ${cellList(p.gains)} |`, "");
    });
    return out.join("\n").trimEnd() + "\n";
  }

  function cellList(list) {
    return list.length ? list.map(mdEscape).join("<br>") : "_none yet_";
  }

  function csvCell(v) {
    let s = String(v == null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // One row per item, so it opens cleanly in a spreadsheet and can be sorted.
  function toCSV(set) {
    const s = normalize(set);
    const rows = [["Persona", "Section", "Item"]];
    s.personas.forEach((p, i) => {
      const name = personaName(p, i);
      for (const k of TEXT_FIELDS) if (k !== "label" && p[k]) rows.push([name, TITLES[k], p[k]]);
      for (const k of LISTS) for (const item of p[k]) rows.push([name, TITLES[k], item]);
    });
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser. Every call is wrapped in try/catch: storage can
  // be missing, full or blocked.

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(set) {
    return JSON.stringify({ version: STORAGE_VERSION, set: normalize(set) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.set) || !Array.isArray(data.set.personas)) return null;
    return normalize(data.set);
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
    const set = parseWork(raw);
    if (!set) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return set;
  }

  function saveWork(storage, set) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(set));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(set) {
    return JSON.stringify(normalize(set)) === JSON.stringify(normalize(blankSet()));
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((x) => x.id === linked);
    if (sample) return { from: "link", set: normalize(sample.set), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", set: saved, sampleId: null };
    const example = list.find((x) => x.id === defaultId);
    if (example) return { from: "example", set: normalize(example.set), sampleId: example.id };
    return { from: "empty", set: blankSet(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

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
    TEXT_FIELDS, PROFILE_LISTS, QUADRANTS, EXTRA, MAP_LISTS, LISTS, TITLES, MAX_PERSONAS, MAX_ITEMS,
    STORAGE_KEY, STORAGE_VERSION,
    blankPersona, blankSet, toLines, fromLines, normalizePersona, normalize,
    addPersona, removePersona, movePersona, duplicatePersona, setField,
    initials, personaName, isEmptyPersona,
    words, stem, featureWord, isFeatureGoal, matchingGoal, check, summaryLine,
    toMarkdown, toCSV, csvCell,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
    joinList,
  };
});
