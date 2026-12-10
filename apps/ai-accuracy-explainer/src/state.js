/*
 * Keeps the user's work in this browser's own storage (localStorage), so a
 * refresh doesn't lose it, and decides what the page shows when it opens.
 * Nothing here touches the DOM or the network, so the same file runs in the
 * browser (window.AccuracyExplainer) and in Node (require) for the tests.
 *
 * The saved state is everything the user can set on the page:
 *
 *   {
 *     version: 1,
 *     words:    { flags, action, one, many, real }   strings, as typed
 *     counts:   { tp, fp, fn, tn }                    strings, as typed
 *     costs:    { unit, falseAlarm, miss }            strings, as typed
 *     targets:  { precision, recall }                 strings, as typed
 *     pairs:    string                                the pasted yes/no columns
 *     scope:    "all" | "cases"                       which dots to picture
 *     explorer: { threshold, separation } | null      the two sliders
 *   }
 *
 * Boxes are kept as typed, even when they hold a mistake, so the user gets
 * back exactly what they left. pairs, scope and explorer may be missing from
 * saved data; they then get their defaults.
 *
 * Storage can be missing, full or blocked (private windows, some pages
 * opened from disk). Every storage call is wrapped, and the page works as
 * before when it fails.
 *
 *   STATE_KEY, BACKUP_KEY, STATE_VERSION, EXAMPLE_SAMPLE, NOTE_TEXT
 *   emptyState()                -> the state of a fresh, empty tool
 *   hasWork(state)              -> false when the state is the empty tool
 *   serializeState(state)       -> JSON string with version: 1
 *   parseState(text)            -> state, or null when malformed or another version
 *   readSaved(storage)          -> state or null; removes saved data it can't read
 *   saveState(storage, state)   -> true when saved, false when storage failed
 *   backupSaved(storage)        -> copies saved work to BACKUP_KEY, just before
 *                                  an example or a link becomes the saved work;
 *                                  returns that state, or null when there was none
 *   linkHash(state)             -> "data=..." for a share link: the words, the
 *                                  four counts, the costs and the targets
 *   readLink(hash)              -> null when the hash isn't a #data= link, else
 *                                  { state } or { error } for a damaged link
 *   decideStart({ hash, storage, sampleIds }) -> what to show when the page opens:
 *     { kind: "link", state }          a #data= link, which wins over everything
 *     { kind: "sample", id }           a #sample=<id> link, which wins over saved work
 *     { kind: "restored", state }      the user's saved work
 *     { kind: "example", id }          a first visit: the worked example
 *     A damaged #data= link adds linkError: a message to show.
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports ? require("./share.js") : root.AccuracyExplainer;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AccuracyExplainer = Object.assign(root.AccuracyExplainer || {}, api);
})(typeof self !== "undefined" ? self : this, function (share) {
  "use strict";

  const STATE_KEY = "avinashba.ai-accuracy-explainer.v1";
  const BACKUP_KEY = `${STATE_KEY}.backup`;
  // The longest a box from a link can be. The boxes on the page are short.
  const MAX_LINK_TEXT = 200;
  const STATE_VERSION = 1;
  const EXAMPLE_SAMPLE = "late-orders";
  // A very long paste could fill the browser's storage. Past this length the
  // counts it produced are still saved, but the pasted text isn't.
  const MAX_PAIRS = 100000;

  const NOTE_TEXT = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
    link: "These results came from a link. They aren't saved in this browser until you change something.",
  };

  // The groups of text boxes and the names of the boxes in each.
  const GROUPS = {
    words: ["flags", "action", "one", "many", "real"],
    counts: ["tp", "fp", "fn", "tn"],
    costs: ["unit", "falseAlarm", "miss"],
    targets: ["precision", "recall"],
  };

  // Matches the values written into index.html. The words start blank, so a
  // fresh start carries no wording from an example into someone's own model;
  // the sentences use plain stand-ins ("items", "a real case") until they
  // are filled in (see cleanWords in src/metrics.js).
  function emptyState() {
    return {
      version: STATE_VERSION,
      words: { flags: "", action: "", one: "", many: "", real: "" },
      counts: { tp: "", fp: "", fn: "", tn: "" },
      costs: { unit: "", falseAlarm: "", miss: "" },
      targets: { precision: "80", recall: "70" },
      pairs: "",
      scope: "all",
      explorer: { threshold: 50, separation: 2 },
    };
  }

  const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

  // Each group must be an object holding a string for every box in it.
  function readGroup(raw, names) {
    if (!isObject(raw)) return null;
    const out = {};
    for (const k of names) {
      if (typeof raw[k] !== "string") return null;
      out[k] = raw[k];
    }
    return out;
  }

  function readExplorer(raw) {
    if (!isObject(raw)) return null;
    const { threshold, separation } = raw;
    const ok = (x, lo, hi) => typeof x === "number" && Number.isFinite(x) && x >= lo && x <= hi;
    return ok(threshold, 0, 100) && ok(separation, 0, 4) ? { threshold, separation } : null;
  }

  // Checks a state object and returns a clean copy, or null. Missing
  // optional parts get their defaults; anything present but the wrong shape
  // makes the whole state unreadable, so half-broken data is never loaded.
  function validState(raw) {
    if (!isObject(raw) || raw.version !== STATE_VERSION) return null;
    const out = { version: STATE_VERSION };
    for (const [group, names] of Object.entries(GROUPS)) {
      out[group] = readGroup(raw[group], names);
      if (!out[group]) return null;
    }
    const empty = emptyState();
    if (raw.pairs === undefined) out.pairs = empty.pairs;
    else if (typeof raw.pairs === "string") out.pairs = raw.pairs;
    else return null;
    if (raw.scope === undefined) out.scope = empty.scope;
    else if (raw.scope === "all" || raw.scope === "cases") out.scope = raw.scope;
    else return null;
    if (raw.explorer === undefined || raw.explorer === null) {
      out.explorer = null;
    } else {
      out.explorer = readExplorer(raw.explorer);
      if (!out.explorer) return null;
    }
    return out;
  }

  function serializeState(state) {
    const s = validState({ ...state, version: STATE_VERSION });
    if (!s) throw new TypeError("That isn't a complete state to save.");
    if (s.pairs.length > MAX_PAIRS) s.pairs = "";
    return JSON.stringify(s);
  }

  function parseState(text) {
    if (typeof text !== "string" || !text) return null;
    try {
      return validState(JSON.parse(text));
    } catch (e) {
      return null;
    }
  }

  // True when anything differs from a fresh, empty tool. The sliders don't
  // count: without counts there is nothing for them to show.
  function hasWork(state) {
    if (!state) return false;
    const empty = emptyState();
    for (const [group, names] of Object.entries(GROUPS)) {
      for (const k of names) if (String(state[group][k]).trim() !== empty[group][k]) return true;
    }
    return Boolean(String(state.pairs || "").trim());
  }

  function readSaved(storage) {
    if (!storage) return null;
    let text = null;
    try {
      text = storage.getItem(STATE_KEY);
    } catch (e) {
      return null;
    }
    if (text === null || text === undefined) return null;
    const state = parseState(text);
    if (!state) {
      // Malformed, or saved by another version: forget it.
      try {
        storage.removeItem(STATE_KEY);
      } catch (e) {
        // Storage is blocked; there is nothing more to do.
      }
    }
    return state;
  }

  function saveState(storage, state) {
    if (!storage) return false;
    try {
      storage.setItem(STATE_KEY, serializeState(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  // The first edit to an example or a link makes it the saved work, so the
  // work saved before is copied aside first.
  function backupSaved(storage) {
    const state = readSaved(storage);
    if (!hasWork(state)) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeState(state));
    } catch (e) {
      // Full or blocked: Undo still has it while the tab is open.
    }
    return state;
  }

  // ---------------------------------------------------------------------------
  // Share links: #data= followed by the boxes as base64url JSON (src/share.js).
  // The pasted rows, the dot picture's choice and the sliders stay out: the
  // link is for the results, and it stays short.

  const LINK_ORDER = {
    w: ["words", GROUPS.words],
    c: ["counts", GROUPS.counts],
    k: ["costs", GROUPS.costs],
    t: ["targets", GROUPS.targets],
  };

  function linkHash(state) {
    const s = validState({ ...state, version: STATE_VERSION });
    if (!s) throw new TypeError("That isn't a complete state to share.");
    const data = { v: STATE_VERSION };
    for (const [short, [group, names]] of Object.entries(LINK_ORDER)) data[short] = names.map((k) => s[group][k]);
    return `data=${share.encodeData(data)}`;
  }

  function readLink(hash) {
    let h = String(hash || "").replace(/^#/, "");
    // Some chat apps percent-encode links they pass on.
    try {
      h = decodeURIComponent(h);
    } catch (e) {
      // Leave it as it was; the pattern check below decides.
    }
    const m = h.match(/^data=(.*)$/);
    if (!m) return null;
    let data;
    try {
      data = share.decodeData(m[1]);
    } catch (e) {
      return { error: e.message };
    }
    const damaged = { error: "This link doesn't hold results this tool can read. Ask for the link again." };
    if (!isObject(data) || data.v !== STATE_VERSION) return damaged;
    const state = emptyState();
    state.explorer = null;
    for (const [short, [group, names]] of Object.entries(LINK_ORDER)) {
      const values = data[short];
      if (!Array.isArray(values) || values.length !== names.length || !values.every((x) => typeof x === "string")) return damaged;
      names.forEach((k, i) => (state[group][k] = values[i].slice(0, MAX_LINK_TEXT)));
    }
    return { state };
  }

  // A link with results wins, then a link that names a sample. In-page links
  // such as #output or #feedback carry no work, so they are treated like an
  // empty address.
  function decideStart(options) {
    const { hash, storage, sampleIds } = options || {};
    const ids = sampleIds || [];
    const link = readLink(hash);
    if (link && link.state) return { kind: "link", state: link.state };
    const linkError = link ? { linkError: link.error } : {};
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    if (linked && ids.includes(linked)) return { kind: "sample", id: linked };
    const state = readSaved(storage);
    if (state) return { kind: "restored", state, ...linkError };
    return { kind: "example", id: EXAMPLE_SAMPLE, ...linkError };
  }

  return {
    STATE_KEY, BACKUP_KEY, STATE_VERSION, EXAMPLE_SAMPLE, NOTE_TEXT,
    emptyState, hasWork, serializeState, parseState, readSaved, saveState, backupSaved, linkHash, readLink, decideStart,
  };
});
