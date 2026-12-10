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
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;

  // Words that name a thing to build rather than an outcome a person wants.
  // They only count in feature-shaped wording (see featureWord): everyday
  // words such as report, form, page and menu are left out, because "Send the
  // board report on time" is a perfectly good goal.
  const FEATURE_WORDS = [
    "dashboard", "dashboards", "app", "apps", "button", "buttons", "screen", "screens", "feature", "features",
    "portal", "widget", "chatbot", "bot", "notification", "notifications", "dropdown", "popup", "pop-up",
    "filter", "filters", "export", "exports", "integration", "api", "plugin", "website", "checkbox",
    "search bar", "ai", "alert", "alerts",
  ];
  // Words that can only mean a thing to build, so "an app" or "email
  // notifications" counts even without "wants".
  const SURE_FEATURES = new Set([
    "dashboard", "dashboards", "app", "apps", "button", "buttons", "portal", "widget", "chatbot", "bot",
    "notification", "notifications", "dropdown", "popup", "pop-up", "plugin", "checkbox", "search bar", "api",
  ]);
  // Words that are also everyday verbs ("export the orders", "filter out
  // spam", "screen the calls"): they count only after "a" or "an".
  const VERB_LIKE = new Set(["export", "exports", "filter", "filters", "alert", "alerts", "screen", "screens"]);
  const WANT_WORDS = new Set(["want", "wants", "wanted", "need", "needs", "needed", "have", "has", "having", "get", "gets", "getting", "got"]);
  const DETERMINERS = new Set(["a", "an", "the", "some", "more", "its", "their", "his", "her", "my", "our", "your"]);
  const NEGATIONS = new Set(["without", "no", "not", "never"]);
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

  // A goal that names a thing to build rather than what the person is trying
  // to achieve. Only feature-shaped wording counts:
  //   "Wants a dashboard of sales", "Needs the new portal"  (want/need/have/get + a/an/the + feature)
  //   "An app to rebook", "Email notifications"            (the goal starts with the feature)
  //   "See sales on a dashboard"                           (a/an + a word that can only be a feature)
  // Up to two describing words may sit before the feature ("a simple mobile app").
  // Returns the feature word, or null.
  function featureWord(goal) {
    const tokens = String(goal || "").toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter(Boolean);
    for (let j = 0; j < tokens.length; j++) {
      const term = FEATURE_WORDS.find((w) => w.split(" ").every((part, n) => tokens[j + n] === part));
      if (!term) continue;
      const sure = SURE_FEATURES.has(term);
      const verbLike = VERB_LIKE.has(term);
      // Try the feature word with 0, 1 or 2 describing words before it.
      for (let mods = 0; mods <= 2; mods++) {
        const k = j - mods;
        if (k < 0) break;
        if (mods && !isDescribingWord(tokens[k])) break;
        const before = tokens[k - 1];
        const atStart = k === 0;
        if (before === undefined) {
          if (atStart && sure) return term;
          continue;
        }
        if (WANT_WORDS.has(before)) {
          if (sure) return term;
          continue;
        }
        if (!DETERMINERS.has(before)) continue;
        if (NEGATIONS.has(tokens[k - 2])) continue;
        const ledIn = k - 1 === 0 || WANT_WORDS.has(tokens[k - 2]);
        const indefinite = before === "a" || before === "an";
        if (indefinite && (sure || ledIn)) return term;
        if (!indefinite && ledIn && !verbLike) return term;
      }
    }
    return null;
  }

  function isDescribingWord(w) {
    return Boolean(w) && !STOP.has(w) && !DETERMINERS.has(w) && !NEGATIONS.has(w);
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

  // Each issue names the persona and the field at fault (a key of the
  // persona), and for a line in a list, which line, so the page can take
  // the user straight to it.
  function check(set) {
    const s = normalize(set);
    const issues = [];
    const byPersona = s.personas.map(() => []);
    const add = (i, level, kind, field, title, msg, line) => {
      const x = { persona: i, level, kind, field, line: line === undefined ? -1 : line, title, text: msg };
      issues.push(x);
      if (i !== null) byPersona[i].push(x);
    };
    s.personas.forEach((p, i) => {
      const name = personaName(p, i);
      if (!p.label) add(i, "error", "no-name", "label", `Persona ${i + 1} has no name`, "Give it a short label people will remember, like “Busy store manager”.");
      if (!p.basedOn) add(i, "warning", "no-evidence", "basedOn", `${name} isn't based on anything yet`, "Say what research it comes from: interviews, support tickets, a survey, site analytics. Without that it's a guess.");
      if (!p.goals.length) add(i, "warning", "no-goals", "goals", `${name} has no goals`, "Goals say what this person is trying to get done. Most design decisions start there.");
      p.goals.forEach((g, n) => {
        const w = featureWord(g);
        if (w) add(i, "warning", "feature-goal", "goals", `${name}: “${g}” sounds like a feature`, `“${w}” names a thing to build. Say what the person wants to achieve instead, and the ${w} can be one way to get there.`, n);
      });
      p.frustrations.forEach((f, n) => {
        if (!matchingGoal(f, p)) add(i, "info", "unmatched-frustration", "frustrations", `${name}: no goal answers “${f}”`, "Add a goal or a gain that shares a word with this frustration, or ask whether it matters for this persona.", n);
      });
      QUADRANTS.forEach((q) => {
        if (!p[q].length) add(i, "warning", "empty-quadrant", q, `${name}: ${TITLES[q]} is empty`, `Each of the four quadrants needs at least one note. Fill in what this person ${q === "feels" ? "feels" : q}.`);
      });
      EXTRA.forEach((q) => {
        if (!p[q].length) add(i, "info", "empty-extra", q, `${name}: no ${TITLES[q].toLowerCase()}`, q === "pains" ? "Pains are the fears and obstacles behind the frustrations." : "Gains are what success looks like for this person.");
      });
      if (!p.quote) add(i, "info", "no-quote", "quote", `${name} has no quote`, "A short line in their own words makes the persona easier to remember. Use a real one from research if you can.");
    });
    const seen = new Map();
    s.personas.forEach((p, i) => {
      const key = p.label.toLowerCase();
      if (!key) return;
      if (seen.has(key)) add(i, "warning", "duplicate-name", "label", `Two personas are called “${p.label}”`, "Give each persona its own name so people know which one you mean.");
      else seen.set(key, i);
    });
    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => (a.persona - b.persona) || (order[a.level] - order[b.level]));
    return { issues, byPersona, counted: s.personas.length };
  }

  // Where line n starts and ends in text typed one item per line, so a check
  // can select the exact line at fault. Out of range gives [0, 0].
  function lineRange(value, n) {
    const lines = String(value == null ? "" : value).split("\n");
    if (!(n >= 0 && n < lines.length)) return [0, 0];
    let start = 0;
    for (let i = 0; i < n; i++) start += lines[i].length + 1;
    return [start, start + lines[n].length];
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

  // "Copy formatted": the same personas as a small HTML fragment for Word,
  // Outlook, Confluence, Jira or Teams, plus readable plain text for places
  // that don't take formatting. All text is escaped, never inserted as HTML.
  const CELL_STYLE = "border:1px solid #9aa3b2;padding:4px 8px;vertical-align:top;text-align:left";
  const HEAD_STYLE = `${CELL_STYLE};background:#f1f3f6;font-weight:bold`;

  function escapeHTML(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function toHTML(set) {
    const s = normalize(set);
    const out = [];
    if (s.name) out.push(`<h1>${escapeHTML(s.name)}</h1>`);
    s.personas.forEach((p, i) => {
      out.push(`<h2>${escapeHTML(personaName(p, i))}</h2>`);
      if (p.role) out.push(`<p><strong>Role:</strong> ${escapeHTML(p.role)}</p>`);
      if (p.context) out.push(`<p><strong>Context:</strong> ${escapeHTML(p.context)}</p>`);
      out.push(`<p><strong>Based on:</strong> ${p.basedOn ? escapeHTML(p.basedOn) : "<em>not recorded yet</em>"}</p>`);
      if (p.quote) out.push(`<blockquote><p>“${escapeHTML(p.quote)}”</p></blockquote>`);
      for (const k of PROFILE_LISTS) {
        if (!p[k].length) continue;
        out.push(`<h3>${TITLES[k]}</h3>`, `<ul>${p[k].map((x) => `<li>${escapeHTML(x)}</li>`).join("")}</ul>`);
      }
      out.push("<h3>Empathy map</h3>", '<table style="border-collapse:collapse"><tbody>');
      for (const [a, b] of [["says", "thinks"], ["does", "feels"], ["pains", "gains"]]) {
        out.push(`<tr><th style="${HEAD_STYLE}">${TITLES[a]}</th><th style="${HEAD_STYLE}">${TITLES[b]}</th></tr>`);
        out.push(`<tr><td style="${CELL_STYLE}">${htmlCell(p[a])}</td><td style="${CELL_STYLE}">${htmlCell(p[b])}</td></tr>`);
      }
      out.push("</tbody></table>");
    });
    return out.join("\n");
  }

  function htmlCell(list) {
    return list.length ? list.map(escapeHTML).join("<br>") : "<em>none yet</em>";
  }

  function toPlainText(set) {
    const s = normalize(set);
    const out = [];
    if (s.name) out.push(s.name, "");
    s.personas.forEach((p, i) => {
      out.push(personaName(p, i));
      if (p.role) out.push(`Role: ${p.role}`);
      if (p.context) out.push(`Context: ${p.context}`);
      out.push(`Based on: ${p.basedOn || "not recorded yet"}`);
      if (p.quote) out.push(`“${p.quote}”`);
      out.push("");
      for (const k of PROFILE_LISTS) {
        if (!p[k].length) continue;
        out.push(TITLES[k], ...p[k].map((x) => `- ${x}`), "");
      }
      out.push("Empathy map");
      for (const k of MAP_LISTS) out.push(`${TITLES[k]}: ${p[k].length ? p[k].join("; ") : "none yet"}`);
      out.push("", "");
    });
    return out.join("\n").trimEnd() + "\n";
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

  // Before an example becomes the user's work, the work saved earlier is
  // copied here, so it isn't lost even after Undo is gone.
  function saveBackup(storage, set) {
    if (!storage) return false;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(set));
      return true;
    } catch (e) {
      return false;
    }
  }

  // Start over removes the backup, so a shared computer keeps nothing.
  function clearBackup(storage) {
    if (!storage) return false;
    try {
      storage.removeItem(BACKUP_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  // The saved work, if there is any worth keeping (not the empty set).
  function keepableWork(storage) {
    const saved = loadWork(storage);
    return saved && !isBlankWork(saved) ? saved : null;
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
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    blankPersona, blankSet, toLines, fromLines, normalizePersona, normalize,
    addPersona, removePersona, movePersona, duplicatePersona, setField,
    initials, personaName, isEmptyPersona,
    words, stem, featureWord, isFeatureGoal, matchingGoal, check, summaryLine, lineRange,
    toMarkdown, toCSV, csvCell, escapeHTML, toHTML, toPlainText,
    openStorage, serializeWork, parseWork, loadWork, saveWork, saveBackup, clearBackup, keepableWork, isBlankWork, startingPoint,
    joinList,
  };
});
