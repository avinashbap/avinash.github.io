/*
 * The agenda model, filtering the question bank, the suggested set for a
 * meeting, the exports and saving in this browser. Pure functions with no DOM.
 *
 * An agenda is:
 *   { title: "", meeting: "workshop", audience: "E", minutes: 60,
 *     topics: ["rules", ...],            // the bank filter; [] means all
 *     items: [{ qid: "rules-1", topic: "rules", text: "...", notes: "" }] }
 * An item with qid "" is a question the person wrote themselves.
 *
 * Load src/questions.js first in the browser. Runs in Node (require) too.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./questions.js"));
  else root.Interview = Object.assign(root.Interview || {}, factory(root.Interview || {}));
})(typeof self !== "undefined" ? self : this, function (bank) {
  "use strict";

  const QUESTIONS = bank.QUESTIONS || [];
  const BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

  const TOPICS = [
    { id: "goals", label: "Goals and success" },
    { id: "process", label: "Current process" },
    { id: "pain", label: "Pain points" },
    { id: "users", label: "Users and roles" },
    { id: "data", label: "Data" },
    { id: "rules", label: "Business rules" },
    { id: "exceptions", label: "Exceptions and errors" },
    { id: "integrations", label: "Integrations" },
    { id: "nonfunctional", label: "Speed, security and availability" },
    { id: "compliance", label: "Compliance" },
    { id: "reporting", label: "Reporting" },
    { id: "change", label: "Change and training" },
    { id: "acceptance", label: "Acceptance and sign-off" },
  ];
  const TOPIC_IDS = TOPICS.map((t) => t.id);

  const AUDIENCES = [
    { id: "S", label: "Sponsor" },
    { id: "U", label: "End user" },
    { id: "E", label: "Subject matter expert" },
    { id: "T", label: "IT or support" },
  ];
  const AUDIENCE_IDS = AUDIENCES.map((a) => a.id);

  const MEETINGS = [
    { id: "kickoff", label: "Kickoff", topics: ["goals", "users", "pain", "compliance", "change", "acceptance"] },
    { id: "walkthrough", label: "Process walkthrough", topics: ["process", "pain", "exceptions", "data", "users"] },
    { id: "workshop", label: "Requirements workshop", topics: ["rules", "exceptions", "data", "integrations", "nonfunctional", "reporting"] },
    { id: "review", label: "Review", topics: ["acceptance", "rules", "exceptions", "change", "reporting"] },
  ];
  const MEETING_IDS = MEETINGS.map((m) => m.id);

  const MAX_ITEMS = 200;
  const MAX_TEXT = 500;
  const MAX_NOTES = 5000;
  const SUGGEST_PER_TOPIC = 3;
  const SUGGEST_MAX = 15;
  const STORAGE_KEY = "avinashba.interview-questions.v1";
  const STORAGE_VERSION = 1;

  // ---------------------------------------------------------------------------
  // Model

  function blankAgenda() {
    return { title: "", meeting: "kickoff", audience: "S", minutes: 60, topics: [], items: [] };
  }

  function topicLabel(id) {
    const t = TOPICS.find((x) => x.id === id);
    return t ? t.label : "Other";
  }

  function audienceLabel(id) {
    const a = AUDIENCES.find((x) => x.id === id);
    return a ? a.label : "Anyone";
  }

  function meetingLabel(id) {
    const m = MEETINGS.find((x) => x.id === id);
    return m ? m.label : "";
  }

  function meetingTopics(id) {
    const m = MEETINGS.find((x) => x.id === id);
    return m ? m.topics.slice() : [];
  }

  function normalizeItem(item) {
    if (!isObject(item)) return null;
    const q = BY_ID.get(String(item.qid || ""));
    const notes = String(item.notes == null ? "" : item.notes).replace(/\r\n?/g, "\n").slice(0, MAX_NOTES);
    if (q) return { qid: q.id, topic: q.topic, text: q.text, notes };
    const text = line(item.text, MAX_TEXT);
    const topic = TOPIC_IDS.includes(item.topic) ? item.topic : "";
    return { qid: "", topic, text, notes };
  }

  function normalize(agenda) {
    const a = isObject(agenda) ? agenda : {};
    const minutes = Math.round(Number(a.minutes));
    return {
      title: line(a.title, 200),
      meeting: MEETING_IDS.includes(a.meeting) ? a.meeting : "kickoff",
      audience: AUDIENCE_IDS.includes(a.audience) || a.audience === "" ? a.audience : "S",
      minutes: Number.isFinite(minutes) && minutes >= 5 && minutes <= 480 ? minutes : 60,
      topics: Array.isArray(a.topics) ? TOPIC_IDS.filter((t) => a.topics.includes(t)) : [],
      items: (Array.isArray(a.items) ? a.items : []).map(normalizeItem).filter(Boolean).slice(0, MAX_ITEMS),
    };
  }

  function clone(agenda) {
    return normalize(JSON.parse(JSON.stringify(agenda)));
  }

  function hasQuestion(agenda, qid) {
    return agenda.items.some((x) => x.qid === qid);
  }

  function addQuestion(agenda, qid) {
    const next = clone(agenda);
    const q = BY_ID.get(qid);
    if (!q || hasQuestion(next, qid) || next.items.length >= MAX_ITEMS) return next;
    next.items.push({ qid: q.id, topic: q.topic, text: q.text, notes: "" });
    return next;
  }

  function addCustom(agenda, text, topic) {
    const next = clone(agenda);
    const t = line(text, MAX_TEXT);
    if (!t || next.items.length >= MAX_ITEMS) return next;
    next.items.push({ qid: "", topic: TOPIC_IDS.includes(topic) ? topic : "", text: t, notes: "" });
    return next;
  }

  function addMany(agenda, qids) {
    let next = clone(agenda);
    for (const id of qids) next = addQuestion(next, id);
    return next;
  }

  function removeItem(agenda, i) {
    const next = clone(agenda);
    if (i >= 0 && i < next.items.length) next.items.splice(i, 1);
    return next;
  }

  function moveItem(agenda, i, by) {
    const next = clone(agenda);
    const j = i + by;
    if (i < 0 || j < 0 || i >= next.items.length || j >= next.items.length) return next;
    [next.items[i], next.items[j]] = [next.items[j], next.items[i]];
    return next;
  }

  function setNotes(agenda, i, notes) {
    const next = clone(agenda);
    if (next.items[i]) next.items[i].notes = String(notes == null ? "" : notes).replace(/\r\n?/g, "\n").slice(0, MAX_NOTES);
    return next;
  }

  // Only questions you wrote can be reworded; bank questions stay as they are.
  function setText(agenda, i, text) {
    const next = clone(agenda);
    const item = next.items[i];
    if (item && !item.qid) item.text = line(text, MAX_TEXT);
    return next;
  }

  function clearNotes(agenda) {
    const next = clone(agenda);
    next.items.forEach((x) => (x.notes = ""));
    return next;
  }

  // ---------------------------------------------------------------------------
  // The bank

  // filter: { topics: [] (all), audience: "" (anyone) or "S"/"U"/"E"/"T", search: "" }
  function filterQuestions(filter) {
    const f = isObject(filter) ? filter : {};
    const topics = Array.isArray(f.topics) && f.topics.length ? f.topics : TOPIC_IDS;
    const words = String(f.search || "").toLowerCase().split(/\s+/).filter(Boolean);
    return QUESTIONS.filter((q) =>
      topics.includes(q.topic) &&
      (!f.audience || q.audiences.includes(f.audience)) &&
      words.every((w) => q.text.toLowerCase().includes(w) || topicLabel(q.topic).toLowerCase().includes(w)));
  }

  function groupByTopic(questions) {
    const groups = [];
    for (const t of TOPICS) {
      const list = questions.filter((q) => q.topic === t.id);
      if (list.length) groups.push({ topic: t.id, label: t.label, questions: list });
    }
    return groups;
  }

  // A starting set for a meeting type and audience: the first few questions
  // of each of the meeting's topics that suit the audience.
  function suggested(meeting, audience) {
    const out = [];
    for (const topic of meetingTopics(meeting)) {
      const fit = QUESTIONS.filter((q) => q.topic === topic && (!audience || q.audiences.includes(audience)));
      out.push(...fit.slice(0, SUGGEST_PER_TOPIC));
    }
    return out.slice(0, SUGGEST_MAX).map((q) => q.id);
  }

  // ---------------------------------------------------------------------------
  // Summary

  function stats(agenda) {
    const a = normalize(agenda);
    const count = a.items.length;
    const answered = a.items.filter((x) => x.notes.trim()).length;
    const custom = a.items.filter((x) => !x.qid).length;
    const perQuestion = count ? Math.max(1, Math.floor((a.minutes - 10) / count)) : 0;
    const topics = TOPICS.filter((t) => a.items.some((x) => x.topic === t.id)).map((t) => t.id);
    const missing = meetingTopics(a.meeting).filter((t) => !topics.includes(t));
    return { count, answered, custom, perQuestion, topics, missing };
  }

  function summaryLine(agenda) {
    const a = normalize(agenda);
    const s = stats(a);
    if (!s.count) return "No questions yet.";
    const parts = [`${plural(s.count, "question")}`, `${s.answered} with notes`];
    if (s.perQuestion) parts.push(`about ${plural(s.perQuestion, "minute")} each`);
    return parts.join(", ") + ".";
  }

  // ---------------------------------------------------------------------------
  // Exports

  function heading(a) {
    return a.title || `${meetingLabel(a.meeting)} questions`;
  }

  function audienceText(a) {
    return a.audience ? audienceLabel(a.audience) : "Anyone";
  }

  function toMarkdown(agenda) {
    const a = normalize(agenda);
    const out = [`# ${mdText(heading(a))}`, ""];
    out.push(`- **Meeting:** ${meetingLabel(a.meeting)}`);
    out.push(`- **Audience:** ${audienceText(a)}`);
    out.push(`- **Length:** ${a.minutes} minutes`);
    out.push(`- **Date:** `);
    out.push(`- **People there:** `);
    out.push("");
    if (!a.items.length) {
      out.push("_No questions yet._", "");
      return out.join("\n");
    }
    const s = stats(a);
    out.push(`## Questions`, "");
    out.push(`${plural(s.count, "question")}, about ${plural(s.perQuestion, "minute")} each, leaving 10 minutes to open and close.`, "");
    a.items.forEach((x, i) => {
      out.push(`### ${i + 1}. ${mdText(x.text)}`, "");
      out.push(`_${x.qid ? topicLabel(x.topic) : `Your own question${x.topic ? `, ${topicLabel(x.topic)}` : ""}`}_`, "");
      if (x.notes.trim()) {
        out.push("**Answer:**", "");
        for (const l of x.notes.trim().split("\n")) out.push(`> ${l}`);
        out.push("");
      } else {
        out.push("**Answer:**", "", "", "");
      }
    });
    out.push("## Actions and follow-ups", "", "- ", "", "## Open questions", "", "- ", "");
    return out.join("\n");
  }

  function toCSV(agenda) {
    const a = normalize(agenda);
    const rows = [["No", "Topic", "Question", "Source", "Notes or answer"]];
    a.items.forEach((x, i) => rows.push([String(i + 1), x.topic ? topicLabel(x.topic) : "", x.text, x.qid ? "Question bank" : "Your own", x.notes]));
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // Stops pasted text from turning into Markdown headings or links by accident.
  function mdText(s) {
    return String(s).replace(/([\\`*_[\]<>#|])/g, "\\$1");
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(agenda) {
    return JSON.stringify({ version: STORAGE_VERSION, agenda: normalize(agenda) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.agenda)) return null;
    if (!Array.isArray(data.agenda.items)) return null;
    return normalize(data.agenda);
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
    const agenda = parseWork(raw);
    if (!agenda) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return agenda;
  }

  function saveWork(storage, agenda) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(agenda));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(agenda) {
    return JSON.stringify(normalize(agenda)) === JSON.stringify(normalize(blankAgenda()));
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", agenda: normalize(sample.agenda), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", agenda: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", agenda: normalize(example.agenda), sampleId: example.id };
    return { from: "empty", agenda: blankAgenda(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function line(v, max) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function plural(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  return {
    QUESTIONS, TOPICS, TOPIC_IDS, AUDIENCES, MEETINGS, MAX_ITEMS, STORAGE_KEY, STORAGE_VERSION,
    blankAgenda, topicLabel, audienceLabel, meetingLabel, meetingTopics, normalize,
    hasQuestion, addQuestion, addCustom, addMany, removeItem, moveItem, setNotes, setText, clearNotes,
    filterQuestions, groupByTopic, suggested, stats, summaryLine,
    toMarkdown, toCSV, csvCell, mdText,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
  };
});
