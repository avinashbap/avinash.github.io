/*
 * Saving the matrix in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked (private windows, some file:// pages), and
 * the tool must then work exactly as it does without saving.
 *
 * What's stored, under STORAGE_KEY, is JSON:
 *   { version: 1, matrix: { ...the matrix, see src/trace.js } }
 * STORAGE_KEY belongs to the project the page is in (../shared/workspace.js,
 * loaded first in the page): "avinashba.traceability-matrix.v1" for My work,
 * the key used before projects, with the project's id added for any other.
 * Without the workspace (in Node, or a copy without it) it's that first key.
 *
 * API
 *   STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY
 *   openStorage(win)                 win.localStorage, or null when it's blocked
 *   serializeWork(matrix)             the JSON string to store
 *   readStored(value)                the matrix from a stored value already read
 *                                    as JSON, cleaned, or null when it isn't one
 *                                    or holds more than a matrix can (T.tooBig)
 *   readShared(value)                the same, for work that came in a share link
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
 *         "damaged"  something is saved but can't be read: the empty matrix,
 *                    and the page says so
 *         "example"  nothing saved: the default sample, as a worked example
 *   pack(saved, today?)              { title, markdown } for the project pack on
 *                                    My workspace, from the stored value; null when
 *                                    it's empty or can't be read. Never throws.
 *
 * Runs in the browser (window.Trace) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./trace.js"), null);
  else root.Trace = Object.assign(root.Trace || {}, factory(root.Trace, root.AvinashWorkspace || null));
})(typeof self !== "undefined" ? self : this, function (T, W) {
  "use strict";

  const TOOL_ID = "traceability-matrix";
  const STORAGE_KEY = W && typeof W.key === "function" ? W.key(TOOL_ID) : `avinashba.${TOOL_ID}.v1`;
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

  function readStored(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.matrix)) return null;
    const t = data.matrix;
    if (!Array.isArray(t.requirements) || !t.items || typeof t.items !== "object") return null;
    // More than a matrix holds can't have been made here, and would make
    // the page crawl: it's refused like any other damaged save.
    if (T.tooBig(t)) return null;
    try {
      return T.normalize(t);
    } catch (e) {
      return null;
    }
  }

  // A share link carries the stored value as it is, from someone else's
  // browser, so it's read the same careful way.
  function readShared(data) {
    return readStored(data);
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return readStored(data);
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
  // place on the page. Saved work that can't be read opens as the empty
  // matrix, not the example, so the page can say what happened.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", matrix: T.normalize(sample.matrix), sampleId: sample.id };

    const there = hasSaved(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", matrix: saved, sampleId: null };
    if (there) return { from: "damaged", matrix: T.normalize(T.blankMatrix()), sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", matrix: T.normalize(example.matrix), sampleId: example.id };
    return { from: "empty", matrix: T.normalize(T.blankMatrix()), sampleId: null };
  }

  function hasSaved(storage) {
    if (!storage) return false;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return raw !== null && raw !== undefined;
    } catch (e) {
      return false;
    }
  }

  // The project pack on My workspace: the matrix's name and the matrix in
  // Markdown (see packMarkdown in src/trace.js). saved is the stored value
  // as read from storage or a project file, so anything can be in it.
  function pack(saved) {
    try {
      const m = readStored(saved);
      if (!m) return null;
      const markdown = T.packMarkdown(m);
      return markdown ? { title: m.name, markdown } : null;
    } catch (e) {
      return null;
    }
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    openStorage, serializeWork, readStored, readShared, parseWork, loadWork, saveWork, isBlankWork, backupSavedWork, startingPoint,
    pack,
  };
});
