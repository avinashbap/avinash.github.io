/*
 * The sprint capacity model, the hours and points forecast, the warnings,
 * the exports and saving in this browser. Pure functions with no DOM.
 *
 * A plan is:
 *   { name: "", days: 10, normalDays: 10, meetingHours: 6, lowCapacity: 70,
 *     members: [{ name: "Sam", role: "Developer", availability: 80, daysOff: 1, hoursPerDay: 8 }],
 *     velocity: [30, 34, 28],            // last sprints, in points; may be blank
 *     stories: [{ name: "Order history page", points: 5 }] }
 *
 * For each person:
 *   days present  = sprint days - days off (never below 0)
 *   hours present = days present x hours per day
 *   meetings      = meeting hours per sprint, scaled by the share of days present
 *   available     = (hours present - meetings) x availability %
 * "Normal" is the same team in a sprint of normalDays (the usual length)
 * with no days off. The points forecast is the
 * average velocity x (this sprint's hours / normal hours), and the range uses
 * the lowest and highest past sprints the same way.
 *
 * Planned stories can be pasted, opened from a CSV or sent by another tool,
 * read with ../shared/import.js:
 *   STORY_FIELDS, importStories(plan, records, mode)
 *   fromHandoff(saved, payload)   a "Story,Points" CSV sent by another tool,
 *                                 such as Prioritization
 *
 * Projects (see ../shared/workspace.js): workInfo(plan) is the title and
 * summary for My workspace, commentItems(plan) the people and planned
 * stories a comment can be about, and pack(saved) the plan for the project
 * pack.
 *
 * Runs in the browser (window.Capacity) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Capacity = Object.assign(root.Capacity || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DEFAULTS = { days: 10, hoursPerDay: 8, availability: 80, meetingHours: 6, lowCapacity: 70 };
  const LIMITS = { days: 60, hoursPerDay: 24, meetingHours: 400, points: 10000 };
  const MAX_MEMBERS = 50;
  const MAX_STORIES = 200;
  const VELOCITY_SPRINTS = 3;

  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key("sprint-capacity") : "avinashba.sprint-capacity.v1";
  const BACKUP_KEY = STORAGE_KEY + ".backup";
  const STORAGE_VERSION = 1;

  // ---------------------------------------------------------------------------
  // Model

  function blankMember() {
    return { name: "", role: "", availability: DEFAULTS.availability, daysOff: 0, hoursPerDay: DEFAULTS.hoursPerDay };
  }

  function blankPlan() {
    return {
      name: "",
      days: DEFAULTS.days,
      normalDays: DEFAULTS.days,
      meetingHours: DEFAULTS.meetingHours,
      lowCapacity: DEFAULTS.lowCapacity,
      members: [blankMember()],
      velocity: ["", "", ""],
      stories: [],
    };
  }

  // Reads a number typed by a person: "8", " 80% ", "1,500" (a thousands
  // comma) or "1,5" (a decimal comma: exactly one comma with 1 or 2 digits
  // after it). Blank gives null; anything else that isn't a number gives NaN.
  function readNumber(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
    let s = String(value == null ? "" : value).replace(/\s+/g, "").replace(/%$/, "");
    if (s === "") return null;
    if (/^[-+]?\d*,\d{1,2}$/.test(s)) s = s.replace(",", ".");
    else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }

  // Reads one typed field. Blank or text gives the fallback, and values are
  // kept between min and max. kind says when the number used isn't the one
  // typed ("blank", "invalid", "low" or "high"), so the page can say so
  // instead of changing it quietly.
  function readField(value, fallback, min, max) {
    const n = readNumber(value);
    if (n === null) return { value: fallback, kind: "blank" };
    if (Number.isNaN(n)) return { value: fallback, kind: "invalid" };
    if (n < min) return { value: min, kind: "low" };
    if (n > max) return { value: max, kind: "high" };
    return { value: n, kind: "" };
  }

  function num(value, fallback, min, max) {
    return readField(value, fallback, min, max).value;
  }

  // Like num, but blank stays blank (for velocity and story points).
  function optional(value, max) {
    if (value === "" || value === null || value === undefined) return "";
    const n = num(value, NaN, 0, max);
    return Number.isFinite(n) ? n : "";
  }

  function text(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 120);
  }

  function normalizeMember(m) {
    const x = isObject(m) ? m : {};
    return {
      name: text(x.name),
      role: text(x.role),
      availability: num(x.availability, DEFAULTS.availability, 0, 100),
      daysOff: num(x.daysOff, 0, 0, LIMITS.days),
      hoursPerDay: num(x.hoursPerDay, DEFAULTS.hoursPerDay, 0, LIMITS.hoursPerDay),
    };
  }

  function normalize(plan) {
    const p = isObject(plan) ? plan : {};
    const members = (Array.isArray(p.members) ? p.members : []).slice(0, MAX_MEMBERS).map(normalizeMember);
    const velocity = (Array.isArray(p.velocity) ? p.velocity : []).slice(0, VELOCITY_SPRINTS).map((v) => optional(v, LIMITS.points));
    while (velocity.length < VELOCITY_SPRINTS) velocity.push("");
    const stories = (Array.isArray(p.stories) ? p.stories : []).slice(0, MAX_STORIES)
      .map((s) => ({ name: text(isObject(s) ? s.name : ""), points: optional(isObject(s) ? s.points : "", LIMITS.points) }));
    const days = num(p.days, DEFAULTS.days, 0, LIMITS.days);
    return {
      name: text(p.name),
      days,
      normalDays: num(p.normalDays, days, 0, LIMITS.days),
      meetingHours: num(p.meetingHours, 0, 0, LIMITS.meetingHours),
      lowCapacity: num(p.lowCapacity, DEFAULTS.lowCapacity, 0, 100),
      members: members.length ? members : [blankMember()],
      velocity,
      stories,
    };
  }

  function addMember(plan) {
    const p = normalize(plan);
    if (p.members.length < MAX_MEMBERS) p.members.push(blankMember());
    return p;
  }

  function removeMember(plan, i) {
    const p = normalize(plan);
    p.members.splice(i, 1);
    return normalize(p);
  }

  function moveMember(plan, i, by) {
    const p = normalize(plan);
    const j = i + by;
    if (i < 0 || j < 0 || i >= p.members.length || j >= p.members.length) return p;
    [p.members[i], p.members[j]] = [p.members[j], p.members[i]];
    return p;
  }

  function addStory(plan) {
    const p = normalize(plan);
    if (p.stories.length < MAX_STORIES) p.stories.push({ name: "", points: "" });
    return p;
  }

  function removeStory(plan, i) {
    const p = normalize(plan);
    p.stories.splice(i, 1);
    return p;
  }

  function memberLabel(m, i) {
    return m.name || `Person ${i + 1}`;
  }

  function storyLabel(s, i) {
    return s.name || `Story ${i + 1}`;
  }

  const VELOCITY_LABELS = ["three sprints ago", "two sprints ago", "last sprint"];

  // The fields where the number used isn't the one typed: left blank, not a
  // number, or out of range. Reads the plan as typed, before normalize.
  // Each note has the id of its input on the page (id), a short hint to show
  // next to it, and a title and text for the warnings. Days off and meeting
  // hours may be left blank: blank means none. A field that's missing from
  // the plan altogether isn't noted.
  function inputNotes(plan) {
    const p = isObject(plan) ? plan : {};
    const out = [];
    const check = (id, label, go, value, fallback, min, max, opts) => {
      const o = opts || {};
      // A field that isn't there at all (older saved work) isn't a typed blank.
      if (value === undefined || value === null) return;
      if (o.blankOk && isBlank(value)) return;
      const r = readField(value, fallback, min, max);
      if (!r.kind) return;
      const used = r.value === "" ? "" : fmt(r.value);
      const typed = text(value);
      let hint;
      let title;
      if (r.kind === "blank") {
        hint = o.blankHint || `Blank, so using ${used}`;
        title = `${label} is blank`;
      } else if (r.kind === "invalid") {
        hint = o.leftOut ? "Not a number, so it's left out" : `Not a number, so using ${used}`;
        title = `${label} “${typed}” isn't a number`;
      } else {
        hint = `${r.kind === "low" ? "Below" : "Above"} ${fmt(r.kind === "low" ? min : max)}, so using ${used}`;
        title = `${label} is ${r.kind === "low" ? "below" : "above"} ${fmt(r.kind === "low" ? min : max)}`;
      }
      const textValue = o.leftOut && r.kind === "invalid" ? "It's left out of the forecast until you type a number."
        : r.kind === "blank" || r.kind === "invalid" ? `${hint}. Type a number to use your own.`
        : `${hint}.`;
      out.push({ id, kind: r.kind, label, hint, title, text: textValue, fix: { id, label: go } });
    };
    const days = num(p.days, DEFAULTS.days, 0, LIMITS.days);
    check("days", "Working days this sprint", "working days this sprint", p.days, DEFAULTS.days, 0, LIMITS.days);
    check("normal-days", "Working days in a normal sprint", "working days in a normal sprint", p.normalDays, days, 0, LIMITS.days,
      { blankHint: `Blank, so using this sprint's ${fmt(days)}` });
    check("meetings", "Meeting hours per person", "meeting hours", p.meetingHours, 0, 0, LIMITS.meetingHours, { blankOk: true });
    check("low", "Warn below this % of normal", "the warning level", p.lowCapacity, DEFAULTS.lowCapacity, 0, 100);
    (Array.isArray(p.members) ? p.members : []).slice(0, MAX_MEMBERS).forEach((raw, i) => {
      const m = isObject(raw) ? raw : {};
      const who = memberLabel({ name: text(m.name) }, i);
      check(`member-${i}-availability`, `${who}'s availability`, `${who}'s availability`, m.availability, DEFAULTS.availability, 0, 100);
      check(`member-${i}-daysOff`, `${who}'s days off`, `${who}'s days off`, m.daysOff, 0, 0, LIMITS.days, { blankOk: true });
      check(`member-${i}-hoursPerDay`, `${who}'s hours per day`, `${who}'s hours per day`, m.hoursPerDay, DEFAULTS.hoursPerDay, 0, LIMITS.hoursPerDay);
    });
    (Array.isArray(p.velocity) ? p.velocity : []).slice(0, VELOCITY_SPRINTS).forEach((v, i) => {
      check(`v${i}`, `Velocity ${VELOCITY_LABELS[i]}`, `the velocity ${VELOCITY_LABELS[i]}`, v, "", 0, LIMITS.points, { blankOk: true, leftOut: true });
    });
    (Array.isArray(p.stories) ? p.stories : []).slice(0, MAX_STORIES).forEach((raw, i) => {
      const st = isObject(raw) ? raw : {};
      const label = storyLabel({ name: text(st.name) }, i);
      check(`story-${i}-points`, `Points for ${label}`, `the points for ${label}`, st.points, "", 0, LIMITS.points, { blankOk: true, leftOut: true });
    });
    return out;
  }

  function isBlank(v) {
    return v === "" || v === null || v === undefined || String(v).trim() === "";
  }

  // ---------------------------------------------------------------------------
  // Hours

  function memberHours(member, days, meetingHours, ignoreDaysOff) {
    const m = normalizeMember(member);
    const sprintDays = num(days, DEFAULTS.days, 0, LIMITS.days);
    const meetings = num(meetingHours, 0, 0, LIMITS.meetingHours);
    const off = ignoreDaysOff ? 0 : Math.min(m.daysOff, sprintDays);
    const present = sprintDays - off;
    const share = sprintDays > 0 ? present / sprintDays : 0;
    const gross = present * m.hoursPerDay;
    const meetingShare = meetings * share;
    const focus = Math.max(0, gross - meetingShare);
    const available = focus * (m.availability / 100);
    return { present, gross, meetings: meetingShare, available: round(available, 1) };
  }

  function velocityStats(velocity) {
    const values = (Array.isArray(velocity) ? velocity : []).filter((v) => typeof v === "number" && Number.isFinite(v));
    if (!values.length) return null;
    const sum = values.reduce((a, b) => a + b, 0);
    return { count: values.length, average: sum / values.length, low: Math.min(...values), high: Math.max(...values) };
  }

  function plannedPoints(stories) {
    return (Array.isArray(stories) ? stories : []).reduce((a, s) => a + (typeof s.points === "number" ? s.points : 0), 0);
  }

  // ---------------------------------------------------------------------------
  // Forecast and warnings

  function forecast(plan) {
    const notes = inputNotes(plan);
    const p = normalize(plan);
    const people = p.members.map((m, i) => {
      const now = memberHours(m, p.days, p.meetingHours, false);
      const normal = memberHours(m, p.normalDays, p.meetingHours, true);
      return { label: memberLabel(m, i), role: m.role, ...now, normal: normal.available };
    });
    const total = round(people.reduce((a, x) => a + x.available, 0), 1);
    const normal = round(people.reduce((a, x) => a + x.normal, 0), 1);
    const ratio = normal > 0 ? total / normal : 0;
    const stats = velocityStats(p.velocity);
    const points = stats
      ? { average: stats.average, expected: round(stats.average * ratio, 0), low: round(stats.low * ratio, 0), high: round(stats.high * ratio, 0), sprints: stats.count }
      : null;
    const planned = plannedPoints(p.stories);
    const counted = p.stories.some((s) => s.points !== "");
    const result = { people, total, normal, ratio, percent: round(ratio * 100, 0), points, planned, hasStories: counted, notes };
    result.warnings = warnings(p, result);
    return result;
  }

  function warnings(p, r) {
    const out = [];
    // fix names the input to go to: { id, label } where label follows "Go to".
    const add = (level, kind, title, textValue, fix) => out.push({ level, kind, title, text: textValue, fix: fix || null });
    for (const n of r.notes || []) add("warning", "input", n.title, n.text, n.fix);
    if (p.days <= 0) add("error", "no-days", "The sprint has no working days", "Enter how many working days the sprint has, for example 10 for two weeks.", { id: "days", label: "working days this sprint" });
    r.people.forEach((x, i) => {
      const m = p.members[i];
      if (p.days > 0 && x.available <= 0) {
        const [why, field, what] = m.daysOff >= p.days ? ["is off for the whole sprint", `member-${i}-daysOff`, `${x.label}'s days off`]
          : m.availability === 0 ? ["has 0% availability", `member-${i}-availability`, `${x.label}'s availability`]
          : m.hoursPerDay === 0 ? ["has 0 hours per day", `member-${i}-hoursPerDay`, `${x.label}'s hours per day`]
          : ["has no hours left after meetings", "meetings", "meeting hours"];
        add("warning", "zero", `${x.label} has no hours this sprint`, `${x.label} ${why}. Check this is right, and don't plan work that only they can do.`, { id: field, label: what });
      } else if (m.daysOff > p.days) {
        add("info", "too-many-off", `${x.label} has more days off than the sprint has days`, `Counted as off for the whole sprint (${fmt(p.days)} days).`, { id: `member-${i}-daysOff`, label: `${x.label}'s days off` });
      }
    });
    const blankVelocity = Math.max(0, p.velocity.findIndex((v) => v === ""));
    if (r.normal > 0 && r.ratio * 100 < p.lowCapacity) {
      add("warning", "low", `Capacity is ${r.percent}% of normal`, `That's below ${fmt(p.lowCapacity)}%. Plan less than usual, and say early which work will move to the next sprint.`);
    }
    const velocityFix = { id: `v${blankVelocity}`, label: "past velocity" };
    if (!r.points) add("info", "no-velocity", "No past velocity yet", "Add the points finished in the last few sprints to get a points forecast. Until then, plan by hours.", velocityFix);
    else if (r.points.sprints < VELOCITY_SPRINTS) add("info", "short-history", `Based on ${r.points.sprints === 1 ? "1 past sprint" : `${r.points.sprints} past sprints`}`, "With fewer than 3 sprints the forecast is a rough guide.", velocityFix);
    if (r.points && r.hasStories) {
      const storyFix = { id: "story-0-points", label: "the planned stories" };
      if (r.planned > r.points.high) add("error", "over", `Planned ${fmt(r.planned)} points, above the top of the range (${r.points.high})`, "The team has never finished this much with this capacity. Take some stories out or agree what can slip.", storyFix);
      else if (r.planned > r.points.expected) add("warning", "stretch", `Planned ${fmt(r.planned)} points, above the forecast of ${r.points.expected}`, "It fits inside the range, so it's possible, but it's a stretch. Agree which stories go first.", storyFix);
    }
    return out;
  }

  function summaryLine(r) {
    const hours = `${fmt(r.total)} hours (${r.percent}% of normal)`;
    if (!r.points) return `${hours}. Add past velocity for a points forecast.`;
    return `${hours}. Forecast ${r.points.expected} points, range ${r.points.low}–${r.points.high}.`;
  }

  // ---------------------------------------------------------------------------
  // Exports

  // The capacity summary as short lines, for the Markdown and formatted copies.
  function summaryItems(p, r) {
    const items = [
      `Sprint length: ${fmt(p.days)} working days (a normal sprint has ${fmt(p.normalDays)})`,
      `Meetings per person: ${fmt(p.meetingHours)} hours per sprint`,
      `Available hours: ${fmt(r.total)} (${r.percent}% of a normal sprint's ${fmt(r.normal)})`,
    ];
    if (r.points) items.push(`Points forecast: ${r.points.expected} (range ${r.points.low}–${r.points.high}, from an average velocity of ${fmt(round(r.points.average, 1))})`);
    if (r.hasStories) items.push(`Planned: ${fmt(r.planned)} points`);
    return items;
  }

  // The export is read from the plan as typed, so its warnings say when a
  // blank or odd value was replaced. options: level (the name's heading
  // level, default 1; Warnings goes one below it) and title (false leaves
  // the name out, for the project pack).
  function toMarkdown(plan, options) {
    const r = forecast(plan);
    const p = normalize(plan);
    const o = isObject(options) ? options : {};
    const level = Number.isInteger(o.level) && o.level >= 1 && o.level <= 5 ? o.level : 1;
    const lines = o.title === false ? [] : [`${"#".repeat(level)} ${mdCell(p.name || "Sprint capacity")}`, ""];
    for (const item of summaryItems(p, r)) lines.push(`- ${item}`);
    lines.push("", "| Person | Role | Availability | Days off | Hours per day | Available hours |", "| --- | --- | ---: | ---: | ---: | ---: |");
    p.members.forEach((m, i) => lines.push(`| ${mdCell(memberLabel(m, i))} | ${mdCell(m.role)} | ${fmt(m.availability)}% | ${fmt(m.daysOff)} | ${fmt(m.hoursPerDay)} | ${fmt(r.people[i].available)} |`));
    lines.push(`| **Total** | | | | | **${fmt(r.total)}** |`);
    if (r.hasStories) {
      lines.push("", "| Story | Points |", "| --- | ---: |");
      p.stories.forEach((s, i) => lines.push(`| ${mdCell(storyLabel(s, i))} | ${s.points === "" ? "" : fmt(s.points)} |`));
    }
    if (r.warnings.length) {
      lines.push("", `${"#".repeat(level + 1)} Warnings`, "");
      for (const w of r.warnings) lines.push(`- **${mdCell(w.title)}.** ${mdCell(w.text)}`);
    }
    return lines.join("\n") + "\n";
  }

  // The rows of the CSV and of the tab-separated copy: the team, the totals,
  // the forecast and the planned stories.
  function exportRows(plan) {
    const p = normalize(plan);
    const r = forecast(p);
    const rows = [["Person", "Role", "Availability %", "Days off", "Hours per day", "Available hours"]];
    p.members.forEach((m, i) => rows.push([memberLabel(m, i), m.role, m.availability, m.daysOff, m.hoursPerDay, r.people[i].available]));
    rows.push(["Total", "", "", "", "", r.total]);
    rows.push([]);
    rows.push(["Normal hours", r.normal]);
    rows.push(["Capacity % of normal", r.percent]);
    if (r.points) {
      rows.push(["Forecast points", r.points.expected]);
      rows.push(["Lowest", r.points.low]);
      rows.push(["Highest", r.points.high]);
    }
    if (r.hasStories) {
      rows.push([]);
      rows.push(["Story", "Points"]);
      p.stories.forEach((s, i) => rows.push([storyLabel(s, i), s.points]));
      rows.push(["Planned total", r.planned]);
    }
    return rows;
  }

  function toCSV(plan) {
    return exportRows(plan).map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // Tab-separated rows, so a paste into Excel fills the columns.
  function toTSV(plan) {
    return exportRows(plan).map((row) => row.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
  }

  function tsvCell(v) {
    let s = String(v).replace(/[\t\r\n]+/g, " ");
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return s;
  }

  // A self-contained HTML fragment for pasting into Word, Outlook,
  // Confluence, Jira or Teams: the heading, the summary, the team table, the
  // planned stories and the warnings. Every piece of text is escaped.
  function toHTML(plan) {
    const r = forecast(plan);
    const p = normalize(plan);
    const T = 'style="border-collapse:collapse"';
    const cell = "border:1px solid #999;padding:4px 8px;vertical-align:top;";
    const th = (v, right) => `<th style="${cell}background:#eef2f7;text-align:${right ? "right" : "left"}">${esc(v)}</th>`;
    const td = (v, right, bold) => `<td style="${cell}text-align:${right ? "right" : "left"}">${bold ? `<strong>${esc(v)}</strong>` : esc(v)}</td>`;
    const out = [`<h2>${esc(p.name || "Sprint capacity")}</h2>`];
    out.push(`<ul>${summaryItems(p, r).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`);
    out.push(`<table ${T}><thead><tr>${th("Person")}${th("Role")}${th("Availability %", true)}${th("Days off", true)}${th("Hours per day", true)}${th("Available hours", true)}</tr></thead><tbody>`);
    p.members.forEach((m, i) => out.push(`<tr>${td(memberLabel(m, i))}${td(m.role)}${td(`${fmt(m.availability)}%`, true)}${td(fmt(m.daysOff), true)}${td(fmt(m.hoursPerDay), true)}${td(fmt(r.people[i].available), true)}</tr>`));
    out.push(`<tr>${td("Total", false, true)}${td("")}${td("", true)}${td("", true)}${td("", true)}${td(fmt(r.total), true, true)}</tr></tbody></table>`);
    if (r.hasStories) {
      out.push(`<h3>Planned stories</h3><table ${T}><thead><tr>${th("Story")}${th("Points", true)}</tr></thead><tbody>`);
      p.stories.forEach((s, i) => out.push(`<tr>${td(storyLabel(s, i))}${td(s.points === "" ? "" : fmt(s.points), true)}</tr>`));
      out.push(`<tr>${td("Planned total", false, true)}${td(fmt(r.planned), true, true)}</tr></tbody></table>`);
    }
    if (r.warnings.length) {
      out.push(`<h3>Warnings</h3><ul>${r.warnings.map((w) => `<li><strong>${esc(w.title)}.</strong> ${esc(w.text)}</li>`).join("")}</ul>`);
    }
    return out.join("");
  }

  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function mdCell(v) {
    return String(v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  }

  // ---------------------------------------------------------------------------
  // Importing planned stories

  const TOOL_ID = "sprint-capacity";

  // The columns the import panel looks for: Jira's Summary and Story Points
  // (or Story point estimate), Azure DevOps's Title and Story Points,
  // Effort or Size.
  const STORY_FIELDS = [
    { key: "title", label: "Story", required: true, aliases: ["story", "backlog item", "work item"] },
    { key: "points", label: "Points", aliases: ["points", "story points", "sp"] },
  ];

  // The CSV export puts an apostrophe before a value starting with =, +, -
  // or @, so a spreadsheet doesn't run it. Reading the CSV back takes it off.
  function unguard(v) {
    const s = String(v == null ? "" : v);
    return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
  }

  // Adds records ({ title, points }) to the planned stories, or replaces
  // them. Only the stories change: the sprint, team and velocity stay as
  // they were typed. Add never removes a story, only empty rows. A total
  // row, such as the export's "Planned total", isn't a story. Returns
  // { plan, added, dropped, badPoints }: rows that didn't fit, and stories
  // whose points weren't a number (left blank).
  function importStories(plan, records, mode) {
    const p = isObject(plan) ? plan : blankPlan();
    const current = Array.isArray(p.stories) ? p.stories.filter((s) => isObject(s) && (text(s.name) || !isBlank(s.points))) : [];
    const stories = mode === "replace" ? [] : current.slice();
    const res = { added: 0, dropped: 0, badPoints: 0 };
    for (const rec of Array.isArray(records) ? records : []) {
      if (!isObject(rec)) continue;
      const name = text(unguard(rec.title));
      if (!name || /^(planned )?total$/i.test(name)) continue;
      if (stories.length >= MAX_STORIES) {
        res.dropped++;
        continue;
      }
      const raw = unguard(rec.points).trim();
      const n = readNumber(raw);
      let points = "";
      if (n === null) points = "";
      else if (Number.isNaN(n) || n < 0) res.badPoints++;
      else points = Math.min(n, LIMITS.points);
      stories.push({ name, points });
      res.added++;
    }
    return { plan: { ...p, stories }, ...res };
  }

  // What an import did besides adding stories, as sentences for the page.
  function importNotes(res) {
    const out = [];
    if (res.badPoints) out.push(`${res.badPoints === 1 ? "1 story's points weren't" : `${res.badPoints} stories' points weren't`} a number, so ${res.badPoints === 1 ? "it's" : "they're"} blank.`);
    if (res.dropped) out.push(`${res.dropped === 1 ? "1 row" : `${res.dropped} rows`} didn't fit: a plan can have up to ${MAX_STORIES} stories.`);
    return out;
  }

  // The shared reader, in the browser or in Node.
  function importer() {
    const g = typeof globalThis !== "undefined" ? globalThis : {};
    if (g.AvinashImport) return g.AvinashImport;
    if (typeof module === "object" && module.exports && typeof require === "function") {
      try {
        return require("../../shared/import.js");
      } catch (e) {
        return null;
      }
    }
    return null;
  }

  // Reads delimited text into records with the story fields.
  function readRows(textValue) {
    const Imp = importer();
    if (!Imp) return [];
    const table = Imp.parseTable(textValue);
    const guess = Imp.guessColumns(table.rows[0] || [], STORY_FIELDS);
    return Imp.toRecords(table, guess.map, guess.hasHeader, STORY_FIELDS).records;
  }

  // Adds the stories another tool sent (format "csv": Story, Points) to the
  // saved plan. When nothing is saved, or only a blank plan is, they go into
  // a new blank plan. Returns importStories' result with fresh, or null
  // when the payload isn't one this tool reads.
  function fromHandoff(saved, payload) {
    if (!isObject(payload) || payload.format !== "csv") return null;
    const fresh = !saved || isBlankWork(saved);
    const base = fresh ? blankPlan() : saved;
    return { ...importStories(base, readRows(payload.text), "add"), fresh };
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

  function serializeWork(plan) {
    return JSON.stringify({ version: STORAGE_VERSION, plan: normalize(plan) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    return workFrom(data);
  }

  // The plan in a saved value that's already been read: what's stored, or
  // what a share link or project file carries. null when it isn't one.
  function workFrom(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.plan)) return null;
    if (!Array.isArray(data.plan.members)) return null;
    return normalize(data.plan);
  }

  // What's saved under the key, as text, or null when nothing is.
  function rawWork(storage) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" ? raw : null;
    } catch (e) {
      return null;
    }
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
    const plan = parseWork(raw);
    if (!plan) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return plan;
  }

  function saveWork(storage, plan) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(plan));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(plan) {
    return JSON.stringify(normalize(plan)) === JSON.stringify(normalize(blankPlan()));
  }

  // Copies the work saved in this browser to the backup key, when there is
  // any, before a sample becomes the user's work. Returns that saved work,
  // or null when there's none. Never throws.
  function backupWork(storage) {
    const saved = loadWork(storage);
    if (!saved || isBlankWork(saved)) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(saved));
    } catch (e) {
      // The Undo step still has it.
    }
    return saved;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example. Saved work that can't be read opens
  // as an empty plan ("damaged"), so the page can say so, not as the
  // example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", plan: normalize(sample.plan), sampleId: sample.id };
    const raw = rawWork(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", plan: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", plan: blankPlan(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", plan: normalize(example.plan), sampleId: example.id };
    return { from: "empty", plan: blankPlan(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments (see ../shared/workspace.js)

  // The plan's name and a short summary for My workspace:
  // "5 people, 226.9 hours, forecast 31 points, 6 stories".
  function workInfo(plan) {
    const p = normalize(plan);
    if (isBlankWork(p)) return { title: p.name, summary: "Nothing planned yet" };
    const r = forecast(p);
    const n = p.members.length;
    let summary = `${n} ${n === 1 ? "person" : "people"}, ${fmt(r.total)} hours`;
    if (r.points) summary += `, forecast ${r.points.expected} points`;
    if (p.stories.length) summary += `, ${p.stories.length} ${p.stories.length === 1 ? "story" : "stories"}`;
    return { title: p.name, summary };
  }

  // The people and the planned stories a comment can be about. Ids come
  // from names, so a comment stays with its person or story when the rows
  // are reordered; index is where it is now, and field the input to go to.
  function commentItems(plan) {
    const p = normalize(plan);
    const out = [];
    const seen = new Map();
    const unique = (id) => {
      const base = id.slice(0, 190);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return n > 1 ? `${base}~${n}` : base;
    };
    p.members.forEach((m, i) => {
      if (!m.name && !m.role && p.members.length === 1) return;
      const id = unique(m.name ? `person:${m.name.toLowerCase()}` : `person-row:${i + 1}`);
      out.push({ id, label: `${memberLabel(m, i)}${m.role ? ` (${m.role})` : ""}`, kind: "person", index: i, field: `member-${i}-name` });
    });
    p.stories.forEach((st, i) => {
      if (!st.name && st.points === "") return;
      const id = unique(st.name ? `story:${st.name.toLowerCase()}` : `story-row:${i + 1}`);
      out.push({ id, label: `Story: ${storyLabel(st, i)}`, kind: "story", index: i, field: `story-${i}-name` });
    });
    return out;
  }

  // The plan for the project pack: the summary, the team, the planned
  // stories and the warnings (### Warnings). saved is the value stored for
  // this tool (untrusted). Returns { title, markdown }, or null when there's
  // nothing to show. Never throws.
  function pack(saved) {
    try {
      const p = workFrom(saved);
      if (!p || isBlankWork(p)) return null;
      return { title: p.name, markdown: toMarkdown(p, { level: 2, title: false }) };
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function round(n, places) {
    const f = Math.pow(10, places);
    return Math.round(n * f) / f;
  }

  function fmt(n) {
    return String(round(Number(n) || 0, 1));
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  return {
    DEFAULTS, LIMITS, MAX_MEMBERS, MAX_STORIES, VELOCITY_SPRINTS, STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION,
    blankMember, blankPlan, readNumber, readField, num, normalize, addMember, removeMember, moveMember, addStory, removeStory, memberLabel, storyLabel,
    inputNotes, memberHours, velocityStats, plannedPoints, forecast, summaryLine,
    summaryItems, exportRows, toMarkdown, toCSV, toTSV, toHTML, csvCell, tsvCell, mdCell, esc,
    TOOL_ID, STORY_FIELDS, unguard, importStories, importNotes, readRows, fromHandoff,
    openStorage, serializeWork, parseWork, workFrom, rawWork, loadWork, saveWork, isBlankWork, backupWork, startingPoint,
    workInfo, commentItems, pack,
    round, fmt,
  };
});
