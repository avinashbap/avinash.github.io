/*
 * Keeping your stories in this browser, and deciding what the page shows
 * when it opens.
 *
 * The stories are saved in the browser's own storage (localStorage), on this
 * computer only, under one key. Nothing here touches the network.
 *
 * Saved data is JSON: { "version": 1, "text": "<the stories>" }.
 * Data that doesn't match, or comes from another version, is ignored and
 * removed.
 *
 * STORAGE_KEY is this page's project's key when ../shared/workspace.js is on
 * the page (AvinashWorkspace.key), and the original key otherwise (Node, or
 * a copy of this folder on its own). "My work" uses the original key.
 *
 * Storage can be missing, full or blocked (private windows, some pages opened
 * from file://), so every storage call is wrapped in try/catch. When storage
 * fails the tool works exactly as it would without it.
 *
 * API
 *   STORAGE_KEY, BACKUP_KEY, VERSION, DEFAULT_SAMPLE, NOTES
 *   serialize(text)          the JSON string to save
 *   parse(raw)               { version, text } | null when raw isn't valid
 *   validate(data)           the same check on an object already parsed
 *   storageOf(root)          root.localStorage, or null if it can't be used
 *   loadWork(storage)        the saved { version, text } | null. Removes bad data.
 *   saveWork(storage, text)  true when saved
 *   savedText(storage)       the saved stories when there are any, otherwise ""
 *   backupWork(storage, text)  keeps a copy under BACKUP_KEY; true when kept
 *   linkedSample(hash, samples)  the sample a "#sample=<id>" address names, or null
 *   sharedText(data)         the stories in a share link (the saved shape), or null
 *   isUnreadable(storage)    true when something is saved but can't be read
 *   startState(options)      what to show on load (see below)
 *
 * Runs in the browser (window.StoryChecker) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key("story-checker") : "avinashba.story-checker.v1";
  // When an example becomes your work, the stories saved before are kept here.
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const VERSION = 1;
  // The worked example a first-time visitor sees.
  const DEFAULT_SAMPLE = "online-shop";
  const NOTES = Object.freeze({
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    unreadable: "The stories saved here couldn't be read, so Story Checker starts empty. They may be damaged, or from a newer version of this page.",
  });

  function serialize(text) {
    return JSON.stringify({ version: VERSION, text: typeof text === "string" ? text : "" });
  }

  function parse(raw) {
    if (typeof raw !== "string") return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return validate(data);
  }

  function validate(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (data.version !== VERSION || typeof data.text !== "string") return null;
    return { version: VERSION, text: data.text };
  }

  // Reading window.localStorage itself can throw when storage is blocked.
  function storageOf(rootObject) {
    try {
      return (rootObject && rootObject.localStorage) || null;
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
    const saved = parse(raw);
    if (!saved) forget(storage);
    return saved;
  }

  // If the save fails (storage full, say), the older copy is removed too, so
  // a reload never brings back something older than what was on screen.
  function saveWork(storage, text) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serialize(text));
      return true;
    } catch (e) {
      forget(storage);
      return false;
    }
  }

  // Saved stories that aren't blank, or "". Used to decide whether there is
  // work of your own to go back to, or to keep before it's replaced.
  function savedText(storage) {
    const saved = loadWork(storage);
    return saved && saved.text.trim() ? saved.text : "";
  }

  // A copy of your earlier stories, in the same format as the main save.
  function backupWork(storage, text) {
    if (!storage || typeof text !== "string" || !text.trim()) return false;
    try {
      storage.setItem(BACKUP_KEY, serialize(text));
      return true;
    } catch (e) {
      return false;
    }
  }

  // A share link carries the saved value as it is: { version, text }.
  function sharedText(data) {
    const v = validate(data);
    return v ? v.text : null;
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
      return parse(storage.getItem(STORAGE_KEY)) === null;
    } catch (e) {
      return false;
    }
  }

  function forget(storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch (e) {
      // Nothing more to do: storage is unavailable.
    }
  }

  // A sample can be linked to, for example from a guide: #sample=online-shop
  function linkedSample(hash, samples) {
    const id = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    return (id && (samples || []).find((s) => s.id === id)) || null;
  }

  /*
   * What the page shows when it opens.
   *   options.hash      location.hash
   *   options.storage   localStorage, or null
   *   options.samples   SAMPLES from samples.js
   *   options.defaultId the example for a first visit (DEFAULT_SAMPLE)
   * Returns { from, text, note, sampleId }:
   *   from      "link" (a #sample=<id> address), "saved", "example", "empty"
   *             or "unreadable" (something is saved but it can't be read)
   *   note      "example", "restored", "unreadable" or null: which note to show
   *   sampleId  the sample shown, or null
   * A sample link wins over saved work and the example. Other things after
   * the #, such as #output from the "Skip to results" link, only move the
   * page, so they count as nothing. Saved work that is empty (after Start
   * over) shows the empty tool with no note.
   */
  function startState(options) {
    const o = options || {};
    const linked = linkedSample(o.hash, o.samples);
    if (linked) return { from: "link", text: linked.text, note: "example", sampleId: linked.id };

    const there = hasSaved(o.storage);
    const saved = loadWork(o.storage);
    if (saved) return { from: "saved", text: saved.text, note: saved.text.trim() ? "restored" : null, sampleId: null };
    // Saved stories that can't be read: start empty and say so, rather
    // than show the example as if this were a first visit.
    if (there) return { from: "unreadable", text: "", note: "unreadable", sampleId: null };

    const example = (o.samples || []).find((s) => s.id === (o.defaultId || DEFAULT_SAMPLE));
    if (example) return { from: "example", text: example.text, note: "example", sampleId: example.id };
    return { from: "empty", text: "", note: null, sampleId: null };
  }

  return { STORAGE_KEY, BACKUP_KEY, VERSION, DEFAULT_SAMPLE, NOTES, serialize, parse, validate, storageOf, loadWork, saveWork, savedText, backupWork, linkedSample, startState, sharedText, isUnreadable };
});
