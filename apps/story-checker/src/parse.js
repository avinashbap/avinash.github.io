/*
 * Reads pasted text as user stories.
 *
 * parseStories(text) returns
 *   { stories: [Story], message }
 * message is a hint for the page when there is nothing to check, otherwise "".
 *
 * Story:
 *   number     1, 2, 3 … in the order they were pasted
 *   line       the line the story starts on, counting from 1
 *   title      the line before "As a …", or "" when there isn't one
 *   key        the issue key the story starts with, such as "PROJ-12" or
 *              "S-1" (Notes to Stories numbers its stories that way), on its
 *              title line or its "As a …" line; "" when there isn't one
 *   narrative  { text, role, goal, benefit }
 *              text is the story sentence on one line. role ("As a …"),
 *              goal ("I want …") and benefit ("so that …") are
 *              { text, start, end } or null. start and end are offsets into
 *              narrative.text, so the page can highlight words in place.
 *   criteria   [Criterion], the acceptance criteria in order
 *   notes      [{ heading, text }]: lines under headings such as "Notes:",
 *              "Out of scope:" or "Dependencies:", which aren't criteria
 *   headings   sub-headings among the criteria, such as "Unhappy path"
 *   at         where the story sits in the pasted text, as line numbers
 *              counting from 1, so the page can select it:
 *              { first, last, narrative, criteria, notes }. narrative is
 *              { first, last } or null; criteria and notes hold one
 *              { first, last } per criterion and note, in the same order.
 *
 * Criterion:
 *   number     1, 2, 3 …
 *   style      "plain" (a bullet, numbered line or sentence) or "gwt"
 *              (a Given/When/Then scenario)
 *   name       the scenario name after "Scenario:", or ""
 *   lines      [{ text, keyword }]. Bullets are removed from text. keyword is
 *              the leading Given, When, Then, And, But or "Scenario …:" as
 *              typed, or "" (always "" for plain criteria).
 *   text       all lines joined with spaces
 *   gwt        { given, when, then }: which parts a scenario has
 *   outcome    the result part: the "Then" lines of a scenario, or the whole
 *              text of a plain criterion
 *
 * How the text is split into stories:
 *   - A line of three or more dashes (---) always starts a new story.
 *   - A blank line followed by an "As a …" line starts a new story. So does a
 *     blank line followed by a short title line and then "As a …".
 *   - A blank line followed by a "Story:" or "Title:" label starts a new
 *     story too, and so does a blank line followed by an issue key
 *     ("PROJ-13 The system shall …"). So stories that aren't written as
 *     "As a …" stay apart. Labels that number rules, criteria or notes, such
 *     as "BR-1:", don't split a story (unless the story above has that same
 *     key), and neither does a key straight after a heading such as
 *     "Dependencies:".
 *   - A run of Markdown headings with no story under them ("# Meeting
 *     notes", "## User stories") is left out when there are other stories.
 *   - Within a story, the first "As a …" sentence is the story itself and any
 *     line before it is the title. The criteria start at the first bullet,
 *     numbered line, Given/When/Then line or heading such as
 *     "Acceptance criteria:".
 *
 * Runs in the browser (window.StoryChecker.parseStories) and in Node.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SEPARATOR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;

  // "- ", "* ", "• ", "1. ", "1) ", "(1) ", "a) ", "AC1: ", "- [ ] ", "[x] "
  const BULLET = /^(?:(?:[-*•+▪◦‣·]|\d{1,3}[.)]|\(\d{1,3}\)|[a-z][.)]|ac\s*-?\d{1,3}\s*[:.)\-–—])\s+)(?:\[[ xX]?\]\s+)?|^\[[ xX]?\]\s+/i;

  // "AC-2: ", "AC 2. " or "AC2) ": a numbered criterion label.
  const AC_LABEL = /^ac\s*-?\d{1,3}\s*[:.)\-–—]\s+/i;

  // Given/When/Then keywords at the start of a line. "And" and "But" carry on
  // whichever part came before them.
  const KEYWORD = /^(?:scenario(?:\s+outline)?(?:\s*#?\d+)?\s*:|given|when|then|and|but)(?=[\s:,]|$)/i;
  const STARTS_CRITERIA = /^(?:scenario(?:\s+outline)?(?:\s*#?\d+)?\s*:|given|when|then)(?=[\s:,]|$)/i;
  const INLINE_WHEN = /(?:[,;]\s*|\s)when\s/i;
  const INLINE_THEN = /(?:[,;]\s*|\s)then\s/i;

  const CRITERIA_HEADING = /^(acceptance\s+criteria|acceptance\s+tests?|criteria|acs?|a\/c|conditions\s+of\s+satisfaction|definition\s+of\s+done|business\s+rules?|rules|scenarios|happy\s+paths?|unhappy\s+paths?|sad\s+paths?|edge\s+cases?|error\s+cases?|negative\s+cases?)\s*(?:[:\-–—]\s*(.*))?$/i;
  const NOTES_HEADING = /^(notes?|out\s+of\s+scope|open\s+questions?|questions?|assumptions?|dependencies|dependency|depends\s+on|risks?|technical\s+notes?|tech\s+notes?|design\s+notes?|comments?|links?|references?|attachments?|context|background)\s*(?::\s*(.*))?$/i;

  // "As a …" at the start of a line. "As a result" and similar are not roles.
  const ROLE_START = /^as\s+(?:an?|the)\s+\S/i;
  const ROLE_START_BARE = /^as\s+[\w'’-]+(?:\s+[\w'’-]+){0,3}\s*,\s*(?:i|we)\b/i;
  const NOT_ROLE = /^as\s+(?:an?|the)\s+(?:result|rule|example|minimum|maximum|whole|consequence|reminder|default|fallback|alternative)\b/i;
  const PREFIXED_ROLE = /^(.{1,80}?)\s*[:\-–—]\s+(as\s+(?:an?|the)\s+\S.*)$/i;
  const LABEL = /^(?:(?:user\s+)?story|narrative|description)\s*#?\d*\s*[:.\-–—]\s*/i;
  const ID_LABEL = /^[A-Z][A-Z0-9]*-\d+\s*[:.\-–—]?\s+/;
  const ISSUE_KEY = /^([A-Z][A-Z0-9]*-\d+)(?=\s*[:.\-–—]?\s+\S)/;
  // "Story:", "User story 4:" or "Title:" at the start of a paragraph.
  const STORY_LABEL = /^(?:(?:user\s+)?story\s*#?\d*|title)\s*:\s*\S/i;
  // Prefixes of labels that number rules, criteria, steps or notes inside a
  // story ("BR-1:", "NFR-2", "Q-3"), which aren't issue keys.
  const RULE_KEY = /^(?:AC|A|BR|BRL|R|RULE|NFR|FR|SC|TC|TS|EX|E|Q|OQ|N|NOTE|DEP|D|AI|RISK|STEP|S)$/;

  // The three parts of the story sentence.
  const ROLE_LEAD = /^as\s+(?:an?\s+|the\s+)?/i;
  const GOAL_MARK = /\b(?:i|we)(?:\s+(?:also|really|just|only))?(?:\s+(?:want|need|would\s+like|wish|expect|can|could|should|must|am\s+able|are\s+able)|['’](?:d\s+like|m\s+able|re\s+able))\b(?:\s+(?:be\s+able\s+)?to\b)?/gi;
  const BENEFIT_MARK = /\b(?:so\s+that|so\s+as\s+to|in\s+order\s+(?:to|that)|so\s+(?=(?:i|we|they|you|he|she|it|my|our|their|the)\b))/gi;
  const LEADING_BENEFIT = /^(in\s+order\s+to\s+)(.+?),\s*(?=as\s)/i;
  const STORY_HINT = /\b(?:i|we)\s+(?:want|need|would\s+like)\b|\bi['’]d\s+like\b|\bso\s+that\b|\bin\s+order\s+to\b/i;
  const HAS_GOAL = new RegExp(GOAL_MARK.source, "i");
  const HAS_BENEFIT = /\b(?:so\s+that|so\s+as\s+to|in\s+order\s+(?:to|that))\b|\bso\s+(?:i|we)\b/i;
  const CONTINUES = /^(?:so|in\s+order|and|or|but|because|which|that|to|then|i|we)\b/i;

  function parseStories(input) {
    const text = String(input == null ? "" : input).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    if (!text.trim()) return { stories: [], message: "Paste one or more user stories to check them." };

    // Paragraphs are runs of non-blank lines. A dashed line ends a paragraph
    // and makes the next one start a new story, whatever it looks like.
    const paragraphs = [];
    let current = null;
    let hardBreak = false;
    text.split("\n").forEach((raw, i) => {
      const line = { text: raw.replace(/\s+$/, ""), n: i + 1 };
      if (SEPARATOR.test(line.text)) {
        current = null;
        hardBreak = true;
      } else if (!line.text.trim()) {
        current = null;
      } else {
        if (!current) {
          current = { lines: [], hardBreak };
          paragraphs.push(current);
          hardBreak = false;
        }
        current.lines.push(line);
      }
    });

    const groups = [];
    paragraphs.forEach((p, i) => {
      const last = groups[groups.length - 1];
      if (!last || p.hardBreak) return groups.push([p]);
      const first = stripMarkup(p.lines[0].text);
      const key = keyOf(p.lines[0].text);
      // An issue key starts a story, unless it's a rule label from another
      // project or sits under a heading such as "Dependencies:".
      const prev = last[last.length - 1].lines;
      const underHeading = /:\s*$/.test(prev[prev.length - 1].text);
      const sameProject = !!key && !underHeading && groupKeys(last).has(key);
      const otherKey = !!key && !underHeading && !RULE_KEY.test(key);
      const starts = startsStory(p, paragraphs[i + 1]) || sameProject || otherKey || STORY_LABEL.test(first);
      // A lone title line belongs with the story after it, unless that story
      // has its own issue key or "Title:" label.
      const afterTitle = isTitleOnly(last) && !sameProject && !/^title\s*:/i.test(first);
      if (starts && !afterTitle) groups.push([p]);
      else last.push(p);
    });

    // Headings with nothing under them but other stories, such as a
    // document's "# Meeting notes" and "## User stories", aren't a story.
    const onlyHeadings = (g) => g.every((p) => p.lines.every((l) => /^\s{0,3}#{1,6}\s+\S/.test(l.text)));
    const kept = groups.some((g) => !onlyHeadings(g)) ? groups.filter((g) => !onlyHeadings(g)) : groups;
    const stories = kept.map((g, i) => {
      const lines = [];
      g.forEach((p, k) => {
        if (k) lines.push({ text: "", n: p.lines[0].n - 1 });
        lines.push(...p.lines);
      });
      return Object.assign({ number: i + 1 }, parseStory(lines));
    });
    return { stories, message: stories.length ? "" : "Paste one or more user stories to check them." };
  }

  function startsStory(p, next) {
    const first = p.lines[0].text;
    if (readRoleLine(first)) return true;
    if (p.lines.length > 1 && isTitleLine(first) && readRoleLine(p.lines[1].text)) return true;
    return p.lines.length === 1 && isTitleLine(first) && !!next && !next.hardBreak && !!readRoleLine(next.lines[0].text);
  }

  // The project part of an issue key at the start of a line: "PROJ" for
  // "PROJ-13 The system shall …". "" for none, and for labelled criteria
  // such as "AC-1: …", which count as bullets.
  function keyOf(line) {
    const text = stripMarkup(line);
    if (!ID_LABEL.test(text) || isMarker(line)) return "";
    return text.match(/^[A-Z][A-Z0-9]*/)[0];
  }

  // The issue keys a story starts with: on its first line, or on the line
  // after its title.
  function groupKeys(group) {
    const keys = new Set();
    for (const line of group.flatMap((p) => p.lines)) {
      const key = keyOf(line.text);
      if (key) keys.add(key);
      if (!isTitleLine(line.text)) break;
    }
    return keys;
  }

  function isTitleOnly(group) {
    return group.length === 1 && group[0].lines.length === 1 && isTitleLine(group[0].lines[0].text);
  }

  // ---------------------------------------------------------------------------
  // One story

  function parseStory(lines) {
    // Criteria and notes start at the first bullet, Given/When/Then line or heading.
    let limit = lines.findIndex((l) => isMarker(l.text));
    if (limit < 0) limit = lines.length;

    let start = -1;
    let role = null;
    for (let i = 0; i < limit && start < 0; i++) {
      role = readRoleLine(lines[i].text);
      if (role) start = i;
    }
    // No "As a": look for "I want" or "so that" instead, so a story with a
    // missing role is still read as a story.
    for (let i = 0; i < limit && start < 0; i++) if (STORY_HINT.test(lines[i].text)) start = i;

    const titleLines = [];
    const extraNotes = [];
    const extraAt = [];
    if (start < 0) {
      // Nothing we recognize as the story sentence. Use the first paragraph,
      // but keep a Markdown heading or a short first line as the title.
      start = 0;
      const heading = /^\s*#{1,6}\s/.test(lines[0].text);
      if (limit > 0 && (heading || (limit > 1 && lines[1].text.trim() && isTitleLine(lines[0].text)))) {
        titleLines.push(lines[0].text);
        start = 1;
      }
    } else {
      for (const l of lines.slice(0, start)) {
        if (!l.text.trim()) continue;
        if (titleLines.length) {
          extraNotes.push(l.text);
          extraAt.push({ first: l.n, last: l.n });
        } else titleLines.push(l.text);
      }
    }
    if (role && role.title) {
      if (!titleLines.length) titleLines.push(role.title);
      else {
        extraNotes.push(role.title);
        extraAt.push({ first: lines[start].n, last: lines[start].n });
      }
    }

    // The story sentence runs to the next blank line or marker. If plain,
    // unmarked criteria follow straight after it, stop at the sentence's end.
    const parts = [];
    let end = start;
    while (end < limit && lines[end].text.trim()) {
      const part = end === start && role ? role.text : stripLabel(stripMarkup(lines[end].text));
      parts.push(part);
      end++;
      const sofar = parts.join(" ");
      const next = end < limit ? stripMarkup(lines[end].text) : "";
      if (/[.!?]$/.test(part) && (HAS_BENEFIT.test(sofar) || (HAS_GOAL.test(sofar) && !CONTINUES.test(next)))) break;
    }

    const narrative = readNarrative(parts.join(" ").replace(/\s+/g, " ").trim());
    const { criteria, notes, headings, criteriaAt, notesAt } = readCriteria(lines.slice(end));
    notes.unshift(...extraNotes.map((t) => ({ heading: "", text: stripMarkup(t) })));
    notesAt.unshift(...extraAt);
    const at = {
      first: lines[0].n,
      last: lines[lines.length - 1].n,
      narrative: end > start ? { first: lines[start].n, last: lines[end - 1].n } : null,
      criteria: criteriaAt,
      notes: notesAt,
    };
    return { line: lines[0].n, title: cleanTitle(titleLines.join(" ")), key: storyKey(lines, start), narrative, criteria, notes, headings, at };
  }

  // The issue key at the start of the story: on its first line, or on the
  // story sentence's line when a title sits above it ("S-1: As a …").
  function storyKey(lines, start) {
    for (const i of [0, start]) {
      const l = lines[i];
      if (!l || !l.text.trim() || isMarker(l.text)) continue;
      const m = ISSUE_KEY.exec(stripMarkup(l.text));
      if (m) return m[1];
    }
    return "";
  }

  // Finds the role, goal and benefit in the story sentence, with offsets.
  function readNarrative(text) {
    const result = { text, role: null, goal: null, benefit: null };
    if (!text) return result;

    // "In order to <benefit>, as a <role>, I want <goal>" puts the benefit first.
    const lead = LEADING_BENEFIT.exec(text);
    const from = lead ? lead[0].length : 0;
    const role = isRoleText(text.slice(from)) ? ROLE_LEAD.exec(text.slice(from)) : null;
    const roleStart = from + (role ? role[0].length : 0);
    const benefit = findFrom(BENEFIT_MARK, text, roleStart);
    const stop = benefit ? benefit.index : text.length;
    let goal = findFrom(GOAL_MARK, text, roleStart);
    if (goal && goal.index >= stop) goal = null;

    if (role) {
      let roleEnd = goal ? goal.index : stop;
      let goalStart = goal ? goal.index + goal[0].length : -1;
      if (!goal) {
        // "As a shopper, save items for later": no "I want", so split at the comma.
        const comma = text.indexOf(",", roleStart);
        if (comma > -1 && comma < stop) {
          roleEnd = comma;
          goalStart = comma + 1;
        }
      }
      result.role = span(text, roleStart, roleEnd);
      if (goalStart > -1) result.goal = span(text, goalStart, stop);
    } else {
      result.goal = span(text, goal ? goal.index + goal[0].length : from, stop);
    }

    if (lead) result.benefit = span(text, lead[1].length, lead[1].length + lead[2].length);
    else if (benefit) result.benefit = span(text, benefit.index + benefit[0].length, text.length);
    return result;
  }

  // ---------------------------------------------------------------------------
  // Criteria and notes

  function readCriteria(lines) {
    const criteria = [];
    const notes = [];
    const notesAt = [];
    const headings = [];
    const infos = lines.map((l) => (l.text.trim() ? lineInfo(l.text) : null));
    // Unmarked text before the first bullet or heading is context, not a
    // criterion, when the criteria themselves are marked.
    const firstMarker = lines.findIndex((l) => isMarker(l.text));
    let mode = "criteria";
    let noteHeading = "";
    let cur = null;
    let gap = false;

    for (let i = 0; i < infos.length; i++) {
      const info = infos[i];
      if (!info) {
        gap = true;
        continue;
      }
      if (i < firstMarker) {
        notes.push({ heading: "", text: info.body });
        notesAt.push({ first: lines[i].n, last: lines[i].n });
        continue;
      }
      const open = cur && cur.style === "gwt";
      const heading = open && /^examples?\s*:/i.test(info.body) ? null : readHeading(info, true);
      if (heading) {
        cur = null;
        if (heading.kind === "notes") {
          mode = "notes";
          noteHeading = heading.name;
        } else {
          mode = "criteria";
          headings.push(heading.name);
        }
        if (heading.rest) take(lineInfo(heading.rest), i);
      } else {
        take(info, i);
      }
      gap = false;
    }

    function take(info, i) {
      const n = lines[i].n;
      if (mode === "notes") {
        notes.push({ heading: noteHeading, text: info.body });
        notesAt.push({ first: n, last: n });
        return;
      }
      const kw = info.keyword;
      // "### AC-2: Order over the limit" straight above a "Given" line names
      // that scenario, like "Scenario: …" does.
      const label = AC_LABEL.exec(stripMarkup(lines[i].text));
      if (!kw && label && ["Given", "When"].includes(nextKeyword(i))) {
        cur = { number: criteria.length + 1, style: "gwt", name: info.body, lines: [{ text: `${label[0].trim()} ${info.body}`, keyword: label[0].trim() }], gwt: { given: false, when: false, then: false }, outcome: [], bulleted: false, last: "", at: { first: n, last: n } };
        criteria.push(cur);
        return;
      }
      const open = cur && cur.style === "gwt";
      const continues = !info.bullet && !gap;
      let fresh = null;
      if (kw === "Scenario") fresh = "gwt";
      else if (kw === "Given") fresh = open && !cur.gwt.when && !cur.gwt.then ? null : "gwt";
      else if (kw === "When") {
        // "When I save an item, it leaves the basket" is a plain sentence. It is
        // only a scenario if a "Then" follows.
        if (open && !cur.gwt.then) fresh = null;
        else fresh = INLINE_THEN.test(info.body) || ["Then", "And"].includes(nextKeyword(i)) ? "gwt" : "plain";
      } else if (kw === "Then") fresh = open ? null : "gwt";
      else if (kw === "And" || kw === "But") fresh = open || (cur && continues) ? null : "plain";
      else if (open) fresh = continues ? null : "plain";
      else fresh = cur && cur.bulleted && continues ? null : "plain";

      if (fresh) {
        cur = { number: criteria.length + 1, style: fresh, name: "", lines: [], gwt: { given: false, when: false, then: false }, outcome: [], bulleted: info.bullet, last: "", at: { first: n, last: n } };
        criteria.push(cur);
      }
      cur.at.last = n;
      addLine(cur, info);
    }

    function nextKeyword(i) {
      for (let k = i + 1; k < infos.length; k++) if (infos[k]) return infos[k].keyword;
      return "";
    }

    return {
      criteria: criteria.map((c) => ({
        number: c.number,
        style: c.style,
        name: c.name,
        lines: c.lines,
        text: c.lines.map((l) => l.text).join(" "),
        gwt: c.gwt,
        outcome: c.style === "gwt" ? c.outcome.join("; ") : c.lines[0].text,
      })),
      notes,
      headings,
      criteriaAt: criteria.map((c) => ({ first: c.at.first, last: c.at.last })),
      notesAt,
    };
  }

  function addLine(cur, info) {
    if (cur.style === "plain") {
      // A plain criterion is one sentence, even when it wraps onto more lines.
      if (cur.lines.length) cur.lines[0].text += ` ${info.body}`;
      else cur.lines.push({ text: info.body, keyword: "" });
      return;
    }
    const kw = info.keyword;
    cur.lines.push({ text: info.body, keyword: info.keywordText });
    if (kw === "Scenario") {
      cur.name = info.body.slice(info.keywordText.length).trim();
      return;
    }
    const part = kw === "And" || kw === "But" ? cur.last : kw;
    const rest = info.body.slice(info.keywordText.length);
    if (part === "Given") cur.gwt.given = true;
    if (part === "When") cur.gwt.when = true;
    if (part === "Then") {
      cur.gwt.then = true;
      cur.outcome.push(rest.trim());
    }
    if (kw === "Given" || kw === "When" || kw === "Then") cur.last = kw;
    // A whole scenario on one line: "Given …, when …, then …"
    if (part === "Given" || part === "When") {
      if (part === "Given" && INLINE_WHEN.test(rest)) cur.gwt.when = true;
      const then = INLINE_THEN.exec(rest);
      if (then) {
        cur.gwt.then = true;
        cur.outcome.push(rest.slice(then.index + then[0].length).trim());
        cur.last = "Then";
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Line helpers

  function lineInfo(raw) {
    const text = stripMarkup(raw);
    const bullet = BULLET.exec(text);
    const body = (bullet ? text.slice(bullet[0].length) : text).trim();
    const k = KEYWORD.exec(body);
    return {
      bullet: !!bullet,
      body,
      keyword: k ? keywordName(k[0]) : "",
      keywordText: k ? k[0] : "",
    };
  }

  function keywordName(text) {
    const word = text.toLowerCase().match(/^[a-z]+/)[0];
    return word[0].toUpperCase() + word.slice(1);
  }

  // Returns { kind: "criteria" | "notes", name, rest } or null. With `loose`,
  // any short line ending in a colon counts as a sub-heading too.
  function readHeading(info, loose) {
    if (info.bullet) return null;
    const c = CRITERIA_HEADING.exec(info.body);
    if (c) return { kind: "criteria", name: c[1], rest: (c[2] || "").trim() };
    const n = NOTES_HEADING.exec(info.body);
    if (n) return { kind: "notes", name: n[1], rest: (n[2] || "").trim() };
    if (loose && !info.keyword && /:$/.test(info.body) && wordCount(info.body) <= 5) {
      return { kind: "criteria", name: info.body.slice(0, -1).trim(), rest: "" };
    }
    return null;
  }

  function isMarker(line) {
    if (!line.trim()) return false;
    const info = lineInfo(line);
    return info.bullet || STARTS_CRITERIA.test(info.body) || !!readHeading(info, false);
  }

  // Returns { title, text } when the line starts a story sentence ("As a …"),
  // including "Save for later: As a …", where the part before the colon is a title.
  function readRoleLine(line) {
    const plain = stripMarkup(line);
    const text = stripLabel(plain);
    if (isRoleText(text)) return { title: "", text };
    const m = PREFIXED_ROLE.exec(plain);
    if (m && isRoleText(m[2]) && !BULLET.test(m[1]) && !KEYWORD.test(m[1])) return { title: m[1].trim(), text: m[2] };
    return null;
  }

  function isRoleText(text) {
    return (ROLE_START.test(text) || ROLE_START_BARE.test(text)) && !NOT_ROLE.test(text);
  }

  function isTitleLine(line) {
    const text = stripMarkup(line);
    if (!text || readRoleLine(line) || isMarker(line)) return false;
    if (/^\s*#{1,6}\s/.test(line)) return true;
    return wordCount(text) <= 12 && !/[.!?;,]$/.test(text);
  }

  // Removes Markdown that people often paste along with stories: headings,
  // quote marks and bold.
  function stripMarkup(line) {
    return line.replace(/^\s*(?:#{1,6}\s+|>\s*)+/, "").replace(/\*\*|__/g, "").trim();
  }

  function stripLabel(text) {
    return text.replace(LABEL, "").replace(ID_LABEL, "");
  }

  function cleanTitle(text) {
    return stripMarkup(text).replace(/^(?:title|(?:user\s+)?story)\s*:\s*/i, "").replace(/\s*:$/, "").replace(/\s+/g, " ").trim();
  }

  // Trims spaces and punctuation from both ends and returns { text, start, end }.
  function span(text, start, end) {
    const edge = /[\s,;:.!?—–-]/;
    while (start < end && edge.test(text[start])) start++;
    while (end > start && edge.test(text[end - 1])) end--;
    return end > start ? { text: text.slice(start, end), start, end } : null;
  }

  function findFrom(re, text, index) {
    re.lastIndex = index;
    return re.exec(text);
  }

  function wordCount(text) {
    return (text.match(/\S+/g) || []).length;
  }

  return { parseStories };
});
