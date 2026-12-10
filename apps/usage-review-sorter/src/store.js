/*
 * Keeps your work in this browser's own storage (localStorage), so a refresh
 * doesn't lose it, and decides what the page shows when it opens. No DOM, no
 * network: the page passes the storage object in.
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
 *   { kind: "sample", sample }   a #sample=<id> link wins over everything
 *   { kind: "saved", state }     your work from last time
 *   { kind: "kept" }             text the browser kept in the box after a reload
 *   { kind: "example", sample }  a first visit: the worked example
 *   { kind: "empty" }            no samples at all
 * backupSaved(storage)      -> copies saved work with rows or text to BACKUP_KEY, just
 *                              before an example becomes the saved work; returns
 *                              that state, or null when there was nothing to keep
 * startOverState(rules)     -> the empty page after Start over. Your rules stay:
 *                              they are reset only with "Reset the rules".
 * rulesChanges(rules), rulesFrom(changes)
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

  const STORAGE_KEY = "avinashba.usage-review-sorter.v1";
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const VERSION = 1;
  const FIELDS = S.KEYS.concat(S.OPTIONAL_KEYS);
  const DELIMITERS = ["\t", ",", ";"];
  const SAMPLE_LINK = /^#sample=([\w-]+)$/;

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
    let saved = null;
    try {
      saved = storage ? storage.getItem(STORAGE_KEY) : null;
    } catch (e) {
      return null;
    }
    if (saved === null || saved === undefined) return null;
    const state = parseState(saved);
    if (!state) forget(storage);
    return state;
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

  function startPlan(options) {
    const o = options || {};
    const samples = o.samples || [];
    // A link to a sample, for example from a guide, wins. Other things after
    // the #, such as #how-it-works, are places on the page, not your work.
    const linked = (String(o.hash || "").match(SAMPLE_LINK) || [])[1];
    const sample = linked && samples.find((s) => s.id === linked);
    if (sample) return { kind: "sample", sample };
    const state = loadState(o.storage);
    if (state) return { kind: "saved", state };
    if (String(o.keptText || "").trim()) return { kind: "kept" };
    const example = samples.find((s) => s.id === o.example) || samples[0];
    return example ? { kind: "example", sample: example } : { kind: "empty" };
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

  return { STORAGE_KEY, BACKUP_KEY, serializeState, parseState, loadState, saveState, backupSaved, startOverState, startPlan, rulesChanges, rulesFrom };
});
