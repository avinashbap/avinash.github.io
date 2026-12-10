/*
 * Turning raw meeting notes into draft user stories, decisions, action items
 * and open questions. Plain rules, no AI: each line is matched against a few
 * word patterns, so the same notes always give the same result.
 *
 * Item shape:
 *   { id, type, text, role, goal, benefit, owner }
 *   type is one of TYPES: "story", "decision", "action", "question", "note".
 *   Stories use role, goal and benefit. Actions use owner and text (the task).
 *   Decisions, questions and notes use text.
 *
 * API
 *   TYPES, TYPE_LABELS, DEFAULT_ROLES, PLACEHOLDER
 *   splitLines(text)               lines with bullets, numbers and blanks removed
 *   stripSpeaker(line, roles, repeated)  the line without a "Sarah:" or "John (PM):" prefix
 *   parseRoles(text)               a role list from comma- or line-separated text
 *   classifyLine(line)             the type a line is, or null for plain notes
 *   detectRole(text, roles)        the first role named in the text, or ""
 *   parseAction(line)              { owner, task }
 *   parseStory(line, roles)        { role, goal, benefit }
 *   makeItem(type, line, roles, id)
 *   parseNotes(text, roles)        every line as an item, plain notes included
 *   reclassify(item, type, roles)  the same item as another type
 *   mergeItems(a, b)               one item that keeps both
 *   storyText(item, opts)          "As a ..., I want ..., so that ...". With
 *                                  { omitEmptyBenefit: true } a story with no
 *                                  benefit ends after the goal.
 *   itemText(item)                 one line for any item
 *   missingParts(item)             which placeholders a story still has
 *   counts(items)                  how many of each type
 *   storyId(n), storyIds(items)    stories are numbered S-1, S-2 … in the
 *                                  order they're listed; storyIds maps each
 *                                  story item to its ID
 *   summaryText(items)             "5 stories, 2 decisions, 3 action items" (≤ 60 characters)
 *   commentItems(items)            [{ id, label }]: the stories, decisions,
 *                                  action items and questions a comment can be
 *                                  about ("S-1", "decision-2" …)
 *   itemFor(items, id)             the item a comment id points at, or null
 *   toMarkdown(items, title), toCSV(items), toPlainText(items, title)
 *   packMarkdown(items)            the stories and notes for a project pack:
 *                                  ### headings, lists and bold only
 *   csvRows(items)                 the CSV as rows of cells, header first,
 *                                  with the story ID in the first column
 *   toTSV(items)                   the same rows, tab-separated, for pasting into Excel
 *   toHTML(items, title)           the stories and notes as a clean HTML fragment
 *   toHTMLTable(items)             the CSV rows as an HTML table
 *   formatted(items, title, format)  { html, text } for "Copy formatted"
 *   leftOut(items, format)         { notes, orphans, total }: lines an export leaves out
 *   downloadFile(text, format, base) { name, type, body } for a download
 *   escapeHtml(text)
 *
 * Hand-offs to other tools (see ../shared/handoff.js) and the backlog CSV
 * (../shared/backlog.js):
 *   storiesText(items)             the stories as Story Checker reads them,
 *                                  one per paragraph: "S-1: As a …"
 *   storyMapCSV(items)             ID,Activity,Step,Story,Release with a row per story
 *   prioritizationCSV(items)       ID,Item,Notes with a row per story
 *   handoffPayload(to, items, title)  what to send to "story-checker",
 *                                  "story-map" or "prioritization", or null
 *                                  when there are no stories
 *   backlogItems(items)            stories and action items as backlog items;
 *                                  a story's ID goes in its labels (Jira) or tags
 *                                  (Azure DevOps)
 *   toBacklogCSV(items, target)    a CSV Jira ("jira") or Azure DevOps
 *                                  ("azure-devops") can import, or "" when
 *                                  ../shared/backlog.js isn't there
 *   backlogRows(items, target)     the same as rows, header first
 *
 * Runs in the browser (window.NotesToStories) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    let backlog = null;
    try {
      backlog = require("../../shared/backlog.js");
    } catch (e) {
      // A copy of this folder on its own has no backlog CSV.
    }
    module.exports = factory(backlog);
  } else root.NotesToStories = Object.assign(root.NotesToStories || {}, factory(root.AvinashBacklog || null));
})(typeof self !== "undefined" ? self : this, function (B) {
  "use strict";

  const TYPES = ["story", "decision", "action", "question", "note"];
  const TYPE_LABELS = {
    story: "User story",
    decision: "Decision",
    action: "Action item",
    question: "Open question",
    note: "Other note",
  };
  const DEFAULT_ROLES = ["customer", "admin", "manager", "agent", "user"];
  const PLACEHOLDER = { role: "[role]", goal: "[goal]", benefit: "[benefit]", owner: "[owner]" };

  const QUESTION = /\?|\bTBD\b|\bnot sure\b|\bunclear\b|\bopen question\b/i;
  const ACTION_PREFIX = /^(?:action(?:\s+item)?|todo|to-do|AI)\s*[:\-–]\s*/i;
  const TODO_ANY = /\bTODO\b/;
  const OWNER_TO = /^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?|[A-Z]{2,4})\s+(?:to|will)\s+(.+)$/;
  const DECISION = /\b(?:decided|decision|agreed|we(?:'ll| will) go with|settled on)\b/i;
  const NEED = /\b(?:needs?|need to|should be able to|should|wants?|would like|must|has to|have to|requires?|request(?:s|ed)?)\b/i;
  const BENEFIT = /\s*,?\s*\b(?:so that|so they can|so we can|so it|in order to|because)\b\s*/i;

  function splitLines(text) {
    return String(text || "")
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:[-*•·+>]|\d+[.)]|\[[ xX]?\])\s*/, "").trim())
      .filter((l) => l && !/^#+\s*$/.test(l));
  }

  // "Sarah:", "Jo Smith:", "John (PM):" at the start of a line say who spoke.
  // They aren't part of the point, so they're dropped. Words that say what
  // the line is ("Action:", "Decided:", "Kickoff:") and role names
  // ("Customer: needs …") are kept.
  const SPEAKER = /^((?:[A-Z][a-z'’-]+|[A-Z]\.)(?:\s+(?:[A-Z][a-z'’-]+|[A-Z]\.)){0,2})\s*(?:\([^()]{1,40}\))?\s*:\s+(?=\S)/;
  const NOT_SPEAKERS = new Set(("action actions decision decisions decided agreed question questions note notes todo next " +
    "agenda attendees attendee summary update updates status topic topics kickoff kick-off goal goals outcome outcomes " +
    "risk risks issue issues idea ideas problem problems blocker blockers date time owner due subject re fyi context " +
    "background scope story stories title priority requirement requirements feedback done followup follow-up parking " +
    "meeting workshop notes demo review retro retrospective standup minutes recap item items answer reply response " +
    "monday tuesday wednesday thursday friday saturday sunday today tomorrow yesterday " +
    "january february march april may june july august september october november december " +
    "customer customers user users admin admins manager managers agent agents staff team everyone someone we they it " +
    "important urgent warning reminder remember also however update yes no ok okay").split(" "));

  // A name is taken as a speaker when it has a role in brackets, when it
  // starts more than one line (repeated is the set of those names), or when
  // at least three words follow it. So "Shipping: TBD" keeps its topic.
  function stripSpeaker(line, roles, repeated) {
    const l = String(line || "");
    const m = l.match(SPEAKER);
    if (!m || !isSpeakerName(m[1], roles)) return l;
    const rest = l.slice(m[0].length);
    const bracketed = /\)\s*:\s*$/.test(m[0]);
    if (bracketed || (repeated && repeated.has(m[1])) || rest.trim().split(/\s+/).length >= 3) return rest;
    return l;
  }

  function isSpeakerName(name, roles) {
    return !NOT_SPEAKERS.has(name.toLowerCase()) && !NOT_NAMES.test(name) && !(roles && detectRole(name, roles));
  }

  // Names that start two or more lines, as in a meeting transcript.
  function repeatedSpeakers(lines) {
    const seen = new Map();
    for (const l of lines) {
      const m = l.match(SPEAKER);
      if (m) seen.set(m[1], (seen.get(m[1]) || 0) + 1);
    }
    return new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
  }

  function parseRoles(text) {
    const seen = new Set();
    const out = [];
    for (const r of String(text || "").split(/[,\n;]/)) {
      const role = r.trim().toLowerCase();
      if (role && !seen.has(role)) {
        seen.add(role);
        out.push(role);
      }
    }
    return out;
  }

  // Capitalised words that start a sentence but aren't names: "Remember to ...".
  const NOT_NAMES = /^(?:Remember|Need|Needs|Want|Wants|Have|Has|Going|Plan|Plans|Try|Ask|Agreed|Decided|Time|Nice|Hard|Easy|Due|Next|Back|Also|Then|Ready|Able|Hope|Like|Moving|Up|Down|Okay|Ok|Yes|No|Everyone|Someone|Nobody|Customers?|Users?|We|They|It|This|That|Welcome|Hello|Thanks|Is|Are|Was|Were|Went|Used|Seems)\b/;

  function hasOwnerTo(line) {
    const m = String(line).match(OWNER_TO);
    return Boolean(m) && !NOT_NAMES.test(m[1]);
  }

  function isAction(line) {
    return ACTION_PREFIX.test(line) || TODO_ANY.test(line) || hasOwnerTo(line);
  }

  // Questions first: "Should admins approve refunds?" is a question, not a need.
  function classifyLine(line) {
    const l = String(line || "").trim();
    if (!l) return null;
    if (QUESTION.test(l)) return "question";
    if (isAction(l)) return "action";
    if (DECISION.test(l)) return "decision";
    if (NEED.test(l)) return "story";
    return null;
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // Matches the role and its plural ("customer", "customers", "agencies").
  function detectRole(text, roles) {
    const t = String(text || "");
    let best = null;
    for (const role of roles || []) {
      if (!role) continue;
      const stem = escapeRe(role.replace(/y$/i, ""));
      const re = new RegExp(`\\b${stem}(?:y|ies|s|es)?\\b`, "i");
      const plain = new RegExp(`\\b${escapeRe(role)}s?\\b`, "i");
      const m = t.match(plain) || (role.endsWith("y") ? t.match(re) : null);
      if (m && (best === null || m.index < best.index)) best = { role, index: m.index };
    }
    return best ? best.role : "";
  }

  function parseAction(line) {
    let l = String(line || "").trim();
    l = l.replace(ACTION_PREFIX, "").replace(/\bTODO\b\s*[:\-–]?\s*/, "").trim();
    let owner = "";
    const m = l.match(OWNER_TO);
    if (m && !NOT_NAMES.test(m[1])) {
      owner = m[1];
      l = m[2];
    } else {
      const at = l.match(/\s*[(\[]?(?:owner\s*:\s*|@)([A-Z][\w]*(?:\s+[A-Z][\w]*)?)[)\]]?\s*$/);
      if (at) {
        owner = at[1];
        l = l.slice(0, at.index);
      }
    }
    return { owner, task: tidy(l) };
  }

  function upperFirst(s) {
    return s ? s[0].toUpperCase() + s.slice(1) : s;
  }

  function tidy(s) {
    return String(s || "").trim().replace(/\s+/g, " ").replace(/[.;,]+$/, "").trim();
  }

  // The story is told by the role, so "they" becomes "I".
  function firstPerson(s) {
    const map = { they: "I", them: "me", their: "my", theirs: "mine", themselves: "myself", "they're": "I'm", "they've": "I've", "they'll": "I'll" };
    return String(s || "").replace(/\b(they're|they've|they'll|themselves|theirs|their|them|they)\b/gi, (w) => map[w.toLowerCase()]);
  }

  function lowerFirst(s) {
    return s && /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  }

  // "Customers need to see the refund status so that they stop calling"
  //   -> role customer, goal "see the refund status", benefit "they stop calling"
  function parseStory(line, roles) {
    let l = tidy(line);
    let benefit = "";
    const b = l.match(BENEFIT);
    if (b) {
      const word = b[0].trim().toLowerCase();
      benefit = tidy(l.slice(b.index + b[0].length));
      if (word === "so they can") benefit = `they can ${benefit}`;
      else if (word === "so we can") benefit = `we can ${benefit}`;
      else if (word === "so it") benefit = `it ${benefit}`;
      else if (word === "in order to") benefit = `they can ${benefit}`;
      l = tidy(l.slice(0, b.index));
    }
    const role = detectRole(l, roles);
    let goal = l;
    const n = l.match(/\b(?:should be able to|would like to|needs? to|wants? to|must be able to|must|has to|have to|should|needs?|wants?|requires?|requests?|requested|would like)\b\s*/i);
    if (n) goal = l.slice(n.index + n[0].length);
    goal = tidy(goal.replace(/^(?:to\s+)/i, ""));
    // A verb after "need to" or "able to" reads "I want to ...";
    // a thing ("needs a status page") reads "I want a status page".
    if (goal && n && /(?:to|should|must)\s*$/i.test(n[0])) goal = `to ${goal}`;
    else if (goal && !n) goal = `to ${goal}`;
    return { role, goal: firstPerson(lowerFirst(goal)), benefit: firstPerson(lowerFirst(benefit)) };
  }

  function makeItem(type, line, roles, id) {
    const item = { id: id || "", type, text: tidy(line), role: "", goal: "", benefit: "", owner: "" };
    if (type === "story") Object.assign(item, parseStory(line, roles));
    if (type === "action") {
      const a = parseAction(line);
      item.owner = a.owner;
      item.text = a.task;
    }
    if (type === "decision") item.text = upperFirst(tidy(item.text.replace(/^(?:decision|decided|agreed)\s*[:\-–]\s*/i, "")));
    if (type === "question") item.text = tidy(item.text.replace(/^(?:question|open question|q)\s*[:\-–]\s*/i, ""));
    return item;
  }

  function parseNotes(text, roles) {
    const r = roles && roles.length ? roles : DEFAULT_ROLES;
    const lines = splitLines(text);
    const repeated = repeatedSpeakers(lines);
    return lines.map((raw, i) => {
      const line = stripSpeaker(raw, r, repeated);
      return makeItem(classifyLine(line) || "note", line, r, `i${i + 1}`);
    });
  }

  // The words the item holds now, as one line, so a type change keeps them.
  function rawText(item) {
    if (item.type === "story") {
      const parts = [item.role ? `${item.role}` : "", item.goal, item.benefit ? `so that ${item.benefit}` : ""];
      return parts.filter(Boolean).join(" ").trim() || item.text;
    }
    if (item.type === "action") return item.owner ? `${item.owner} to ${item.text}` : item.text;
    return item.text;
  }

  function reclassify(item, type, roles) {
    if (!TYPES.includes(type) || item.type === type) return Object.assign({}, item);
    const r = roles && roles.length ? roles : DEFAULT_ROLES;
    if (type === "story") {
      const words = item.type === "action" ? item.text : rawText(item);
      const s = parseStory(words, r);
      return Object.assign({}, item, { type, role: s.role, goal: s.goal || lowerFirst(tidy(words)), benefit: s.benefit, text: tidy(words) });
    }
    if (type === "action") {
      if (item.type === "story") return Object.assign({}, item, { type, text: item.goal || item.text, owner: "" });
      const a = parseAction(rawText(item));
      return Object.assign({}, item, { type, text: a.task, owner: a.owner });
    }
    return Object.assign({}, item, { type, text: item.type === "story" ? storyText(item) : rawText(item) });
  }

  function joinParts(a, b, sep) {
    if (!a) return b || "";
    if (!b || a === b) return a;
    return `${a}${sep}${b}`;
  }

  function mergeItems(a, b) {
    const out = Object.assign({}, a);
    out.text = joinParts(a.text, b.type === a.type ? b.text : itemText(b), "; ");
    if (a.type === "story") {
      out.role = a.role || (b.type === "story" ? b.role : "");
      out.goal = joinParts(a.goal, b.type === "story" ? b.goal : b.text, " and ");
      out.benefit = joinParts(a.benefit, b.type === "story" ? b.benefit : "", " and ");
    }
    if (a.type === "action") out.owner = joinParts(a.owner, b.owner, " and ");
    return out;
  }

  function article(role) {
    return /^[aeiou]/i.test(role) ? "an" : "a";
  }

  // The three parts of the story sentence, with placeholders for gaps.
  // benefit is "" when it's empty and opts.omitEmptyBenefit is set.
  function storyParts(item, opts) {
    const role = (item.role || "").trim();
    const goal = (item.goal || "").trim() || PLACEHOLDER.goal;
    const given = (item.benefit || "").trim();
    const benefit = given || (opts && opts.omitEmptyBenefit ? "" : PLACEHOLDER.benefit);
    const who = role ? `${article(role)} ${role}` : `a ${PLACEHOLDER.role}`;
    return { who, goal, benefit };
  }

  function storyText(item, opts) {
    const p = storyParts(item, opts);
    return p.benefit ? `As ${p.who}, I want ${p.goal}, so that ${p.benefit}.` : `As ${p.who}, I want ${p.goal}.`;
  }

  function itemText(item) {
    if (item.type === "story") return storyText(item);
    if (item.type === "action") return `${item.owner || PLACEHOLDER.owner}: ${item.text}`;
    return item.text;
  }

  function missingParts(item) {
    const out = [];
    if (item.type === "story") {
      if (!(item.role || "").trim()) out.push("role");
      if (!(item.goal || "").trim()) out.push("goal");
      if (!(item.benefit || "").trim()) out.push("benefit");
    }
    if (item.type === "action" && !(item.owner || "").trim()) out.push("owner");
    return out;
  }

  function counts(items) {
    const c = { story: 0, decision: 0, action: 0, question: 0, note: 0 };
    for (const it of items || []) if (c[it.type] !== undefined) c[it.type] += 1;
    return c;
  }

  // Stories are numbered in the order they're listed: S-1, S-2 … The same
  // number shows on the card, in every export and in what Next step sends,
  // so a story can be found again in Story Checker or a backlog.
  function storyId(n) {
    return `S-${n}`;
  }

  function storyIds(items) {
    const ids = new Map();
    for (const it of items || []) if (it && it.type === "story") ids.set(it, storyId(ids.size + 1));
    return ids;
  }

  // What a comment can be about: each story by its ID, and each decision,
  // action item and question by its place in its list, as the cards number
  // them. Other notes aren't in any export, so they're left out.
  const COMMENT_TYPES = { decision: "Decision", action: "Action item", question: "Open question" };

  function commentItems(items) {
    const ids = storyIds(items);
    const seen = { decision: 0, action: 0, question: 0 };
    const out = [];
    for (const it of items || []) {
      if (!it) continue;
      if (it.type === "story") out.push({ id: ids.get(it), label: `${ids.get(it)}: ${storyText(it, { omitEmptyBenefit: true })}` });
      else if (COMMENT_TYPES[it.type]) {
        const n = ++seen[it.type];
        out.push({ id: `${it.type}-${n}`, label: `${COMMENT_TYPES[it.type]} ${n}: ${itemText(it)}` });
      }
    }
    return out;
  }

  function itemFor(items, id) {
    const ids = storyIds(items);
    const seen = { decision: 0, action: 0, question: 0 };
    for (const it of items || []) {
      if (!it) continue;
      if (it.type === "story" ? ids.get(it) === id : COMMENT_TYPES[it.type] && `${it.type}-${++seen[it.type]}` === id) return it;
    }
    return null;
  }

  // "5 stories, 2 decisions, 3 action items, 1 question", for the list of
  // projects. Kept to 60 characters by leaving parts off the end.
  function summaryText(items) {
    const c = counts(items);
    const parts = [];
    if (c.story) parts.push(`${c.story} ${c.story === 1 ? "story" : "stories"}`);
    if (c.decision) parts.push(`${c.decision} ${c.decision === 1 ? "decision" : "decisions"}`);
    if (c.action) parts.push(`${c.action} ${c.action === 1 ? "action item" : "action items"}`);
    if (c.question) parts.push(`${c.question} ${c.question === 1 ? "question" : "questions"}`);
    if (!parts.length && c.note) parts.push(`${c.note} ${c.note === 1 ? "note" : "notes"}`);
    while (parts.join(", ").length > 60) parts.pop();
    return parts.join(", ");
  }

  const SECTIONS = [
    ["story", "User stories"],
    ["decision", "Decisions"],
    ["action", "Action items"],
    ["question", "Open questions"],
  ];

  function ofType(items, type) {
    return (items || []).filter((i) => i.type === type);
  }

  // One story per paragraph, so Story Checker and other tools read each one
  // as its own story. Decisions, action items and open questions follow
  // under one "Notes" heading, which Story Checker reads as notes rather than
  // as acceptance criteria.
  function toMarkdown(items, title) {
    const lines = [`# ${mdEscape(title || "Meeting notes")}`];
    const stories = ofType(items, "story");
    if (stories.length) {
      lines.push("", "## User stories");
      stories.forEach((it, n) => lines.push("", `${storyId(n + 1)}: ${mdEscape(storyText(it))}`));
    }
    const rest = SECTIONS.filter(([type]) => type !== "story" && ofType(items, type).length);
    if (rest.length) lines.push("", "## Notes");
    for (const [type, heading] of rest) {
      lines.push("", `### ${heading}`, "");
      for (const it of ofType(items, type)) {
        if (type === "action") lines.push(`- [ ] **${mdEscape(it.owner || PLACEHOLDER.owner)}**: ${mdEscape(it.text)}`);
        else lines.push(`- ${mdEscape(it.text)}`);
      }
    }
    return lines.join("\n") + "\n";
  }

  function mdEscape(s) {
    return String(s).replace(/([\\`*_|<>])/g, "\\$1");
  }

  // For the project pack on My workspace: the same sections as the Markdown
  // export, under ### headings, with no title (the pack has its own) and
  // plain lists (no checkboxes). Other notes are counted, not listed.
  function packMarkdown(items) {
    const out = [];
    const stories = ofType(items, "story");
    if (stories.length) {
      out.push("### User stories", "");
      stories.forEach((it, n) => out.push(`- **${storyId(n + 1)}**: ${packEscape(storyText(it))}`));
      out.push("");
    }
    for (const [type, heading] of SECTIONS) {
      if (type === "story") continue;
      const list = ofType(items, type);
      if (!list.length) continue;
      out.push(`### ${heading}`, "");
      for (const it of list) {
        if (type === "action") out.push(`- **${packEscape(tidy(it.owner) || PLACEHOLDER.owner)}**: ${packEscape(tidy(it.text))}`);
        else out.push(`- ${packEscape(tidy(it.text))}`);
      }
      out.push("");
    }
    const notes = counts(items).note;
    if (notes) out.push(`_${notes} other ${notes === 1 ? "note" : "notes"} left out._`, "");
    return out.join("\n").replace(/\n+$/, "\n");
  }

  // The pack's Markdown escapes square brackets too, so text can't look like a link.
  function packEscape(s) {
    return mdEscape(s).replace(/([[\]])/g, "\\$1");
  }

  // A cell a spreadsheet would run as a formula gets a leading ' instead.
  function guard(v) {
    const s = String(v === undefined || v === null ? "" : v);
    return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  }

  function csvCell(v) {
    const s = guard(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  const CSV_TYPES = { story: "User Story", action: "Task" };
  const CSV_HEADER = ["ID", "Work Item Type", "Title", "Description", "Role", "Goal", "Benefit", "Owner", "Notes"];

  // The meeting's decisions and open questions, one per line, for the Notes
  // column. They aren't work items, so they don't get rows of their own.
  function meetingNotes(items) {
    return (items || []).filter((i) => i.type === "decision" || i.type === "question")
      .map((i) => `${TYPE_LABELS[i.type]}: ${tidy(i.text)}`).join("\n");
  }

  // Stories become User Stories and action items become Tasks, the work item
  // types Jira and Azure DevOps know. Stories have their ID (S-1 …) in the
  // first column. Every row carries the meeting's decisions and open
  // questions in Notes.
  function csvRows(items) {
    const rows = [CSV_HEADER.slice()];
    const notes = meetingNotes(items);
    const ids = storyIds(items);
    for (const it of items || []) {
      if (it.type === "story") {
        rows.push([ids.get(it), CSV_TYPES.story, shortTitle(it.goal || it.text), storyText(it, { omitEmptyBenefit: true }), it.role, it.goal, it.benefit, "", notes]);
      } else if (it.type === "action") {
        rows.push(["", CSV_TYPES.action, shortTitle(it.text), it.text, "", "", "", it.owner, notes]);
      }
    }
    return rows;
  }

  function toCSV(items) {
    return csvRows(items).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // Tab-separated, so Excel pastes it into columns. Tabs and line breaks
  // inside a cell would start a new cell or row, so they become "; ".
  function toTSV(items) {
    return csvRows(items).map((r) => r.map((c) => guard(String(c).replace(/\s*[\t\r\n]+\s*/g, "; "))).join("\t")).join("\n") + "\n";
  }

  // "to start a return" -> "Start a return"
  function shortTitle(s) {
    const t = tidy(s).replace(/^to\s+/i, "");
    const cap = t ? t[0].toUpperCase() + t.slice(1) : "";
    return cap.length > 80 ? `${cap.slice(0, 77).trim()}...` : cap;
  }

  function toPlainText(items, title) {
    const lines = [(title || "Meeting notes").toUpperCase()];
    for (const [type, heading] of SECTIONS) {
      const list = ofType(items, type);
      if (!list.length) continue;
      lines.push("", heading.toUpperCase());
      list.forEach((it, n) => lines.push(type === "story" ? `${storyId(n + 1)}: ${itemText(it)}` : `${n + 1}. ${itemText(it)}`));
    }
    return lines.join("\n") + "\n";
  }

  function escapeHtml(s) {
    return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  // For Word, Outlook, Confluence, Jira and Teams: a heading, then a list per
  // section, with the story keywords and action owners in bold. Every piece
  // of text is escaped, so pasted notes can't add markup.
  function toHTML(items, title) {
    const out = [`<h2>${escapeHtml(title || "Meeting notes")}</h2>`];
    for (const [type, heading] of SECTIONS) {
      const list = ofType(items, type);
      if (!list.length) continue;
      // Stories carry their ID, so they're a plain list rather than numbered twice.
      out.push(`<h3>${escapeHtml(heading)}</h3>`, `<ul>${list.map((it, n) => `<li>${type === "story" ? `<b>${storyId(n + 1)}</b>: ` : ""}${itemHtml(it)}</li>`).join("")}</ul>`);
    }
    return out.join("\n");
  }

  function itemHtml(it) {
    if (it.type === "story") {
      const p = storyParts(it);
      return `<b>As</b> ${escapeHtml(p.who)}, <b>I want</b> ${escapeHtml(p.goal)}, <b>so that</b> ${escapeHtml(p.benefit)}.`;
    }
    if (it.type === "action") return `<b>${escapeHtml(it.owner || PLACEHOLDER.owner)}</b>: ${escapeHtml(it.text)}`;
    return escapeHtml(it.text);
  }

  const CELL = "border:1px solid #999;padding:4px 6px;text-align:left;vertical-align:top";

  function toHTMLTable(items) {
    const [head, ...rows] = csvRows(items);
    const cell = (tag, v) => `<${tag} style="${CELL}">${escapeHtml(v).replace(/\n/g, "<br>")}</${tag}>`;
    return `<table style="border-collapse:collapse"><thead><tr>${head.map((c) => cell("th", c)).join("")}</tr></thead>` +
      `<tbody>${rows.map((r) => `<tr>${r.map((c) => cell("td", c)).join("")}</tr>`).join("")}</tbody></table>`;
  }

  // What "Copy formatted" puts on the clipboard. With the CSV or backlog
  // CSV format picked it's a table (tab-separated as plain text, so Excel
  // pastes columns); otherwise the headed lists, with plain text alongside.
  function formatted(items, title, format, target) {
    if (format === "csv") return { html: toHTMLTable(items), text: toTSV(items) };
    if (format === "backlog") {
      const rows = backlogRows(items, target);
      return { html: rowsTable(rows), text: rowsTSV(rows) };
    }
    return { html: toHTML(items, title), text: toPlainText(items, title) };
  }

  // Lines the export leaves out: Other notes always; in the CSV the
  // decisions and open questions when there's no story or task row to carry
  // them in its Notes column; in the backlog CSV the decisions and open
  // questions always, because they aren't work items.
  function leftOut(items, format) {
    const c = counts(items);
    const orphans = format === "csv" && !(c.story + c.action) ? c.decision + c.question : 0;
    const skipped = format === "backlog" ? c.decision + c.question : 0;
    return { notes: c.note, orphans, skipped, total: c.note + orphans + skipped };
  }

  // A download. A CSV starts with a byte order mark, so Excel reads it as UTF-8.
  function downloadFile(text, format, base) {
    const f = { md: ["md", "text/markdown"], csv: ["csv", "text/csv"], backlog: ["csv", "text/csv"], txt: ["txt", "text/plain"] }[format] || ["txt", "text/plain"];
    const csv = format === "csv" || format === "backlog";
    return { name: `${base || "meeting-notes"}.${f[0]}`, type: `${f[1]};charset=utf-8`, body: (csv ? "\uFEFF" : "") + text };
  }

  // ---------------------------------------------------------------------------
  // Hand-offs to other tools

  const TOOL_ID = "notes-to-stories";

  // One story per paragraph, its ID then the sentence ("S-1: As a …"), as
  // Story Checker reads them: it keeps S-1 as the story's key. A story with
  // no benefit ends after the goal, so Story Checker can point out the
  // missing "so that". Decisions, action items and questions aren't sent:
  // they'd be read as notes on the last story.
  function storiesText(items) {
    return ofType(items, "story").map((it, n) => `${storyId(n + 1)}: ${storyText(it, { omitEmptyBenefit: true })}`).join("\n\n");
  }

  // The "I want" part of a story as a short card title: "Start a return".
  function storyTitle(it) {
    const t = tidy(it.goal || it.text).replace(/^to\s+/i, "");
    const cap = t ? t[0].toUpperCase() + t.slice(1) : "";
    if (cap.length <= 100) return cap;
    const cut = cap.slice(0, 99);
    const space = cut.lastIndexOf(" ");
    return `${(space > 50 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
  }

  function rowsCSV(rows) {
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // User Story Map lays the stories out; the activity, step and release
  // are left for the person to choose there. The ID column comes first.
  function storyMapCSV(items) {
    return rowsCSV([["ID", "Activity", "Step", "Story", "Release"], ...ofType(items, "story").map((it, n) => [storyId(n + 1), "", "", storyTitle(it), ""])]);
  }

  // Prioritization Calculator ranks items by their names; the whole story
  // sentence goes with each one as its notes. The ID column comes first.
  function prioritizationCSV(items) {
    return rowsCSV([["ID", "Item", "Notes"], ...ofType(items, "story").map((it, n) => [storyId(n + 1), storyTitle(it), storyText(it, { omitEmptyBenefit: true })])]);
  }

  const HANDOFFS = {
    "story-checker": { format: "stories", make: storiesText },
    "story-map": { format: "csv", make: storyMapCSV },
    prioritization: { format: "csv", make: prioritizationCSV },
  };

  function handoffPayload(to, items, title) {
    const h = HANDOFFS[to];
    const n = ofType(items, "story").length;
    if (!h || !n) return null;
    const name = tidy(title) || "Meeting notes";
    return {
      from: TOOL_ID,
      to,
      label: `${n} user ${n === 1 ? "story" : "stories"} from ${name}`,
      format: h.format,
      text: h.make(items),
      data: { title: name },
    };
  }

  // ---------------------------------------------------------------------------
  // Backlog CSV for Jira or Azure DevOps

  // Stories become stories and action items become tasks, with the owner in
  // the description. A story's ID (S-1 …) is its label in Jira or its tag in
  // Azure DevOps: neither import has a column for an ID from elsewhere.
  // Decisions, open questions and other notes aren't work items, so they're
  // left out (leftOut says how many).
  function backlogItems(items) {
    const out = [];
    const ids = storyIds(items);
    for (const it of items || []) {
      if (it.type === "story") {
        out.push({ title: storyTitle(it), story: storyText(it, { omitEmptyBenefit: true }), description: "", criteria: [], type: "story", parent: "", priority: "", labels: [ids.get(it)] });
      } else if (it.type === "action" && tidy(it.text)) {
        const owner = tidy(it.owner);
        const task = upperFirst(tidy(it.text));
        out.push({ title: task, story: "", description: owner ? `${task}\n\nOwner: ${owner}` : task, criteria: [], type: "task", parent: "", priority: "", labels: [] });
      }
    }
    return out;
  }

  function toBacklogCSV(items, target) {
    return B ? B.toCSV(backlogItems(items), target) : "";
  }

  function backlogRows(items, target) {
    return B ? B.toRows(backlogItems(items), target) : [];
  }

  function rowsTable(rows) {
    if (!rows.length) return "";
    const [head, ...body] = rows;
    const cell = (tag, v) => `<${tag} style="${CELL}">${escapeHtml(v).replace(/\n/g, "<br>")}</${tag}>`;
    return `<table style="border-collapse:collapse"><thead><tr>${head.map((c) => cell("th", c)).join("")}</tr></thead>` +
      `<tbody>${body.map((r) => `<tr>${r.map((c) => cell("td", c)).join("")}</tr>`).join("")}</tbody></table>`;
  }

  function rowsTSV(rows) {
    return rows.map((r) => r.map((c) => guard(String(c).replace(/\s*[\t\r\n]+\s*/g, "; "))).join("\t")).join("\n") + (rows.length ? "\n" : "");
  }

  return {
    TYPES, TYPE_LABELS, DEFAULT_ROLES, PLACEHOLDER,
    splitLines, stripSpeaker, parseRoles, classifyLine, detectRole, parseAction, parseStory,
    makeItem, parseNotes, reclassify, mergeItems, storyText, itemText,
    missingParts, counts, storyId, storyIds, summaryText, commentItems, itemFor, toMarkdown, packMarkdown, toCSV, toPlainText, shortTitle,
    csvRows, toTSV, toHTML, toHTMLTable, formatted, leftOut, downloadFile, escapeHtml,
    storiesText, storyMapCSV, prioritizationCSV, handoffPayload, backlogItems, toBacklogCSV, backlogRows,
    hasBacklog: Boolean(B),
  };
});
