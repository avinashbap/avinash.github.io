/*
 * Saving the matrix in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked (private windows, some file:// pages), and
 * the tool must then work exactly as it does without saving.
 *
 * What's stored, under STORAGE_KEY, is JSON:
 *   { version: 1, matrix: { ...the matrix, see src/trace.js } }
 *
 * API
 *   STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY
 *   openStorage(win)                 win.localStorage, or null when it's blocked
 *   serializeWork(matrix)             the JSON string to store
 *   parseWork(raw)                   the stored matrix, cleaned, or null when raw is
 *                                    missing, malformed, from another version or
 *                                    missing fields
 *   loadWork(storage)                the saved matrix or null; removes bad data
 *   saveWork(storage, matrix)         true when it was written
 *   isBlankWork(matrix)               true for the empty matrix Start over leaves
 *   backupSavedWork(storage)         copies saved work that isn't blank to BACKUP_KEY,
 *                                    just before a sample becomes the user's work;
 *                                    returns that work, or null when there was none
 *   startingPoint(hash, storage, samples, defaultId)
 *       { from, matrix, sampleId }. from is one of:
 *         "link"     the address names a sample (#sample=<id>); it wins
 *         "saved"    work saved in this browser
 *         "empty"    saved work that is just the empty matrix, after Start over
 *         "example"  nothing saved: the default sample, as a worked example
 *
 * Runs in the browser (window.Trace) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./trace.js"));
  else root.Trace = Object.assign(root.Trace || {}, factory(root.Trace));
})(typeof self !== "undefined" ? self : this, function (T) {
  "use strict";

  const STORAGE_KEY = "avinashba.traceability-matrix.v1";
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(matrix) {
    return JSON.stringify({ version: STORAGE_VERSION, matrix: T.normalize(matrix) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.matrix)) return null;
    const t = data.matrix;
    if (!Array.isArray(t.requirements) || !t.items || typeof t.items !== "object") return null;
    return T.normalize(t);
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
    const matrix = parseWork(raw);
    if (!matrix) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Nothing more to do: it's ignored either way.
      }
    }
    return matrix;
  }

  function saveWork(storage, matrix) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(matrix));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(matrix) {
    return JSON.stringify(T.normalize(matrix)) === JSON.stringify(T.normalize(T.blankMatrix()));
  }

  // The first edit to a sample makes it the user's work, and the save after
  // it would replace what they had. A copy of that goes under BACKUP_KEY
  // first, so it isn't lost. Blank or unreadable work isn't worth keeping.
  function backupSavedWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    const matrix = parseWork(raw);
    if (!matrix || isBlankWork(matrix)) return null;
    try {
      storage.setItem(BACKUP_KEY, raw);
    } catch (e) {
      // The page still holds it, for Undo, while the tab is open.
    }
    return matrix;
  }

  // A link that names a sample wins over saved work and the example, so a
  // guide can link to one. Any other hash, such as #how-private, is just a
  // place on the page.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", matrix: T.normalize(sample.matrix), sampleId: sample.id };

    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", matrix: saved, sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", matrix: T.normalize(example.matrix), sampleId: example.id };
    return { from: "empty", matrix: T.normalize(T.blankMatrix()), sampleId: null };
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, backupSavedWork, startingPoint,
  };
});
