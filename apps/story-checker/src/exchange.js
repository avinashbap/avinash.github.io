/*
 * Bringing stories in and sending one out: rows from a spreadsheet, Jira or
 * Azure DevOps turned into the text Story Checker reads, stories handed over
 * by another tool added to yours, and one story sent on to Story Splitter or
 * Acceptance Criteria Generator. Pure functions with no DOM and no storage.
 *
 *   IMPORT_FIELDS             the columns the import panel looks for
 *   cellText(cell)            a cell as plain lines: HTML from Azure DevOps and
 *                             Jira's wiki markup are tidied away
 *   recordToText(record)      one imported row as a story: a title line with
 *                             the issue key and summary, the "As a …" sentence
 *                             from the description (or the summary), then one
 *                             line per acceptance criterion
 *   importStories(existing, records, mode)
 *                             { text, added }: "add" puts the stories after
 *                             yours, "replace" puts them in place of yours
 *   mergeStories(existing, incoming)
 *                             { text, added }: incoming stories after a blank
 *                             line, or after a --- line when a blank line
 *                             wouldn't keep them apart
 *   storyText(story)          one parsed story in the "story" hand-off shape:
 *                             the sentence on one line, then a "- " line per
 *                             criterion, and Given/When/Then scenarios as
 *                             their lines with a blank line before each
 *   storyPayload(story, to)   the hand-off for one story card:
 *                             { from, to, label, format: "story", text, data: { title, notes, id? } }
 *                             id is the story's issue key ("S-1", "PROJ-12"), sent
 *                             only when it has one, and left off the front of the title
 *
 * Runs in the browser (window.StoryChecker) and in Node (require).
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports
    ? Object.assign({}, require("./parse.js"), require("./check.js"))
    : root.StoryChecker;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function (S) {
  "use strict";

  const TOOL_ID = "story-checker";

  // Jira names these Summary, Issue key, Description and "Custom field
  // (Acceptance Criteria)"; Azure DevOps names them Title, ID, Description
  // and Acceptance Criteria. The import panel adds the shared aliases too.
  const IMPORT_FIELDS = Object.freeze([
    Object.freeze({ key: "id", label: "Issue key", aliases: ["key", "issue key", "work item id", "id"] }),
    Object.freeze({ key: "title", label: "Summary", aliases: ["summary", "title", "name"], required: true }),
    Object.freeze({ key: "description", label: "Description", aliases: ["description", "user story", "narrative"] }),
    Object.freeze({ key: "criteria", label: "Acceptance criteria", aliases: ["acceptance criteria", "criteria", "ac"] }),
  ]);

  const ROLE_LINE = /^as\s+(?:an?|the)\s+\S/i;
  const GWT_LINE = /^(?:scenario(?:\s+outline)?\s*:|given|when|then|and|but)(?=[\s:,]|$)/i;
  const BULLET = /^(?:[-*•▪◦·+]+|#+|\d{1,3}[.)]|\(\d{1,3}\)|[a-z][.)])\s+/i;
  const JIRA_KEY = /^[A-Z][A-Z0-9]*-\d+$/;
  const CRITERIA_HEADING = /^(?:acceptance\s+criteria|criteria|acs?|a\/c)\s*:?$/i;
  // A short line ending in a colon, such as "Notes:" or "Out of scope:".
  const OTHER_HEADING = /^[A-Za-z][\w '’/-]{0,40}:$/;

  // ---------------------------------------------------------------------------
  // Imported rows

  // Azure DevOps exports rich text as HTML; Jira uses wiki markup such as
  // "h3. Heading" and "* bullet". Both become plain lines here, so the
  // checker reads what a person would.
  function cellText(cell) {
    let s = String(cell == null ? "" : cell).replace(/\r\n?/g, "\n");
    if (/<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/i.test(s)) {
      s = s.replace(/<\s*br\s*\/?>/gi, "\n")
        .replace(/<\/(?:p|div|li|h[1-6]|tr|ul|ol)\s*>/gi, "\n")
        .replace(/<li\b[^>]*>/gi, "- ")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
    }
    return s.split("\n")
      .map((l) => l.replace(/^\s*h[1-6]\.\s+/i, "").replace(/\{(?:noformat|code(?::[^}]*)?|quote|color(?::[^}]*)?)\}/gi, "").replace(/\s+$/, ""))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function oneLine(s) {
    return String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  }

  function unbullet(line) {
    return line.trim().replace(BULLET, "").replace(/^\*\*|\*\*$/g, "").trim();
  }

  // The "As a …" sentence in a block of text: from the line it starts on to
  // the next blank line, bullet or heading. "" when there isn't one.
  function storySentence(text) {
    const lines = String(text || "").split("\n");
    const at = lines.findIndex((l) => ROLE_LINE.test(unbullet(l)));
    if (at < 0) return "";
    const parts = [unbullet(lines[at])];
    for (let i = at + 1; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw || BULLET.test(raw) || GWT_LINE.test(raw) || CRITERIA_HEADING.test(raw) || OTHER_HEADING.test(raw)) break;
      parts.push(raw);
      if (/[.!?]$/.test(raw)) break;
    }
    return oneLine(parts.join(" "));
  }

  // Criteria written into the description under an "Acceptance criteria"
  // heading, as Jira teams often do, up to the next heading.
  function criteriaInDescription(text) {
    const lines = String(text || "").split("\n");
    const at = lines.findIndex((l) => CRITERIA_HEADING.test(unbullet(l)));
    if (at < 0) return "";
    const out = [];
    for (const l of lines.slice(at + 1)) {
      const t = l.trim();
      if (t && OTHER_HEADING.test(t) && !GWT_LINE.test(t)) break;
      out.push(l);
    }
    return out.join("\n").trim();
  }

  // Each criterion on its own line: "- …" for a plain one, Given/When/Then
  // lines as they are, with a blank line before each new scenario.
  function criteriaLines(text) {
    const out = [];
    for (const raw of String(text || "").split("\n")) {
      const t = unbullet(raw);
      if (!t) continue;
      if (CRITERIA_HEADING.test(t)) continue;
      if (GWT_LINE.test(t)) {
        if (/^(?:scenario|given)\b/i.test(t) && out.length && !/^(?:scenario|given)\b/i.test(out[out.length - 1])) out.push("");
        out.push(t);
      } else out.push(`- ${t}`);
    }
    return out;
  }

  function recordToText(record) {
    const r = record || {};
    const key = oneLine(r.id);
    const summary = oneLine(cellText(r.title));
    const description = cellText(r.description);
    const fromDescription = storySentence(description);
    const fromSummary = fromDescription ? "" : storySentence(summary);
    const sentence = fromDescription || fromSummary;
    const criteria = criteriaLines(cellText(r.criteria) || criteriaInDescription(description));
    const keyLabel = !key ? "" : JIRA_KEY.test(key) ? key : /^\d+$/.test(key) ? `#${key}` : key;
    const lines = [];
    if (sentence) {
      // A title line just above "As a" is read as the story's title.
      const head = oneLine([keyLabel, fromSummary ? "" : summary].filter(Boolean).join(" "));
      if (head) lines.push(head.replace(/[.!?;,]+$/, ""));
      lines.push(sentence);
    } else if (summary) {
      // No "As a …": an issue key or a "Story:" label still starts a story
      // of its own after a blank line. The full stop keeps a summary on its
      // own from being read as the title of the story after it.
      const line = JIRA_KEY.test(key) ? `${key} ${summary}` : `Story: ${oneLine([keyLabel, summary].filter(Boolean).join(" "))}`;
      lines.push(/[.!?]$/.test(line) ? line : `${line}.`);
    } else return "";
    if (criteria.length) lines.push(...criteria);
    return lines.join("\n");
  }

  function importStories(existing, records, mode) {
    const blocks = (Array.isArray(records) ? records : []).map(recordToText).filter(Boolean);
    const incoming = blocks.join("\n\n");
    if (mode === "replace") return { text: incoming ? `${incoming}\n` : "", added: blocks.length };
    const merged = mergeStories(existing, incoming);
    return { text: merged.text, added: blocks.length };
  }

  // ---------------------------------------------------------------------------
  // Stories from another tool

  function mergeStories(existing, incoming) {
    const add = String(incoming == null ? "" : incoming).replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/^\s*\n|\s+$/g, "");
    const before = String(existing == null ? "" : existing);
    if (!add.trim()) return { text: before, added: 0 };
    const added = S.parseStories(add).stories.length;
    const base = before.replace(/\s+$/, "");
    if (!base.trim()) return { text: `${add}\n`, added };
    const kept = S.parseStories(base).stories.length;
    let text = `${base}\n\n${add}\n`;
    // A blank line keeps stories apart when the next one starts with "As a",
    // a title above it, an issue key or "Story:". Otherwise a line of dashes does.
    if (S.parseStories(text).stories.length !== kept + added) text = `${base}\n\n---\n\n${add}\n`;
    return { text, added };
  }

  // ---------------------------------------------------------------------------
  // One story to another tool

  function storyText(story) {
    const s = story || {};
    const out = [];
    const sentence = oneLine(s.narrative && s.narrative.text);
    if (sentence) out.push(sentence);
    for (const c of s.criteria || []) {
      if (c.style === "plain") {
        out.push(`- ${oneLine(c.lines[0] && c.lines[0].text)}`);
        continue;
      }
      if (out.length) out.push("");
      if (c.name) out.push(`Scenario: ${oneLine(c.name)}`);
      c.lines.forEach((l, i) => {
        // The "Scenario: …" or "AC-2: …" line is the name, written above.
        if (i === 0 && c.name && !/^(?:given|when|then|and|but)$/i.test(l.keyword)) return;
        out.push(oneLine(l.text));
      });
    }
    return out.join("\n");
  }

  function storyPayload(story, to) {
    const s = story || {};
    const key = oneLine(s.key);
    const title = oneLine(S.keyedTitle ? S.keyedTitle(s) : s.title || (S.displayTitle ? S.displayTitle(s) : ""));
    const notes = (s.notes || []).map((n) => oneLine(n.text)).filter(Boolean).join("\n");
    // The title is sent only when the story has one of its own: a title
    // made from the goal would only repeat it. The issue key goes on its
    // own, as data.id, so the other tool can keep it as the story's ID.
    const data = { title: withoutKey(oneLine(s.title), key), notes };
    if (key) data.id = key;
    return {
      from: TOOL_ID,
      to,
      label: title || "A user story",
      format: "story",
      text: storyText(s),
      data,
    };
  }

  // "RET-12 Start a return" -> "Start a return" when the key is RET-12.
  function withoutKey(title, key) {
    if (!key || !title.startsWith(key)) return title;
    const rest = title.slice(key.length);
    return /^(?:\s*[:.\-–—]\s*|\s+)/.test(rest) ? rest.replace(/^\s*[:.\-–—]?\s*/, "") : rest ? title : "";
  }

  return { IMPORT_FIELDS, cellText, recordToText, importStories, mergeStories, storyText, storyPayload };
});
