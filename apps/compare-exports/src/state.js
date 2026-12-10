/*
 * What the page shows when it opens, and the one thing it remembers.
 *
 * Exports often hold customer or financial data, so this tool never saves
 * what you load: no file contents, pasted text, column names or keys. The
 * only thing it stores is a small flag, {"version":1,"cleared":true}, after
 * you press Start over, so the next visit opens empty instead of showing the
 * example again. Loading a sample removes the flag.
 *
 * With the project bar (../shared/workspace.js) the flag lives under its own
 * key, "avinashba.compare-exports.v1.cleared", beside the projects rather
 * than in one: the tool's key in a project is where its work would be, and
 * a flag there would look like work on My workspace and in a share link. A
 * flag left under the old key from before projects is moved (moveOldFlag).
 *
 * startupChoice(hash, storage, samples) decides what to show:
 *   { show: "shared" }            a share link (#share=): there's nothing to
 *                                 show, because this tool never keeps exports
 *   { show: "sample", sample }    a link such as #sample=invoices
 *   { show: "empty" }             the user pressed Start over last time
 *   { show: "example", sample }   a first visit: the default sample, with a note
 *
 * replacesExample(text, exampleText) says whether the user has put their own
 * data in a box that held the example, so the page can clear the example
 * from the other box rather than compare the user's file with it.
 *
 * storage is window.localStorage or anything with getItem, setItem and
 * removeItem. It may be null, or throw on every call (private windows, some
 * pages opened from disk): the tool then works exactly as it would without it.
 *
 * Runs in the browser (window.CompareExports) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CompareExports = Object.assign(root.CompareExports || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // The tool's key from before projects. Without workspace.js (in Node, or a
  // copy of this folder on its own) the flag stays there.
  const OLD_KEY = "avinashba.compare-exports.v1";
  /* global AvinashWorkspace */
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace ? `${OLD_KEY}.cleared` : OLD_KEY;
  const DEFAULT_SAMPLE = "customers";

  // The whole of what's ever stored.
  function serializeFlag() {
    return JSON.stringify({ version: 1, cleared: true });
  }

  // Accepts only the exact flag above. Anything else, such as malformed JSON,
  // another version, a missing field or extra fields, is not the flag.
  function parseFlag(raw) {
    if (typeof raw !== "string") return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const fields = Object.keys(data).sort().join(",");
    if (fields !== "cleared,version" || data.version !== 1 || data.cleared !== true) return null;
    return { version: 1, cleared: true };
  }

  // True when the user pressed Start over last time. A value that isn't the
  // flag is removed, so nothing unexpected stays behind.
  function readCleared(storage) {
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return false;
    }
    if (raw === null || raw === undefined) return false;
    if (parseFlag(raw)) return true;
    forgetCleared(storage);
    return false;
  }

  // Returns false when storage is missing, full or blocked.
  function rememberCleared(storage) {
    try {
      storage.setItem(STORAGE_KEY, serializeFlag());
      return true;
    } catch (e) {
      return false;
    }
  }

  function forgetCleared(storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (e) {
      // Nothing to do: without storage there's nothing to remove.
    }
  }

  // Moves a flag left under the old key to the flag's own key. Only the exact
  // flag is moved; anything else there is left alone, because it isn't this
  // page's to remove.
  function moveOldFlag(storage) {
    if (STORAGE_KEY === OLD_KEY || !storage) return false;
    let raw;
    try {
      raw = storage.getItem(OLD_KEY);
    } catch (e) {
      return false;
    }
    if (!parseFlag(raw)) return false;
    if (!rememberCleared(storage)) return false;
    try {
      storage.removeItem(OLD_KEY);
    } catch (e) {
      return false;
    }
    return true;
  }

  // The sample id in a link such as #sample=customers, or "".
  function linkedSampleId(hash) {
    const m = /^#sample=([\w-]+)$/.exec(hash || "");
    return m ? m[1] : "";
  }

  // A share link wins, and opens the page empty: this tool keeps no exports,
  // so a link can't carry any, and showing the example instead would look
  // like what was shared. Then a link to a sample. Otherwise the page opens
  // empty if the user pressed Start over last time, and with the example if
  // not. Other things after #, such as #how-private, are places on the page,
  // not saved state.
  function startupChoice(hash, storage, samples) {
    if (/^#share=/.test(hash || "")) return { show: "shared" };
    const id = linkedSampleId(hash);
    const linked = id ? samples.find((s) => s.id === id) : null;
    if (linked) return { show: "sample", sample: linked };
    if (readCleared(storage)) return { show: "empty" };
    const example = samples.find((s) => s.id === DEFAULT_SAMPLE) || samples[0];
    return example ? { show: "example", sample: example } : { show: "empty" };
  }

  // Editing a value or a column name in the example doesn't count; pasting or
  // typing over it does. It counts once fewer than half of the example's
  // lines are still there. An empty box doesn't count yet.
  function replacesExample(text, exampleText) {
    const own = String(text || "");
    if (!own.trim()) return false;
    const lines = String(exampleText || "").split(/\r\n|\n|\r/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return true;
    const present = new Set(own.split(/\r\n|\n|\r/).map((l) => l.trim()));
    const kept = lines.filter((l) => present.has(l)).length;
    return kept * 2 < lines.length;
  }

  // ---------------------------------------------------------------------------
  // The project bar (../shared/workspace.js)

  // The rules, as the page names them, by the id of their control.
  const RULES = [
    ["opt-trim", "Trim spaces"],
    ["opt-case", "Ignore upper and lower case"],
    ["opt-empty", "Treat empty and missing as equal"],
    ["opt-numbers", "Compare numbers as numbers"],
    ["opt-thousands", "Also allow thousands separators"],
    ["opt-dates", "Dates written in different formats"],
  ];
  const GROUPS = [
    ["changed", "Changed rows"],
    ["removed", "Rows only in Before"],
    ["added", "Rows only in After"],
    ["keys", "Key problems (repeated or blank keys)"],
  ];
  const ROW_KINDS = new Map([["changed", "changed"], ["removed", "only in Before"], ["added", "only in After"]]);
  const MAX_ITEMS = 200;

  // What a comment can be about: each kind of difference found, each column
  // with changes, each rule, then each row that differs, by its key, until
  // there are 200. result is the comparison (from compare); rowKey(d) gives
  // a difference's key as text. Ids come from names and keys, not positions,
  // so a comment stays with its row or column when the same files are
  // compared again. Each item also says where Go to goes: type is "group",
  // "column", "rule" or "row", and target is the filter value, the Before
  // column, the rule's control or the difference's place in result.diffs.
  // Never throws.
  function commentItems(result, rowKey) {
    const out = [];
    const seen = new Map();
    const add = (base, label, type, target) => {
      if (out.length >= MAX_ITEMS) return;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      out.push({ id: n > 1 ? `${base}#${n}` : base, label: label.slice(0, 200), type, target });
    };
    const diffs = result && Array.isArray(result.diffs) ? result.diffs : [];
    const columns = result && Array.isArray(result.columns) ? result.columns : [];
    for (const [kind, label] of GROUPS) {
      const n = diffs.filter((d) => (kind === "keys" ? d.kind === "duplicate" || d.kind === "blank" : d.kind === kind)).length;
      if (n) add(`kind:${kind}`, label, "group", kind);
    }
    for (const col of columns) {
      if (col && col.changed) add(`column:${oneLine(col.name).toLowerCase()}`, `Changes in “${oneLine(col.name)}”`, "column", col.before);
    }
    for (const [id, label] of RULES) add(`rule:${id}`, `Rule: ${label}`, "rule", id);
    for (let i = 0; i < diffs.length && out.length < MAX_ITEMS; i++) {
      const d = diffs[i];
      if (!d || !ROW_KINDS.has(d.kind)) continue;
      let key = "";
      try {
        key = oneLine(typeof rowKey === "function" ? rowKey(d) : "");
      } catch (e) {
        key = "";
      }
      if (!key) continue;
      add(`row:${d.kind}:${key.toLowerCase()}`, `Row ${key} (${ROW_KINDS.get(d.kind)})`, "row", i);
    }
    return out;
  }

  function oneLine(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 150);
  }

  // The project pack's part for this tool. It is always null: the tool never
  // keeps the exports you load, so a project holds nothing of it to put in
  // the pack. (A comment about a row or a rule is in the pack's comments.)
  function pack() {
    return null;
  }

  return {
    STORAGE_KEY, OLD_KEY, DEFAULT_SAMPLE,
    serializeFlag, parseFlag, readCleared, rememberCleared, forgetCleared, moveOldFlag,
    linkedSampleId, startupChoice, replacesExample,
    RULES, commentItems, pack,
  };
});
