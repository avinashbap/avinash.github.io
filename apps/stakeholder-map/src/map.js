/*
 * The stakeholder map: the model, the power/interest grid, the engagement
 * plan and the exports. Pure functions with no DOM.
 *
 * A map is:
 *   { name: "Project name", people: [ { name, influence 1-5 or null,
 *     interest 1-5 or null, attitude "supportive" | "neutral" | "resistant",
 *     notes } ] }
 *
 * Influence and interest of 3 or more count as high, so 3 is the line
 * between the halves of the grid. A new person starts "not rated" (null),
 * so nobody lands in a quadrant until someone has scored them. People who
 * aren't rated yet are listed in the exports but stay off the grid, out of
 * the quadrant counts and out of the plan.
 *
 * Runs in the browser (window.StakeholderMap) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StakeholderMap = Object.assign(root.StakeholderMap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MIN = 1;
  const MAX = 5;
  const HIGH = 3;
  const ATTITUDES = ["supportive", "neutral", "resistant"];
  const ATTITUDE_LABELS = { supportive: "Supportive", neutral: "Neutral", resistant: "Resistant" };

  // In the order the plan lists them: the most attention first.
  const QUADRANTS = [
    {
      id: "manage",
      label: "Manage closely",
      where: "High influence, high interest",
      approach: "Involve them in decisions. Meet them, listen, and agree next steps together.",
      frequency: "Every week",
    },
    {
      id: "satisfied",
      label: "Keep satisfied",
      where: "High influence, low interest",
      approach: "Keep them happy with short, clear updates. Ask for their view on big decisions.",
      frequency: "Every month",
    },
    {
      id: "informed",
      label: "Keep informed",
      where: "Low influence, high interest",
      approach: "Share regular news and give them an easy way to ask questions and give feedback.",
      frequency: "Every two weeks",
    },
    {
      id: "monitor",
      label: "Monitor",
      where: "Low influence, low interest",
      approach: "Check in now and then. Share general news, and watch for changes in their interest.",
      frequency: "Every quarter",
    },
  ];

  // What each score means, shown in the score pickers. 3 or more is high.
  const SCORE_WORDS = { 1: "very low", 2: "low", 3: "high", 4: "very high", 5: "highest" };
  const NOT_RATED = "Not rated yet";
  const UNNAMED = "Name this stakeholder to include it";
  const RATE_TO_PLAN = "Rate the stakeholders' influence and interest to see the plan.";
  const WATCH_TEXT = "Resistant people with high influence can slow or stop the work. Meet them early, learn what worries them, and agree what would help.";

  function blankPerson() {
    return { name: "", influence: null, interest: null, attitude: "neutral", notes: "" };
  }

  function blankMap() {
    return { name: "", people: [] };
  }

  function clampScore(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return HIGH;
    return Math.min(MAX, Math.max(MIN, n));
  }

  // A score from 1 to 5, or null when it hasn't been given (empty, missing
  // or not a number).
  function scoreOf(value) {
    if (value === null || value === undefined || String(value).trim() === "") return null;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return null;
    return Math.min(MAX, Math.max(MIN, n));
  }

  // "3 – high", for the score pickers.
  function scoreLabel(n) {
    const s = scoreOf(n);
    return s === null ? "Not rated" : `${s} – ${SCORE_WORDS[s]}`;
  }

  function normalizeAttitude(value) {
    const a = String(value == null ? "" : value).trim().toLowerCase();
    return ATTITUDES.includes(a) ? a : "neutral";
  }

  function text(value) {
    return value == null ? "" : String(value);
  }

  function normalizePerson(p) {
    const x = p && typeof p === "object" ? p : {};
    return {
      name: text(x.name),
      influence: scoreOf(x.influence),
      interest: scoreOf(x.interest),
      attitude: normalizeAttitude(x.attitude),
      notes: text(x.notes),
    };
  }

  // Both scores given, so the person has a place on the grid.
  function isRated(person) {
    const p = normalizePerson(person);
    return p.influence !== null && p.interest !== null;
  }

  function normalize(map) {
    const m = map && typeof map === "object" ? map : {};
    return {
      name: text(m.name),
      people: Array.isArray(m.people) ? m.people.map(normalizePerson) : [],
    };
  }

  function isHigh(score) {
    return clampScore(score) >= HIGH;
  }

  function quadrantId(person) {
    const p = normalizePerson(person);
    const power = isHigh(p.influence);
    const interest = isHigh(p.interest);
    if (power && interest) return "manage";
    if (power) return "satisfied";
    if (interest) return "informed";
    return "monitor";
  }

  function quadrantOf(person) {
    const id = quadrantId(person);
    return QUADRANTS.find((q) => q.id === id);
  }

  // Resistant people with high influence need a plan of their own. Without
  // an influence score nobody can say yet.
  function isRisk(person) {
    const p = normalizePerson(person);
    return p.attitude === "resistant" && p.influence !== null && isHigh(p.influence);
  }

  function displayName(person, index) {
    const n = text(person && person.name).trim();
    return n || `Stakeholder ${index + 1}`;
  }

  // People with a name, or any other detail, count. Fully empty rows don't.
  function isEmptyPerson(p) {
    const x = normalizePerson(p);
    return !x.name.trim() && !x.notes.trim();
  }

  // Everyone who goes in the exports: rows with a name or notes, rated or not.
  function listedPeople(map) {
    return normalize(map).people
      .map((p, index) => ({ ...p, index, label: displayName(p, index) }))
      .filter((p) => !isEmptyPerson(p));
  }

  // Everyone with a place on the grid, in the quadrants and in the plan.
  function activePeople(map) {
    return listedPeople(map).filter(isRated);
  }

  // Rows still waiting for an influence or interest score, in table order,
  // including new rows that have no name yet.
  function unratedPeople(map) {
    return normalize(map).people
      .map((p, index) => ({ ...p, index, label: displayName(p, index) }))
      .filter((p) => !isRated(p));
  }

  // What the Quadrant column says for a row: its quadrant, or why it isn't
  // on the grid yet.
  function rowStatus(person) {
    const p = normalizePerson(person);
    if (!isRated(p)) return { id: "unrated", text: NOT_RATED };
    if (isEmptyPerson(p)) return { id: "unnamed", text: UNNAMED };
    const q = quadrantOf(p);
    return { id: q.id, text: q.label };
  }

  // Groups people by quadrant, in plan order. Within a quadrant: resistant
  // and high influence first, then by influence, then by interest.
  function groupByQuadrant(map) {
    const people = activePeople(map);
    return QUADRANTS.map((q) => ({
      ...q,
      people: people
        .filter((p) => quadrantId(p) === q.id)
        .sort((a, b) => (isRisk(b) - isRisk(a)) || (b.influence - a.influence) || (b.interest - a.interest) || (a.index - b.index)),
    }));
  }

  function risks(map) {
    return activePeople(map).filter(isRisk);
  }

  function summary(map) {
    const people = activePeople(map);
    const counts = { manage: 0, satisfied: 0, informed: 0, monitor: 0 };
    const attitudes = { supportive: 0, neutral: 0, resistant: 0 };
    for (const p of people) {
      counts[quadrantId(p)] += 1;
      attitudes[p.attitude] += 1;
    }
    return { total: people.length, counts, attitudes, risks: people.filter(isRisk).length, unrated: unratedPeople(map).length };
  }

  // Where each person sits on the grid, in a box of size x size. Interest
  // runs left to right, influence bottom to top. People on the same spot are
  // spread around it in a small circle so every dot stays visible.
  function layout(map, size) {
    const s = Number(size) > 0 ? Number(size) : 500;
    const cell = s / MAX;
    const people = activePeople(map);
    const spots = new Map();
    for (const p of people) {
      const key = `${p.interest},${p.influence}`;
      if (!spots.has(key)) spots.set(key, []);
      spots.get(key).push(p);
    }
    const out = [];
    for (const group of spots.values()) {
      group.forEach((p, i) => {
        const cx = (p.interest - 0.5) * cell;
        const cy = s - (p.influence - 0.5) * cell;
        let dx = 0;
        let dy = 0;
        if (group.length > 1) {
          const r = cell * 0.28;
          const angle = (2 * Math.PI * i) / group.length - Math.PI / 2;
          dx = r * Math.cos(angle);
          dy = r * Math.sin(angle);
        }
        out.push({
          index: p.index,
          label: p.label,
          number: p.index + 1, // the row's # in the table, even when rows above aren't on the grid
          x: round(cx + dx),
          y: round(cy + dy),
          quadrant: quadrantId(p),
          attitude: p.attitude,
          risk: isRisk(p),
        });
      });
    }
    return out.sort((a, b) => a.number - b.number);
  }

  function round(n) {
    return Math.round(n * 10) / 10;
  }

  // The key drawn under the grid in Download PNG: one line per dot, in the
  // dots' order, so the picture reads on its own. A line longer than
  // maxChars is cut with an ellipsis.
  function gridKey(map, maxChars) {
    const max = Number(maxChars) > 8 ? Math.floor(Number(maxChars)) : 60;
    return layout(map, 100).map((d) => {
      let text = `${d.number}. ${d.label}, ${ATTITUDE_LABELS[d.attitude].toLowerCase()}${d.risk ? ", watch closely" : ""}`;
      if (text.length > max) text = `${text.slice(0, max - 1).trimEnd()}…`;
      return { number: d.number, attitude: d.attitude, risk: d.risk, text };
    });
  }

  // A sentence a screen reader can use for each dot.
  function describePerson(p, index) {
    const x = normalizePerson(p);
    const q = quadrantOf(x);
    const risk = isRisk(x) ? " Resistant with high influence: plan for this." : "";
    return `${displayName(x, index)}: influence ${x.influence} of 5, interest ${x.interest} of 5, ${ATTITUDE_LABELS[x.attitude].toLowerCase()}. ${q.label}.${risk}`;
  }

  // ---------------------------------------------------------------------------
  // Exports

  function csvCell(value) {
    let s = text(value);
    // Cells that start like a formula are made plain text for spreadsheets.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // One row per listed person, the same for every export. People not rated
  // yet have no scores and no quadrant, approach or frequency.
  function exportRows(map) {
    return listedPeople(map).map((p) => {
      const rated = isRated(p);
      const q = rated ? quadrantOf(p) : null;
      return {
        index: p.index,
        label: p.label,
        influence: p.influence,
        interest: p.interest,
        attitude: ATTITUDE_LABELS[p.attitude],
        quadrantId: q ? q.id : "unrated",
        quadrant: q ? q.label : NOT_RATED,
        approach: q ? q.approach : "",
        frequency: q ? q.frequency : "",
        risk: rated && isRisk(p),
        notes: p.notes,
      };
    });
  }

  function toCSV(map) {
    const rows = [["Stakeholder", "Influence", "Interest", "Attitude", "Quadrant", "Approach", "How often", "Watch", "Notes"]];
    for (const r of exportRows(map)) {
      rows.push([r.label, r.influence === null ? "" : r.influence, r.interest === null ? "" : r.interest, r.attitude, r.quadrant, r.approach, r.frequency, r.risk ? "Resistant, high influence" : "", r.notes]);
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function mdCell(value) {
    return text(value).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
  }

  function scoreText(n) {
    return n === null ? "–" : String(n);
  }

  // "Not rated yet: A and B. They join the plan once they have an influence
  // and an interest." or "" when everyone listed is rated.
  function unratedLine(map) {
    const names = exportRows(map).filter((r) => r.quadrantId === "unrated").map((r) => r.label);
    if (!names.length) return "";
    const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `${NOT_RATED}: ${list}. They join the grid and the plan once they have an influence and an interest.`;
  }

  function toMarkdown(map) {
    const m = normalize(map);
    const lines = [];
    lines.push(`# Stakeholder map${m.name.trim() ? `: ${mdCell(m.name)}` : ""}`, "");
    const rows = exportRows(m);
    if (!rows.length) {
      lines.push("No stakeholders yet.", "");
      return lines.join("\n");
    }
    lines.push("| Stakeholder | Influence | Interest | Attitude | Quadrant | Notes |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const r of rows) {
      const flag = r.risk ? " (watch)" : "";
      lines.push(`| ${mdCell(r.label)}${flag} | ${scoreText(r.influence)} | ${scoreText(r.interest)} | ${r.attitude} | ${r.quadrant} | ${mdCell(r.notes)} |`);
    }
    const waiting = unratedLine(m);
    if (waiting) lines.push("", mdCell(waiting));
    lines.push("", "## Engagement plan", "");
    const groups = groupByQuadrant(m).filter((g) => g.people.length);
    if (!groups.length) lines.push(RATE_TO_PLAN, "");
    for (const g of groups) {
      lines.push(`### ${g.label} (${g.where.toLowerCase()})`, "");
      lines.push(`${g.approach} How often: ${g.frequency.toLowerCase()}.`, "");
      for (const p of g.people) lines.push(`- ${mdCell(p.label)}${isRisk(p) ? " (resistant, high influence)" : ""}`);
      lines.push("");
    }
    const r = risks(m);
    if (r.length) {
      lines.push("## Watch closely", "");
      lines.push(WATCH_TEXT, "");
      for (const p of r) lines.push(`- ${mdCell(p.label)}${p.notes.trim() ? `: ${mdCell(p.notes)}` : ""}`);
      lines.push("");
    }
    return lines.join("\n");
  }

  // ---------------------------------------------------------------------------
  // Copy formatted: the same table and plan as the Markdown, as an HTML
  // fragment for Word, Outlook, Confluence, Jira or Teams, and as plain text
  // whose table rows are tab-separated, so Excel pastes them into columns.
  // Every piece of text goes through escapeHTML; nothing typed is ever HTML.

  const QUADRANT_COLOURS = { manage: "#FCEDEB", satisfied: "#FFF6DC", informed: "#EEF3FA", monitor: "#F4F6F9", unrated: "#FFFFFF" };
  const COPY_COLUMNS = ["#", "Stakeholder", "Influence", "Interest", "Attitude", "Quadrant", "How often", "Notes"];

  function escapeHTML(value) {
    return text(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function toHTML(map) {
    const m = normalize(map);
    const cell = "border:1px solid #BFC6D1;padding:4px 8px;text-align:left;vertical-align:top";
    const out = [`<h2>Stakeholder map${m.name.trim() ? `: ${escapeHTML(m.name.trim())}` : ""}</h2>`];
    const rows = exportRows(m);
    if (!rows.length) {
      out.push("<p>No stakeholders yet.</p>");
      return out.join("\n");
    }
    out.push('<table style="border-collapse:collapse">');
    out.push(`<thead><tr>${COPY_COLUMNS.map((c) => `<th style="${cell};background:#F4F6F9;font-weight:bold">${escapeHTML(c)}</th>`).join("")}</tr></thead>`);
    out.push("<tbody>");
    for (const r of rows) {
      const name = `${escapeHTML(r.label)}${r.risk ? " <strong>(watch)</strong>" : ""}`;
      const cells = [String(r.index + 1), name, escapeHTML(scoreText(r.influence)), escapeHTML(scoreText(r.interest)), escapeHTML(r.attitude), null, escapeHTML(r.frequency), escapeHTML(r.notes)];
      const tds = cells.map((c, i) => (i === 5
        ? `<td style="${cell};background:${QUADRANT_COLOURS[r.quadrantId]}">${escapeHTML(r.quadrant)}</td>`
        : `<td style="${cell}">${c}</td>`));
      out.push(`<tr>${tds.join("")}</tr>`);
    }
    out.push("</tbody>", "</table>");
    const waiting = unratedLine(m);
    if (waiting) out.push(`<p>${escapeHTML(waiting)}</p>`);
    out.push("<h3>Engagement plan</h3>");
    const groups = groupByQuadrant(m).filter((g) => g.people.length);
    if (!groups.length) out.push(`<p>${escapeHTML(RATE_TO_PLAN)}</p>`);
    for (const g of groups) {
      out.push(`<h4>${escapeHTML(g.label)} (${escapeHTML(g.where.toLowerCase())})</h4>`);
      out.push(`<p>${escapeHTML(g.approach)} <strong>How often:</strong> ${escapeHTML(g.frequency.toLowerCase())}.</p>`);
      out.push(`<ul>${g.people.map((p) => `<li>${escapeHTML(p.label)}${isRisk(p) ? " <strong>(resistant, high influence)</strong>" : ""}</li>`).join("")}</ul>`);
    }
    const r = risks(m);
    if (r.length) {
      out.push("<h3>Watch closely</h3>", `<p>${escapeHTML(WATCH_TEXT)}</p>`);
      out.push(`<ul>${r.map((p) => `<li><strong>${escapeHTML(p.label)}</strong>${p.notes.trim() ? `: ${escapeHTML(p.notes.trim())}` : ""}</li>`).join("")}</ul>`);
    }
    return out.join("\n");
  }

  // A cell for tab-separated text: tabs and line breaks would split it.
  function tsvCell(value) {
    return text(value).replace(/[\t\r\n]+/g, " ").trim();
  }

  function toPlainText(map) {
    const m = normalize(map);
    const lines = [`Stakeholder map${m.name.trim() ? `: ${tsvCell(m.name)}` : ""}`, ""];
    const rows = exportRows(m);
    if (!rows.length) {
      lines.push("No stakeholders yet.");
      return lines.join("\n");
    }
    lines.push(COPY_COLUMNS.join("\t"));
    for (const r of rows) {
      lines.push([r.index + 1, `${r.label}${r.risk ? " (watch)" : ""}`, scoreText(r.influence), scoreText(r.interest), r.attitude, r.quadrant, r.frequency, r.notes].map(tsvCell).join("\t"));
    }
    const waiting = unratedLine(m);
    if (waiting) lines.push("", tsvCell(waiting));
    lines.push("", "Engagement plan");
    const groups = groupByQuadrant(m).filter((g) => g.people.length);
    if (!groups.length) lines.push(RATE_TO_PLAN);
    for (const g of groups) {
      lines.push("", `${g.label} (${g.where.toLowerCase()})`, `${g.approach} How often: ${g.frequency.toLowerCase()}.`);
      for (const p of g.people) lines.push(`- ${tsvCell(p.label)}${isRisk(p) ? " (resistant, high influence)" : ""}`);
    }
    const r = risks(m);
    if (r.length) {
      lines.push("", "Watch closely", WATCH_TEXT);
      for (const p of r) lines.push(`- ${tsvCell(p.label)}${p.notes.trim() ? `: ${tsvCell(p.notes)}` : ""}`);
    }
    return lines.join("\n");
  }

  function slug(value) {
    return text(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  // ---------------------------------------------------------------------------
  // Projects (../shared/workspace.js): the line under the tool's name on My
  // workspace, the things a comment can be about, and the project pack.

  // "8 stakeholders, 1 to watch, 2 not rated yet", at most 60 characters.
  function workSummary(map) {
    const listed = listedPeople(map);
    if (!listed.length) return "No stakeholders yet";
    const rated = listed.filter(isRated);
    const parts = [listed.length === 1 ? "1 stakeholder" : `${listed.length} stakeholders`];
    const watch = rated.filter(isRisk).length;
    if (watch) parts.push(`${watch} to watch`);
    if (listed.length > rated.length) parts.push(`${listed.length - rated.length} not rated yet`);
    return parts.join(", ").slice(0, 60);
  }

  // One item per person in the exports. The id comes from the name, so a
  // comment stays with its person when rows move; a row with no name uses
  // its number. A repeated name gets "#2", "#3".
  function commentItems(map) {
    const seen = new Map();
    return listedPeople(map).map((p) => {
      const name = p.name.replace(/\s+/g, " ").trim().toLowerCase();
      const base = name ? `person:${name}` : `row:${p.index + 1}`;
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return { id: n > 1 ? `${base}#${n}` : base, label: p.label, index: p.index };
    });
  }

  // The Markdown for the project pack: the export without its top heading,
  // one level down, so it sits under the tool's own heading.
  function packMarkdown(map) {
    const m = normalize(map);
    if (!listedPeople(m).length) return "No stakeholders yet.\n";
    const lines = toMarkdown(m).split("\n").slice(1);
    while (lines.length && !lines[0].trim()) lines.shift();
    const body = lines.map((l) => (l.startsWith("### ") ? `#${l}` : l.startsWith("## ") ? `#${l}` : l));
    return [`${workSummary(m)}.`, ""].concat(body).join("\n").trimEnd() + "\n";
  }

  // ---------------------------------------------------------------------------
  // Importing rows pasted from a spreadsheet, Jira or Azure DevOps, or opened
  // from a CSV file (the panel itself is ../shared/import.js). This tool's
  // own CSV export reads back in: Stakeholder, Influence, Interest, Attitude
  // and Notes are picked up, and the worked-out columns are left alone.
  //
  // The order of the aliases matters: a lone "Role" column is the name (the
  // tool asks for a name or a role), and only goes to Role when a Name column
  // is there too.
  const IMPORT_FIELDS = [
    { key: "name", label: "Name", required: true, aliases: ["role", "stakeholder", "name or role", "full name", "person", "who", "title", "summary"] },
    { key: "role", label: "Role or team", aliases: ["job title", "position", "department", "team", "role"] },
    { key: "influence", label: "Influence", aliases: ["power", "influence score", "authority"] },
    { key: "interest", label: "Interest", aliases: ["interest score", "concern", "stake"] },
    { key: "attitude", label: "Attitude", aliases: ["stance", "support", "sentiment", "attitude to the change"] },
    { key: "notes", label: "Notes", aliases: ["description", "details"] },
  ];

  // Words people use for how someone feels about the work, mapped to the
  // tool's three attitudes. Anything else counts as neutral.
  const ATTITUDE_WORDS = {
    supportive: ["supportive", "support", "supports", "supporter", "champion", "advocate", "ally", "positive", "for", "in favour", "in favor",
      "favourable", "favorable", "keen", "enthusiastic", "backer", "pro", "+", "++"],
    neutral: ["neutral", "unknown", "undecided", "unsure", "mixed", "indifferent", "on the fence", "0", "?", "n/a"],
    resistant: ["resistant", "resists", "resisting", "resistance", "against", "blocker", "blocking", "negative", "opposed", "opposes", "opponent",
      "detractor", "sceptic", "skeptic", "sceptical", "skeptical", "hostile", "critic", "unhappy", "con", "-", "--", "–"],
  };
  const ATTITUDE_OF = {};
  for (const [a, words] of Object.entries(ATTITUDE_WORDS)) for (const w of words) ATTITUDE_OF[w] = a;

  // "Champion" -> supportive, "Blocker (budget)" -> resistant, "Not keen"
  // -> resistant, "" -> neutral. Short words such as "for" and "pro" count
  // only on their own, so "Waiting for the budget" stays neutral.
  function readAttitude(value) {
    const v = text(value).trim().toLowerCase().replace(/\s+/g, " ");
    if (!v) return "neutral";
    if (ATTITUDE_OF[v]) return ATTITUDE_OF[v];
    const words = v.split(/[^a-z]+/).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      const two = i + 1 < words.length ? ATTITUDE_OF[`${words[i]} ${words[i + 1]}`] : undefined;
      const one = words[i].length >= 4 ? ATTITUDE_OF[words[i]] : undefined;
      const found = two || one;
      if (!found) continue;
      // "Not supportive" leans against; "not against" says nothing either way.
      if (words[i - 1] === "not" || words[i - 1] === "no") return found === "supportive" ? "resistant" : "neutral";
      return found;
    }
    return "neutral";
  }

  // Our CSV exports put an apostrophe before a value that starts like a
  // formula; reading it back takes the apostrophe off again.
  function unguard(value) {
    const s = text(value).trim();
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // One imported row as a person. readLevel is AvinashImport.readLevel (it
  // reads 4, "High", "80%" and the like); without it, plain numbers count.
  function personFromRecord(record, readLevel) {
    const r = record && typeof record === "object" ? record : {};
    const level = (v) => {
      const s = unguard(v);
      if (!s) return null;
      return typeof readLevel === "function" ? readLevel(s, MAX) : scoreOf(s);
    };
    const oneLine = (v) => unguard(v).replace(/\s+/g, " ").trim();
    const role = oneLine(r.role);
    const name = oneLine(r.name) || role;
    const notes = oneLine(r.notes);
    const extra = role && role !== name ? role : "";
    return normalizePerson({
      name,
      influence: level(r.influence),
      interest: level(r.interest),
      attitude: readAttitude(unguard(r.attitude)),
      notes: extra && notes ? `${extra.replace(/[.;:,]$/, "")}. ${notes}` : extra || notes,
    });
  }

  // mode "add" puts the rows after the people already there; "replace" makes
  // them the whole list. The project name stays either way.
  function importPeople(map, records, mode, readLevel) {
    const base = normalize(map);
    const people = (Array.isArray(records) ? records : []).map((r) => personFromRecord(r, readLevel)).filter((p) => !isEmptyPerson(p));
    const next = { name: base.name, people: mode === "replace" ? people : base.people.concat(people) };
    return { map: next, added: people.length, unrated: people.filter((p) => !isRated(p)).length };
  }

  // ---------------------------------------------------------------------------
  // Hand-offs to other tools (see ../shared/handoff.js)

  const HANDOFF_FROM = "stakeholder-map";
  const HANDOFF_TARGETS = {
    "raci-chart": { button: "Use them as roles in RACI Chart Maker →", noun: "role" },
    "interview-questions": { button: "Plan an interview with them →", noun: "attendee" },
  };

  // The people with a name, in table order, each once. Rows still called
  // "Stakeholder 3" because nobody named them are left out.
  function namedPeople(map) {
    const seen = new Set();
    const out = [];
    for (const p of normalize(map).people) {
      const n = p.name.replace(/\s+/g, " ").trim();
      const k = n.toLowerCase();
      if (!n || seen.has(k)) continue;
      seen.add(k);
      out.push(n);
    }
    return out;
  }

  // The payload for AvinashHandoff.send, or null when nobody has a name.
  // Both targets take one name per line.
  function handoffPayload(map, to) {
    const target = HANDOFF_TARGETS[to];
    const names = namedPeople(map);
    if (!target || !names.length) return null;
    const noun = names.length === 1 ? target.noun : `${target.noun}s`;
    return { from: HANDOFF_FROM, to, label: `${names.length} ${noun}`, format: "lines", text: names.join("\n"), data: null };
  }

  return {
    MIN, MAX, HIGH, ATTITUDES, ATTITUDE_LABELS, QUADRANTS, SCORE_WORDS, NOT_RATED, UNNAMED,
    blankPerson, blankMap, clampScore, scoreOf, scoreLabel, normalizeAttitude, normalizePerson, normalize,
    isRated, isHigh, quadrantId, quadrantOf, isRisk, displayName, isEmptyPerson, listedPeople, activePeople,
    unratedPeople, rowStatus, groupByQuadrant, risks, summary, layout, gridKey, describePerson,
    csvCell, toCSV, mdCell, toMarkdown, escapeHTML, toHTML, tsvCell, toPlainText, slug,
    workSummary, commentItems, packMarkdown,
    IMPORT_FIELDS, readAttitude, unguard, personFromRecord, importPeople,
    HANDOFF_FROM, HANDOFF_TARGETS, namedPeople, handoffPayload,
  };
});
