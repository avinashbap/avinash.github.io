/*
 * Keeps your work in this browser's own storage (localStorage), so a refresh
 * doesn't lose it, and decides what the page shows when it opens. No DOM, no
 * network: the page passes the storage object in.
 *
 * STORAGE_KEY is the key for the page's project when ../shared/workspace.js
 * is on the page (AvinashWorkspace.key), and
 * "avinashba.usage-review-sorter.v1", the key used before projects,
 * everywhere else (the tests, for one).
 *
 * What is saved, as JSON under STORAGE_KEY:
 *   {
 *     version: 1,
 *     rows: [ { item, type, who, ..., uses90, users, extra: [string] } ],
 *                     every row as it is now, with your edits and the groups you picked
 *     format: { delimiter, hasHeader, optional: { uses90, users }, extraHeaders: [string] },
 *     text: "",       the input box, kept only when it gave no rows
 *     rules: { points: { id: n }, phrases: { id: [string] } } or null
 *                     only what you changed in the Rules view
 *   }
 *
 * serializeState({ rows, format, text, rules }) -> JSON text
 * parseState(text)          -> { rows, format, text, rules, hasWork }, or null when the
 *                              text is malformed, from another version or missing a part
 * loadState(storage)        -> the same, or null. Removes saved data it can't use.
 * saveState(storage, state) -> true when it was saved
 * startPlan({ hash, storage, keptText, samples, example }) -> what to show first:
 *   { kind: "share" }            a #share= link from the project bar wins over
 *                                everything; the page reads it with
 *                                AvinashWorkspace.receiveShare
 *   { kind: "sample", sample }   a #sample=<id> link wins over saved work
 *   { kind: "saved", state }     your work from last time
 *   { kind: "kept" }             text the browser kept in the box after a reload
 *   { kind: "unreadable" }       something was saved that can't be read: it is
 *                                removed, and the page starts empty with a note
 *   { kind: "example", sample }  a first visit: the worked example
 *   { kind: "empty" }            no samples at all
 * backupSaved(storage)      -> copies saved work with rows or text to BACKUP_KEY, just
 *                              before an example becomes the saved work; returns
 *                              that state, or null when there was nothing to keep
 * startOverState(rules)     -> the empty page after Start over. Your rules stay:
 *                              they are reset only with "Reset the rules".
 * rulesChanges(rules), rulesFrom(changes)
 *
 * For the project bar and the project pack (see ../shared/README.md):
 * hasShareLink(hash)        -> true for a #share= link
 * readShared(data)          -> the work in a share link, checked like saved work
 *                              (at most MAX_ROWS rows), or null
 * describeWork(summary)     -> { title, summary } for AvinashWorkspace.saved, from
 *                              summarize()'s result, so the page doesn't sort twice
 * reviewItems(analyses)     -> [{ id, label, rowId?, group? }] what a comment can be
 *                              about: each group, then each item
 * pack(saved)               -> { title, markdown } or null; saved is the stored value,
 *                              already parsed (untrusted). Never throws.
 *
 * Storage can be missing, full or blocked (private windows, some file://
 * pages), so every call to it is wrapped, and a failure means "nothing saved".
 *
 * Runs in the browser (window.UsageReviewSorter) and in Node (require).
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports
    ? Object.assign({}, require("./rules.js"), require("./sorter.js"))
    : root.UsageReviewSorter;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.UsageReviewSorter = Object.assign(root.UsageReviewSorter || {}, api);
})(typeof self !== "undefined" ? self : this, function (S) {
  "use strict";

  const TOOL = "usage-review-sorter";
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL)
    : `avinashba.${TOOL}.v1`;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const VERSION = 1;
  const FIELDS = S.KEYS.concat(S.OPTIONAL_KEYS);
  const DELIMITERS = ["\t", ",", ";"];
  const SAMPLE_LINK = /^#sample=([\w-]+)$/;
  const MAX_ROWS = 2000; // as many rows as parseInventory reads
  const SUMMARY_MAX = 60;
  const GROUP_ORDER = ["Migrate", "Redesign", "Automate", "Retire", "Not decided"];

  // ---------------------------------------------------------------------------
  // Writing and reading the saved text

  function serializeState(state) {
    const s = state || {};
    const rows = (s.rows || []).map((row) => {
      const out = {};
      for (const key of FIELDS) out[key] = text(row[key]);
      out.extra = (row.extra || []).map(text);
      return out;
    });
    return JSON.stringify({
      version: VERSION,
      rows,
      format: cleanFormat(s.format || {}),
      // The rows hold everything the box shows, so the box's text is only
      // needed when it gave no rows, such as a header with nothing under it.
      text: rows.length ? "" : text(s.text),
      rules: rulesChanges(s.rules),
    });
  }

  function parseState(json) {
    let data;
    try {
      data = JSON.parse(json);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== VERSION) return null;
    if (!Array.isArray(data.rows) || !isObject(data.format)) return null;
    if (data.text !== undefined && typeof data.text !== "string") return null;
    const extraHeaders = data.format.extraHeaders === undefined ? [] : data.format.extraHeaders;
    if (!isStringList(extraHeaders)) return null;
    const format = cleanFormat(Object.assign({}, data.format, { extraHeaders }));

    const rows = [];
    for (const item of data.rows) {
      if (!isObject(item)) return null;
      const row = S.blankRow(format); // a fresh id for this page
      for (const key of FIELDS) {
        const value = item[key];
        if (value === undefined || value === null) continue; // a missing field is blank
        if (typeof value !== "string") return null;
        row[key] = value;
      }
      if (item.extra !== undefined) {
        if (!isStringList(item.extra)) return null;
        row.extra = format.extraHeaders.map((_, i) => item.extra[i] || "");
      }
      rows.push(row);
    }
    const box = rows.length ? "" : data.text || "";
    return { rows, format, text: box, rules: rulesFrom(data.rules), hasWork: rows.length > 0 || box.trim() !== "" };
  }

  function cleanFormat(f) {
    const optional = isObject(f.optional) ? f.optional : {};
    return {
      delimiter: DELIMITERS.includes(f.delimiter) ? f.delimiter : "\t",
      hasHeader: f.hasHeader === true,
      optional: { uses90: optional.uses90 === true, users: optional.users === true },
      extraHeaders: (Array.isArray(f.extraHeaders) ? f.extraHeaders : []).map(text),
    };
  }

  // ---------------------------------------------------------------------------
  // Rules: only the changes are saved, so a later improvement to the default
  // rules still reaches people who changed one points value.

  function rulesChanges(rules) {
    if (!isObject(rules)) return null;
    const D = S.DEFAULT_RULES;
    const points = {};
    const phrases = {};
    for (const id of Object.keys(D.points)) {
      const n = isObject(rules.points) ? rules.points[id] : undefined;
      if (isPoints(n) && n !== D.points[id]) points[id] = n;
    }
    for (const id of Object.keys(D.phrases)) {
      const list = isObject(rules.phrases) ? rules.phrases[id] : undefined;
      if (isStringList(list) && list.join("\n") !== D.phrases[id].join("\n")) phrases[id] = list.slice();
    }
    const out = {};
    if (Object.keys(points).length) out.points = points;
    if (Object.keys(phrases).length) out.phrases = phrases;
    return Object.keys(out).length ? out : null;
  }

  // The default rules with the saved changes on top. Anything the current
  // rules don't know, or that isn't the right kind of value, is ignored.
  function rulesFrom(changes) {
    const rules = S.cloneRules(S.DEFAULT_RULES);
    if (!isObject(changes)) return rules;
    if (isObject(changes.points)) {
      for (const id of Object.keys(rules.points)) {
        if (isPoints(changes.points[id])) rules.points[id] = changes.points[id];
      }
    }
    if (isObject(changes.phrases)) {
      for (const id of Object.keys(rules.phrases)) {
        const list = changes.phrases[id];
        if (isStringList(list)) rules.phrases[id] = list.map((p) => p.trim()).filter(Boolean);
      }
    }
    return rules;
  }

  // ---------------------------------------------------------------------------
  // Storage

  function loadState(storage) {
    return loadStored(storage).state;
  }

  // The saved work, and whether something was saved that couldn't be read.
  function loadStored(storage) {
    let saved = null;
    try {
      saved = storage ? storage.getItem(STORAGE_KEY) : null;
    } catch (e) {
      return { state: null, unreadable: false };
    }
    if (saved === null || saved === undefined) return { state: null, unreadable: false };
    const state = parseState(saved);
    if (!state) forget(storage);
    return { state, unreadable: !state && String(saved).trim() !== "" };
  }

  function saveState(storage, state) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeState(state));
      return true;
    } catch (e) {
      return false; // full or blocked: the page works on without saving
    }
  }

  // The first edit to an example replaces the saved rows, so the rows saved
  // before are copied aside first. Undo brings them back while the tab is
  // open; the copy is there for anything beyond that.
  function backupSaved(storage) {
    const state = loadState(storage);
    if (!state || !state.hasWork) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeState(state));
    } catch (e) {
      // Full or blocked: Undo still has the rows while the tab is open.
    }
    return state;
  }

  // Start over empties the rows and the box. The rules are the user's own
  // tuning, so they stay; "Reset the rules" in the Rules view resets them.
  function startOverState(rules) {
    return { rows: [], format: cleanFormat({}), text: "", rules: rulesFrom(rulesChanges(rules)) };
  }

  function forget(storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (e) {
      // Blocked storage can't hold anything worth removing.
    }
  }

  // ---------------------------------------------------------------------------
  // What to show when the page opens

  function hasShareLink(hash) {
    return /^#?share=/.test(String(hash || ""));
  }

  function startPlan(options) {
    const o = options || {};
    const samples = o.samples || [];
    // A share link from the project bar wins, then a link to a sample, for
    // example from a guide. Other things after the #, such as #how-it-works,
    // are places on the page, not your work.
    if (hasShareLink(o.hash)) return { kind: "share" };
    const linked = (String(o.hash || "").match(SAMPLE_LINK) || [])[1];
    const sample = linked && samples.find((s) => s.id === linked);
    if (sample) return { kind: "sample", sample };
    const { state, unreadable } = loadStored(o.storage);
    if (state) return { kind: "saved", state };
    if (String(o.keptText || "").trim()) return { kind: "kept" };
    if (unreadable) return { kind: "unreadable" };
    const example = samples.find((s) => s.id === o.example) || samples[0];
    return example ? { kind: "example", sample: example } : { kind: "empty" };
  }

  // ---------------------------------------------------------------------------
  // The project bar and the project pack

  // A share link carries the saved work. It is checked the same way, and
  // cut to as many rows as the page reads from a sheet.
  function readShared(data) {
    if (!isObject(data)) return null;
    let state = null;
    try {
      state = parseState(JSON.stringify(data));
    } catch (e) {
      return null;
    }
    if (!state) return null;
    if (state.rows.length > MAX_ROWS) state.rows = state.rows.slice(0, MAX_ROWS);
    return state;
  }

  // The note the project bar keeps: how many items and where they went, in
  // at most 60 characters ("15 items: 4 migrate, 3 redesign, 3 automate,
  // 3 retire"). There's no name for the work, so no title.
  function describeWork(summary) {
    const s = summary || {};
    const listed = Number(s.listed) || 0;
    if (!listed) return { title: "", summary: "No items yet" };
    const num = (n) => n.toLocaleString("en-US");
    const counts = new Map((Array.isArray(s.byGroup) ? s.byGroup : []).map((g) => [g.group, Number(g.count) || 0]));
    const head = `${num(listed)} ${listed === 1 ? "item" : "items"}`;
    const groups = GROUP_ORDER.slice(0, 4).filter((g) => counts.get(g)).map((g) => `${num(counts.get(g))} ${g.toLowerCase()}`);
    const undecided = counts.get("Not decided") || 0;
    const tries = [
      groups.concat(undecided ? [`${num(undecided)} not decided`] : []),
      groups,
      [`${num(listed - undecided)} decided`, `${num(undecided)} not decided`].filter((x) => !/^0 /.test(x)),
    ];
    for (const parts of tries) {
      const text = parts.length ? `${head}: ${parts.join(", ")}` : head;
      if (parts.length && text.length <= SUMMARY_MAX) return { title: "", summary: text };
    }
    return { title: "", summary: head };
  }

  // The things a comment can be about: each group, then each item in the
  // sheet's order. Item ids come from the names, so they stay the same when
  // rows move or the page reloads.
  function reviewItems(analyses) {
    const out = GROUP_ORDER.map((g) => ({ id: `group:${g.toLowerCase().replace(/\s+/g, "-")}`, label: `Group: ${g}`, group: g }));
    const seen = new Map();
    for (const a of Array.isArray(analyses) ? analyses : []) {
      if (!a || a.excluded) continue;
      const name = String(a.name || "").replace(/\s+/g, " ").trim();
      const base = `item:${name.toLowerCase().slice(0, 120)}`;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      out.push({ id: n > 1 ? `${base}#${n}` : base, label: `Item ${a.index}: ${name}`.slice(0, 200), rowId: a.row && a.row.id });
    }
    return out;
  }

  // One section of the project pack: the meeting summary, with its headings
  // one level down so they sit under the tool's name. null when nothing
  // usable is saved. Never throws.
  function pack(saved) {
    try {
      const state = readShared(saved);
      if (!state || !state.rows.length) return null;
      const analyses = S.analyze(state.rows, state.rules);
      if (!analyses.some((a) => !a.excluded)) return null;
      const markdown = S.markdownSummary(analyses)
        .replace(/^# Usage review summary\n+/, "")
        .replace(/^## /gm, "### ")
        .trim();
      return { title: "", markdown };
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function isStringList(x) {
    return Array.isArray(x) && x.every((v) => typeof v === "string");
  }

  function isPoints(n) {
    return typeof n === "number" && Number.isFinite(n) && n >= 0;
  }

  function text(v) {
    return String(v === null || v === undefined ? "" : v);
  }

  return {
    STORAGE_KEY, BACKUP_KEY, MAX_ROWS, serializeState, parseState, loadState, saveState, backupSaved, startOverState, startPlan, rulesChanges, rulesFrom,
    hasShareLink, readShared, describeWork, reviewItems, pack,
  };
});
