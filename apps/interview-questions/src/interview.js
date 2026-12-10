/*
 * The agenda model, filtering the question bank, the suggested set for a
 * meeting, the exports and saving in this browser. Pure functions with no DOM.
 *
 * An agenda is:
 *   { title: "", meeting: "workshop", audience: "E", minutes: 60,
 *     date: "2026-03-01" or "", attendees: "Who will be there",
 *     topics: ["rules", ...],            // the bank filter; [] means all
 *     items: [{ qid: "rules-1", topic: "rules", text: "...", notes: "" }] }
 * An item with qid "" is a question the person wrote themselves. A bank
 * question that has been reworded keeps its qid and topic and carries
 * edited: true; without that flag its text always comes from the bank.
 * An item can also carry audience: "S"/"U"/"E"/"T" (who the question is
 * for; without it the question is for everyone in the room) and status:
 * "asked", "skipped" or "later" (set in meeting mode; without it the
 * question hasn't been asked yet). Work saved before these existed has
 * neither, and reads as for everyone and not asked yet.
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

  // What happened to a question in the meeting. "" is not asked yet.
  const STATUSES = [
    { id: "asked", label: "Asked" },
    { id: "skipped", label: "Skipped" },
    { id: "later", label: "Follow up later" },
  ];
  const STATUS_IDS = STATUSES.map((s) => s.id);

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
  // The key for the project this page is on (see ../shared/workspace.js).
  // "My work" uses the key the tool used before projects; without
  // workspace.js (in Node, or a copy of this folder on its own) that is
  // always the key.
  const LEGACY_KEY = "avinashba.interview-questions.v1";
  /* global AvinashWorkspace */
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key("interview-questions")
    : LEGACY_KEY;
  const STORAGE_VERSION = 1;
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  // A stored value longer than this isn't read: it's more than a browser
  // keeps for one site, so the tool never saved it.
  const MAX_SAVED = 5000000;
  const MAX_COMMENT_ITEMS = 500;

  // ---------------------------------------------------------------------------
  // Model

  function blankAgenda() {
    return { title: "", meeting: "kickoff", audience: "S", minutes: 60, date: "", attendees: "", topics: [], items: [] };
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
    let out;
    if (q) {
      // A reworded bank question keeps your wording; otherwise the bank's.
      const own = item.edited === true ? line(item.text, MAX_TEXT) : "";
      out = own && own !== q.text
        ? { qid: q.id, topic: q.topic, text: own, notes, edited: true }
        : { qid: q.id, topic: q.topic, text: q.text, notes };
    } else {
      const text = line(item.text, MAX_TEXT);
      const topic = TOPIC_IDS.includes(item.topic) ? item.topic : "";
      out = { qid: "", topic, text, notes };
    }
    // Only set when there is one, so older work reads exactly as before.
    if (AUDIENCE_IDS.includes(item.audience)) out.audience = item.audience;
    if (STATUS_IDS.includes(item.status)) out.status = item.status;
    return out;
  }

  function statusLabel(id) {
    const s = STATUSES.find((x) => x.id === id);
    return s ? s.label : "Not asked yet";
  }

  // Who a question is for, as shown next to it: "Everyone" when it isn't
  // tagged.
  function itemAudienceLabel(item) {
    return item && AUDIENCE_IDS.includes(item.audience) ? audienceLabel(item.audience) : "Everyone";
  }

  function setStatus(agenda, i, status) {
    const next = clone(agenda);
    const item = next.items[i];
    if (!item) return next;
    if (STATUS_IDS.includes(status)) item.status = status;
    else delete item.status;
    return next;
  }

  function setItemAudience(agenda, i, audience) {
    const next = clone(agenda);
    const item = next.items[i];
    if (!item) return next;
    if (AUDIENCE_IDS.includes(audience)) item.audience = audience;
    else delete item.audience;
    return next;
  }

  // The questions that show when the agenda is filtered to one audience:
  // the ones for those people and the ones for everyone. "" shows them all.
  // Returns the items' indexes, in agenda order.
  function forAudience(agenda, audience) {
    const a = normalize(agenda);
    const out = [];
    a.items.forEach((x, i) => {
      if (!audience || !x.audience || x.audience === audience) out.push(i);
    });
    return out;
  }

  // The audiences the agenda's questions are tagged for, in the usual order.
  function itemAudiences(agenda) {
    const a = normalize(agenda);
    return AUDIENCE_IDS.filter((id) => a.items.some((x) => x.audience === id));
  }

  function statusCounts(items) {
    const out = { asked: 0, skipped: 0, later: 0, open: 0 };
    for (const x of items) {
      if (STATUS_IDS.includes(x.status)) out[x.status] += 1;
      else out.open += 1;
    }
    return out;
  }

  // "3 asked, 1 skipped, 2 to follow up", leaving out what's 0 (but always
  // saying how many were asked).
  function statusText(counts) {
    const parts = [`${counts.asked} asked`];
    if (counts.skipped) parts.push(`${counts.skipped} skipped`);
    if (counts.later) parts.push(`${counts.later} to follow up`);
    return parts.join(", ");
  }

  // Meeting mode's progress line for position pos (0-based) in the list of
  // item indexes being run: "Question 4 of 12, 3 asked, 1 skipped".
  function meetingProgress(agenda, indexes, pos) {
    const a = normalize(agenda);
    const list = (Array.isArray(indexes) ? indexes : a.items.map((_, i) => i)).filter((i) => a.items[i]);
    const total = list.length;
    if (!total) return { number: 0, total: 0, counts: statusCounts([]), line: "No questions to ask." };
    const at = Math.min(Math.max(0, Math.floor(Number(pos)) || 0), total - 1);
    const counts = statusCounts(list.map((i) => a.items[i]));
    return { number: at + 1, total, counts, line: `Question ${at + 1} of ${total}, ${statusText(counts)}` };
  }

  // A new agenda from this one for the next interview: the same questions,
  // meeting, audiences and length, with notes, statuses, the date and the
  // people cleared.
  function duplicateAgenda(agenda) {
    const next = clone(agenda);
    next.date = "";
    next.attendees = "";
    for (const x of next.items) {
      x.notes = "";
      delete x.status;
    }
    return next;
  }

  function normalize(agenda) {
    const a = isObject(agenda) ? agenda : {};
    const minutes = Math.round(Number(a.minutes));
    return {
      title: line(a.title, 200),
      meeting: MEETING_IDS.includes(a.meeting) ? a.meeting : "kickoff",
      audience: AUDIENCE_IDS.includes(a.audience) || a.audience === "" ? a.audience : "S",
      minutes: Number.isFinite(minutes) && minutes >= 5 && minutes <= 480 ? minutes : 60,
      date: normalizeDate(a.date),
      attendees: line(a.attendees, MAX_TEXT),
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

  // audience (optional): who the new question is for; "" or none is everyone.
  function addQuestion(agenda, qid, audience) {
    const next = clone(agenda);
    const q = BY_ID.get(qid);
    if (!q || hasQuestion(next, qid) || next.items.length >= MAX_ITEMS) return next;
    const item = { qid: q.id, topic: q.topic, text: q.text, notes: "" };
    if (AUDIENCE_IDS.includes(audience)) item.audience = audience;
    next.items.push(item);
    return next;
  }

  function addCustom(agenda, text, topic, audience) {
    const next = clone(agenda);
    const t = line(text, MAX_TEXT);
    if (!t || next.items.length >= MAX_ITEMS) return next;
    const item = { qid: "", topic: TOPIC_IDS.includes(topic) ? topic : "", text: t, notes: "" };
    if (AUDIENCE_IDS.includes(audience)) item.audience = audience;
    next.items.push(item);
    return next;
  }

  function addMany(agenda, qids, audience) {
    let next = clone(agenda);
    for (const id of qids) next = addQuestion(next, id, audience);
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

  // Rewords a question. Your own questions take the text as it is. A bank
  // question keeps its topic and is marked edited; clearing it, or typing the
  // bank's wording again, brings back the bank's wording.
  function setText(agenda, i, text) {
    const next = clone(agenda);
    const item = next.items[i];
    if (!item) return next;
    const t = line(text, MAX_TEXT);
    if (!item.qid) {
      item.text = t;
      return next;
    }
    const q = BY_ID.get(item.qid);
    if (t && t !== q.text) {
      item.text = t;
      item.edited = true;
    } else {
      item.text = q.text;
      delete item.edited;
    }
    return next;
  }

  function isEdited(item) {
    return Boolean(item && item.qid && item.edited);
  }

  // The short label under a question: its topic, and where it came from.
  function itemTag(item) {
    if (item.qid) return `${topicLabel(item.topic)}${item.edited ? " (edited)" : ""}`;
    return `Your own question${item.topic ? `, ${topicLabel(item.topic)}` : ""}`;
  }

  // The tag with who the question is for and what happened to it, for the
  // exports: "Business rules · For: Sponsor · Asked".
  function itemMeta(item) {
    const parts = [itemTag(item)];
    if (AUDIENCE_IDS.includes(item.audience)) parts.push(`For: ${audienceLabel(item.audience)}`);
    if (STATUS_IDS.includes(item.status)) parts.push(statusLabel(item.status));
    return parts.join(" · ");
  }

  function itemSource(item) {
    if (!item.qid) return "Your own";
    return item.edited ? "Question bank (edited)" : "Question bank";
  }

  // "2026-03-01" or "" from whatever was stored. Anything else is dropped.
  function normalizeDate(v) {
    const s = String(v == null ? "" : v).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return "";
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? s : "";
  }

  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  // "1 March 2026", the same in every browser and in Node.
  function formatDate(v) {
    const s = normalizeDate(v);
    if (!s) return "";
    const [y, m, d] = s.split("-").map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  }

  // The line above the agenda on the printed copy.
  function printMeta(agenda) {
    const a = normalize(agenda);
    const parts = [a.title || "Untitled meeting", meetingLabel(a.meeting), audienceText(a), `${a.minutes} minutes`];
    if (a.date) parts.push(formatDate(a.date));
    if (a.attendees) parts.push(`People there: ${a.attendees}`);
    return parts.join(" · ");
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

  // The people the agenda is for: the audiences its questions are tagged
  // for, or the one chosen in step 1 when none are tagged.
  function audienceText(a) {
    const tagged = AUDIENCE_IDS.filter((id) => a.items.some((x) => x.audience === id));
    if (tagged.length) return tagged.map(audienceLabel).join(", ");
    return a.audience ? audienceLabel(a.audience) : "Anyone";
  }

  // The questions marked Follow up later, for the exports' follow-ups.
  function followUps(a) {
    return a.items.map((x, i) => ({ x, i })).filter(({ x }) => x.status === "later");
  }

  function toMarkdown(agenda) {
    const a = normalize(agenda);
    const out = [`# ${mdText(heading(a))}`, ""];
    out.push(`- **Meeting:** ${meetingLabel(a.meeting)}`);
    out.push(`- **Audience:** ${audienceText(a)}`);
    out.push(`- **Length:** ${a.minutes} minutes`);
    out.push(`- **Date:** ${formatDate(a.date)}`);
    out.push(`- **People there:** ${mdText(a.attendees)}`);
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
      out.push(`_${mdText(itemMeta(x))}_`, "");
      if (x.notes.trim()) {
        out.push("**Answer:**", "");
        for (const l of x.notes.trim().split("\n")) out.push(`> ${l}`);
        out.push("");
      } else {
        out.push("**Answer:**", "", "", "");
      }
    });
    const later = followUps(a);
    out.push("## Actions and follow-ups", "", ...later.map(({ x, i }) => `- Follow up question ${i + 1}: ${mdText(x.text)}`), "- ", "", "## Open questions", "", "- ", "");
    return out.join("\n");
  }

  const TABLE_HEAD = ["No", "Topic", "Question", "Source", "For", "Status", "Notes or answer"];

  function toCSV(agenda) {
    const a = normalize(agenda);
    const rows = [TABLE_HEAD];
    a.items.forEach((x, i) => rows.push([...rowStart(x, i), x.notes]));
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // ---------------------------------------------------------------------------
  // Copy formatted: HTML for Word, Outlook, Confluence, Jira and Teams, with
  // plain text alongside. Every piece of text goes through escapeHTML, so
  // nothing typed into the page can become markup.

  function escapeHTML(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function detailRows(a) {
    return [
      ["Meeting", meetingLabel(a.meeting)],
      ["Audience", audienceText(a)],
      ["Length", `${a.minutes} minutes`],
      ["Date", formatDate(a.date)],
      ["People there", a.attendees],
    ];
  }

  function timingLine(a) {
    const s = stats(a);
    return `${plural(s.count, "question")}, about ${plural(s.perQuestion, "minute")} each, leaving 10 minutes to open and close.`;
  }

  function linesHTML(text) {
    return text.trim().split("\n").map(escapeHTML).join("<br>");
  }

  // The agenda as a document: heading, meeting details, numbered questions
  // with their answers, and space for actions and open questions.
  function toHTML(agenda) {
    const a = normalize(agenda);
    const out = [`<h2>${escapeHTML(heading(a))}</h2>`];
    out.push(`<p>${detailRows(a).map(([k, v]) => `<strong>${escapeHTML(k)}:</strong> ${escapeHTML(v)}`).join("<br>")}</p>`);
    if (!a.items.length) {
      out.push("<p><em>No questions yet.</em></p>");
      return out.join("\n");
    }
    out.push("<h3>Questions</h3>", `<p>${escapeHTML(timingLine(a))}</p>`, "<ol>");
    for (const x of a.items) {
      const answer = x.notes.trim() ? `<br><strong>Answer:</strong> ${linesHTML(x.notes)}` : "<br><strong>Answer:</strong> ";
      out.push(`<li><strong>${escapeHTML(x.text)}</strong><br><em>${escapeHTML(itemMeta(x))}</em>${answer}</li>`);
    }
    const later = followUps(a).map(({ x, i }) => `<li>Follow up question ${i + 1}: ${escapeHTML(x.text)}</li>`).join("");
    out.push("</ol>", "<h3>Actions and follow-ups</h3>", `<ul>${later}<li></li></ul>`, "<h3>Open questions</h3>", "<ul><li></li></ul>");
    return out.join("\n");
  }

  // The same agenda as readable plain text.
  function toPlainText(agenda) {
    const a = normalize(agenda);
    const out = [heading(a), ...detailRows(a).map(([k, v]) => `${k}: ${v}`.trimEnd()), ""];
    if (!a.items.length) {
      out.push("No questions yet.", "");
      return out.join("\n");
    }
    out.push("Questions", timingLine(a), "");
    a.items.forEach((x, i) => {
      out.push(`${i + 1}. ${x.text}`, `   ${itemMeta(x)}`);
      const notes = x.notes.trim().split("\n");
      out.push(`   Answer: ${notes[0]}`.trimEnd(), ...notes.slice(1).map((l) => `   ${l}`.trimEnd()), "");
    });
    out.push("Actions and follow-ups", ...followUps(a).map(({ x, i }) => `- Follow up question ${i + 1}: ${x.text}`), "- ", "", "Open questions", "- ", "");
    return out.join("\n");
  }

  function rowStart(x, i) {
    return [String(i + 1), x.topic ? topicLabel(x.topic) : "", x.text, itemSource(x), itemAudienceLabel(x), STATUS_IDS.includes(x.status) ? statusLabel(x.status) : ""];
  }

  function tableRows(a) {
    return a.items.map((x, i) => [...rowStart(x, i), x.notes.trim()]);
  }

  // One row per question, as a table with borders and a header row.
  function toTableHTML(agenda) {
    const a = normalize(agenda);
    const cell = "border:1px solid #8C93A1;padding:4px 8px;text-align:left;vertical-align:top";
    const head = TABLE_HEAD.map((t) => `<th style="${cell};background:#F4F6F9">${escapeHTML(t)}</th>`).join("");
    const body = tableRows(a).map((r) => `<tr>${r.map((v) => `<td style="${cell}">${v.split("\n").map(escapeHTML).join("<br>")}</td>`).join("")}</tr>`);
    return [`<table style="border-collapse:collapse">`, `<thead><tr>${head}</tr></thead>`, `<tbody>`, ...body, `</tbody>`, `</table>`].join("\n");
  }

  // Tab-separated rows, so a paste into Excel fills the columns. Tabs and line
  // breaks inside a cell become spaces, and a leading =, +, - or @ is made
  // plain text, as in the CSV.
  function tsvCell(v) {
    let s = String(v).replace(/[\t\r\n]+/g, " ").trim();
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return s;
  }

  function toTSV(agenda) {
    const a = normalize(agenda);
    return [TABLE_HEAD, ...tableRows(a)].map((r) => r.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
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
  // Copy invite: a plain-text meeting invite to paste into an email or a
  // calendar. No notes or statuses go in it.

  const AUDIENCE_PHRASE = { S: "the sponsor", U: "end users", E: "subject matter experts", T: "IT and support" };

  // The people in a sentence: "the sponsor", "IT and support"; "everyone"
  // for none.
  function audiencePeople(id) {
    return AUDIENCE_PHRASE[id] || "everyone";
  }

  function andList(words) {
    if (words.length < 2) return words.join("");
    return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  }

  // The agenda's sections: one per topic, in the order the topics first
  // come up, with how many questions each has.
  function inviteSections(agenda) {
    const a = normalize(agenda);
    const out = [];
    for (const x of a.items) {
      const label = x.topic ? topicLabel(x.topic) : "Other questions";
      const s = out.find((y) => y.label === label);
      if (s) s.count += 1;
      else out.push({ topic: x.topic, label, count: 1 });
    }
    return out;
  }

  function invitePurpose(a) {
    const tagged = AUDIENCE_IDS.filter((id) => a.items.some((x) => x.audience === id));
    const who = tagged.length ? tagged : a.audience ? [a.audience] : [];
    const topics = inviteSections(a).filter((s) => s.topic).map((s) => s.label.toLowerCase());
    let text = `A ${meetingLabel(a.meeting).toLowerCase()}`;
    if (who.length) text += ` with ${andList(who.map((id) => AUDIENCE_PHRASE[id]))}`;
    if (topics.length) text += `${who.length ? "," : ""} to talk about ${andList(topics)}`;
    return `${text}.`;
  }

  function inviteText(agenda) {
    const a = normalize(agenda);
    const s = stats(a);
    const out = [`Subject: ${heading(a)}`, ""];
    if (a.date) out.push(`Date: ${formatDate(a.date)}`);
    out.push(`Length: ${a.minutes} minutes`);
    if (a.attendees) out.push(`Attendees: ${a.attendees}`);
    out.push("", `Purpose: ${invitePurpose(a)}`, "");
    if (s.count) {
      out.push("Agenda");
      out.push("- Welcome and introductions (5 minutes)");
      for (const sec of inviteSections(a)) {
        out.push(`- ${sec.label}: ${plural(sec.count, "question")} (about ${plural(sec.count * s.perQuestion, "minute")})`);
      }
      out.push("- Wrap up and next steps (5 minutes)", "");
    }
    out.push("If you have examples, documents or screens that show how the work is done today, please bring them.", "");
    return out.join("\n");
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

  // The agenda in a stored value that has been read already, or null when
  // it isn't one this version can open.
  function workFrom(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.agenda)) return null;
    if (!Array.isArray(data.agenda.items)) return null;
    return normalize(data.agenda);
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

  // { agenda, damaged }: the saved agenda, or null; damaged is true when
  // something was saved but couldn't be read (it's removed, as loadWork
  // always has).
  function readSaved(storage) {
    if (!storage) return { agenda: null, damaged: false };
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return { agenda: null, damaged: false };
    }
    if (raw === null || raw === undefined) return { agenda: null, damaged: false };
    const agenda = parseWork(raw);
    if (!agenda) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return { agenda, damaged: !agenda && String(raw).trim() !== "" };
  }

  function loadWork(storage) {
    return readSaved(storage).agenda;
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

  // Keeps a copy of your saved work before an example is saved over it.
  function saveBackup(storage, agenda) {
    if (!storage) return false;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(agenda));
      return true;
    } catch (e) {
      return false;
    }
  }

  // Start over removes the backup too, so nothing is left behind.
  function clearBackup(storage) {
    if (!storage) return false;
    try {
      storage.removeItem(BACKUP_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(agenda) {
    return JSON.stringify(normalize(agenda)) === JSON.stringify(normalize(blankAgenda()));
  }

  // The work from a share link wins (shared is the stored value it carries,
  // when it's one this version can open); then a #sample=<id> link; then
  // saved work; then the default sample as a worked example. Saved work that
  // can't be read gives "damaged": the page starts empty and says so.
  // (A hand-off from another tool comes after a share link and before a
  // sample link; the page deals with it, because it goes into saved work.)
  function startingPoint(hash, storage, samples, defaultId, shared) {
    const fromLink = shared === undefined || shared === null ? null : workFrom(shared);
    if (fromLink) return { from: "shared", agenda: fromLink, sampleId: null };
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", agenda: normalize(sample.agenda), sampleId: sample.id };
    const read = readSaved(storage);
    const saved = read.agenda;
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", agenda: saved, sampleId: null };
    if (read.damaged) return { from: "damaged", agenda: blankAgenda(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", agenda: normalize(example.agenda), sampleId: example.id };
    return { from: "empty", agenda: blankAgenda(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Hand-offs (see ../shared/handoff.js)

  // Receiving: names sent one per line (from Stakeholder Map) become the
  // "Who will be there" field, joined with commas. Bullets, blank lines and
  // repeats are dropped. The field holds up to MAX_TEXT characters.
  function attendeeNames(text) {
    const seen = new Set();
    const out = [];
    for (const raw of String(text == null ? "" : text).split(/\r\n?|\n/)) {
      const n = line(raw.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, ""), MAX_TEXT);
      if (!n || seen.has(n.toLowerCase())) continue;
      seen.add(n.toLowerCase());
      out.push(n);
    }
    return out;
  }

  // The agenda with its attendees replaced by the names in text. Everything
  // else stays as it was. count is how many names came in.
  function withAttendees(agenda, text) {
    const names = attendeeNames(text);
    const next = clone(agenda);
    if (names.length) next.attendees = line(names.join(", "), MAX_TEXT);
    return { agenda: next, count: names.length };
  }

  // Sending: the notes typed under the questions, one line per note line,
  // without the questions, because Notes to Stories sorts lines.
  const HANDOFF_FROM = "interview-questions";
  const HANDOFF_TO = "notes-to-stories";
  const HANDOFF_BUTTON = "Turn these notes into stories →";

  function noteLines(agenda) {
    const a = normalize(agenda);
    const out = [];
    for (const x of a.items) {
      for (const l of x.notes.split("\n")) {
        const t = l.trim();
        if (t) out.push(t);
      }
    }
    return out;
  }

  // The payload for AvinashHandoff.send, or null when there are no notes.
  // data.title is the meeting's name, for Notes to Stories' title.
  function handoffPayload(agenda) {
    const a = normalize(agenda);
    const lines = noteLines(a);
    if (!lines.length) return null;
    const questions = a.items.filter((x) => x.notes.trim()).length;
    return {
      from: HANDOFF_FROM,
      to: HANDOFF_TO,
      label: `${plural(lines.length, "note line")} from ${plural(questions, "question")}`,
      format: "notes",
      text: lines.join("\n"),
      data: { title: a.title || `${meetingLabel(a.meeting)} notes` },
    };
  }

  // ---------------------------------------------------------------------------
  // Projects (../shared/workspace.js): the line under the tool's name on My
  // workspace, the things a comment can be about, and the project pack.

  // "Requirements workshop: 12 questions, 4 with notes", at most 60
  // characters.
  function workSummary(agenda) {
    const a = normalize(agenda);
    if (isBlankWork(a)) return "No questions yet";
    const s = stats(a);
    const what = s.count ? `${plural(s.count, "question")}, ${s.answered} with notes` : "no questions yet";
    return `${meetingLabel(a.meeting)}: ${what}`.slice(0, 60);
  }

  // Each question, then each line of its notes. A bank question's id is its
  // bank id; your own question's comes from its wording; a note line's from
  // its question and its text. So a comment stays with its question when the
  // order changes. Repeats get "#2". At most 500 items.
  // index and line say where Go to goes (line is -1 for the question itself).
  function commentItems(agenda) {
    const a = normalize(agenda);
    const seen = new Map();
    const unique = (base) => {
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return n > 1 ? `${base}#${n}` : base;
    };
    const out = [];
    a.items.forEach((x, i) => {
      if (out.length >= MAX_COMMENT_ITEMS) return;
      const qid = unique(x.qid ? `q:${x.qid}` : `q:own:${line(x.text, 120).toLowerCase()}`);
      const status = STATUS_IDS.includes(x.status) ? ` (${statusLabel(x.status).toLowerCase()})` : "";
      out.push({ id: qid, label: `Question ${i + 1}${status}: ${line(x.text, 150)}`, index: i, line: -1 });
      x.notes.split("\n").forEach((l, n) => {
        const t = line(l, 150);
        if (!t || out.length >= MAX_COMMENT_ITEMS) return;
        out.push({ id: unique(`${qid}/note:${t.toLowerCase().slice(0, 120)}`), label: `Question ${i + 1} note: ${t}`, index: i, line: n });
      });
    });
    return out;
  }

  // Text for the pack's Markdown: one line, with the characters that would
  // turn into formatting escaped.
  function mdSafe(v) {
    return line(v, 2000).replace(/([\\`*_|])/g, "\\$1");
  }

  // The project pack's Markdown: the meeting details, the questions in
  // order, then the notes under each question that has some.
  function packMarkdown(agenda) {
    const a = normalize(agenda);
    const out = [];
    for (const [k, v] of detailRows(a)) if (v) out.push(`- **${k}:** ${mdSafe(v)}`);
    out.push("", "### Questions", "");
    if (!a.items.length) {
      out.push("_No questions yet._");
      return out.join("\n") + "\n";
    }
    const s = stats(a);
    const done = statusCounts(a.items);
    out.push(`${plural(s.count, "question")}, ${s.answered} with notes, ${statusText(done)}, about ${plural(s.perQuestion, "minute")} each.`, "");
    a.items.forEach((x, i) => out.push(`${i + 1}. ${mdSafe(x.text)} _(${mdSafe(itemMeta(x))})_`));
    const later = followUps(a);
    if (later.length) {
      out.push("", "### To follow up", "");
      for (const { x, i } of later) out.push(`- Question ${i + 1}: ${mdSafe(x.text)}`);
    }
    const answered = a.items.map((x, i) => ({ x, i })).filter(({ x }) => x.notes.trim());
    if (answered.length) {
      out.push("", "### Notes and answers");
      for (const { x, i } of answered) {
        out.push("", `#### ${i + 1}. ${mdSafe(x.text)}`, "");
        for (const l of x.notes.split("\n")) if (l.trim()) out.push(`- ${mdSafe(l)}`);
      }
    }
    return out.join("\n") + "\n";
  }

  // This tool's part of the project pack: { title, markdown }, or null when
  // there's nothing to show. saved is the stored value (parsed or not); it
  // may come from a file or a link, so it's checked first. Never throws.
  function pack(saved) {
    try {
      const a = typeof saved === "string" ? parseWork(saved) : workFrom(saved);
      if (!a || isBlankWork(a)) return null;
      return { title: a.title, markdown: packMarkdown(a) };
    } catch (e) {
      return null;
    }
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
    QUESTIONS, TOPICS, TOPIC_IDS, AUDIENCES, MEETINGS, STATUSES, MAX_ITEMS, STORAGE_KEY, STORAGE_VERSION, BACKUP_KEY,
    blankAgenda, topicLabel, audienceLabel, meetingLabel, meetingTopics, normalize,
    hasQuestion, addQuestion, addCustom, addMany, removeItem, moveItem, setNotes, setText, clearNotes,
    isEdited, itemTag, itemMeta, itemSource, statusLabel, itemAudienceLabel, setStatus, setItemAudience,
    forAudience, itemAudiences, statusCounts, statusText, meetingProgress, duplicateAgenda, inviteSections, inviteText, audiencePeople, normalizeDate, formatDate, printMeta,
    filterQuestions, groupByTopic, suggested, stats, summaryLine,
    toMarkdown, toCSV, csvCell, mdText,
    escapeHTML, toHTML, toPlainText, toTableHTML, toTSV, tsvCell,
    openStorage, serializeWork, workFrom, parseWork, readSaved, loadWork, saveWork, saveBackup, clearBackup, isBlankWork, startingPoint,
    workSummary, commentItems, packMarkdown, pack,
    attendeeNames, withAttendees, HANDOFF_FROM, HANDOFF_TO, HANDOFF_BUTTON, noteLines, handoffPayload,
  };
});
