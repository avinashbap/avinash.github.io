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

  // The key for the project this page is on (see ../shared/workspace.js).
  // "My work" uses the key the tool used before projects; without
  // workspace.js (in Node, or a copy of this folder on its own) that is
  // always the key.
  const LEGACY_KEY = "avinashba.persona.v1";
  /* global AvinashWorkspace */
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key("persona")
    : LEGACY_KEY;
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  // A stored value longer than this isn't read: it's more than a browser
  // keeps for one site, so the tool never saved it.
  const MAX_SAVED = 5000000;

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

  // The personas in a stored value that has been read already, or null when
  // it isn't one this version can open.
  function workFrom(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.set) || !Array.isArray(data.set.personas)) return null;
    return normalize(data.set);
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw || raw.length > MAX_SAVED) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return workFrom(data);
  }

  // { set, damaged }: the saved personas, or null; damaged is true when
  // something was saved but couldn't be read (it's removed, as loadWork
  // always has).
  function readSaved(storage) {
    if (!storage) return { set: null, damaged: false };
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return { set: null, damaged: false };
    }
    if (raw === null || raw === undefined) return { set: null, damaged: false };
    const set = parseWork(raw);
    if (!set) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return { set, damaged: !set && String(raw).trim() !== "" };
  }

  function loadWork(storage) {
    return readSaved(storage).set;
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

  // The work from a share link wins (shared is the stored value it carries,
  // when it's one this version can open); then a #sample=<id> link; then
  // saved work; then the default sample as a worked example. Saved work that
  // can't be read gives "damaged": the page starts empty and says so.
  function startingPoint(hash, storage, samples, defaultId, shared) {
    const fromLink = shared === undefined || shared === null ? null : workFrom(shared);
    if (fromLink) return { from: "shared", set: fromLink, sampleId: null };
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((x) => x.id === linked);
    if (sample) return { from: "link", set: normalize(sample.set), sampleId: sample.id };
    const read = readSaved(storage);
    const saved = read.set;
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", set: saved, sampleId: null };
    if (read.damaged) return { from: "damaged", set: blankSet(), sampleId: null };
    const example = list.find((x) => x.id === defaultId);
    if (example) return { from: "example", set: normalize(example.set), sampleId: example.id };
    return { from: "empty", set: blankSet(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Importing rows (the panel itself is ../shared/import.js). The shape is
  // this tool's own CSV: Persona, Section, Item, one row per item. Section
  // names are matched loosely, so research notes kept elsewhere come in too.

  const IMPORT_FIELDS = [
    { key: "persona", label: "Persona", aliases: ["persona name", "name", "user type", "user", "segment", "epic", "epic name", "epic link", "parent", "parent summary"] },
    { key: "section", label: "Section", required: true, aliases: ["field", "category", "heading", "quadrant", "kind of note", "tags", "tag", "labels", "label", "component", "components"] },
    { key: "item", label: "Item", required: true, aliases: ["text", "value", "note", "notes", "detail", "details", "content", "entry", "finding", "summary", "title", "description"] },
  ];

  // The words a section goes by, for each field. Pain points are
  // frustrations; pains are the empathy map's pains.
  const SECTION_WORDS = {
    role: ["role", "job", "job title", "position", "occupation"],
    basedOn: ["based on", "research", "evidence", "source", "sources", "data source"],
    quote: ["quote", "quotes", "quotation", "in their words"],
    context: ["context", "environment", "context and environment", "setting", "situation"],
    goals: ["goal", "goals", "need", "needs", "motivation", "motivations", "objective", "objectives", "jobs to be done", "jtbd"],
    frustrations: ["frustration", "frustrations", "pain point", "pain points", "problem", "problems", "challenge", "challenges", "annoyance", "annoyances", "complaint", "complaints"],
    tasks: ["task", "tasks", "activity", "activities", "responsibility", "responsibilities", "jobs"],
    tools: ["tool", "tools", "tools used", "system", "systems", "software", "device", "devices", "apps used"],
    behaviours: ["behaviour", "behaviours", "behavior", "behaviors", "habit", "habits"],
    says: ["say", "says", "said", "heard"],
    thinks: ["think", "thinks", "thought", "thoughts"],
    does: ["do", "does", "did", "doing", "action", "actions", "seen"],
    feels: ["feel", "feels", "feeling", "feelings", "emotion", "emotions"],
    pains: ["pain", "pains", "fear", "fears", "obstacle", "obstacles", "risk", "risks"],
    gains: ["gain", "gains", "hope", "hopes", "success", "benefit", "benefits"],
  };
  const SECTION_OF = new Map();
  for (const [key, list] of Object.entries(SECTION_WORDS)) for (const w of list) SECTION_OF.set(w, key);
  // Longest first, so "pain points" wins over "pain".
  const SECTION_PHRASES = [...SECTION_OF.keys()].sort((a, b) => b.split(" ").length - a.split(" ").length || b.length - a.length);

  function sectionText(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  }

  // "Pain points" -> "frustrations", "Empathy map: Says" -> "says",
  // "Tools used" -> "tools". null when it's none of them.
  function sectionKey(name) {
    const whole = sectionText(name);
    if (!whole) return null;
    if (SECTION_OF.has(whole)) return SECTION_OF.get(whole);
    // Tags such as "goals; research": the first part that names a section.
    for (const part of String(name).split(/[;,|/]+/)) {
      const p = sectionText(part);
      if (SECTION_OF.has(p)) return SECTION_OF.get(p);
    }
    // "Key frustrations", "Empathy map: thinks": a section name inside, as
    // whole words.
    const padded = ` ${whole} `;
    for (const phrase of SECTION_PHRASES) if (padded.includes(` ${phrase} `)) return SECTION_OF.get(phrase);
    return null;
  }

  // Our CSV exports put an apostrophe before a value that starts like a
  // formula; reading it back takes the apostrophe off again.
  function unguard(v) {
    const s = String(v == null ? "" : v).trim();
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // Puts one item in a persona. Lists skip a line that's already there; a
  // second quote goes under Says; a second role, source or context is added
  // after a semicolon. Returns true when something changed.
  function putItem(p, key, value) {
    const v = text(value);
    if (!v) return false;
    const has = (list) => list.some((x) => x.toLowerCase() === v.toLowerCase());
    if (LISTS.includes(key)) {
      if (has(p[key]) || p[key].length >= MAX_ITEMS) return false;
      p[key].push(v);
      return true;
    }
    if (!p[key]) {
      p[key] = text(v, MAX_TEXT);
      return true;
    }
    if (p[key].toLowerCase().includes(v.toLowerCase())) return false;
    if (key === "quote") return putItem(p, "says", v);
    p[key] = text(`${p[key]}; ${v}`, MAX_TEXT);
    return true;
  }

  // records: [{ persona, section, item }] from the panel.
  // mode "add" keeps every persona and adds to the one with the same name
  // (or makes a new one); "replace" makes the rows the whole set. A row with
  // no persona name goes to the persona of the row above, or, for the first
  // rows, to the persona being edited (opts.current).
  // Returns { set, added (new personas), items, unknown: [section names],
  // full (rows left out because 12 personas is the most), first (index of
  // the first persona that got something) }.
  function importRows(set, records, mode, opts) {
    const base = normalize(set);
    const blank = isBlankWork(base);
    const fresh = mode === "replace" || blank;
    const out = { name: base.name, personas: fresh ? [] : base.personas.map(normalizePersona) };
    const current = opts && Number.isInteger(opts.current) && opts.current >= 0 && opts.current < out.personas.length ? opts.current : 0;
    const unknown = [];
    let added = 0;
    let items = 0;
    let full = 0;
    let last = -1;
    let first = -1;
    const make = (label) => {
      if (out.personas.length >= MAX_PERSONAS) return -1;
      const p = blankPersona(out.personas.length + 1);
      if (label) p.label = text(label, 80);
      out.personas.push(p);
      added += 1;
      return out.personas.length - 1;
    };
    for (const r of Array.isArray(records) ? records : []) {
      const rec = isObject(r) ? r : {};
      const item = unguard(rec.item);
      if (!text(item)) continue;
      const key = sectionKey(unguard(rec.section));
      if (!key) {
        const s = text(rec.section, 60);
        if (s && !unknown.includes(s)) unknown.push(s);
        continue;
      }
      const label = text(unguard(rec.persona), 80);
      let at;
      if (label) {
        at = out.personas.findIndex((p, i) => personaName(p, i).toLowerCase() === label.toLowerCase());
        if (at === -1) at = make(label);
      } else if (last !== -1) at = last;
      else if (out.personas.length) at = fresh ? 0 : current;
      else at = make("");
      if (at === -1) {
        full += 1;
        continue;
      }
      last = at;
      if (putItem(out.personas[at], key, item)) {
        items += 1;
        if (first === -1) first = at;
      }
    }
    const next = normalize(out);
    if (!next.personas.length) next.personas.push(blankPersona(1));
    return { set: next, added, items, unknown, full, first: first === -1 ? 0 : first };
  }

  // ---------------------------------------------------------------------------
  // Hand-off to Story Checker (see ../shared/handoff.js): one story per goal
  // for the persona being edited, "As a <persona>, I want <goal>", with no
  // "so that" (that's for the team to add, and Story Checker asks for it).

  const HANDOFF_FROM = "persona";
  const HANDOFF_TO = "story-checker";
  const HANDOFF_BUTTON = "Write stories for this persona →";

  // Words that name a kind of person, so "Finance Lead" is a role, not a name.
  const ROLE_NOUNS = new Set(("manager clerk officer lead leader user customer shopper agent admin administrator analyst accountant approver " +
    "assistant owner supervisor receptionist director head member employee staff buyer planner controller engineer developer " +
    "nurse doctor teacher student driver operator technician coordinator specialist executive representative rep advisor adviser " +
    "auditor partner supplier vendor contractor worker team person visitor guest patient client parent applicant candidate " +
    "reviewer editor author reader viewer caller seller traveller traveler newcomer starter hire joiner leaver payer").split(" "));

  // "Busy store manager" -> "busy store manager", "HR Admin" -> "HR admin",
  // "Maria" -> "Maria" (a name stays as it is). A leading "a", "an" or "the"
  // is dropped. proper is true for a name.
  function storyRole(label) {
    const words = text(label).replace(/^(?:an?|the)\s+/i, "").split(" ").filter(Boolean);
    if (!words.length) return { text: "user", proper: false };
    const capital = (w) => /^\p{Lu}/u.test(w);
    const acronym = (w) => /^[\p{Lu}\d&]{2,}s?$/u.test(w);
    const proper = words.length <= 2 && words.every((w) => capital(w) && !acronym(w)) &&
      !words.some((w) => ROLE_NOUNS.has(w.toLowerCase().replace(/s$/, "")) || ROLE_NOUNS.has(w.toLowerCase()));
    if (proper) return { text: words.join(" "), proper: true };
    return { text: words.map((w) => (acronym(w) ? w : /^\p{Lu}[\p{Ll}'’-]*$/u.test(w) ? w.toLowerCase() : w)).join(" "), proper: false };
  }

  // "a" or "an" for the role, by its sound: "an HR admin", "a user".
  function article(role) {
    const first = role.split(" ")[0];
    if (/^[\p{Lu}\d&]{2,}s?$/u.test(first)) return /^[AEFHILMNORSX8]/.test(first) ? "an" : "a";
    const w = first.toLowerCase();
    if (/^(?:uni|use|usu|uti|ure|eu|one|once)/.test(w)) return "a";
    if (/^(?:hour|honest|honou?r|heir)/.test(w)) return "an";
    return /^[aeiou]/.test(w) ? "an" : "a";
  }

  // Words a goal can start with when it names a thing to have rather than
  // something to do: "Fewer manual steps", "A delivery date that holds".
  const NOUN_START = new Set(("a an the my our their his her its your this that these those fewer less more no one all every each some any " +
    "clear quick quicker faster better easier simple accurate reliable visible full real up-to-date same").split(" "));

  // "Know when an order will arrive." -> "to know when an order will arrive",
  // "Wants a dashboard" -> "a dashboard", "Fewer missed appointments" stays.
  function goalPhrase(goal) {
    let g = text(goal).replace(/[.!;:]+$/, "").trim();
    g = g.replace(/^(?:i\s+)?(?:wants?|needs?|would like|likes?)\s+(?=\S)/i, "");
    const words = g.split(" ");
    if (words[0] && /^\p{Lu}[\p{Ll}'’-]*$/u.test(words[0]) && words[0] !== "I") words[0] = words[0].toLowerCase();
    g = words.join(" ");
    if (!g) return "";
    const first = words[0].toLowerCase();
    // "SAP access" and "24-hour support" are things to have, too.
    const thing = /^[\p{Lu}\d&]{2,}s?$/u.test(words[0]) || /^\d/.test(first);
    return first === "to" || NOUN_START.has(first) || thing ? g : `to ${g}`;
  }

  function storyLine(label, goal) {
    const r = storyRole(label);
    const who = r.proper ? `As ${r.text}` : `As ${article(r.text)} ${r.text}`;
    return `${who}, I want ${goalPhrase(goal)}`;
  }

  // The stories for persona i, one per goal, a blank line between them.
  function storiesFor(set, i) {
    const s = normalize(set);
    const p = s.personas[i];
    if (!p) return "";
    const name = personaName(p, i);
    return p.goals.map((g) => storyLine(name, g)).filter((x) => !/I want $/.test(x)).join("\n\n");
  }

  // The payload for AvinashHandoff.send, or null when the persona has no goals.
  function handoffPayload(set, i) {
    const s = normalize(set);
    const p = s.personas[i];
    const text = storiesFor(s, i);
    if (!p || !text) return null;
    const n = text.split("\n\n").length;
    const name = personaName(p, i);
    return { from: HANDOFF_FROM, to: HANDOFF_TO, label: `${n} ${n === 1 ? "story" : "stories"} for ${name}`, format: "stories", text, data: { persona: name } };
  }

  // ---------------------------------------------------------------------------
  // Projects (../shared/workspace.js): the line under the tool's name on My
  // workspace, the things a comment can be about, and the project pack.

  // "2 personas, 1 problem, 3 warnings" or "2 personas, all checks pass",
  // at most 60 characters. Notes don't count: they're suggestions.
  function workSummary(set) {
    const s = normalize(set);
    if (isBlankWork(s) || !s.personas.length) return "No personas yet";
    const r = check(s);
    const e = r.issues.filter((x) => x.level === "error").length;
    const w = r.issues.filter((x) => x.level === "warning").length;
    const parts = [count(s.personas.length, "persona")];
    if (e) parts.push(count(e, "problem"));
    if (w) parts.push(count(w, "warning"));
    if (!e && !w) parts.push("all checks pass");
    return parts.join(", ").slice(0, 60);
  }

  // Every section a comment can be about, in the order the editor shows them.
  const SECTIONS = ["role", "basedOn", "quote", "context"].concat(LISTS);

  // Each persona, then each of its sections. The id comes from the persona's
  // name, so a comment stays with its persona when the order changes; a
  // repeated name gets "#2". persona and field say where Go to goes.
  function commentItems(set) {
    const s = normalize(set);
    const seen = new Map();
    const out = [];
    s.personas.forEach((p, i) => {
      const name = personaName(p, i);
      const base = `persona:${name.toLowerCase()}`;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      const id = n > 1 ? `${base}#${n}` : base;
      out.push({ id, label: name, persona: i, field: "label" });
      for (const k of SECTIONS) out.push({ id: `${id}/${k}`, label: `${name}: ${TITLES[k]}`, persona: i, field: k });
    });
    return out;
  }

  // Text for the pack's Markdown: one line, with the characters that would
  // turn into formatting or split a table cell escaped.
  function mdSafe(v) {
    return text(v, 2000).replace(/([\\`*_|])/g, "\\$1");
  }

  // The project pack's Markdown: each persona under a ### heading, its
  // profile lists under #### headings and the empathy map as a table.
  function packMarkdown(set) {
    const s = normalize(set);
    const out = [`${workSummary(s)}.`, ""];
    s.personas.forEach((p, i) => {
      out.push(`### ${mdSafe(personaName(p, i))}`, "");
      if (p.role) out.push(`**Role:** ${mdSafe(p.role)}`, "");
      if (p.context) out.push(`**Context:** ${mdSafe(p.context)}`, "");
      out.push(`**Based on:** ${p.basedOn ? mdSafe(p.basedOn) : "_not recorded yet_"}`, "");
      if (p.quote) out.push(`_“${mdSafe(p.quote)}”_`, "");
      for (const k of PROFILE_LISTS) {
        if (!p[k].length) continue;
        out.push(`#### ${TITLES[k]}`, "", ...p[k].map((x) => `- ${mdSafe(x)}`), "");
      }
      out.push("#### Empathy map", "", "| Part | Notes |", "| --- | --- |");
      for (const k of MAP_LISTS) out.push(`| ${TITLES[k]} | ${p[k].length ? p[k].map(mdSafe).join("; ") : "_none yet_"} |`);
      out.push("");
    });
    return out.join("\n").trimEnd() + "\n";
  }

  // This tool's part of the project pack: { title, markdown }, or null when
  // there's nothing to show. saved is the stored value (parsed or not); it
  // may come from a file or a link, so it's checked first. Never throws.
  function pack(saved) {
    try {
      const set = typeof saved === "string" ? parseWork(saved) : workFrom(saved);
      if (!set || !set.personas.length || isBlankWork(set)) return null;
      return { title: set.name, markdown: packMarkdown(set) };
    } catch (e) {
      return null;
    }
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

  // ---------------------------------------------------------------------------
  // The persona card as a picture (Download PNG). A purpose-made SVG drawn
  // from the model, laid out like the card on screen, with the page's
  // colours. Text is escaped and wrapped; the height grows with the content.

  const CARD_COLOURS = {
    ink: "#1D2433", muted: "#596173", rule: "#BFD0E6", link: "#23508A", line: "#E1E5EB", card: "#FFFFFF",
    bad: "#9B2C24", badBg: "#FCEDEB", okBg: "#EAF5EE",
    says: "#F3F7FC", thinks: "#F6F3FB", does: "#F2F8F4", feels: "#FFF9EC",
  };
  const CARD_FONT = "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";
  // A generous average letter width, as a share of the font size, so a
  // wrapped line never runs past its box.
  const CHAR_WIDTH = 0.56;

  function escapeXML(v) {
    return String(v == null ? "" : v)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // Splits text into lines of at most maxChars characters, at spaces where
  // it can; a word longer than a line is cut.
  function wrapText(value, maxChars) {
    const max = Math.max(1, Math.floor(maxChars) || 1);
    const words = String(value == null ? "" : value).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    const lines = [];
    let line = "";
    for (let w of words) {
      while (w.length > max) {
        if (line) { lines.push(line); line = ""; }
        lines.push(w.slice(0, max));
        w = w.slice(max);
      }
      if (!w) continue;
      if (!line) line = w;
      else if (line.length + 1 + w.length <= max) line += ` ${w}`;
      else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines;
  }

  function charsFor(width, fontSize) {
    return Math.max(4, Math.floor(width / (fontSize * CHAR_WIDTH)));
  }

  // The card of persona i of the set (or a single persona) as SVG markup
  // with a pixel width and height. opts.width sets the card width (default 900).
  function cardSvg(source, i, opts) {
    const o = opts || {};
    const idx = Number.isInteger(i) && i >= 0 ? i : 0;
    const raw = source && Array.isArray(source.personas) ? source.personas[idx] : source;
    const p = normalizePersona(raw || {});
    const C = CARD_COLOURS;
    const W = Math.max(400, Math.min(2000, Math.round(Number(o.width) || 900)));
    const PAD = 28;
    const inner = W - PAD * 2;
    const out = [];
    let y = PAD + 4;

    const textLine = (x, baseline, size, content, attrs) =>
      `<text x="${x}" y="${baseline}" font-size="${size}"${attrs || ""}>${content}</text>`;
    // Lines of text with an optional bold lead ("Based on: ") on the first line.
    const para = (x, top, width, size, value, lead, attrs) => {
      const lh = Math.round(size * 1.4);
      const full = lead ? `${lead}${value}` : value;
      // Bold letters are wider.
      const bold = /font-weight="700"/.test(attrs || "");
      const lines = wrapText(full, charsFor(width, bold ? size * 1.1 : size));
      lines.forEach((ln, n) => {
        let body = escapeXML(ln);
        if (n === 0 && lead && ln.startsWith(lead.trim())) {
          const rest = ln.slice(lead.trim().length);
          body = `<tspan font-weight="700">${escapeXML(lead.trim())}</tspan>${escapeXML(rest)}`;
        }
        out.push(textLine(x, top + lh * n + Math.round(size * 1.05), size, body, attrs));
      });
      return lines.length * lh;
    };
    // A heading and its bulleted list (or "Nothing yet"); returns the height.
    // With draw false it only measures.
    const list = (x, top, width, title, items, headSize, headAttrs, draw) => {
      const saved = out.length;
      let h = 0;
      h += para(x, top, width, headSize, title, "", ` font-weight="700"${headAttrs || ""}`) + 4;
      if (!items.length) {
        h += para(x, top + h, width, 14, "Nothing yet", "", ` font-style="italic" fill="${C.muted}"`);
      } else {
        for (const item of items) {
          out.push(`<circle cx="${x + 5}" cy="${top + h + 11}" r="2.6" fill="${C.ink}"/>`);
          h += para(x + 16, top + h, width - 16, 14.5, item, "") + 2;
        }
      }
      if (draw === false) out.length = saved;
      return h;
    };

    // Head: initials in a circle, then name, role and what it's based on.
    const name = personaName(p, idx);
    const ax = PAD + 27;
    out.push(`<circle cx="${ax}" cy="${y + 27}" r="27" fill="${C.ink}"/>`);
    out.push(textLine(ax, y + 34, 19, escapeXML(initials(name)), ` font-weight="700" fill="#FFFFFF" text-anchor="middle" letter-spacing="0.5"`));
    const tx = PAD + 54 + 16;
    const tw = W - PAD - tx;
    let hy = y;
    hy += para(tx, hy, tw, 21, name, "", ` font-weight="700"`);
    if (p.role) hy += para(tx, hy, tw, 16, p.role, "", ` fill="${C.muted}"`);
    hy += 2 + para(tx, hy + 2, tw, 14, p.basedOn || "not recorded yet", "Based on: ", p.basedOn ? "" : ` fill="${C.bad}"`);
    y = Math.max(y + 54, hy) + 8;

    if (p.quote) {
      y += 8;
      const h = para(PAD + 20, y + 6, inner - 20, 17, `“${p.quote}”`, "", ` font-style="italic"`) + 12;
      out.push(`<rect x="${PAD}" y="${y}" width="4" height="${h}" fill="${C.rule}"/>`);
      y += h;
    }
    if (p.context) {
      y += 10;
      y += para(PAD, y, inner, 15, p.context, "Context: ");
    }

    // Profile lists in columns, like the card's grid.
    y += 12;
    const cols = Math.max(1, Math.min(3, Math.floor((inner + 24) / (240 + 24))));
    const colW = (inner - 24 * (cols - 1)) / cols;
    for (let r = 0; r < PROFILE_LISTS.length; r += cols) {
      const row = PROFILE_LISTS.slice(r, r + cols);
      let rowH = 0;
      row.forEach((k, c) => {
        rowH = Math.max(rowH, list(Math.round(PAD + c * (colW + 24)), y, colW, TITLES[k], p[k], 15));
      });
      y += rowH + 10;
    }

    // Empathy map: four quadrants, then pains and gains.
    y += 8;
    y += para(PAD, y, inner, 17, "Empathy map", "", ` font-weight="700"`) + 6;
    const quadW = (inner - 8) / 2;
    const quadRow = (keys, minH) => {
      const heights = keys.map((k) => list(0, 0, quadW - 26, TITLES[k].toUpperCase(), p[k], 12.8, ` letter-spacing="0.6"`, false) + 20);
      const h = Math.max(minH, ...heights);
      keys.forEach((k, c) => {
        const x = Math.round(PAD + c * (quadW + 8));
        const fill = k === "pains" ? C.badBg : k === "gains" ? C.okBg : C[k];
        out.push(`<rect x="${x}" y="${y}" width="${Math.round(quadW)}" height="${h}" rx="4" fill="${fill}" stroke="${C.line}"/>`);
        list(x + 13, y + 9, quadW - 26, TITLES[k].toUpperCase(), p[k], 12.8, ` letter-spacing="0.6"`);
      });
      y += h + 8;
    };
    quadRow(["says", "thinks"], 96);
    quadRow(["does", "feels"], 96);
    quadRow(["pains", "gains"], 0);

    const H = Math.ceil(y + PAD - 8);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${CARD_FONT}" fill="${C.ink}">` +
      `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="4" fill="${C.card}" stroke="${C.line}"/>` +
      `<rect x="0" y="0" width="${W}" height="4" fill="${C.link}"/>` +
      out.join("") + "</svg>";
  }

  return {
    TEXT_FIELDS, PROFILE_LISTS, QUADRANTS, EXTRA, MAP_LISTS, LISTS, TITLES, MAX_PERSONAS, MAX_ITEMS,
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    blankPersona, blankSet, toLines, fromLines, normalizePersona, normalize,
    addPersona, removePersona, movePersona, duplicatePersona, setField,
    initials, personaName, isEmptyPersona,
    words, stem, featureWord, isFeatureGoal, matchingGoal, check, summaryLine, lineRange,
    toMarkdown, toCSV, csvCell, escapeHTML, toHTML, toPlainText,
    openStorage, serializeWork, workFrom, parseWork, readSaved, loadWork, saveWork, saveBackup, clearBackup, keepableWork, isBlankWork, startingPoint,
    workSummary, SECTIONS, commentItems, packMarkdown, pack,
    joinList,
    IMPORT_FIELDS, SECTION_WORDS, sectionKey, unguard, importRows,
    HANDOFF_FROM, HANDOFF_TO, HANDOFF_BUTTON, storyRole, article, goalPhrase, storyLine, storiesFor, handoffPayload,
    CARD_COLOURS, escapeXML, wrapText, cardSvg,
  };
});
