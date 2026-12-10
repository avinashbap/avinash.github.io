/*
 * Saving the work in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked, and the tool must then work exactly as it
 * does without saving.
 *
 * STORAGE_KEY is this page's project's key when ../shared/workspace.js is on
 * the page (AvinashWorkspace.key), and the original key otherwise (Node, or
 * a copy of this folder on its own). "My work" uses the original key.
 *
 * What's stored, under STORAGE_KEY, is JSON:
 *   { version: 1, work: { ...see src/criteria.js } }
 * When an example is changed and becomes the work, the work saved before it
 * is copied to BACKUP_KEY first, in the same form.
 *
 * API
 *   STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY
 *   openStorage(win)              win.localStorage, or null when it's blocked
 *   serializeWork(work), parseWork(raw), loadWork(storage), saveWork(storage, work)
 *   isBlankWork(work)             true for the empty work Start over leaves
 *   savedWork(storage)            the saved work when it isn't blank, or null
 *   keepBackup(storage)           copies non-blank saved work to BACKUP_KEY and
 *                                 returns it, or null when there's none
 *   sampleWork(sample)            a sample with its scenarios generated
 *   startingPoint(hash, storage, samples, defaultId)
 *       { from: "link" | "saved" | "empty" | "example" | "unreadable", work, sampleId }
 *       "unreadable": something is saved but it can't be read; the work is empty
 *   sharedWork(data)              the work in a share link (the stored shape), or null
 *   isUnreadable(storage)         true when something is saved but can't be read
 *   summary(work)                 { title, summary } for the list of projects
 *   pack(saved)                   { title, markdown } for a project pack, or null;
 *                                 saved is the stored value, untrusted. Never throws.
 *
 * Runs in the browser (window.AcGen) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./criteria.js"));
  else root.AcGen = Object.assign(root.AcGen || {}, factory(root.AcGen));
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key("acceptance-criteria-generator") : "avinashba.acceptance-criteria-generator.v1";
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(work) {
    return JSON.stringify({ version: STORAGE_VERSION, work: C.normalize(work) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return sharedWork(data);
  }

  // The stored shape, already read from JSON: what a share link carries.
  function sharedWork(data) {
    try {
      if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work)) return null;
      if (!isObject(data.work.story) || !Array.isArray(data.work.scenarios)) return null;
      return C.normalize(data.work);
    } catch (e) {
      return null;
    }
  }

  // Something other than blank text is saved under the key.
  function hasSaved(storage) {
    if (!storage) return false;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" && raw.trim() !== "";
    } catch (e) {
      return false;
    }
  }

  // Something is saved under the key, but it can't be read. Read before
  // anything loads the work, since loading removes a value it can't read.
  function isUnreadable(storage) {
    if (!hasSaved(storage)) return false;
    try {
      return parseWork(storage.getItem(STORAGE_KEY)) === null;
    } catch (e) {
      return false;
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
      const n = C.normalize(w);
      delete n.backlog;
      return JSON.stringify(n);
    };
    return plain(work) === plain(C.blankWork());
  }

  function savedWork(storage) {
    const work = loadWork(storage);
    return work && !isBlankWork(work) ? work : null;
  }

  // Called just before an example becomes the work, so the work it replaces
  // in storage isn't lost. Returns that work, for Undo, even when storage
  // won't take the copy.
  function keepBackup(storage) {
    const work = savedWork(storage);
    if (!work) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(work));
    } catch (e) {
      // Undo can still bring it back while the page is open.
    }
    return work;
  }

  function sampleWork(sample) {
    const work = C.normalize({ story: sample.story, rules: sample.rules, scenarios: [] });
    work.scenarios = C.normalize({ scenarios: C.generate(work.story, work.rules) }).scenarios;
    return work;
  }

  // A link that names a sample wins over saved work and the example. Any
  // other hash, such as #how-private, is just a place on the page.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", work: sampleWork(sample), sampleId: sample.id };

    const there = hasSaved(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };
    // Saved work that can't be read: start empty and say so, rather than
    // show the example as if this were a first visit.
    if (there) return { from: "unreadable", work: C.blankWork(), sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: sampleWork(example), sampleId: example.id };
    return { from: "empty", work: C.blankWork(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects

  // The title is the story's own name ("S-1 Start a return"), or "" before
  // there's an I want; the summary counts scenarios and rules.
  function summary(work) {
    const w = C.normalize(work);
    const title = w.story.iWant ? C.storyTitle(w) : w.id;
    return { title, summary: C.summaryText(w) };
  }

  function pack(saved) {
    try {
      const data = typeof saved === "string" ? JSON.parse(saved) : saved;
      const work = sharedWork(data);
      if (!work || isBlankWork(work)) return null;
      return { title: summary(work).title, markdown: C.packMarkdown(work) };
    } catch (e) {
      return null;
    }
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return { STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY, openStorage, serializeWork, parseWork, sharedWork, isUnreadable, loadWork, saveWork, isBlankWork, savedWork, keepBackup, sampleWork, startingPoint, summary, pack };
});
