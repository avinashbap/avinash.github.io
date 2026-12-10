/*
 * Saved work for Text to Diagram. Your diagram text is kept in this
 * browser's own storage (localStorage), so a refresh doesn't lose it. It
 * never leaves your computer: storage belongs to this browser, and nothing
 * here touches the network.
 *
 * Saved as JSON under STORAGE_KEY: { "version": 1, "text": "..." }
 * STORAGE_KEY is the key for the page's project when ../shared/workspace.js
 * is on the page (AvinashWorkspace.key), and "avinashba.text-diagram.v1",
 * the key used before projects, everywhere else (the tests, for one).
 *
 * serializeWork(text) -> string
 * parseWork(raw) -> { text } | null
 *   null when there is nothing, it isn't JSON, it is from another version,
 *   or the text is far too long to be a diagram (over MAX_TEXT characters).
 * workFrom(value) -> the text of saved work that is already an object (a
 *   share link's or a project file's), or null when it isn't usable
 * readWork(storage) -> { text } | null
 *   Removes saved data it can't use. Never throws.
 * writeWork(storage, text) -> boolean
 *   false when storage is missing, full or blocked. Never throws.
 * backupWork(storage) -> the saved text that was copied, or null
 *   Copies saved work that isn't blank to BACKUP_KEY, just before an example
 *   or a shared diagram becomes the saved work. Never throws.
 * addressHasState(hash, sampleIds) -> boolean
 *   true for a known #sample=<id> or an older share link (#t=... or #z=...).
 * startPlan(hash, storage, sampleIds) -> what to show when the page opens:
 *   { from: "share", note: null }        a #share= link from the project bar,
 *                                        which wins over everything
 *   { from: "address", note: null }      a sample or older share link
 *   { from: "saved", text, note }        work from last time; note is
 *                                        "restored", or null when it is blank,
 *                                        or "unreadable" (with text "") when
 *                                        what was saved couldn't be read
 *   { from: "example", sample, note: "example" }   a first visit
 *
 * For the project bar and the project pack (see ../shared/README.md):
 * describeDiagram(diagram) -> the sentence the status line reads out
 * describeWork(text) -> { title, summary } for AvinashWorkspace.saved
 * diagramItems(diagram) -> [{ id, label, line }] the participants or states
 *   and the messages or transitions, or a flowchart's lanes, shapes and
 *   arrows: the things a comment can be about
 * pack(saved) -> { title, markdown, svg } | { title, markdown } | null
 *   saved is the stored value, already parsed (untrusted). Never throws.
 *
 * The storage object is passed in, so the tests can hand over a fake one,
 * or one that throws like a blocked or full browser storage does.
 */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  // The parser, layout and renderer, looked up when they're needed: in the
  // browser they are loaded before this file, in Node they are required.
  const deps = () => (node
    ? Object.assign({}, require("./parse.js"), require("./layout.js"), require("./render.js"))
    : root.TextDiagram || {});
  const api = factory(deps);
  if (node) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function (deps) {
  "use strict";

  const TOOL = "text-diagram";
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL)
    : `avinashba.${TOOL}.v1`;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const VERSION = 1;
  const DEFAULT_SAMPLE = "online-order";
  // The parser draws at most 50,000 characters. Saved text far beyond that
  // can't be a diagram, and putting it in the box could freeze the page.
  const MAX_TEXT = 200000;
  const LIMITS_CHARS = 50000; // the parser's own limit (LIMITS.chars in parse.js)
  const SUMMARY_MAX = 60;

  function serializeWork(text) {
    return JSON.stringify({ version: VERSION, text: String(text) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string") return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    const text = workFrom(data);
    return text === null ? null : { text };
  }

  function workFrom(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (data.version !== VERSION || typeof data.text !== "string" || data.text.length > MAX_TEXT) return null;
    return data.text;
  }

  function readWork(storage) {
    return readStored(storage).work;
  }

  // The saved work, and whether something was saved that couldn't be read
  // (it is removed, and the page says so instead of showing the example).
  function readStored(storage) {
    let raw = null;
    try {
      raw = storage ? storage.getItem(STORAGE_KEY) : null;
    } catch (e) {
      return { work: null, unreadable: false };
    }
    if (raw === null || raw === undefined) return { work: null, unreadable: false };
    const work = parseWork(raw);
    if (!work) forgetWork(storage);
    return { work, unreadable: !work && String(raw).trim() !== "" };
  }

  function writeWork(storage, text) {
    try {
      if (!storage) return false;
      storage.setItem(STORAGE_KEY, serializeWork(text));
      return true;
    } catch (e) {
      return false;
    }
  }

  // The first edit to an example replaces the saved work, so the work saved
  // before is copied aside first. Undo brings it back while the tab is open;
  // the copy is there for anything beyond that.
  function backupWork(storage) {
    const work = readWork(storage);
    if (!work || !work.text.trim()) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(work.text));
    } catch (e) {
      // Full or blocked: Undo still has the text while the tab is open.
    }
    return work.text;
  }

  function forgetWork(storage) {
    try {
      if (storage) storage.removeItem(STORAGE_KEY);
    } catch (e) {
      // Blocked storage can't hold bad data either.
    }
  }

  // Matches what the page can open from the address: a sample it knows, or
  // a share link, which chat apps sometimes percent-encode. Other hashes,
  // such as #how-private, are only places on the page.
  function addressHasState(hash, sampleIds) {
    const raw = String(hash || "").replace(/^#/, "");
    const sample = (raw.match(/^sample=([\w-]+)$/) || [])[1];
    if (sample) return (sampleIds || []).includes(sample);
    let h = raw;
    try {
      h = decodeURIComponent(h);
    } catch (e) {
      // Leave it as it was; the pattern decides.
    }
    return /^[tz]=[A-Za-z0-9_-]*$/.test(h);
  }

  function hasShareLink(hash) {
    return /^#?share=/.test(String(hash || ""));
  }

  // A link always wins, and opening one reads and writes no storage, so
  // the saved diagram stays as it was until the person edits. A #share=
  // link from the project bar comes first; the page reads it with
  // AvinashWorkspace.receiveShare.
  function startPlan(hash, storage, sampleIds) {
    if (hasShareLink(hash)) return { from: "share", note: null };
    if (addressHasState(hash, sampleIds)) return { from: "address", note: null };
    const { work, unreadable } = readStored(storage);
    if (work) return { from: "saved", text: work.text, note: work.text.trim() ? "restored" : null };
    if (unreadable) return { from: "saved", text: "", note: "unreadable" };
    return { from: "example", sample: DEFAULT_SAMPLE, note: "example" };
  }

  // ---------------------------------------------------------------------------
  // The project bar and the project pack

  function count(n, word) {
    return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
  }

  function list(parts) {
    return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  }

  function oneLine(text) {
    return String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  }

  function isEmpty(d) {
    if (d.type === "flowchart") return !d.nodes.length;
    return d.type === "state" ? !d.states.length && !d.transitions.length : !d.participants.length;
  }

  const SHAPE_WORDS = { start: "Start", step: "Step", decision: "Decision", end: "End" };

  function tally(d) {
    let messages = 0;
    let notes = 0;
    let blocks = 0;
    const walk = (items) => {
      for (const it of items) {
        if (it.kind === "message") messages++;
        else if (it.kind === "note") notes++;
        else {
          blocks++;
          it.sections.forEach((s) => walk(s.items));
        }
      }
    };
    walk(d.items || []);
    return { messages, notes, blocks };
  }

  // A sentence about the diagram, for the status line and screen readers.
  function describeDiagram(d) {
    const title = d.title ? `${d.title}. ` : "";
    if (d.type === "flowchart") {
      const decisions = d.nodes.filter((n) => n.shape === "decision").length;
      const parts = [count(d.nodes.length, "shape")];
      if (decisions) parts.push(count(decisions, "decision"));
      parts.push(count(d.edges.length, "arrow"));
      if (d.lanes.length) parts.push(count(d.lanes.length, "lane"));
      return `${title}Flowchart with ${list(parts)}.`;
    }
    if (d.type === "state") {
      return `${title}State diagram with ${count(d.states.length, "state")} and ${count(d.transitions.length, "transition")}.`;
    }
    const t = tally(d);
    const parts = [count(d.participants.length, "participant"), count(t.messages, "message")];
    if (t.notes) parts.push(count(t.notes, "note"));
    if (t.blocks) parts.push(count(t.blocks, "block"));
    return `${title}Sequence diagram with ${list(parts)}.`;
  }

  // The note the project bar keeps: the diagram's title, and the counts in
  // plain words, at most 60 characters.
  function describeWork(text) {
    const source = String(text == null ? "" : text);
    if (!source.trim()) return { title: "", summary: "No diagram yet" };
    const d = deps().parse(source);
    let summary;
    if (d.type === "flowchart") {
      summary = `Flowchart: ${[count(d.nodes.length, "shape"), count(d.edges.length, "arrow")].concat(d.lanes.length ? [count(d.lanes.length, "lane")] : []).join(", ")}`;
    } else {
      const parts = d.type === "state"
        ? [count(d.states.length, "state"), count(d.transitions.length, "transition")]
        : [count(d.participants.length, "participant"), count(tally(d).messages, "message")];
      summary = `${d.type === "state" ? "State" : "Sequence"} diagram: ${parts.join(", ")}`;
    }
    const problems = `, ${count(d.errors.length, "problem")}`;
    if (d.errors.length && summary.length + problems.length <= SUMMARY_MAX) summary += problems;
    return { title: oneLine(d.title || "").slice(0, 200), summary: summary.slice(0, SUMMARY_MAX) };
  }

  // The things a comment can be about: each participant (or state), then
  // each message (or transition), with the line it's on. Ids are made from
  // the names, so they stay the same while lines move around.
  function diagramItems(d) {
    const out = [];
    if (!d || typeof d !== "object") return out;
    const seen = new Map();
    const add = (id, label, line) => {
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      out.push({ id: n > 1 ? `${id}#${n}` : id, label: oneLine(label).slice(0, 200), line });
    };
    const short = (text) => oneLine(text).slice(0, 60);
    if (d.type === "flowchart") {
      const name = new Map((d.nodes || []).map((n) => [n.id, oneLine(n.label)]));
      for (const l of d.lanes || []) add(`lane:${l.id}`, `Lane: ${l.label}`, l.line);
      for (const n of d.nodes || []) add(`shape:${n.id}`, `${SHAPE_WORDS[n.shape] || "Step"}: ${n.label}`, n.line);
      for (const e of d.edges || []) {
        add(`arrow:${e.from}>${e.to}:${short(e.text)}`, `${name.get(e.from) || e.from} → ${name.get(e.to) || e.to}${e.text ? `: ${e.text}` : ""}`, e.line);
      }
      return out;
    }
    if (d.type === "state") {
      const { START, END } = deps();
      const name = new Map((d.states || []).map((s) => [s.id, oneLine(s.label)]));
      const said = (id) => (id === START ? "Start" : id === END ? "End" : name.get(id) || id);
      for (const s of d.states || []) add(`state:${s.id}`, `State: ${s.label}`, s.line);
      for (const t of d.transitions || []) {
        add(`move:${t.from}>${t.to}:${short(t.text)}`, `${said(t.from)} → ${said(t.to)}${t.text ? `: ${t.text}` : ""}`, t.line);
      }
      return out;
    }
    const name = new Map((d.participants || []).map((p) => [p.id, oneLine(p.label)]));
    for (const p of d.participants || []) add(`participant:${p.id}`, `${p.kind === "actor" ? "Actor" : "Participant"}: ${p.label}`, p.line);
    const walk = (items) => {
      for (const it of items || []) {
        if (it.kind === "message") add(`message:${it.from}>${it.to}:${short(it.text)}`, `${name.get(it.from) || it.from} → ${name.get(it.to) || it.to}: ${it.text}`, it.line);
        else if (it.kind === "block") it.sections.forEach((s) => walk(s.items));
      }
    };
    walk(d.items);
    return out;
  }

  // Text that goes into Markdown as words, not formatting: the characters
  // that could start bold, italic, code or a table cell get a backslash.
  function md(text) {
    return oneLine(text).replace(/([\\`*_|])/g, "\\$1");
  }

  // One section of the project pack: what the diagram shows, its parts, the
  // picture (as a standalone SVG drawn by render.js) and the text behind it.
  // null when nothing usable is saved. Never throws.
  function pack(saved) {
    try {
      const text = workFrom(saved);
      if (text === null || !text.trim()) return null;
      const T = deps();
      const d = T.parse(text);
      const title = oneLine(d.title || "").slice(0, 200);
      const lines = [];
      if (d.errors.length) {
        const first = d.errors[0];
        lines.push(`This diagram text has ${count(d.errors.length, "problem")}, so there's no picture yet. The first is on line ${first.line}: ${md(first.message)}`, "");
      } else if (isEmpty(d)) {
        lines.push("There's nothing to draw in this diagram text yet.", "");
      } else {
        lines.push(md(describeDiagram({ ...d, title: null })), "");
      }
      if (d.type === "flowchart") {
        if (d.lanes.length) {
          lines.push("### Lanes", "");
          for (const l of d.lanes) lines.push(`- ${md(l.label)}`);
          lines.push("");
        }
        if (d.nodes.length) {
          lines.push("### Shapes", "");
          for (const n of d.nodes) lines.push(`- ${md(n.label)}${n.shape === "step" ? "" : ` (${n.shape})`}`);
          lines.push("");
        }
      } else {
        const nodes = d.type === "state" ? d.states : d.participants;
        if (nodes.length) {
          lines.push(d.type === "state" ? "### States" : "### Participants", "");
          for (const n of nodes) lines.push(`- ${md(n.label)}${n.kind === "actor" ? " (actor)" : ""}`);
          lines.push("");
        }
      }
      // The parser never draws a line that starts with three backticks, so
      // leaving those out keeps the text block whole and changes nothing.
      lines.push("### Diagram text", "");
      if (text.length > LIMITS_CHARS) {
        lines.push(`The text is ${count(text.length, "character")} long, too long to show here.`);
      } else {
        const source = text.split(/\r\n|\r|\n/).filter((l) => !/^\s*```/.test(l)).join("\n").replace(/\s+$/, "");
        lines.push("```", source, "```");
      }
      const out = { title, markdown: lines.join("\n") };
      if (!d.errors.length && !isEmpty(d)) out.svg = T.toSvgString(T.render(T.layout(d), { title: d.title }));
      return out;
    } catch (e) {
      return null;
    }
  }

  return {
    STORAGE_KEY, BACKUP_KEY, DEFAULT_SAMPLE, MAX_TEXT, serializeWork, parseWork, workFrom, readWork, writeWork, backupWork,
    addressHasState, hasShareLink, startPlan, describeDiagram, describeWork, diagramItems, pack,
  };
});
