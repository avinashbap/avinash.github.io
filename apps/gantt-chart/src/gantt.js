/*
 * The plan model, working-day dates, the schedule (dependencies, pushes,
 * circular links, the critical path), the chart layout, the exports, the
 * paste import and saving in this browser. Pure functions with no DOM.
 *
 * A plan is:
 *   { name: "", tasks: [{ name, group, start: "2027-01-04", days: 5 | null,
 *     end: "" , after: "Design, #3", milestone: false, done: 40 }] }
 * start and end are ISO dates (or ""). days is a number of working days.
 * A task has days or an end date, not both: typing one clears the other.
 * If both are set (from an import or an older plan), the end date wins
 * and the checks say they disagree.
 * after lists the tasks this one waits for, by name or by row number (#3).
 * Moving, removing or inserting a task rewrites the row numbers in every
 * after, so each link still points at the same task.
 *
 * Dates are whole days counted from 1970-01-01 (UTC), so time zones and
 * daylight saving never move a task. Saturdays and Sundays are not worked.
 *
 * Projects (see ../shared/workspace.js): the plan is saved under the page's
 * project, workInfo(plan) is its title and summary for My workspace,
 * commentItems(plan) the tasks and milestones a comment can be about, and
 * pack(saved) the plan for the project pack.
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
  const TOOL_ID = "gantt-chart";
  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" && AvinashWorkspace && typeof AvinashWorkspace.key === "function"
    ? AvinashWorkspace.key(TOOL_ID) : "avinashba.gantt-chart.v1";
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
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
    const raw = String(value == null ? "" : value).trim();
    if (!raw) return { day: null, note: null };
    let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/);
    if (m) return found(dayOf(+m[1], +m[2], +m[3]), raw);
    // A time after the date, as Azure DevOps (1/15/2027 12:00:00 AM) and
    // Jira (15/Jan/27 9:00 AM) write it, is left off.
    const s = raw.replace(/\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AaPp][Mm])?$/, "");
    m = s.match(/^(\d{1,2})[/.-]([A-Za-z]{3,9})[/.-](\d{2}|\d{4})$/);
    if (m) return found(monthDay(m[2], +m[1], m[3].length === 2 ? 2000 + +m[3] : +m[3]), raw);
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

  // Adds a task at the end, or at index `at` (Insert below). It takes the
  // group of the task above it and waits for that task, when it has a name.
  function addTask(plan, at) {
    let p = normalize(plan);
    if (p.tasks.length >= MAX_TASKS) return p;
    const pos = at === undefined || at === null ? p.tasks.length : Math.max(0, Math.min(p.tasks.length, Math.round(at)));
    const prev = p.tasks[pos - 1];
    const t = blankTask();
    if (prev) {
      t.group = prev.group;
      if (prev.name) t.after = prev.name;
    }
    if (pos < p.tasks.length) p = relink(p, (k) => (k >= pos ? k + 1 : k)).plan;
    p.tasks.splice(pos, 0, t);
    return p;
  }

  // Removes a task. Row-number links to it ("#3") are dropped and listed,
  // and links to the tasks below it are renumbered.
  function removeTaskReport(plan, i) {
    const p = normalize(plan);
    if (i < 0 || i >= p.tasks.length) return { plan: p, dropped: [] };
    const out = relink(p, (k) => (k === i ? -1 : k > i ? k - 1 : k));
    out.plan.tasks.splice(i, 1);
    out.dropped = out.dropped.filter((d) => d.task !== i).map((d) => ({ ...d, task: d.task > i ? d.task - 1 : d.task }));
    return out;
  }

  function removeTask(plan, i) {
    return removeTaskReport(plan, i).plan;
  }

  function moveTask(plan, i, by) {
    let p = normalize(plan);
    const j = i + by;
    if (i < 0 || j < 0 || i >= p.tasks.length || j >= p.tasks.length) return p;
    p = relink(p, (k) => (k === i ? j : k === j ? i : k)).plan;
    [p.tasks[i], p.tasks[j]] = [p.tasks[j], p.tasks[i]];
    return p;
  }

  // Rewrites the row numbers in every task's Depends on. map takes an old
  // row index and gives the new one, or -1 when that task is gone. A number
  // only counts as a row when it's a row of this plan, as in resolveAfter.
  // Returns the plan and the links dropped: [{ task, token }] by old index.
  function relink(plan, map) {
    const p = normalize(plan);
    const n = p.tasks.length;
    const dropped = [];
    p.tasks.forEach((t, ti) => {
      const parts = String(t.after || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);
      let touched = false;
      const kept = [];
      for (const token of parts) {
        const m = token.match(/^(#|row\s*|task\s*)?(\d+)$/i);
        const k = m ? Number(m[2]) - 1 : -1;
        if (!m || k < 0 || k >= n) {
          kept.push(token);
          continue;
        }
        const to = map(k);
        if (to === k) kept.push(token);
        else if (to < 0) {
          dropped.push({ task: ti, token });
          touched = true;
        } else {
          kept.push(`${m[1] || ""}${to + 1}`);
          touched = true;
        }
      }
      if (touched) t.after = kept.join(", ");
    });
    return { plan: p, dropped };
  }

  // "Add to the plan": the imported tasks go after the ones there are, with
  // their row-number links moved down to match. A plan with nothing filled
  // in yet is replaced, keeping its name.
  function appendPlan(plan, extra) {
    const p = normalize(plan);
    let more = normalize(extra).tasks;
    if (!p.tasks.some(isUsed)) return { plan: { name: p.name, tasks: more.slice(0, MAX_TASKS) }, added: Math.min(more.length, MAX_TASKS), over: Math.max(0, more.length - MAX_TASKS) };
    const room = MAX_TASKS - p.tasks.length;
    const offset = p.tasks.length;
    more = relink({ tasks: more }, (k) => k + offset).plan.tasks;
    const added = Math.max(0, Math.min(room, more.length));
    p.tasks.push(...more.slice(0, added));
    return { plan: p, added, over: more.length - added };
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
        } else if (endGiven !== null) {
          // An end date wins over working days: it's the date someone typed.
          const from = given !== null ? nextWorkday(given) : start;
          if (endGiven < from) {
            add("error", "end-before-start", i, `${label(i)} ends before it starts`, `It ends on ${niceDate(endGiven)}, before it starts on ${niceDate(from)}. It was given 1 working day.`);
            days = 1;
          } else {
            days = Math.max(1, workdaysBetween(from, endGiven));
            if (t.days !== null && t.days !== days) add("warning", "end-days-disagree", i, `${label(i)}: the end date and working days disagree`, `It has ${count(t.days, "working day")}, but ${niceDate(from)} to ${niceDate(endGiven)} is ${count(days, "working day")}. The end date was used. Clear the one that's wrong.`);
          }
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

  // The field that fixes a check, so "Go to the task" can put the cursor
  // there: Depends on for links, Start for dates, Working days for length.
  const FIX_FIELD = {
    loop: "after", self: "after", "unknown-dep": "after", "no-start": "start", "early-start": "start", "weekend-start": "start",
    "no-length": "days", "end-days-disagree": "days", "end-before-start": "end", "no-name": "name", "milestone-days": "milestone",
  };
  const FIELD_NAME = { name: "Task", group: "Group", start: "Start", days: "Working days", end: "End date", after: "Depends on", milestone: "Milestone", done: "% done" };

  function fixField(issue) {
    return (issue && FIX_FIELD[issue.kind]) || "name";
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
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function clip(s, n) {
    const t = String(s);
    return t.length > n ? `${t.slice(0, n - 1)}…` : t;
  }

  // ---------------------------------------------------------------------------
  // Exports

  const COLUMNS = ["Task", "Group", "Start", "Working days", "End", "Depends on", "Milestone", "% done", "Critical"];
  // The CSV holds each task as it was set (the first eight columns, as in
  // the task table), so it reads back in as the same plan, and then the
  // planned dates and the critical path for reading.
  const CSV_COLUMNS = ["Task", "Group", "Start", "Working days", "End", "Depends on", "Milestone", "% done", "Planned start", "Planned end", "Planned working days", "Critical"];

  function exportRows(result) {
    return result.rows.filter((r) => r.used).map((r) => [
      r.label, r.group, isoDate(r.start), r.milestone ? "0" : r.days === null ? "" : String(r.days), isoDate(r.end),
      result.plan.tasks[r.index].after, r.milestone ? "Yes" : "", String(r.done), r.critical ? "Yes" : "",
    ]);
  }

  // Tasks with nothing in them are left out of the CSV, so row numbers in
  // Depends on are renumbered to match the rows that are there.
  function csvRows(result) {
    const used = result.rows.filter((r) => r.used).map((r) => r.index);
    const at = new Map(used.map((k, n) => [k, n]));
    const p = relink(result.plan, (k) => (at.has(k) ? at.get(k) : -1)).plan;
    return used.map((k) => {
      const t = p.tasks[k];
      const r = result.rows[k];
      return [
        t.name, t.group, t.start, t.days === null ? "" : String(t.days), t.end, t.after, t.milestone ? "Yes" : "", String(t.done),
        isoDate(r.start), isoDate(r.end), r.start === null ? "" : r.milestone ? "0" : String(r.days), r.critical ? "Yes" : "",
      ];
    });
  }

  function toCSV(result) {
    return [CSV_COLUMNS, ...csvRows(result)].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // "Copy formatted": the plan as a table that keeps its borders and header
  // row in Word, Outlook, Confluence, Jira and Teams, and as tab-separated
  // rows that paste into Excel columns. Critical tasks are in bold.
  const CELL = "border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top";

  function toHTMLTable(result) {
    const out = [];
    if (result.plan.name) out.push(`<h2>${esc(result.plan.name)}</h2>`);
    if (result.counted) out.push(`<p>${esc(`Starts ${niceDate(result.projectStart)} and ends ${niceDate(result.projectEnd)}: ${count(result.totalDays, "working day")}.`)}</p>`);
    out.push('<table style="border-collapse:collapse">', `<thead><tr>${COLUMNS.map((c) => `<th style="${CELL};background:#eef2f7">${esc(c)}</th>`).join("")}</tr></thead>`, "<tbody>");
    for (const r of exportRows(result)) {
      const crit = r[8] === "Yes";
      out.push(`<tr>${r.map((v, i) => `<td style="${CELL}${crit && i === 0 ? ";font-weight:bold" : ""}">${esc(v)}</td>`).join("")}</tr>`);
    }
    out.push("</tbody>", "</table>");
    if (result.criticalPath.length) out.push(`<p><strong>Critical path:</strong> ${esc(result.criticalPath.map((i) => result.rows[i].label).join(" → "))}</p>`);
    return out.join("\n") + "\n";
  }

  function toTSV(result) {
    return [COLUMNS, ...exportRows(result)].map((r) => r.map(tsvCell).join("\t")).join("\r\n") + "\r\n";
  }

  function tsvCell(v) {
    const s = String(v == null ? "" : v).replace(/[\t\r\n]+/g, " ").trim();
    return /^[=+\-@]/.test(s) ? `'${s}` : s;
  }

  // What the Download button saves. The CSV starts with a byte order mark
  // so Excel reads accents and dashes as UTF-8; the copy in the box doesn't.
  function exportFile(result, format) {
    const name = String(result.plan.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "gantt-chart";
    if (format === "md") return { text: toMarkdown(result), type: "text/markdown;charset=utf-8", name: `${name}.md` };
    return { text: `\uFEFF${toCSV(result)}`, type: "text/csv;charset=utf-8", name: `${name}.csv` };
  }

  // forPack: the project pack's version. It leaves out the plan's name (the
  // pack shows it above), puts the checks under a heading, and escapes
  // everything that would read as formatting, not only the | of a table.
  function toMarkdown(result, forPack) {
    const md = forPack
      ? (s) => String(s).replace(/\s*\r?\n\s*/g, " ").replace(/([\\`*_[\]<>#|])/g, "\\$1")
      : (s) => String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const lines = [];
    if (result.plan.name && !forPack) lines.push(`## ${md(result.plan.name)}`, "");
    if (result.counted) lines.push(`Starts ${niceDate(result.projectStart)} and ends ${niceDate(result.projectEnd)}: ${count(result.totalDays, "working day")}.`, "");
    lines.push(`| ${COLUMNS.join(" | ")} |`);
    lines.push(`| ${COLUMNS.map((c, i) => ([3, 7].includes(i) ? "--:" : "---")).join(" | ")} |`);
    for (const r of exportRows(result)) lines.push(`| ${r.map(md).join(" | ")} |`);
    if (result.criticalPath.length) lines.push("", `${forPack ? "**Critical path:**" : "Critical path:"} ${result.criticalPath.map((i) => md(result.rows[i].label)).join(" → ")}`);
    const real = result.issues.filter((x) => x.level !== "info");
    if (real.length) {
      lines.push("", forPack ? "### Checks" : "Checks:");
      if (forPack) lines.push("");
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

  // Column names for each field, best first, as people, Jira and Azure
  // DevOps write them: Summary or Title for the task, Epic Link or Parent for
  // the group, Start date, Due date or Target Date for the dates, Original
  // Estimate for the length. Each field takes the best column it finds, and
  // each column is used once.
  const FIELD_HEADS = {
    name: ["task", "task name", "name", "tasks", "activity", "item", "step", "what", "summary", "title", "work item", "story", "feature", "requirement"],
    group: ["group", "phase", "stage", "workstream", "category", "section", "epic", "epic link", "epic name", "parent", "parent summary", "parent link",
      "component", "components", "area", "area path", "fix version", "release", "sprint", "iteration", "iteration path"],
    start: ["start", "starts", "start date", "begin", "begin date", "from", "target start", "planned start", "scheduled start"],
    days: ["working days", "days", "duration", "length", "work days", "effort (days)", "duration (days)", "planned working days"],
    estimate: ["original estimate", "original estimate (hours)", "estimate (hours)"],
    end: ["end", "ends", "end date", "finish", "finish date", "due", "due date", "target date", "target end", "deadline", "to", "planned end", "scheduled end"],
    after: ["depends on", "depends", "dependency", "dependencies", "after", "predecessor", "predecessors", "waits for", "blocked by", "is blocked by"],
    milestone: ["milestone", "is milestone", "milestone?"],
    done: ["% done", "done", "percent done", "% complete", "percent complete", "complete", "progress", "%"],
    status: ["status", "state"],
  };
  // Columns left out without a note: what the CSV adds for people to read
  // (the planned dates and the critical path), and trackers' ids and types.
  const QUIET = ["critical", "critical path", "notes", "note", "planned start", "planned end", "planned working days",
    "issue key", "key", "id", "issue id", "work item id", "issue type", "work item type", "type"];
  const DEFAULT_ORDER = ["name", "group", "start", "days", "end", "after", "milestone", "done"];

  // A column name as it's compared: lower case, and Jira's "Custom field
  // (Start date)" and "Fix Version/s" read as the plain name.
  function headKey(cell) {
    return String(cell == null ? "" : cell).replace(/^\uFEFF/, "").trim().toLowerCase().replace(/\s+/g, " ")
      .replace(/^custom field\s*\((.*)\)$/, "$1").replace(/\/s\b/g, "").replace(/[\s:*]+$/, "");
  }

  // { field: column } for a header row, plus the columns nothing used.
  function pickColumns(head) {
    const keys = head.map(headKey);
    const cols = {};
    const used = new Set();
    for (const [field, names] of Object.entries(FIELD_HEADS)) {
      for (const n of names) {
        const i = keys.findIndex((k, j) => k === n && !used.has(j));
        if (i >= 0) {
          cols[field] = i;
          used.add(i);
          break;
        }
      }
    }
    const quiet = keys.map((k, i) => (!used.has(i) && QUIET.includes(k) ? i : -1)).filter((i) => i >= 0);
    const unknown = keys.map((k, i) => (!used.has(i) && k && !QUIET.includes(k) ? i : -1)).filter((i) => i >= 0);
    // This tool's own CSV: its Start, Working days and End are what was set,
    // so they're read as they are, even when they agree.
    const own = CSV_COLUMNS.every((c) => keys.includes(headKey(c)));
    return { cols, recognised: used.size + quiet.length, unknown, own };
  }

  // A length from an estimate: "1w 2d 4h" (Jira's way of writing it), "16h",
  // "3d", or a bare number. A bare number is hours (Azure DevOps), or seconds
  // when it's 600 or more (Jira's CSV export). A working day is 8 hours and
  // a week 5 days. Returns working days, at least 1, or null.
  const UNIT_HOURS = { w: 40, d: 8, h: 1, m: 1 / 60 };

  function readEstimate(v) {
    const s = String(v == null ? "" : v).trim().toLowerCase();
    if (!s) return null;
    let hours = null;
    if (/^\d+(?:\.\d+)?$/.test(s)) {
      const n = Number(s);
      hours = n >= 600 ? n / 3600 : n;
    } else {
      const parts = s.match(/\d+(?:\.\d+)?\s*(?:weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m)(?![a-z])/g);
      if (parts && parts.join("").replace(/\s+/g, "") === s.replace(/[\s,]+/g, "")) {
        hours = parts.reduce((sum, p) => {
          const m = p.match(/^(\d+(?:\.\d+)?)\s*([a-z])/);
          return sum + Number(m[1]) * UNIT_HOURS[m[2]];
        }, 0);
      }
    }
    if (hours === null || !(hours > 0)) return null;
    return Math.min(MAX_DAYS, Math.max(1, Math.ceil(hours / 8 - 1e-9)));
  }

  function unknownNote(names) {
    const q = names.map(quote);
    if (q.length === 1) return `The column ${q[0]} wasn't recognised, so it was left out.`;
    const shown = q.length > 6 ? [...q.slice(0, 5), `${q.length - 5} more`] : q;
    return `The columns ${joinList(shown)} weren't recognised, so they were left out.`;
  }

  // Returns { plan, notes } or { plan: null, notes } when nothing usable.
  function importPlan(input) {
    const rows = parseDelimited(input);
    const notes = [];
    if (!rows.length) return { plan: null, notes: ["There was nothing to import."] };
    const picked = pickColumns(rows[0]);
    let cols;
    let body;
    if (picked.cols.name !== undefined && picked.recognised >= 2) {
      cols = picked.cols;
      body = rows.slice(1);
      if (picked.unknown.length) notes.push(unknownNote(picked.unknown.map((i) => rows[0][i].trim())));
    } else {
      cols = Object.fromEntries(DEFAULT_ORDER.map((k, i) => [k, i]));
      body = rows;
      notes.push("There was no header row, so the columns were read as Task, Group, Start, Working days, End, Depends on, Milestone and % done.");
    }
    const cell = (r, k) => (cols[k] !== undefined ? (r[cols[k]] || "").trim() : "");
    const tasks = [];
    const monthFirst = [];
    for (const r of body) {
      if (tasks.length >= MAX_TASKS) {
        notes.push(`Only the first ${MAX_TASKS} tasks were kept.`);
        break;
      }
      const t = blankTask();
      t.days = null;
      const where = `Row ${tasks.length + 1}`;
      for (const c of ["name", "group", "after"]) t[c] = unguard(cell(r, c));
      for (const c of ["start", "end"]) {
        const v = cell(r, c);
        if (!v) continue;
        const d = readDate(v);
        if (d.note && /month\/day\/year/.test(d.note)) monthFirst.push(`${where}, ${c}: ${d.note}`);
        else if (d.note) notes.push(`${where}, ${c}: ${d.note}`);
        t[c] = d.day === null ? "" : isoDate(d.day);
      }
      const days = cell(r, "days");
      if (days) {
        t.days = readDays(days);
        if (t.days === null && !/^0+$/.test(days)) notes.push(`${where}: “${days}” isn't a number of working days.`);
        if (/^0+$/.test(days)) t.milestone = true;
      } else if (cell(r, "estimate")) {
        t.days = readEstimate(cell(r, "estimate"));
        if (t.days === null) notes.push(`${where}: “${cell(r, "estimate")}” isn't an estimate this tool can read.`);
      }
      const ms = cell(r, "milestone");
      if (ms) t.milestone = /^(y|yes|true|x|1|milestone|✓)$/i.test(ms);
      const done = cell(r, "done");
      if (done) t.done = readDone(done);
      else if (/^(done|closed|resolved|complete|completed|finished)$/i.test(cell(r, "status"))) t.done = 100;
      if (!isUsed(t)) continue;
      // Working days and an end date: when they agree, the working days are
      // kept so the task moves as a block; when they don't, both are kept,
      // the end date is used and the checks say so. This tool's own CSV has
      // them as they were set, so it's read as it is.
      if (t.days !== null && t.end && !t.milestone && !picked.own) {
        const from = parseDate(t.start);
        if (from !== null) {
          const span = workdaysBetween(nextWorkday(from), parseDate(t.end));
          if (span === t.days) t.end = "";
          else notes.push(`Row ${tasks.length + 1}: the end date and working days disagree (${count(t.days, "working day")}, but the dates span ${count(span, "working day")}). The end date was used.`);
        } else notes.push(`Row ${tasks.length + 1} has an end date and working days but no start, so the end date was used.`);
      }
      tasks.push(t);
    }
    // A spreadsheet of US dates would give one note per cell; one says it.
    if (monthFirst.length === 1) notes.push(monthFirst[0]);
    else if (monthFirst.length) notes.push(`${monthFirst.length} dates, such as ${monthFirst[0].replace(/^.*?: (“[^”]*”).*$/, "$1")}, were read as month/day/year.`);
    if (!tasks.length) return { plan: null, notes: notes.concat("No task rows were found.") };
    return { plan: normalize({ name: "", tasks }), notes };
  }

  // A leading apostrophe was added on export so a spreadsheet doesn't run
  // the cell as a formula; it comes off again here.
  function unguard(v) {
    return String(v).replace(/^'(?=[=+\-@])/, "");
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
    return workFrom(data);
  }

  // The plan in a value as it's stored ({ version, plan }), already parsed:
  // from storage, a project file or a share link, so untrusted. Returns the
  // plan, or null when it isn't one this version can read.
  function workFrom(data) {
    try {
      if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.plan) || !Array.isArray(data.plan.tasks)) return null;
      return normalize(data.plan);
    } catch (e) {
      return null;
    }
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

  // The saved plan, when there is one that isn't blank.
  function savedWork(storage) {
    const saved = loadWork(storage);
    return saved && !isBlankWork(saved) ? saved : null;
  }

  // Before a changed sample is saved over it, the saved plan is copied to
  // BACKUP_KEY. Returns it, or null when there was nothing to keep.
  function backupWork(storage) {
    const saved = savedWork(storage);
    if (!saved) return null;
    try {
      storage.setItem(BACKUP_KEY, serializeWork(saved));
    } catch (e) {
      // The plan is still on the Undo list in the page.
    }
    return saved;
  }

  // A sample's plan with real dates. Samples give dates as days from the
  // Monday three weeks before today (startIn, endIn), so the plan is
  // under way and the today line shows whenever the sample is opened.
  function sampleStart(today) {
    const t = typeof today === "number" ? today : todayDay();
    const d = t - 21;
    return d - ((weekday(d) + 6) % 7);
  }

  // The Monday after today, where a template starts.
  function nextMonday(today) {
    let d = (typeof today === "number" ? today : todayDay()) + 1;
    while (weekday(d) !== 1) d++;
    return d;
  }

  // A template's plan: the user's own work, starting next Monday. Its dates
  // are days from that Monday (startIn, endIn), like a sample's.
  function templatePlan(template, today) {
    const base = nextMonday(today);
    const p = isObject(template) && isObject(template.plan) ? template.plan : {};
    const tasks = (Array.isArray(p.tasks) ? p.tasks : []).map((x) => {
      const t = isObject(x) ? { ...x } : {};
      if (typeof t.startIn === "number") t.start = isoDate(base + t.startIn);
      if (typeof t.endIn === "number") t.end = isoDate(base + t.endIn);
      return t;
    });
    return normalize({ ...p, tasks });
  }

  function samplePlan(sample, today) {
    const base = sampleStart(today);
    const p = isObject(sample) && isObject(sample.plan) ? sample.plan : {};
    const tasks = (Array.isArray(p.tasks) ? p.tasks : []).map((x) => {
      const t = isObject(x) ? { ...x } : {};
      if (typeof t.startIn === "number") t.start = isoDate(base + t.startIn);
      if (typeof t.endIn === "number") t.end = isoDate(base + t.endIn);
      return t;
    });
    return normalize({ ...p, tasks });
  }

  // A plan from a #share= link (the value it carries, as stored) wins; then
  // a #sample=<id> link; then saved work; then the default sample as a
  // worked example. A saved plan that can't be read opens as an empty one
  // ("damaged"), so the page can say so, not as the example. Nothing is
  // saved here.
  function startingPoint(hash, storage, samples, defaultId, today, shared) {
    const fromLink = shared === undefined || shared === null ? null : workFrom(shared);
    if (fromLink) return { from: "shared", plan: fromLink, sampleId: null };
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", plan: samplePlan(sample, today), sampleId: sample.id };
    const raw = rawWork(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", plan: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", plan: blankPlan(), sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", plan: samplePlan(example, today), sampleId: example.id };
    return { from: "empty", plan: blankPlan(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments (see ../shared/workspace.js)

  // The plan's name and a short count for My workspace:
  // "10 tasks and 2 milestones, ends 12 Mar 2027". Empty rows aren't counted.
  function workInfo(plan) {
    const p = normalize(plan);
    const used = p.tasks.filter(isUsed);
    if (!used.length) return { title: p.name, summary: "No tasks yet" };
    const ms = used.filter((t) => t.milestone).length;
    const tasks = used.length - ms;
    const what = [tasks && count(tasks, "task"), ms && count(ms, "milestone")].filter(Boolean).join(" and ");
    const end = schedule(p).projectEnd;
    const when = end === null ? "no dates yet" : `ends ${shortDate(end)} ${new Date(end * 86400000).getUTCFullYear()}`;
    const summary = `${what}, ${when}`;
    return { title: p.name, summary: summary.length > 60 ? `${summary.slice(0, 59)}…` : summary };
  }

  // What a comment can be about: each task and milestone with anything in
  // it, in plan order. Its id comes from its name (its row number while it
  // has none), so a comment stays with it when rows are moved. index is
  // the row it's in now.
  function commentItems(plan) {
    const p = normalize(plan);
    const seen = new Map();
    const out = [];
    p.tasks.forEach((t, i) => {
      if (!isUsed(t)) return;
      let id = (t.name ? `task:${t.name.toLowerCase()}` : `task-no:${i + 1}`).slice(0, 190);
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      if (n > 1) id = `${id}~${n}`;
      out.push({ id, label: `${taskLabel(p, i)}${t.milestone ? " (milestone)" : ""}`, index: i });
    });
    return out;
  }

  // The plan for the project pack: when it starts and ends, every task as
  // scheduled in a table, the critical path and the checks. saved is the
  // value stored for this tool (untrusted). Returns { title, markdown }, or
  // null when there are no tasks. Never throws.
  function pack(saved) {
    try {
      const p = workFrom(saved);
      if (!p || !p.tasks.some(isUsed)) return null;
      return { title: p.name, markdown: toMarkdown(schedule(p), true) };
    } catch (e) {
      return null;
    }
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
    MAX_TASKS, TOOL_ID, STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION, COLUMNS, CSV_COLUMNS, COLORS, FIELD_NAME,
    dayOf, readDate, parseDate, isoDate, niceDate, shortDate, weekday, isWorkday, nextWorkday, prevWorkday,
    addWorkdays, workdaysBetween, todayDay,
    blankTask, blankPlan, normalize, readDays, readDone, addTask, removeTask, removeTaskReport, moveTask, relink, appendPlan, taskLabel, isUsed,
    resolveAfter, findCycles, schedule, fixField, summaryLine, layout, toSVG,
    toCSV, toMarkdown, toHTMLTable, toTSV, exportFile, parseDelimited, importPlan, headKey, pickColumns, readEstimate,
    openStorage, serializeWork, parseWork, workFrom, rawWork, loadWork, saveWork, isBlankWork, savedWork, backupWork, sampleStart, samplePlan, startingPoint,
    nextMonday, templatePlan, workInfo, commentItems, pack,
  };
});
