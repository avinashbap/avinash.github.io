/*
 * Saving the map in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked, and the tool must then work as before.
 *
 * Stored under STORAGE_KEY as JSON: { version: 1, map: { ...see map.js } }
 * STORAGE_KEY is the key for the project this page is on (see
 * ../shared/workspace.js). "My work" uses avinashba.stakeholder-map.v1, the
 * key the tool used before projects; without workspace.js (in Node, or a
 * copy of this folder on its own) that is always the key.
 *
 * BACKUP_KEY holds a copy of the user's own map, in the same form, made just
 * before the first edit to a sample replaces it as the saved work. Start
 * over removes it, so a shared computer keeps nothing.
 *
 * startingPoint(hash, storage, samples, defaultId, shared) gives { from, map, sampleId }:
 *   "shared"   shared is the work from a share link and can be opened; it wins
 *   "link"     the address names a sample (#sample=<id>)
 *   "saved"    work saved in this browser
 *   "empty"    saved work that is just the empty map, after Start over
 *   "damaged"  saved work that couldn't be read: the page starts empty and says so
 *   "example"  nothing saved: the default sample, as a worked example
 *
 * pack(saved) is this tool's part of the project pack: { title, markdown },
 * or null when there's nothing to show. saved is the stored value (parsed or
 * not), which may come from a file or a link, so it's checked first.
 *
 * Runs in the browser (window.StakeholderMap) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./map.js"));
  else root.StakeholderMap = Object.assign(root.StakeholderMap || {}, factory(root.StakeholderMap));
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  const TOOL = "stakeholder-map";
  const LEGACY_KEY = "avinashba.stakeholder-map.v1";
  /* global AvinashWorkspace */
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL)
    : LEGACY_KEY;
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  // A stored value longer than this isn't read: it's more than a browser
  // keeps for one site, so the tool never saved it.
  const MAX_SAVED = 5000000;
  const MAX_PEOPLE = 1000;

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

  // The map in a stored value that has been read already, or null when it
  // isn't one this version can open.
  function workFrom(data) {
    if (!data || typeof data !== "object" || Array.isArray(data) || data.version !== STORAGE_VERSION) return null;
    if (!data.map || typeof data.map !== "object" || !Array.isArray(data.map.people)) return null;
    return M.normalize({ name: data.map.name, people: data.map.people.slice(0, MAX_PEOPLE) });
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

  // { map, damaged }: the saved map, or null; damaged is true when something
  // was saved but couldn't be read (it's removed, as loadWork always has).
  function readSaved(storage) {
    if (!storage) return { map: null, damaged: false };
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return { map: null, damaged: false };
    }
    if (raw === null || raw === undefined) return { map: null, damaged: false };
    const map = parseWork(raw);
    if (!map) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return { map, damaged: !map && String(raw).trim() !== "" };
  }

  function loadWork(storage) {
    return readSaved(storage).map;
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

  function startingPoint(hash, storage, samples, defaultId, shared) {
    const fromLink = shared === undefined || shared === null ? null : workFrom(shared);
    if (fromLink) return { from: "shared", map: fromLink, sampleId: null };

    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", map: M.normalize(sample.map), sampleId: sample.id };

    const saved = readSaved(storage);
    if (saved.map) return { from: isBlankWork(saved.map) ? "empty" : "saved", map: saved.map, sampleId: null };
    if (saved.damaged) return { from: "damaged", map: M.normalize(M.blankMap()), sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", map: M.normalize(example.map), sampleId: example.id };
    return { from: "empty", map: M.normalize(M.blankMap()), sampleId: null };
  }

  function pack(saved) {
    try {
      const map = typeof saved === "string" ? parseWork(saved) : workFrom(saved);
      if (!map || (!map.name.trim() && !M.listedPeople(map).length)) return null;
      return { title: map.name.replace(/\s+/g, " ").trim(), markdown: M.packMarkdown(map) };
    } catch (e) {
      return null;
    }
  }

  return {
    STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY, openStorage, serializeWork, workFrom, parseWork, readSaved, loadWork, saveWork,
    isBlankWork, keepableWork, saveBackup, clearBackup, startingPoint, pack,
  };
});
