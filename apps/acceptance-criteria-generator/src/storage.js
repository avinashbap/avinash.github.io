/*
 * Saving the work in this browser, and deciding what the page opens with.
 * The storage object (localStorage in the page, a fake in the tests) is
 * always passed in, and every call to it is wrapped in try/catch: storage
 * can be missing, full or blocked, and the tool must then work exactly as it
 * does without saving.
 *
 * What's stored, under STORAGE_KEY, is JSON:
 *   { version: 1, work: { ...see src/criteria.js } }
 *
 * API
 *   STORAGE_KEY, STORAGE_VERSION
 *   openStorage(win)              win.localStorage, or null when it's blocked
 *   serializeWork(work), parseWork(raw), loadWork(storage), saveWork(storage, work)
 *   isBlankWork(work)             true for the empty work Start over leaves
 *   sampleWork(sample)            a sample with its scenarios generated
 *   startingPoint(hash, storage, samples, defaultId)
 *       { from: "link" | "saved" | "empty" | "example", work, sampleId }
 *
 * Runs in the browser (window.AcGen) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./criteria.js"));
  else root.AcGen = Object.assign(root.AcGen || {}, factory(root.AcGen));
})(typeof self !== "undefined" ? self : this, function (C) {
  "use strict";

  const STORAGE_KEY = "avinashba.acceptance-criteria-generator.v1";
  const STORAGE_VERSION = 1;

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
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.work)) return null;
    if (!isObject(data.work.story) || !Array.isArray(data.work.scenarios)) return null;
    return C.normalize(data.work);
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

  function isBlankWork(work) {
    return JSON.stringify(C.normalize(work)) === JSON.stringify(C.blankWork());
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

    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", work: saved, sampleId: null };

    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", work: sampleWork(example), sampleId: example.id };
    return { from: "empty", work: C.blankWork(), sampleId: null };
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return { STORAGE_KEY, STORAGE_VERSION, openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, sampleWork, startingPoint };
});
