/*
 * The plan model, working-day dates, the schedule (dependencies, pushes,
 * circular links, the critical path), the chart layout, the exports, the
 * paste import and saving in this browser. Pure functions with no DOM.
 *
 * A plan is:
 *   { name: "", tasks: [{ name, group, start: "2027-01-04", days: 5 | null,
 *     end: "" , after: "Design, #3", milestone: false, done: 40 }] }
 * start and end are ISO dates (or ""). days is a number of working days.
 * after lists the tasks this one waits for, by name or by row number (#3).
 *
 * Dates are whole days counted from 1970-01-01 (UTC), so time zones and
 * daylight saving never move a task. Saturdays and Sundays are not worked.
 *
 * Runs in the browser (window.Gantt) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Gantt = Object.assign(root.Gantt || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_TASKS = 200;
  const MAX_DAYS = 2000;
  const STORAGE_KEY = "avinashba.gantt-chart.v1";
  const STORAGE_VERSION = 1;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // ---------------------------------------------------------------------------
  // Dates as day numbers

  function dayOf(y, m, d) {
    const t = Date.UTC(y, m - 1, d);
    const back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
    return Math.round(t / 86400000);
  }

  // Reads a date typed or pasted by a person. Returns { day, note } where day
  // is null when it can't be read. Slash dates are month/day/year unless the
  // first number is over 12.
  function readDate(value) {
    const s = String(value == null ? "" : value).trim();
    if (!s) return { day: null, note: null };
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/);
    if (m) return found(dayOf(+m[1], +m[2], +m[3]), s);
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/);
    if (m) {
      const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
      const a = +m[1];
      const b = +m[2];
      if (a > 12) return found(dayOf(y, b, a), s);
      if (b > 12) return found(dayOf(y, a, b), s);
      const day = dayOf(y, a, b);
      return { day, note: day === null ? `“${s}” isn't a date.` : a === b ? null : `“${s}” was read as month/day/year.` };
    }
    m = s.match(/^(?:[A-Za-z]{3,9},?\s+)?(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/);
    if (m) return found(monthDay(m[2], +m[1], +m[3]), s);
    m = s.match(/^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
    if (m) return found(monthDay(m[1], +m[2], +m[3]), s);
    return { day: null, note: `“${s}” isn't a date.` };
  }

  function found(day, s) {
    return { day, note: day === null ? `“${s}” isn't a date.` : null };
  }

  function monthDay(name, d, y) {
    const i = MONTHS.findIndex((x) => name.toLowerCase().startsWith(x.toLowerCase()));
    return i < 0 ? null : dayOf(y, i + 1, d);
  }

  function parseDate(value) {
    return readDate(value).day;
  }

  function isoDate(day) {
    if (day === null || day === undefined) return "";
    const d = new Date(day * 86400000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }

  // "Mon 4 Jan 2027"
  function niceDate(day, withYear = true) {
    if (day === null || day === undefined) return "";
    const d = new Date(day * 86400000);
    return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${withYear ? ` ${d.getUTCFullYear()}` : ""}`;
  }

  function shortDate(day) {
    const d = new Date(day * 86400000);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  }

  function weekday(day) {
    return (((day + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  }

  function isWorkday(day) {
    const w = weekday(day);
    return w !== 0 && w !== 6;
  }

  function nextWorkday(day) {
    let d = day;
    while (!isWorkday(d)) d++;
    return d;
  }

  function prevWorkday(day) {
    let d = day;
    while (!isWorkday(d)) d--;
    return d;
  }

  // The last day of a task that starts on `start` and takes n working days.
  function addWorkdays(start, n) {
    let d = nextWorkday(start);
    let left = Math.max(1, Math.round(n)) - 1;
    while (left > 0) {
      d++;
      if (isWorkday(d)) left--;
    }
    return d;
  }

  // Working days from a to b, counting both ends.
  function workdaysBetween(a, b) {
    if (b < a) return 0;
    let n = 0;
    for (let d = a; d <= b; d++) if (isWorkday(d)) n++;
    return n;
  }

  // ---------------------------------------------------------------------------
  // Model

  function blankTask() {
    return { name: "", group: "", start: "", days: 5, end: "", after: "", milestone: false, done: 0 };
  }

  function blankPlan() {
    return { name: "", tasks: [blankTask()] };
  }

  function normalize(plan) {
    const p = isObject(plan) ? plan : {};
    const tasks = (Array.isArray(p.tasks) ? p.tasks : []).slice(0, MAX_TASKS).map(normalizeTask);
    return { name: text(p.name), tasks };
  }

  function normalizeTask(t) {
    const x = isObject(t) ? t : {};
    return {
      name: text(x.name),
      group: text(x.group),
      start: dateText(x.start),
      days: readDays(x.days),
      end: dateText(x.end),
      after: text(x.after),
      milestone: x.milestone === true,
      done: readDone(x.done),
    };
  }

  function dateText(v) {
    const day = parseDate(v);
    return day === null ? "" : isoDate(day);
  }

  // "5", "5d", "5 days", 5 -> 5. Blank or nonsense -> null.
  function readDays(v) {
    if (v === null || v === undefined || v === "") return null;
    const m = String(v).trim().match(/^(\d+(?:\.\d+)?)\s*(?:d|days?|wd|working days?)?$/i);
    if (!m) return null;
    const n = Math.round(Number(m[1]));
    return n >= 1 ? Math.min(n, MAX_DAYS) : null;
  }

  // "40", "40%", 0.4 from a spreadsheet's percent cell -> 40.
  function readDone(v) {
    if (v === null || v === undefined || v === "") return 0;
    const s = String(v).trim();
    const m = s.match(/^(\d+(?:\.\d+)?)\s*(%?)$/);
    if (!m) return 0;
    let n = Number(m[1]);
    if (!m[2] && n > 0 && n < 1 && s.includes(".")) n *= 100;
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  function addTask(plan, at) {
    const p = normalize(plan);
    const prev = p.tasks[p.tasks.length - 1];
    const t = blankTask();
    if (prev) {
      t.group = prev.group;
      if (prev.name) t.after = prev.name;
    }
    if (p.tasks.length < MAX_TASKS) p.tasks.splice(at === undefined ? p.tasks.length : at, 0, t);
    return p;
  }

  function removeTask(plan, i) {
    const p = normalize(plan);
    p.tasks.splice(i, 1);
    return p;
  }

  function moveTask(plan, i, by) {
    const p = normalize(plan);
    const j = i + by;
    if (i < 0 || j < 0 || i >= p.tasks.length || j >= p.tasks.length) return p;
    [p.tasks[i], p.tasks[j]] = [p.tasks[j], p.tasks[i]];
    return p;
  }

  function taskLabel(plan, i) {
    const t = plan.tasks[i];
    return (t && t.name) || `Task ${i + 1}`;
  }

  function isUsed(t) {
    return Boolean(t.name || t.start || t.end || t.after);
  }

  // ---------------------------------------------------------------------------
  // Dependencies

  // Splits "Design, #3; Build" into references and finds each task.
  function resolveAfter(plan, i) {
    const out = { deps: [], unknown: [], self: false };
    const raw = String(plan.tasks[i].after || "");
    for (const token of raw.split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
      let j = -1;
      const num = token.match(/^(?:#|row\s*|task\s*)?(\d+)$/i);
      if (num) j = +num[1] - 1;
      if (j < 0 || j >= plan.tasks.length || (num && !plan.tasks[j])) {
        j = plan.tasks.findIndex((t) => t.name && t.name.toLowerCase() === token.toLowerCase());
      }
      if (j < 0 || j >= plan.tasks.length) out.unknown.push(token);
      else if (j === i) out.self = true;
      else if (!out.deps.includes(j)) out.deps.push(j);
    }
    return out;
  }

  // Which tasks sit on a loop of dependencies. Returns an array of loop
  // groups (each a sorted array of task indexes) and a set-like lookup.
  function findCycles(depsList) {
    const n = depsList.length;
    const reach = depsList.map((_, i) => {
      const seen = new Set();
      const stack = [...depsList[i]];
      while (stack.length) {
        const j = stack.pop();
        if (seen.has(j)) continue;
        seen.add(j);
        stack.push(...depsList[j]);
      }
      return seen;
    });
    const loopOf = new Array(n).fill(null);
    const loops = [];
    for (let i = 0; i < n; i++) {
      if (loopOf[i] !== null || !reach[i].has(i)) continue;
      const members = [];
      for (let j = 0; j < n; j++) if (reach[i].has(j) && reach[j].has(i)) members.push(j);
      members.forEach((j) => (loopOf[j] = loops.length));
      loops.push(members);
    }
    return { loops, loopOf };
  }

  // ---------------------------------------------------------------------------
  // The schedule

  function schedule(plan) {
    const p = normalize(plan);
    const issues = [];
    const add = (level, kind, task, title, textBody) => issues.push({ level, kind, task, title, text: textBody });
    const resolved = p.tasks.map((_, i) => resolveAfter(p, i));
    const { loops, loopOf } = findCycles(resolved.map((r) => r.deps));
    const label = (i) => taskLabel(p, i);

    const givenStarts = p.tasks.filter(isUsed).map((t) => parseDate(t.start)).filter((d) => d !== null);
    const fallback = givenStarts.length ? nextWorkday(Math.min(...givenStarts)) : null;

    const rows = p.tasks.map((t, i) => ({
      index: i, name: t.name, label: label(i), group: t.group, milestone: t.milestone, done: t.done,
      deps: [], start: null, end: null, days: null, driver: null, pushed: false, critical: false, used: isUsed(t),
    }));
    const state = new Array(p.tasks.length).fill(0);

    for (const loop of loops) {
      const names = loop.map(label);
      add("error", "loop", loop[0], `${count(loop.length, "task")} wait for each other in a loop`, `${joinList(names.map(quote))} wait for each other, so none of them could ever start. The links between them were ignored when placing them. Remove one of the links.`);
      issues[issues.length - 1].tasks = loop.slice();
    }

    function place(i) {
      if (state[i] === 2) return;
      state[i] = 1;
      const t = p.tasks[i];
      const row = rows[i];
      const r = resolved[i];
      row.deps = r.deps.filter((j) => loopOf[i] === null || loopOf[j] !== loopOf[i]);
      if (r.self) add("error", "self", i, `${label(i)} waits for itself`, "A task can't wait for itself. Remove its own name from Depends on.");
      if (r.unknown.length) add("warning", "unknown-dep", i, `${label(i)} waits for a task that isn't in the plan`, `${joinList(r.unknown.map(quote))} didn't match any task name or row number, so it was ignored.`);

      let earliest = null;
      let driver = null;
      for (const j of row.deps) {
        if (!rows[j].used) continue;
        if (state[j] !== 2) place(j);
        const pr = rows[j];
        if (pr.end === null) continue;
        const e = pr.milestone ? nextWorkday(pr.end) : nextWorkday(pr.end + 1);
        if (earliest === null || e > earliest) {
          earliest = e;
          driver = j;
        }
      }

      const given = readDate(t.start).day;
      let start = null;
      if (given !== null) {
        start = nextWorkday(given);
        if (start !== given) add("info", "weekend-start", i, `${label(i)} starts on a weekend`, `It was set to start on ${niceDate(given)}, so it starts on the next working day, ${niceDate(start)}.`);
        if (earliest !== null && earliest > start) {
          add("warning", "early-start", i, `${label(i)} starts before ${label(driver)} ends`, `It was set to start on ${niceDate(start)}, but ${quote(label(driver))} ends on ${niceDate(rows[driver].end)}. It was moved to ${niceDate(earliest)}.`);
          row.pushed = true;
          start = earliest;
        } else if (earliest === null || earliest < start) driver = null;
      } else if (earliest !== null) {
        start = earliest;
      } else if (fallback !== null && row.used) {
        start = fallback;
        add("warning", "no-start", i, `${label(i)} has no start date`, `It has no start date and doesn't wait for another task, so it starts with the project on ${niceDate(fallback)}.`);
      } else if (row.used) {
        add("error", "no-start", i, `${label(i)} has no start date`, "Give it a start date, or a task to wait for in Depends on.");
      }

      if (start !== null) {
        const endGiven = readDate(t.end).day;
        let days = t.days;
        if (t.milestone) {
          days = 0;
          if (t.days !== null && t.days > 1) add("info", "milestone-days", i, `${label(i)} is a milestone`, "A milestone is a single moment, so its length was ignored.");
        } else if (days === null && endGiven !== null) {
          const from = given !== null ? nextWorkday(given) : start;
          if (endGiven < from) {
            add("error", "end-before-start", i, `${label(i)} ends before it starts`, `It ends on ${niceDate(endGiven)}, before it starts on ${niceDate(from)}. It was given 1 working day.`);
            days = 1;
          } else days = Math.max(1, workdaysBetween(from, endGiven));
        } else if (days === null) {
          add("warning", "no-length", i, `${label(i)} has no length`, "Give it a number of working days or an end date. It was given 1 working day.");
          days = 1;
        }
        row.start = start;
        row.days = days;
        row.end = t.milestone ? start : addWorkdays(start, days);
      }
      row.driver = row.start !== null ? driver : null;
      if (!t.name && row.used) add("warning", "no-name", i, `Task ${i + 1} has no name`, "Give it a name so the chart and the exports make sense.");
      state[i] = 2;
    }

    for (let i = 0; i < p.tasks.length; i++) place(i);

    const placed = rows.filter((r) => r.used && r.start !== null);
    const projectStart = placed.length ? Math.min(...placed.map((r) => r.start)) : null;
    const projectEnd = placed.length ? Math.max(...placed.map((r) => r.end)) : null;

    // The critical path: from every task that ends with the project, walk back
    // through the task that set its start. Any delay on these moves the end.
    const criticalPath = [];
    if (projectEnd !== null) {
      for (const r of placed.filter((x) => x.end === projectEnd)) {
        const chain = [];
        let cur = r;
        while (cur && !cur.critical) {
          cur.critical = true;
          chain.unshift(cur.index);
          cur = cur.driver !== null ? rows[cur.driver] : null;
        }
        criticalPath.push(...chain.filter((x) => !criticalPath.includes(x)));
      }
      criticalPath.sort((a, b) => rows[a].start - rows[b].start || a - b);
    }

    const order = { error: 0, warning: 1, info: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level] || a.task - b.task);
    const byTask = rows.map((r) => issues.filter((x) => x.task === r.index || (x.tasks && x.tasks.includes(r.index))));
    const totalDays = projectStart !== null ? workdaysBetween(projectStart, projectEnd) : 0;
    return { plan: p, rows, issues, byTask, projectStart, projectEnd, totalDays, criticalPath, counted: placed.length, loops };
  }

  function summaryLine(result) {
    if (!result.counted) return "Add a task with a start date to see the plan.";
    const problems = result.issues.filter((x) => x.level === "error").length;
    const warnings = result.issues.filter((x) => x.level === "warning").length;
    const parts = [`${count(result.counted, "task")}`, `ends ${niceDate(result.projectEnd)}`, `${count(result.totalDays, "working day")}`];
    if (problems) parts.push(count(problems, "problem"));
    if (warnings) parts.push(count(warnings, "warning"));
    if (!problems && !warnings) parts.push("no problems");
    return parts.join(" · ");
  }

  // ---------------------------------------------------------------------------
  // The chart layout. Returns plain shapes; the page and the SVG download
  // both draw from it.

  const COLORS = {
    paper: "#FFFFFF", ink: "#1D2433", muted: "#596173", line: "#E1E5EB", head: "#F4F6F9",
    weekend: "#F1F3F6", bar: "#5B7FB0", barDone: "#23508A", crit: "#E39A93", critDone: "#9B2C24",
    milestone: "#7A5300", today: "#CF4F45", arrow: "#8A909C", group: "#EEF3FA",
  };

  function layout(result, opts = {}) {
    const LABEL = 240;
    const ROW = 30;
    const HEAD = 44;
    const items = [];
    const rows = result.rows.filter((r) => r.used);
    if (!rows.length || result.projectStart === null) return { width: 600, height: 80, items: [{ tag: "text", attrs: { x: 16, y: 44, fill: COLORS.muted, "font-size": 14 }, text: "Add a task with a start date to see the chart." }], rowY: {} };

    const first = result.projectStart - ((weekday(result.projectStart) + 6) % 7); // Monday on or before
    const lastEnd = result.projectEnd;
    const last = lastEnd + ((7 - weekday(lastEnd)) % 7); // Sunday on or after
    const span = last - first + 1;
    const dayW = opts.dayWidth || Math.max(6, Math.min(28, Math.round(880 / span)));
    const x = (day) => LABEL + (day - first) * dayW;

    // Rows, with a heading row whenever the group changes.
    const lines = [];
    let group = null;
    const anyGroup = rows.some((r) => r.group);
    for (const r of rows) {
      if (anyGroup && r.group !== group) {
        group = r.group;
        lines.push({ kind: "group", text: group || "No group" });
      }
      lines.push({ kind: "task", row: r });
    }
    const width = LABEL + span * dayW + 16;
    const height = HEAD + lines.length * ROW + 12;
    const rowY = {};

    items.push({ tag: "rect", attrs: { x: 0, y: 0, width, height, fill: COLORS.paper } });
    for (let d = first; d <= last; d++) {
      if (!isWorkday(d)) items.push({ tag: "rect", attrs: { x: x(d), y: HEAD, width: dayW, height: height - HEAD, fill: COLORS.weekend } });
    }
    items.push({ tag: "rect", attrs: { x: 0, y: 0, width, height: HEAD, fill: COLORS.head } });
    for (let d = first; d <= last + 1; d += 7) {
      items.push({ tag: "line", attrs: { x1: x(d), y1: 0, x2: x(d), y2: height, stroke: COLORS.line, "stroke-width": 1 } });
      if (d <= last) {
        items.push({ tag: "text", attrs: { x: x(d) + 4, y: 18, fill: COLORS.ink, "font-size": 12, "font-weight": 600 }, text: shortDate(d) });
        items.push({ tag: "text", attrs: { x: x(d) + 4, y: 34, fill: COLORS.muted, "font-size": 11 }, text: dayW * 7 >= 60 ? `Week ${weekNumber(d, first)}` : `W${weekNumber(d, first)}` });
      }
    }
    items.push({ tag: "text", attrs: { x: 12, y: 28, fill: COLORS.ink, "font-size": 13, "font-weight": 700 }, text: "Task" });

    lines.forEach((ln, k) => {
      const y = HEAD + k * ROW;
      items.push({ tag: "line", attrs: { x1: 0, y1: y + ROW, x2: width, y2: y + ROW, stroke: COLORS.line, "stroke-width": 1 } });
      if (ln.kind === "group") {
        items.push({ tag: "rect", attrs: { x: 0, y, width: LABEL, height: ROW, fill: COLORS.group } });
        items.push({ tag: "text", attrs: { x: 12, y: y + 20, fill: COLORS.ink, "font-size": 13, "font-weight": 700 }, text: clip(ln.text, 30) });
        return;
      }
      const r = ln.row;
      rowY[r.index] = y;
      items.push({ tag: "text", attrs: { x: anyGroup ? 24 : 12, y: y + 20, fill: COLORS.ink, "font-size": 13, "font-weight": r.critical ? 700 : 400 }, text: clip(r.label, anyGroup ? 28 : 30), title: r.label });
      if (r.start === null) {
        items.push({ tag: "text", attrs: { x: LABEL + 8, y: y + 20, fill: COLORS.muted, "font-size": 12, "font-style": "italic" }, text: "No dates yet" });
        return;
      }
      const tip = `${r.label}: ${r.milestone ? niceDate(r.start) : `${niceDate(r.start)} to ${niceDate(r.end)}, ${count(r.days, "working day")}`}${r.done ? `, ${r.done}% done` : ""}${r.critical ? ", on the critical path" : ""}`;
      if (r.milestone) {
        const cx = x(r.start) + dayW / 2;
        const cy = y + ROW / 2;
        const s = 8;
        items.push({ tag: "polygon", attrs: { points: `${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}`, fill: r.critical ? COLORS.critDone : COLORS.milestone }, title: tip });
        items.push({ tag: "text", attrs: { x: cx + s + 4, y: cy + 4, fill: COLORS.ink, "font-size": 11 }, text: shortDate(r.start) });
      } else {
        const bx = x(r.start) + 1;
        const bw = Math.max(3, (r.end - r.start + 1) * dayW - 2);
        items.push({ tag: "rect", attrs: { x: bx, y: y + 7, width: bw, height: ROW - 14, rx: 3, fill: r.critical ? COLORS.crit : COLORS.bar }, title: tip });
        if (r.done) items.push({ tag: "rect", attrs: { x: bx, y: y + 7, width: Math.max(2, (bw * r.done) / 100), height: ROW - 14, rx: 3, fill: r.critical ? COLORS.critDone : COLORS.barDone }, title: tip });
        if (r.done) items.push({ tag: "text", attrs: { x: bx + bw + 4, y: y + 19, fill: COLORS.muted, "font-size": 11 }, text: `${r.done}%` });
      }
    });

    // Arrows from each task to the tasks that wait for it.
    for (const r of rows) {
      if (r.start === null || rowY[r.index] === undefined) continue;
      for (const j of r.deps) {
        const pr = result.rows[j];
        if (!pr || pr.start === null || rowY[j] === undefined) continue;
        const x1 = pr.milestone ? x(pr.end) + dayW / 2 + 8 : x(pr.end + 1) - 1;
        const y1 = rowY[j] + ROW / 2;
        const x2 = r.milestone ? x(r.start) + dayW / 2 - 8 : x(r.start) + 1;
        const y2 = rowY[r.index] + ROW / 2;
        const mid = x1 + 6;
        items.push({ tag: "path", attrs: { d: `M${x1},${y1} H${mid} V${y2} H${x2 - 1}`, fill: "none", stroke: r.critical && pr.critical ? COLORS.critDone : COLORS.arrow, "stroke-width": 1.2 } });
        items.push({ tag: "polygon", attrs: { points: `${x2},${y2} ${x2 - 5},${y2 - 3.5} ${x2 - 5},${y2 + 3.5}`, fill: r.critical && pr.critical ? COLORS.critDone : COLORS.arrow } });
      }
    }

    const today = opts.today;
    if (typeof today === "number" && today >= first && today <= last) {
      const tx = x(today) + dayW / 2;
      items.push({ tag: "line", attrs: { x1: tx, y1: HEAD - 6, x2: tx, y2: height, stroke: COLORS.today, "stroke-width": 2, "stroke-dasharray": "4 3" } });
      items.push({ tag: "text", attrs: { x: tx + 4, y: HEAD - 2, fill: COLORS.today, "font-size": 11, "font-weight": 700 }, text: "Today" });
    }
    const ex = x(lastEnd + 1);
    items.push({ tag: "line", attrs: { x1: ex, y1: HEAD, x2: ex, y2: height, stroke: COLORS.ink, "stroke-width": 1.5 } });
    return { width, height, items, rowY, first, last, dayWidth: dayW };
  }

  function weekNumber(d, first) {
    return Math.floor((d - first) / 7) + 1;
  }

  function toSVG(result, opts = {}) {
    const l = layout(result, opts);
    const title = result.plan.name || "Project plan";
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}" font-family="Segoe UI, Arial, sans-serif" role="img">`,
      `<title>${esc(`Gantt chart: ${title}`)}</title>`];
    for (const it of l.items) {
      const attrs = Object.entries(it.attrs).map(([k, v]) => ` ${k}="${esc(typeof v === "number" ? round(v) : v)}"`).join("");
      const inner = (it.title ? `<title>${esc(it.title)}</title>` : "") + (it.text !== undefined ? esc(it.text) : "");
      out.push(inner ? `<${it.tag}${attrs}>${inner}</${it.tag}>` : `<${it.tag}${attrs}/>`);
    }
    out.push("</svg>");
    return out.join("\n") + "\n";
  }

  function round(n) {
    return String(Math.round(n * 10) / 10);
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function clip(s, n) {
    const t = String(s);
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  // ---------------------------------------------------------------------------
  // Exports

  const COLUMNS = ["Task", "Group", "Start", "Working days", "End", "Depends on", "Milestone", "% done", "Critical"];

  function exportRows(result) {
    return result.rows.filter((r) => r.used).map((r) => [
      r.label, r.group, isoDate(r.start), r.milestone ? "0" : r.days === null ? "" : String(r.days), isoDate(r.end),
      result.plan.tasks[r.index].after, r.milestone ? "Yes" : "", String(r.done), r.critical ? "Yes" : "",
    ]);
  }

  function toCSV(result) {
    return [COLUMNS, ...exportRows(result)].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function toMarkdown(result) {
    const md = (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const lines = [];
    if (result.plan.name) lines.push(`## ${md(result.plan.name)}`, "");
    if (result.counted) lines.push(`Starts ${niceDate(result.projectStart)} and ends ${niceDate(result.projectEnd)}: ${count(result.totalDays, "working day")}.`, "");
    lines.push(`| ${COLUMNS.join(" | ")} |`);
    lines.push(`| ${COLUMNS.map((c, i) => ([3, 7].includes(i) ? "--:" : "---")).join(" | ")} |`);
    for (const r of exportRows(result)) lines.push(`| ${r.map(md).join(" | ")} |`);
    if (result.criticalPath.length) lines.push("", `Critical path: ${result.criticalPath.map((i) => md(result.rows[i].label)).join(" → ")}`);
    const real = result.issues.filter((x) => x.level !== "info");
    if (real.length) {
      lines.push("", "Checks:");
      for (const x of real) lines.push(`- ${x.level === "error" ? "Problem" : "Warning"}: ${md(x.title)}. ${md(x.text)}`);
    }
    return lines.join("\n") + "\n";
  }

  // ---------------------------------------------------------------------------
  // Import from a spreadsheet or CSV

  function parseDelimited(input) {
    const s = String(input == null ? "" : input).replace(/^﻿/, "");
    const first = s.split(/\r?\n/).find((l) => l.trim()) || "";
    const delim = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim() !== ""));
  }

  const HEADERS = [
    ["name", /^(task|tasks|task name|name|activity|item|step|what)$/],
    ["group", /^(group|phase|stage|workstream|category|section)$/],
    ["start", /^(start|starts|start date|begin|from)$/],
    ["days", /^(days|working days|duration|length|work days|effort \(days\)|duration \(days\))$/],
    ["end", /^(end|ends|end date|finish|finish date|due|due date|to)$/],
    ["after", /^(depends on|depends|dependency|dependencies|after|predecessor|predecessors|waits for|blocked by)$/],
    ["milestone", /^(milestone|is milestone|milestone\?)$/],
    ["done", /^(% done|done|percent done|% complete|complete|progress|%)$/],
    ["skip", /^(critical|critical path|notes?)$/],
  ];
  const DEFAULT_ORDER = ["name", "group", "start", "days", "end", "after", "milestone", "done"];

  // Returns { plan, notes } or { plan: null, notes } when nothing usable.
  function importPlan(input) {
    const rows = parseDelimited(input);
    const notes = [];
    if (!rows.length) return { plan: null, notes: ["There was nothing to import."] };
    const head = rows[0].map((x) => x.trim().toLowerCase());
    const mapped = head.map((h) => (HEADERS.find(([, re]) => re.test(h)) || [null])[0]);
    let cols;
    let body;
    if (mapped.includes("name") && mapped.filter(Boolean).length >= 2) {
      cols = mapped;
      body = rows.slice(1);
      head.forEach((h, i) => { if (!mapped[i] && h) notes.push(`The column “${rows[0][i].trim()}” wasn't recognised, so it was left out.`); });
    } else {
      cols = DEFAULT_ORDER;
      body = rows;
      notes.push("There was no header row, so the columns were read as Task, Group, Start, Working days, End, Depends on, Milestone and % done.");
    }
    const tasks = [];
    for (const r of body) {
      if (tasks.length >= MAX_TASKS) {
        notes.push(`Only the first ${MAX_TASKS} tasks were kept.`);
        break;
      }
      const t = blankTask();
      t.days = null;
      cols.forEach((c, i) => {
        const v = (r[i] || "").trim();
        if (!c || c === "skip" || !v) return;
        const where = `Row ${tasks.length + 1}`;
        if (c === "start" || c === "end") {
          const d = readDate(v);
          if (d.note) notes.push(`${where}, ${c}: ${d.note}`);
          t[c] = d.day === null ? "" : isoDate(d.day);
        } else if (c === "days") {
          t.days = readDays(v);
          if (t.days === null && !/^0+$/.test(v)) notes.push(`${where}: “${v}” isn't a number of working days.`);
          if (/^0+$/.test(v)) t.milestone = true;
        } else if (c === "milestone") t.milestone = /^(y|yes|true|x|1|milestone|✓)$/i.test(v);
        else if (c === "done") t.done = readDone(v);
        else t[c] = v;
      });
      if (!isUsed(t)) continue;
      tasks.push(t);
    }
    if (!tasks.length) return { plan: null, notes: notes.concat("No task rows were found.") };
    return { plan: normalize({ name: "", tasks }), notes };
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser. The storage object is passed in, and every call
  // is wrapped in try/catch: storage can be missing, full or blocked.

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
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.plan) || !Array.isArray(data.plan.tasks)) return null;
    return normalize(data.plan);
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

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", plan: normalize(sample.plan), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", plan: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", plan: normalize(example.plan), sampleId: example.id };
    return { from: "empty", plan: blankPlan(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function todayDay(date) {
    const d = date || new Date();
    return dayOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function text(v) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 200);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function quote(s) {
    return `“${s}”`;
  }

  function joinList(items) {
    return items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  return {
    MAX_TASKS, STORAGE_KEY, STORAGE_VERSION, COLUMNS, COLORS,
    dayOf, readDate, parseDate, isoDate, niceDate, shortDate, weekday, isWorkday, nextWorkday, prevWorkday,
    addWorkdays, workdaysBetween, todayDay,
    blankTask, blankPlan, normalize, readDays, readDone, addTask, removeTask, moveTask, taskLabel, isUsed,
    resolveAfter, findCycles, schedule, summaryLine, layout, toSVG,
    toCSV, toMarkdown, parseDelimited, importPlan,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
  };
});
