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
 *   parseRoles(text)               a role list from comma- or line-separated text
 *   classifyLine(line)             the type a line is, or null for plain notes
 *   detectRole(text, roles)        the first role named in the text, or ""
 *   parseAction(line)              { owner, task }
 *   parseStory(line, roles)        { role, goal, benefit }
 *   makeItem(type, line, roles, id)
 *   parseNotes(text, roles)        every line as an item, plain notes included
 *   reclassify(item, type, roles)  the same item as another type
 *   mergeItems(a, b)               one item that keeps both
 *   storyText(item)                "As a ..., I want ..., so that ..."
 *   itemText(item)                 one line for any item
 *   missingParts(item)             which placeholders a story still has
 *   counts(items)                  how many of each type
 *   toMarkdown(items, title), toCSV(items), toPlainText(items, title)
 *
 * Runs in the browser (window.NotesToStories) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NotesToStories = Object.assign(root.NotesToStories || {}, factory());
})(typeof self !== "undefined" ? self : this, function () {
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
    return splitLines(text).map((line, i) => makeItem(classifyLine(line) || "note", line, r, `i${i + 1}`));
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

  function storyText(item) {
    const role = (item.role || "").trim();
    const goal = (item.goal || "").trim() || PLACEHOLDER.goal;
    const benefit = (item.benefit || "").trim() || PLACEHOLDER.benefit;
    const who = role ? `${article(role)} ${role}` : `a ${PLACEHOLDER.role}`;
    return `As ${who}, I want ${goal}, so that ${benefit}.`;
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

  const SECTIONS = [
    ["story", "User stories"],
    ["decision", "Decisions"],
    ["action", "Action items"],
    ["question", "Open questions"],
  ];

  function toMarkdown(items, title) {
    const lines = [`# ${title || "Meeting notes"}`];
    for (const [type, heading] of SECTIONS) {
      const list = (items || []).filter((i) => i.type === type);
      if (!list.length) continue;
      lines.push("", `## ${heading}`, "");
      list.forEach((it, n) => {
        if (type === "story") lines.push(`${n + 1}. ${mdEscape(storyText(it))}`);
        else if (type === "action") lines.push(`- [ ] **${mdEscape(it.owner || PLACEHOLDER.owner)}**: ${mdEscape(it.text)}`);
        else lines.push(`- ${mdEscape(it.text)}`);
      });
    }
    return lines.join("\n") + "\n";
  }

  function mdEscape(s) {
    return String(s).replace(/([\\`*_|<>])/g, "\\$1");
  }

  function csvCell(v) {
    let s = String(v === undefined || v === null ? "" : v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // One row per item, in columns most backlog tools can map on import.
  function toCSV(items) {
    const rows = [["Work Item Type", "Title", "Description", "Role", "Goal", "Benefit", "Owner"]];
    for (const it of items || []) {
      if (it.type === "note") continue;
      const type = TYPE_LABELS[it.type];
      if (it.type === "story") {
        rows.push([type, shortTitle(it.goal || it.text), storyText(it), it.role, it.goal, it.benefit, ""]);
      } else {
        rows.push([type, shortTitle(it.text), it.text, "", "", "", it.type === "action" ? it.owner : ""]);
      }
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function shortTitle(s) {
    const t = tidy(s);
    const cap = t ? t[0].toUpperCase() + t.slice(1) : "";
    return cap.length > 80 ? `${cap.slice(0, 77).trim()}...` : cap;
  }

  function toPlainText(items, title) {
    const lines = [(title || "Meeting notes").toUpperCase()];
    for (const [type, heading] of SECTIONS) {
      const list = (items || []).filter((i) => i.type === type);
      if (!list.length) continue;
      lines.push("", heading.toUpperCase());
      list.forEach((it, n) => lines.push(`${n + 1}. ${itemText(it)}`));
    }
    return lines.join("\n") + "\n";
  }

  return {
    TYPES, TYPE_LABELS, DEFAULT_ROLES, PLACEHOLDER,
    splitLines, parseRoles, classifyLine, detectRole, parseAction, parseStory,
    makeItem, parseNotes, reclassify, mergeItems, storyText, itemText,
    missingParts, counts, toMarkdown, toCSV, toPlainText, shortTitle,
  };
});
