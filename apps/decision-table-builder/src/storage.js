/*
 * Saving the table in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked (private windows, some file:// pages), and
 * the tool must then work exactly as it does without saving.
 *
 * What's stored, under STORAGE_KEY, is JSON:
 *   { version: 1, table: { ...the table, see src/table.js } }
 *
 * API
 *   STORAGE_KEY, STORAGE_VERSION
 *   openStorage(win)                 win.localStorage, or null when it's blocked
 *   serializeWork(table)             the JSON string to store
 *   parseWork(raw)                   the stored table, cleaned, or null when raw is
 *                                    missing, malformed, from another version or
 *                                    missing fields
 *   loadWork(storage)                the saved table or null; removes bad data
 *   saveWork(storage, table)         true when it was written
 *   isBlankWork(table)               true for the empty table Start over leaves
 *   BACKUP_KEY                       where backupSavedWork keeps a copy
 *   backupSavedWork(storage)         copies the saved table to BACKUP_KEY, when
 *                                    there is one and it isn't blank, and returns
 *                                    it (or null). Called just before a sample
 *                                    that's been changed is saved over it.
 *   startingPoint(hash, storage, samples, defaultId)
 *       { from, table, sampleId }. from is one of:
 *         "link"     the address names a sample (#sample=<id>); it wins
 *         "saved"    work saved in this browser
 *         "empty"    saved work that is just the empty table, after Start over
 *         "example"  nothing saved: the default sample, as a worked example
 *   openingPoint(hash, storage, samples, defaultId)
 *       the same, except that saved work that can't be read gives from
 *       "damaged" and the empty table, so the page says so instead of
 *       quietly showing the example
 *   readStored(value)                the table in a stored value that's already been
 *                                    parsed ({ version: 1, table }), cleaned, or null
 *                                    when it's the wrong shape or version, or far too big
 *   readShared(data)                 the same, for the work in a share link
 *   pack(saved, today)               { title, markdown } for the project pack, or null
 *                                    when there's no table or it's empty; never throws
 *
 * The page saves to the project chosen in the project bar
 * (../shared/workspace.js): STORAGE_KEY is that project's key in the page,
 * and "avinashba.decision-table-builder.v1" ("My work") in Node.
 *
 * Runs in the browser (window.DecisionTable) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./table.js"), null);
  else root.DecisionTable = Object.assign(root.DecisionTable || {}, factory(root.DecisionTable, root.AvinashWorkspace || null));
})(typeof self !== "undefined" ? self : this, function (T, W) {
  "use strict";

  const TOOL_ID = "decision-table-builder";
  const STORAGE_KEY = W && typeof W.key === "function" ? W.key(TOOL_ID) : `avinashba.${TOOL_ID}.v1`;
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  // Far beyond any table a person reads, so a damaged or hostile value can't
  // stall the page. Stored work over these is treated as unreadable.
  const MAX_STORED = { rules: 10000, conditions: 200, values: 5000 };

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(table) {
    return JSON.stringify({ version: STORAGE_VERSION, table: T.normalize(table) });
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

  function readStored(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.table)) return null;
    const t = data.table;
    if (!Array.isArray(t.conditions) || !Array.isArray(t.rules)) return null;
    if (t.rules.length > MAX_STORED.rules || t.conditions.length > MAX_STORED.conditions) return null;
    if (t.conditions.some((c) => isObject(c) && Array.isArray(c.values) && c.values.length > MAX_STORED.values)) return null;
    return T.normalize(t);
  }

  // The work in a share link (../shared/workspace.js receiveShare): the same
  // shape as what's stored, and just as untrusted.
  function readShared(data) {
    try {
      return readStored(data);
    } catch (e) {
      return null;
    }
  }

  // The project pack (../workspace/): saved is the parsed stored value, from
  // this browser or a file, so it's checked like anything else from outside.
  function pack(saved) {
    try {
      const table = readStored(saved);
      if (!table || isBlankWork(table)) return null;
      return { title: table.name, markdown: T.packMarkdown(table) };
    } catch (e) {
      return null;
    }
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
    const table = parseWork(raw);
    if (!table) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Nothing more to do: it's ignored either way.
      }
    }
    return table;
  }

  function saveWork(storage, table) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(table));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(table) {
    return JSON.stringify(T.normalize(table)) === JSON.stringify(T.normalize(T.blankTable()));
  }

  // The first change to a sample makes it the work saved in this browser.
  // The work that was saved before is copied aside first, so it isn't lost
  // even after the page is closed, and returned so Undo can bring it back.
  // Blank or unreadable work isn't worth keeping.
  function backupSavedWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    const table = parseWork(raw);
    if (!table || isBlankWork(table)) return null;
    try {
      storage.setItem(BACKUP_KEY, raw);
    } catch (e) {
      // Storage is full or blocked: Undo can still bring it back this visit.
    }
    return table;
  }

  // A link that names a sample wins over saved work and the example, so a
  // guide can link to one. Any other hash, such as #how-private, is just a
  // place on the page.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", table: T.normalize(sample.table), sampleId: sample.id };

    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", table: saved, sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", table: T.normalize(example.table), sampleId: example.id };
    return { from: "empty", table: T.normalize(T.blankTable()), sampleId: null };
  }

  // Saved work that's there but can't be read opens the empty table with a
  // note, not the example, so it's clear why the saved table isn't back. A
  // sample link still wins. (startingPoint removes the unreadable data.)
  function openingPoint(hash, storage, samples, defaultId) {
    let raw = null;
    try {
      raw = storage ? storage.getItem(STORAGE_KEY) : null;
    } catch (e) {
      raw = null;
    }
    const start = startingPoint(hash, storage, samples, defaultId);
    if (start.from === "link" || raw === null || raw === undefined || parseWork(raw)) return start;
    return { from: "damaged", table: T.normalize(T.blankTable()), sampleId: null };
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, backupSavedWork, startingPoint,
    openingPoint, readStored, readShared, pack,
  };
});
