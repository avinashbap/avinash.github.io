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
 *   STATE_KEY is the key for the page's project when ../shared/workspace.js
 *   is on the page (AvinashWorkspace.key), and
 *   "avinashba.ai-accuracy-explainer.v1", the key used before projects,
 *   everywhere else (the tests, for one).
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
 *     { kind: "share" }                a #share= link from the project bar, which
 *                                      wins over everything; the page reads it
 *                                      with AvinashWorkspace.receiveShare
 *     { kind: "link", state }          an older #data= link (from Copy link)
 *     { kind: "sample", id }           a #sample=<id> link, which wins over saved work
 *     { kind: "restored", state }      the user's saved work
 *     { kind: "unreadable" }           something was saved that can't be read: it is
 *                                      removed, and the page starts empty with a note
 *     { kind: "example", id }          a first visit: the worked example
 *     A damaged #data= link adds linkError: a message to show.
 *
 * For the project bar and the project pack (see ../shared/README.md):
 *   hasShareLink(hash)          -> true for a #share= link
 *   readShared(data)            -> the state in a share link, checked and with
 *                                  long boxes cut short, or null
 *   describeWork(state)         -> { title, summary } for AvinashWorkspace.saved
 *   figureItems(state)          -> [{ id, label }] the figures a comment can be
 *                                  about: the four counts, precision and recall
 *                                  (once there are counts) and the two targets
 *   pack(saved)                 -> { title, markdown } or null; saved is the
 *                                  stored value, already parsed (untrusted).
 *                                  Never throws.
 */
