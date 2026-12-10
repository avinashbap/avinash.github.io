/*
 * What the page shows when it opens, and the one thing it remembers.
 *
 * Exports often hold customer or financial data, so this tool never saves
 * what you load: no file contents, pasted text, column names or keys. The
 * only thing it stores is a small flag, {"version":1,"cleared":true}, after
 * you press Start over, so the next visit opens empty instead of showing the
 * example again. Loading a sample removes the flag.
 *
 * startupChoice(hash, storage, samples) decides what to show:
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

  const STORAGE_KEY = "avinashba.compare-exports.v1";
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

  // The sample id in a link such as #sample=customers, or "".
  function linkedSampleId(hash) {
    const m = /^#sample=([\w-]+)$/.exec(hash || "");
    return m ? m[1] : "";
  }

  // A link to a sample wins. Otherwise the page opens empty if the user
  // pressed Start over last time, and with the example if not. Other things
  // after #, such as #how-private, are places on the page, not saved state.
  function startupChoice(hash, storage, samples) {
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

  return {
    STORAGE_KEY, DEFAULT_SAMPLE,
    serializeFlag, parseFlag, readCleared, rememberCleared, forgetCleared,
    linkedSampleId, startupChoice, replacesExample,
  };
});
