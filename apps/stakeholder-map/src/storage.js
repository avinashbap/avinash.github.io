/*
 * Saving the map in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked, and the tool must then work as before.
 *
 * Stored under STORAGE_KEY as JSON: { version: 1, map: { ...see map.js } }
 *
 * BACKUP_KEY holds a copy of the user's own map, in the same form, made just
 * before the first edit to a sample replaces it as the saved work. Start
 * over removes it, so a shared computer keeps nothing.
 *
 * startingPoint(hash, storage, samples, defaultId) gives { from, map, sampleId }:
 *   "link"     the address names a sample (#sample=<id>); it wins
 *   "saved"    work saved in this browser
 *   "empty"    saved work that is just the empty map, after Start over
 *   "example"  nothing saved: the default sample, as a worked example
 *
 * Runs in the browser (window.StakeholderMap) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./map.js"));
  else root.StakeholderMap = Object.assign(root.StakeholderMap || {}, factory(root.StakeholderMap));
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  const STORAGE_KEY = "avinashba.stakeholder-map.v1";
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(map) {
    return JSON.stringify({ version: STORAGE_VERSION, map: M.normalize(map) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!data || typeof data !== "object" || data.version !== STORAGE_VERSION) return null;
    if (!data.map || typeof data.map !== "object" || !Array.isArray(data.map.people)) return null;
    return M.normalize(data.map);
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
    const map = parseWork(raw);
    if (!map) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return map;
  }

  function saveWork(storage, map) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(map));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(map) {
    return JSON.stringify(M.normalize(map)) === JSON.stringify(M.normalize(M.blankMap()));
  }

  // The saved map when it's worth keeping (there is one and it isn't the
  // empty map), otherwise null.
  function keepableWork(storage) {
    const saved = loadWork(storage);
    return saved && !isBlankWork(saved) ? saved : null;
  }

  function saveBackup(storage, map) {
    if (!storage) return false;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(map));
      return true;
    } catch (e) {
      return false;
    }
  }

  function clearBackup(storage) {
    if (!storage) return false;
    try {
      storage.removeItem(BACKUP_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", map: M.normalize(sample.map), sampleId: sample.id };

    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", map: saved, sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", map: M.normalize(example.map), sampleId: example.id };
    return { from: "empty", map: M.normalize(M.blankMap()), sampleId: null };
  }

  return {
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY, openStorage, serializeWork, parseWork, loadWork, saveWork,
    isBlankWork, keepableWork, saveBackup, clearBackup, startingPoint,
  };
});