(function (root, factory) {
  // share.js for links, metrics.js for the words in the summary and the pack.
  // In the browser both are loaded before this file.
  const deps = typeof module === "object" && module.exports
    ? Object.assign({}, require("./metrics.js"), require("./share.js"))
    : root.AccuracyExplainer;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AccuracyExplainer = Object.assign(root.AccuracyExplainer || {}, api);
})(typeof self !== "undefined" ? self : this, function (share) {
  "use strict";

  const TOOL = "ai-accuracy-explainer";
  const STATE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL)
    : `avinashba.${TOOL}.v1`;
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
    shared: "This is a shared copy. It isn't saved until you change it.",
    unreadable: "The work saved in this browser couldn't be read, so the tool starts empty. Enter your own results, or try a sample.",
  };
  const SUMMARY_MAX = 60;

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
    return readStored(storage).state;
  }

  // The saved state, and whether something was saved that couldn't be read.
  function readStored(storage) {
    if (!storage) return { state: null, unreadable: false };
    let text = null;
    try {
      text = storage.getItem(STATE_KEY);
    } catch (e) {
      return { state: null, unreadable: false };
    }
    if (text === null || text === undefined) return { state: null, unreadable: false };
    const state = parseState(text);
    if (!state) {
      // Malformed, or saved by another version: forget it.
      try {
        storage.removeItem(STATE_KEY);
      } catch (e) {
        // Storage is blocked; there is nothing more to do.
      }
    }
    return { state, unreadable: !state && String(text).trim() !== "" };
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

  function hasShareLink(hash) {
    return /^#?share=/.test(String(hash || ""));
  }

  // A share link from the project bar wins, then an older link with
  // results, then a link that names a sample. In-page links such as #output
  // or #feedback carry no work, so they are treated like an empty address.
  function decideStart(options) {
    const { hash, storage, sampleIds } = options || {};
    if (hasShareLink(hash)) return { kind: "share" };
    const ids = sampleIds || [];
    const link = readLink(hash);
    if (link && link.state) return { kind: "link", state: link.state };
    const linkError = link ? { linkError: link.error } : {};
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    if (linked && ids.includes(linked)) return { kind: "sample", id: linked };
    const { state, unreadable } = readStored(storage);
    if (state) return { kind: "restored", state, ...linkError };
    if (unreadable) return { kind: "unreadable", ...linkError };
    return { kind: "example", id: EXAMPLE_SAMPLE, ...linkError };
  }

  // ---------------------------------------------------------------------------
  // The project bar and the project pack

  // A share link carries the whole saved state. It is checked like saved
  // data, and the boxes are cut to the length a link could ever need.
  function readShared(data) {
    const state = validState(data);
    if (!state) return null;
    for (const group of Object.keys(GROUPS)) {
      for (const k of GROUPS[group]) state[group][k] = state[group][k].slice(0, MAX_LINK_TEXT);
    }
    if (state.pairs.length > MAX_PAIRS) state.pairs = "";
    return state;
  }

  // The counts as numbers, or null while any box can't be read or all are 0.
  function countsOf(state) {
    const counts = {};
    for (const k of GROUPS.counts) {
      const r = share.readCount(state.counts[k]);
      if (r.error) return null;
      counts[k] = r.value;
    }
    return share.metrics(counts).total ? counts : null;
  }

  function oneLine(text) {
    return String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  }

  function fmt(n) {
    return Number(n).toLocaleString("en-US");
  }

  // The note the project bar keeps: what the AI flags, and the headline
  // numbers in plain words, at most 60 characters.
  function describeWork(state) {
    const s = validState(state);
    if (!s) return { title: "", summary: "" };
    const title = oneLine(s.words.flags).slice(0, 200);
    const counts = countsOf(s);
    if (!counts) return { title, summary: hasWork(s) ? "No test results yet" : "Nothing entered yet" };
    const m = share.metrics(counts);
    const pct = share.percent;
    let summary = `${fmt(m.total)} tested: precision ${pct(m.precision)}, recall ${pct(m.recall)}`;
    if (summary.length > SUMMARY_MAX) summary = `${fmt(m.total)} tested`;
    return { title, summary };
  }

  // The figures a comment can be about. Labels carry the value, so a
  // comment says what the number was when it was written.
  function figureItems(state) {
    const s = validState(state);
    if (!s) return [];
    const w = share.cleanWords(s.words);
    const out = share.outcomes(w);
    const shown = (text) => oneLine(text) || "blank";
    const items = GROUPS.counts.map((k) => ({ id: `count-${k}`, label: `${out[k].label} (${out[k].technical.toLowerCase()}s): ${shown(s.counts[k])}` }));
    const counts = countsOf(s);
    if (counts) {
      const m = share.metrics(counts);
      items.push({ id: "precision", label: `Precision (when it flags, is it right?): ${share.percent(m.precision)}` });
      items.push({ id: "recall", label: `Recall (does it catch the real cases?): ${share.percent(m.recall)}` });
    }
    items.push({ id: "target-precision", label: `Precision target: ${s.targets.precision.trim() ? `${oneLine(s.targets.precision)}%` : "blank"}` });
    items.push({ id: "target-recall", label: `Recall target: ${s.targets.recall.trim() ? `${oneLine(s.targets.recall)}%` : "blank"}` });
    return items;
  }

  // Typed words go into Markdown as words: the characters that could start
  // bold, italic, code or a table cell get a backslash.
  function md(text) {
    return oneLine(text).replace(/([\\`*_|])/g, "\\$1");
  }

  function table(head, rows) {
    return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)];
  }

  // One section of the project pack: the feature, the test results, every
  // number with its sentence, the accuracy trap, the cost of mistakes and
  // the draft criterion. null when nothing usable is saved. Never throws.
  function pack(saved) {
    try {
      const s = readShared(saved);
      if (!s || !hasWork(s)) return null;
      const A = share;
      const w = A.cleanWords(s.words);
      const title = oneLine(s.words.flags).slice(0, 200);
      const lines = [];
      if (oneLine(s.words.flags)) lines.push(`**What the AI flags:** ${md(w.flags)}.`, "");
      if (oneLine(s.words.action)) lines.push(`**What a flag leads to:** ${md(w.action)}.`, "");
      const counts = countsOf(s);
      if (!counts) {
        lines.push("There are no test results to explain yet: the four counts are blank, all 0, or need fixing.");
        return { title, markdown: lines.join("\n") };
      }
      const e = A.explain(counts, w);
      const m = e.metrics;
      const out = A.outcomes(w);
      lines.push(md(e.facts), "", `**${md(e.headline[0])}** ${md(e.headline[1])}`, "");

      lines.push("### The test results", "");
      const cell = (k) => `${fmt(counts[k])} ${md(out[k].short.toLowerCase())}`;
      lines.push(...table(["", `Was ${md(w.real)}`, `Wasn't ${md(w.real)}`, "Total"], [
        ["Flagged", cell("tp"), cell("fp"), fmt(m.flagged)],
        ["Not flagged", cell("fn"), cell("tn"), fmt(m.notFlagged)],
        ["Total", fmt(m.cases), fmt(m.nonCases), fmt(m.total)],
      ]), "");

      lines.push("### Every number, explained", "");
      lines.push(...table(["Question", "Result", "What it means"], e.items.map((i) => [
        `**${md(i.title)}** ${md(i.technical.split(":")[0])}`,
        md(i.shown),
        [i.sentence, i.detail, i.range, i.note].filter(Boolean).map(md).join(" "),
      ])), "");

      lines.push("### The accuracy trap", "", ...A.accuracyTrap(counts, w).sentences.map(md).join("\n\n").split("\n"), "");

      const fa = A.readAmount(s.costs.falseAlarm);
      const miss = A.readAmount(s.costs.miss);
      if (!fa.error && !miss.error && fa.value !== null && miss.value !== null) {
        const c = A.explainCosts(counts, w, fa.value, miss.value, oneLine(s.costs.unit));
        lines.push("### The cost of mistakes", "");
        lines.push(...table(["Rule", "Total cost", "What it means"], c.rows.map((row) => [
          row.cheapest ? `**${md(row.name)}** (cheapest)` : md(row.name), md(row.shown), md(row.note),
        ])), "");
        lines.push(...c.sentences.map(md).join("\n\n").split("\n"), "");
      }

      const target = (text) => {
        const r = A.readAmount(text);
        return r.error || (r.value !== null && r.value > 100) ? null : r.value;
      };
      const crit = A.criterion(counts, w, { precision: target(s.targets.precision), recall: target(s.targets.recall) });
      if (crit.text) {
        lines.push("### Draft acceptance criterion", "", `**${md(crit.text)}**`, "");
        for (const sentence of crit.sentences) lines.push(`- ${md(sentence)}`);
      }
      return { title, markdown: lines.join("\n").trim() };
    } catch (e) {
      return null;
    }
  }

  return {
    STATE_KEY, BACKUP_KEY, STATE_VERSION, EXAMPLE_SAMPLE, NOTE_TEXT,
    emptyState, hasWork, serializeState, parseState, readSaved, saveState, backupSaved, linkHash, readLink, decideStart,
    hasShareLink, readShared, describeWork, figureItems, pack,
  };
});
