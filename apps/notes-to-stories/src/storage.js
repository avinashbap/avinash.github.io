/*
 * Saving the work in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call is wrapped in try/catch: storage can be
 * missing, full or blocked, and the tool must then work without saving.
 *
 * What's stored, under STORAGE_KEY, is JSON:
 *   { version: 1, work: { title, notes, roles, items, backlog } }
 * backlog is the tool the backlog CSV is for: "jira" or "azure-devops".
 * BACKUP_KEY holds the same shape: the work that was saved before a sample
 * was edited and so became the saved work.
 *
 * A sample (from the picker or a #sample= link) is never saved by itself.
 * It's saved only once it's edited, and then the work saved before it is
 * copied to BACKUP_KEY first (keepEarlierWork).
 *
 * API
 *   STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION
 *   blankWork()                      the empty work Start over leaves
 *   normalizeWork(work)              a clean copy with every field present
 *   workFromSample(sample)           a sample's notes, already sorted into items
 *   openStorage(win), serializeWork(work), parseWork(raw),
 *   loadWork(storage), saveWork(storage, work), isBlankWork(work)
 *   savedWork(storage)               the saved work, or null when there's none or it's blank
 *   keepEarlierWork(storage)         copies non-blank saved work to BACKUP_KEY and returns it
 *   sameWork(a, b)                   true when two works hold the same things (ids aside)
 *   isSampleLink(hash)               true for "#sample=<id>"
 *   mergeNotes(work, text, title)    { work, added, items }: note lines handed
 *                                    over by another tool, added after the
 *                                    notes and sorted into items
 *   startingPoint(hash, storage, samples, defaultId)
 *       { from: "link" | "saved" | "empty" | "example", work, sampleId }
 *
 * Runs in the browser (window.NotesToStories) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./notes.js"));
  else root.NotesToStories = Object.assign(root.NotesToStories || {}, factory(root.NotesToStories));
})(typeof self !== "undefined" ? self : this, function (N) {
  "use strict";

  const STORAGE_KEY = "avinashba.notes-to-stories.v1";
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const STORAGE_VERSION = 1;
  const FIELDS = ["id", "type", "text", "role", "goal", "benefit", "owner"];

  const TARGETS = ["jira", "azure-devops"];

  function blankWork() {
    return { title: "", notes: "", roles: N.DEFAULT_ROLES.join(", "), items: [], backlog: "jira" };
  }

  function str(v) {
    return typeof v === "string" ? v : "";
  }

  function normalizeWork(work) {
    const w = isObject(work) ? work : {};
    const items = (Array.isArray(w.items) ? w.items : []).filter(isObject).map((it, i) => {
      const out = {};
      for (const f of FIELDS) out[f] = str(it[f]);
      if (!N.TYPES.includes(out.type)) out.type = "note";
      if (!out.id) out.id = `i${i + 1}`;
      return out;
    });
    return {
      title: str(w.title), notes: str(w.notes), roles: typeof w.roles === "string" ? w.roles : blankWork().roles, items,
      backlog: TARGETS.includes(w.backlog) ? w.backlog : "jira",
    };
  }

  function workFromSample(sample) {
    return normalizeWork({
      title: sample.title, notes: sample.notes, roles: sample.roles,
      items: N.parseNotes(sample.notes, N.parseRoles(sample.roles)),
    });
  }

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(work) {
    return JSON.stringify({ version: STORAGE_VERSION, work: normalizeWork(work) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work)) return null;
    if (!Array.isArray(data.work.items)) return null;
    return normalizeWork(data.work);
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
    const work = parseWork(raw);
    if (!work) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return work;
  }

  function saveWork(storage, work) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(work));
      return true;
    } catch (e) {
      return false;
    }
  }

  // The backlog CSV's target is a preference, not work, so it's left out.
  function isBlankWork(work) {
    const plain = (w) => {
      const n = normalizeWork(w);
      delete n.backlog;
      return JSON.stringify(n);
    };
    return plain(work) === plain(blankWork());
  }

  function savedWork(storage) {
    const work = loadWork(storage);
    return work && !isBlankWork(work) ? work : null;
  }

  // Called when a sample on screen is first edited, just before the edited
  // sample is saved over the saved work. Returns the earlier work, so the
  // page can offer it back through Undo, or null when there was nothing to keep.
  function keepEarlierWork(storage) {
    const work = savedWork(storage);
    if (!work) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(work));
    } catch (e) {
      // The undo step still holds it while the tab is open.
    }
    return work;
  }

  function sameWork(a, b) {
    const plain = (w) => {
      const n = normalizeWork(w);
      n.items.forEach((it) => (it.id = ""));
      return JSON.stringify(n);
    };
    return plain(a) === plain(b);
  }

  function isSampleLink(hash) {
    return /^#sample=/.test(String(hash || ""));
  }

  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", work: workFromSample(sample), sampleId: sample.id };

    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: workFromSample(example), sampleId: example.id };
    return { from: "empty", work: blankWork(), sampleId: null };
  }

  // Note lines from another tool, such as the notes typed in Interview
  // Question Builder, go after the notes already there, and the meeting name
  // fills an empty title. The new lines are sorted into items added after
  // the ones there, so edits to those items are kept. When there are no
  // items yet, all the notes are sorted.
  function mergeNotes(work, text, title) {
    const w = normalizeWork(work);
    const add = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n")
      .map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim()).join("\n");
    const added = N.splitLines(add).length;
    if (!added) return { work: w, added: 0, items: 0 };
    const roles = N.parseRoles(w.roles);
    const sortAll = !w.items.length;
    w.notes = w.notes.trim() ? `${w.notes.replace(/\s+$/, "")}\n\n${add}` : add;
    if (!w.title.trim() && typeof title === "string" && title.trim()) w.title = title.replace(/\s+/g, " ").trim();
    const fresh = N.parseNotes(sortAll ? w.notes : add, roles.length ? roles : N.DEFAULT_ROLES);
    let next = w.items.reduce((m, it) => Math.max(m, Number(String(it.id).replace(/^i/, "")) || 0), 0);
    for (const it of fresh) it.id = `i${++next}`;
    w.items = w.items.concat(fresh);
    return { work: w, added, items: fresh.length };
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION,
    blankWork, normalizeWork, workFromSample,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork,
    savedWork, keepEarlierWork, sameWork, isSampleLink, startingPoint, mergeNotes,
  };
});
