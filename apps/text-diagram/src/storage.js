/*
 * Saved work for Text to Diagram. Your diagram text is kept in this
 * browser's own storage (localStorage), so a refresh doesn't lose it. It
 * never leaves your computer: storage belongs to this browser, and nothing
 * here touches the network.
 *
 * Saved as JSON under STORAGE_KEY: { "version": 1, "text": "..." }
 *
 * serializeWork(text) -> string
 * parseWork(raw) -> { text } | null
 *   null when there is nothing, it isn't JSON, or it is from another version.
 * readWork(storage) -> { text } | null
 *   Removes saved data it can't use. Never throws.
 * writeWork(storage, text) -> boolean
 *   false when storage is missing, full or blocked. Never throws.
 * backupWork(storage) -> the saved text that was copied, or null
 *   Copies saved work that isn't blank to BACKUP_KEY, just before an example
 *   or a shared diagram becomes the saved work. Never throws.
 * addressHasState(hash, sampleIds) -> boolean
 *   true for a known #sample=<id> or a share link (#t=... or #z=...).
 * startPlan(hash, storage, sampleIds) -> what to show when the page opens:
 *   { from: "address", note: null }      a sample or share link: the link wins
 *   { from: "saved", text, note }        work from last time; note is
 *                                        "restored", or null when it is blank
 *   { from: "example", sample, note: "example" }   a first visit
 *
 * The storage object is passed in, so the tests can hand over a fake one,
 * or one that throws like a blocked or full browser storage does.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORAGE_KEY = "avinashba.text-diagram.v1";
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const VERSION = 1;
  const DEFAULT_SAMPLE = "online-order";

  function serializeWork(text) {
    return JSON.stringify({ version: VERSION, text: String(text) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string") return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (data.version !== VERSION || typeof data.text !== "string") return null;
    return { text: data.text };
  }

  function readWork(storage) {
    let raw = null;
    try {
      raw = storage ? storage.getItem(STORAGE_KEY) : null;
    } catch (e) {
      return null;
    }
    if (raw === null || raw === undefined) return null;
    const work = parseWork(raw);
    if (!work) forgetWork(storage);
    return work;
  }

  function writeWork(storage, text) {
    try {
      if (!storage) return false;
      storage.setItem(STORAGE_KEY, serializeWork(text));
      return true;
    } catch (e) {
      return false;
    }
  }

  // The first edit to an example replaces the saved work, so the work saved
  // before is copied aside first. Undo brings it back while the tab is open;
  // the copy is there for anything beyond that.
  function backupWork(storage) {
    const work = readWork(storage);
    if (!work || !work.text.trim()) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(work.text));
    } catch (e) {
      // Full or blocked: Undo still has the text while the tab is open.
    }
    return work.text;
  }

  function forgetWork(storage) {
    try {
      if (storage) storage.removeItem(STORAGE_KEY);
    } catch (e) {
      // Blocked storage can't hold bad data either.
    }
  }

  // Matches what the page can open from the address: a sample it knows, or
  // a share link, which chat apps sometimes percent-encode. Other hashes,
  // such as #how-private, are only places on the page.
  function addressHasState(hash, sampleIds) {
    const raw = String(hash || "").replace(/^#/, "");
    const sample = (raw.match(/^sample=([\w-]+)$/) || [])[1];
    if (sample) return (sampleIds || []).includes(sample);
    let h = raw;
    try {
      h = decodeURIComponent(h);
    } catch (e) {
      // Leave it as it was; the pattern decides.
    }
    return /^[tz]=[A-Za-z0-9_-]*$/.test(h);
  }

  // A link always wins, and opening one reads and writes no storage, so
  // the saved diagram stays as it was until the person edits.
  function startPlan(hash, storage, sampleIds) {
    if (addressHasState(hash, sampleIds)) return { from: "address", note: null };
    const work = readWork(storage);
    if (work) return { from: "saved", text: work.text, note: work.text.trim() ? "restored" : null };
    return { from: "example", sample: DEFAULT_SAMPLE, note: "example" };
  }

  return { STORAGE_KEY, BACKUP_KEY, DEFAULT_SAMPLE, serializeWork, parseWork, readWork, writeWork, backupWork, addressHasState, startPlan };
});
