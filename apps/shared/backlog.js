/*
 * Backlog CSV: stories and tasks as a CSV file that Jira or Azure DevOps
 * can import.
 *
 *   TARGETS: [{ id: "jira", label: "Jira" }, { id: "azure-devops", label: "Azure DevOps" }]
 *   COLUMNS: the header row for each target
 *   toRows(items, target) -> string[][]   the header row, then one row per item
 *   toCSV(items, target) -> CSV text, without the byte-order mark (the
 *     tool's download adds it)
 *   shortTitle(text) -> a summary or title: one line, at most 120
 *     characters, no leading "to " and no trailing period
 *   titleFor(item) -> the item's title, or the "I want …" part of its story
 *
 * items: [{ title, story, description, criteria: [string], type: "story" | "task",
 *           parent, priority, labels: [string] }]
 *
 * Jira:   Summary, Issue Type (Story or Task), Description (the story
 *         sentence, the description, then "Acceptance criteria:" and one
 *         "- " line per criterion), Priority (Highest, High, Medium, Low,
 *         Lowest or blank), Labels (space-separated, spaces in a label
 *         become "-"), Parent (a name; the importer maps it to Epic or Parent).
 * Azure DevOps: Work Item Type (User Story or Task), Title, Description (the
 *         story sentence and the description), Acceptance Criteria (one line
 *         per criterion), Priority (1 to 4, or blank), Tags ("; "-separated),
 *         Parent (a name).
 *
 * Runs in the browser (window.AvinashBacklog) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AvinashBacklog = Object.assign(root.AvinashBacklog || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TARGETS = Object.freeze([
    Object.freeze({ id: "jira", label: "Jira" }),
    Object.freeze({ id: "azure-devops", label: "Azure DevOps" }),
  ]);

  const COLUMNS = Object.freeze({
    jira: Object.freeze(["Summary", "Issue Type", "Description", "Priority", "Labels", "Parent"]),
    "azure-devops": Object.freeze(["Work Item Type", "Title", "Description", "Acceptance Criteria", "Priority", "Tags", "Parent"]),
  });

  const TITLE_MAX = 120;

  // Priority words and numbers on one scale: 1 highest to 5 lowest. Numbers
  // read the Azure DevOps way, where 1 is the highest.
  const PRIORITY_LEVEL = {
    highest: 1, critical: 1, blocker: 1, urgent: 1, "very high": 1, must: 1, "must have": 1, p0: 1, p1: 1, 1: 1,
    high: 2, should: 2, "should have": 2, major: 2, important: 2, p2: 2, 2: 2,
    medium: 3, normal: 3, could: 3, "could have": 3, moderate: 3, med: 3, p3: 3, 3: 3,
    low: 4, minor: 4, "nice to have": 4, p4: 4, 4: 4,
    lowest: 5, trivial: 5, "very low": 5, wont: 5, "won't": 5, "won't have": 5, "won't have this time": 5, p5: 5, 5: 5,
  };
  const JIRA_PRIORITY = ["Highest", "High", "Medium", "Low", "Lowest"];

  function toRows(items, target) {
    const t = COLUMNS[target] ? target : "jira";
    const rows = [COLUMNS[t].slice()];
    for (const raw of Array.isArray(items) ? items : []) {
      const item = raw || {};
      const title = titleFor(item);
      if (!title) continue;
      const task = String(item.type || "").toLowerCase() === "task";
      const story = oneLine(item.story);
      const description = multiLine(item.description);
      const criteria = criteriaOf(item.criteria);
      const level = priorityLevel(item.priority);
      const parent = oneLine(item.parent);
      if (t === "jira") {
        const parts = [story, description];
        if (criteria.length) parts.push(["Acceptance criteria:", ...criteria.map((c) => `- ${c}`)].join("\n"));
        rows.push([
          title,
          task ? "Task" : "Story",
          parts.filter(Boolean).join("\n\n"),
          level ? JIRA_PRIORITY[level - 1] : "",
          labelsOf(item.labels).map((l) => l.replace(/\s+/g, "-")).join(" "),
          parent,
        ]);
      } else {
        rows.push([
          task ? "Task" : "User Story",
          title,
          [story, description].filter(Boolean).join("\n\n"),
          criteria.join("\n"),
          level ? String(Math.min(level, 4)) : "",
          labelsOf(item.labels).join("; "),
          parent,
        ]);
      }
    }
    return rows;
  }

  function toCSV(items, target) {
    return toRows(items, target).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v == null ? "" : v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function titleFor(item) {
    const it = item || {};
    if (oneLine(it.title)) return shortTitle(it.title);
    const story = oneLine(it.story);
    if (story) {
      const want = story.match(/\bI\s+(?:want|need|would like)\s+(.+?)(?:,?\s+so\s+that\b.*)?$/i);
      return want ? tidyTitle(want[1], true) : shortTitle(story);
    }
    const first = multiLine(it.description).split("\n").find((l) => l.trim());
    return first ? shortTitle(first) : "";
  }

  function shortTitle(text) {
    return tidyTitle(text, false);
  }

  // capital: start with a capital letter, as for a title taken from inside
  // a story sentence. Stripping a leading "to " does the same.
  function tidyTitle(text, capital) {
    let s = oneLine(text);
    let changed = !!capital;
    if (/^to\s+/i.test(s)) {
      s = s.replace(/^to\s+/i, "");
      changed = true;
    }
    s = s.replace(/[\s.]+$/, "");
    if (s.length > TITLE_MAX) {
      let cut = s.slice(0, TITLE_MAX - 1);
      const space = cut.lastIndexOf(" ");
      if (space > TITLE_MAX / 2) cut = cut.slice(0, space);
      s = cut.replace(/[\s,;:.\-–—]+$/, "") + "…";
    }
    // "to export the report" becomes "Export the report"; "iPhone app" stays.
    if (changed && /^[a-z](?![A-Z])/.test(s)) s = s[0].toUpperCase() + s.slice(1);
    return s;
  }

  function priorityLevel(value) {
    const v = oneLine(value).toLowerCase().replace(/’/g, "'").replace(/\s*\([^)]*\)$/, "");
    if (!v) return 0;
    if (Object.prototype.hasOwnProperty.call(PRIORITY_LEVEL, v)) return PRIORITY_LEVEL[v];
    // "2 - High" or "High (2)": the word decides.
    const word = v.replace(/^\d+\s*[-–—:.)]?\s*/, "");
    if (word && word !== v && Object.prototype.hasOwnProperty.call(PRIORITY_LEVEL, word)) return PRIORITY_LEVEL[word];
    return 0;
  }

  function criteriaOf(list) {
    const out = [];
    for (const c of Array.isArray(list) ? list : []) {
      const s = oneLine(c).replace(/^(?:[-*•]\s+)/, "");
      if (s) out.push(s);
    }
    return out;
  }

  function labelsOf(list) {
    const out = [];
    for (const l of Array.isArray(list) ? list : []) {
      const s = oneLine(l);
      if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    }
    return out;
  }

  function oneLine(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  }

  function multiLine(v) {
    return String(v == null ? "" : v)
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((l) => l.replace(/[ \t]+/g, " ").trim())
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  return { TARGETS, COLUMNS, toRows, toCSV, shortTitle, titleFor };
});
