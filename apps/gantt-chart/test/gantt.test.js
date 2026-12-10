// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../src/gantt.js");
const { SAMPLES } = require("../src/samples.js");

const D = (s) => G.parseDate(s);
const iso = G.isoDate;
const plan = (tasks) => ({ name: "", tasks });
const T = (name, extra) => Object.assign({ name, start: "", days: 1, after: "" }, extra || {});
const kinds = (r) => r.issues.map((x) => x.kind);
const row = (r, name) => r.rows.find((x) => x.name === name);
// Samples are dated from today; this "today" puts their first Monday on 4 Jan 2027.
const TODAY = G.parseDate("2027-01-25");
const sample = (id) => G.samplePlan(SAMPLES.find((s) => s.id === id), TODAY);

// --- Dates ------------------------------------------------------------------

test("ISO dates round trip", () => {
  assert.equal(iso(D("2027-01-04")), "2027-01-04");
  assert.equal(iso(D("2024-02-29")), "2024-02-29");
});

test("impossible dates are rejected", () => {
  assert.equal(D("2027-02-30"), null);
  assert.equal(D("2027-13-01"), null);
  assert.equal(D("soon"), null);
  assert.equal(D(""), null);
});

test("readDate accepts written-out months", () => {
  assert.equal(iso(D("4 Jan 2027")), "2027-01-04");
  assert.equal(iso(D("January 4, 2027")), "2027-01-04");
  assert.equal(iso(D("Mon 4 Jan 2027")), "2027-01-04");
});

test("slash dates are month first unless the first number is over 12", () => {
  const a = G.readDate("1/4/2027");
  assert.equal(iso(a.day), "2027-01-04");
  assert.match(a.note, /month\/day/);
  assert.equal(iso(D("25/01/2027")), "2027-01-25");
  assert.equal(G.readDate("01/25/2027").note, null);
  assert.equal(iso(D("1/4/27")), "2027-01-04");
});

test("dates ignore a time part", () => {
  assert.equal(iso(D("2027-01-04T09:00:00")), "2027-01-04");
});

test("weekday and isWorkday", () => {
  assert.equal(G.weekday(D("2027-01-04")), 1); // Monday
  assert.equal(G.isWorkday(D("2027-01-08")), true); // Friday
  assert.equal(G.isWorkday(D("2027-01-09")), false); // Saturday
  assert.equal(G.isWorkday(D("2027-01-10")), false); // Sunday
});

test("nextWorkday and prevWorkday skip weekends", () => {
  assert.equal(iso(G.nextWorkday(D("2027-01-09"))), "2027-01-11");
  assert.equal(iso(G.nextWorkday(D("2027-01-06"))), "2027-01-06");
  assert.equal(iso(G.prevWorkday(D("2027-01-10"))), "2027-01-08");
});

test("addWorkdays counts the first day and skips weekends", () => {
  assert.equal(iso(G.addWorkdays(D("2027-01-04"), 1)), "2027-01-04");
  assert.equal(iso(G.addWorkdays(D("2027-01-04"), 5)), "2027-01-08");
  assert.equal(iso(G.addWorkdays(D("2027-01-07"), 5)), "2027-01-13"); // Thu to Wed
  assert.equal(iso(G.addWorkdays(D("2027-01-04"), 10)), "2027-01-15");
});

test("workdaysBetween counts both ends", () => {
  assert.equal(G.workdaysBetween(D("2027-01-04"), D("2027-01-08")), 5);
  assert.equal(G.workdaysBetween(D("2027-01-04"), D("2027-01-11")), 6);
  assert.equal(G.workdaysBetween(D("2027-01-08"), D("2027-01-04")), 0);
});

test("niceDate and shortDate", () => {
  assert.equal(G.niceDate(D("2027-01-04")), "Mon 4 Jan 2027");
  assert.equal(G.niceDate(D("2027-01-04"), false), "Mon 4 Jan");
  assert.equal(G.shortDate(D("2027-03-15")), "15 Mar");
  assert.equal(G.niceDate(null), "");
});

test("todayDay uses the local calendar date", () => {
  assert.equal(iso(G.todayDay(new Date(2027, 0, 4, 23, 30))), "2027-01-04");
});

// --- Model ------------------------------------------------------------------

test("readDays accepts numbers and units", () => {
  assert.equal(G.readDays("5"), 5);
  assert.equal(G.readDays("5d"), 5);
  assert.equal(G.readDays("3 days"), 3);
  assert.equal(G.readDays(2.4), 2);
  assert.equal(G.readDays(""), null);
  assert.equal(G.readDays("0"), null);
  assert.equal(G.readDays("lots"), null);
});

test("readDone accepts percents and spreadsheet fractions, clamped", () => {
  assert.equal(G.readDone("40%"), 40);
  assert.equal(G.readDone("0.4"), 40);
  assert.equal(G.readDone(150), 100);
  assert.equal(G.readDone("x"), 0);
  assert.equal(G.readDone(""), 0);
});

test("normalize cleans up a task", () => {
  const p = G.normalize({ name: "  P ", tasks: [{ name: " A  b ", start: "4 Jan 2027", days: "3", milestone: "yes", done: "50%" }] });
  assert.equal(p.name, "P");
  assert.deepEqual(p.tasks[0], { name: "A b", group: "", start: "2027-01-04", days: 3, end: "", after: "", milestone: false, done: 50 });
});

test("normalize survives junk", () => {
  assert.deepEqual(G.normalize(null), { name: "", tasks: [] });
  assert.deepEqual(G.normalize({ tasks: [null] }).tasks[0].name, "");
});

test("addTask copies the group and waits for the last task", () => {
  const p = G.addTask({ tasks: [{ name: "Design", group: "Build" }] });
  assert.equal(p.tasks.length, 2);
  assert.equal(p.tasks[1].group, "Build");
  assert.equal(p.tasks[1].after, "Design");
});

test("moveTask and removeTask", () => {
  const p = { tasks: [T("a"), T("b"), T("c")] };
  assert.deepEqual(G.moveTask(p, 0, 1).tasks.map((t) => t.name), ["b", "a", "c"]);
  assert.deepEqual(G.moveTask(p, 0, -1).tasks.map((t) => t.name), ["a", "b", "c"]);
  assert.deepEqual(G.removeTask(p, 1).tasks.map((t) => t.name), ["a", "c"]);
});

// --- Dependencies -----------------------------------------------------------

test("resolveAfter finds tasks by name, any case, and by row number", () => {
  const p = G.normalize(plan([T("Design"), T("Build"), T("Test", { after: "design, #2" })]));
  assert.deepEqual(G.resolveAfter(p, 2).deps, [0, 1]);
});

test("resolveAfter reports unknown names and self links", () => {
  const p = G.normalize(plan([T("A", { after: "A, Nope" })]));
  const r = G.resolveAfter(p, 0);
  assert.equal(r.self, true);
  assert.deepEqual(r.unknown, ["Nope"]);
});

test("findCycles finds each loop once", () => {
  const { loops, loopOf } = G.findCycles([[1], [0], [1], [4], [3]]);
  assert.deepEqual(loops, [[0, 1], [3, 4]]);
  assert.equal(loopOf[2], null);
});

// --- Schedule ---------------------------------------------------------------

test("a task ends after its working days", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-07", days: 5 })]));
  assert.equal(iso(row(r, "A").end), "2027-01-13");
  assert.equal(r.totalDays, 5);
});

test("a dependent task starts the working day after its predecessor ends", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 5 }), T("B", { days: 2, after: "A" })]));
  assert.equal(iso(row(r, "B").start), "2027-01-11");
  assert.equal(iso(row(r, "B").end), "2027-01-12");
});

test("a task waiting for several starts after the last one", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 2 }), T("B", { start: "2027-01-04", days: 4 }), T("C", { after: "A, B" })]));
  assert.equal(iso(row(r, "C").start), "2027-01-08");
  assert.equal(row(r, "C").driver, 1);
});

test("a task set to start too early is pushed and flagged", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 5 }), T("B", { start: "2027-01-06", days: 2, after: "A" })]));
  assert.equal(iso(row(r, "B").start), "2027-01-11");
  assert.equal(row(r, "B").pushed, true);
  const x = r.issues.find((i) => i.kind === "early-start");
  assert.equal(x.level, "warning");
  assert.match(x.text, /moved to Mon 11 Jan 2027/);
});

test("a later start date than the dependency is kept", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 1 }), T("B", { start: "2027-01-20", after: "A" })]));
  assert.equal(iso(row(r, "B").start), "2027-01-20");
  assert.equal(row(r, "B").driver, null);
  assert.ok(!kinds(r).includes("early-start"));
});

test("a weekend start moves to Monday with a note", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-09", days: 1 })]));
  assert.equal(iso(row(r, "A").start), "2027-01-11");
  assert.equal(r.issues[0].kind, "weekend-start");
  assert.equal(r.issues[0].level, "info");
});

test("an end date gives the length when days is empty", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: null, end: "2027-01-15" })]));
  assert.equal(row(r, "A").days, 10);
  assert.equal(iso(row(r, "A").end), "2027-01-15");
});

test("a pushed task keeps the length from its start and end dates", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 5 }), T("B", { start: "2027-01-04", days: null, end: "2027-01-06", after: "A" })]));
  assert.equal(row(r, "B").days, 3);
  assert.equal(iso(row(r, "B").end), "2027-01-13");
});

test("an end before the start is a problem", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-08", days: null, end: "2027-01-04" })]));
  assert.ok(kinds(r).includes("end-before-start"));
  assert.equal(row(r, "A").days, 1);
});

test("no length is a warning and counts as one day", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: null })]));
  assert.ok(kinds(r).includes("no-length"));
  assert.equal(iso(row(r, "A").end), "2027-01-04");
});

test("a milestone is one moment and the next task can start the same day", () => {
  const r = G.schedule(plan([T("Kick-off", { start: "2027-01-04", milestone: true, days: 5 }), T("Work", { days: 2, after: "Kick-off" })]));
  assert.equal(row(r, "Kick-off").end, row(r, "Kick-off").start);
  assert.equal(row(r, "Kick-off").days, 0);
  assert.equal(iso(row(r, "Work").start), "2027-01-04");
  assert.ok(kinds(r).includes("milestone-days"));
});

test("a task with no start and no link starts with the project", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-05", days: 2 }), T("B", { days: 1 })]));
  assert.equal(iso(row(r, "B").start), "2027-01-05");
  assert.ok(kinds(r).includes("no-start"));
});

test("with no dates anywhere it's a problem and nothing is placed", () => {
  const r = G.schedule(plan([T("A")]));
  assert.equal(r.counted, 0);
  assert.equal(r.issues[0].level, "error");
  assert.equal(r.projectEnd, null);
});

test("a loop is flagged once, and its tasks are still placed", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", after: "B" }), T("B", { start: "2027-01-04", after: "A" }), T("C", { after: "B" })]));
  const loops = r.issues.filter((x) => x.kind === "loop");
  assert.equal(loops.length, 1);
  assert.deepEqual(loops[0].tasks, [0, 1]);
  assert.equal(r.byTask[1].some((x) => x.kind === "loop"), true);
  assert.notEqual(row(r, "A").start, null);
  assert.equal(iso(row(r, "C").start), "2027-01-05");
});

test("a task waiting for itself is a problem", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", after: "A" })]));
  assert.ok(kinds(r).includes("self"));
  assert.ok(!kinds(r).includes("loop"));
});

test("an unknown link is a warning and is ignored", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", after: "Ghost" })]));
  assert.ok(kinds(r).includes("unknown-dep"));
  assert.equal(iso(row(r, "A").start), "2027-01-04");
});

test("dependencies are followed whatever the row order", () => {
  const r = G.schedule(plan([T("B", { days: 2, after: "A" }), T("A", { start: "2027-01-04", days: 3 })]));
  assert.equal(iso(row(r, "B").start), "2027-01-07");
});

test("a task with no name gets a warning and a fallback label", () => {
  const r = G.schedule(plan([T("", { start: "2027-01-04" })]));
  assert.equal(r.rows[0].label, "Task 1");
  assert.ok(kinds(r).includes("no-name"));
});

test("empty rows are ignored", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04" }), { name: "", days: 5 }]));
  assert.equal(r.counted, 1);
  assert.equal(r.issues.length, 0);
});

test("problems come before warnings before notes", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-09", after: "Ghost" }), T("B", { start: "2027-01-04", after: "B" })]));
  const levels = r.issues.map((x) => x.level);
  assert.deepEqual(levels, levels.slice().sort((a, b) => ["error", "warning", "info"].indexOf(a) - ["error", "warning", "info"].indexOf(b)));
});

// --- Critical path ----------------------------------------------------------

test("the critical path is the longest chain to the end", () => {
  const r = G.schedule(plan([
    T("Start", { start: "2027-01-04", milestone: true }),
    T("Short", { days: 2, after: "Start" }),
    T("Long", { days: 6, after: "Start" }),
    T("Finish", { days: 1, after: "Short, Long" }),
  ]));
  assert.deepEqual(r.criticalPath.map((i) => r.rows[i].name), ["Start", "Long", "Finish"]);
  assert.equal(row(r, "Short").critical, false);
});

test("the chain stops at a task with its own later start", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 1 }), T("B", { start: "2027-01-11", days: 3, after: "A" })]));
  assert.deepEqual(r.criticalPath, [1]);
});

test("tasks that end together with the project are all critical", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 3 }), T("B", { start: "2027-01-05", days: 2 })]));
  assert.equal(row(r, "A").critical && row(r, "B").critical, true);
});

test("summaryLine", () => {
  assert.match(G.summaryLine(G.schedule(plan([T("A", { start: "2027-01-04", days: 3 })]))), /^1 task · ends Wed 6 Jan 2027 · 3 working days · no problems$/);
  assert.match(G.summaryLine(G.schedule(plan([T("A")]))), /Add a task/);
});

// --- Samples ----------------------------------------------------------------

test("website-relaunch: one pushed task, a weekend start, Go live on the critical path", () => {
  const r = G.schedule(sample("website-relaunch"));
  assert.deepEqual(kinds(r).sort(), ["early-start", "weekend-start"]);
  assert.equal(iso(r.projectEnd), "2027-03-02");
  const path = r.criticalPath.map((i) => r.rows[i].name);
  assert.equal(path[0], "Kick-off");
  assert.equal(path[path.length - 1], "Go live");
  assert.ok(path.includes("Visual design"));
  assert.ok(!path.includes("Write the new content"));
});

test("office-move: a loop and an unknown link", () => {
  const r = G.schedule(sample("office-move"));
  assert.ok(kinds(r).includes("loop"));
  assert.ok(kinds(r).includes("unknown-dep"));
  assert.equal(row(r, "Order furniture").days, 15);
});

test("every sample schedules every task and has a unique id", () => {
  const ids = new Set();
  for (const s of SAMPLES) {
    ids.add(s.id);
    const r = G.schedule(G.samplePlan(s, TODAY));
    assert.equal(r.counted, s.plan.tasks.length, s.id);
    assert.ok(r.criticalPath.length > 0, s.id);
  }
  assert.equal(ids.size, SAMPLES.length);
});

// --- Layout and SVG ---------------------------------------------------------

test("layout starts on a Monday and draws a bar, a diamond and group rows", () => {
  const r = G.schedule(sample("website-relaunch"));
  const l = G.layout(r, {});
  assert.equal(G.weekday(l.first), 1);
  assert.equal(G.weekday(l.last), 0);
  assert.ok(l.items.some((x) => x.tag === "polygon" && x.title && /Kick-off/.test(x.title)));
  assert.ok(l.items.some((x) => x.tag === "rect" && x.title && /Wireframes/.test(x.title)));
  assert.ok(l.items.some((x) => x.tag === "text" && x.text === "Design"));
});

test("layout draws a today line only when today is in range", () => {
  const r = G.schedule(sample("website-relaunch"));
  assert.ok(G.layout(r, { today: D("2027-01-20") }).items.some((x) => x.text === "Today"));
  assert.ok(!G.layout(r, { today: D("2030-01-01") }).items.some((x) => x.text === "Today"));
});

test("layout of an empty plan says what to do", () => {
  const l = G.layout(G.schedule(plan([])));
  assert.match(l.items[0].text, /Add a task/);
});

test("layout draws an arrow for each placed link", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 2 }), T("B", { days: 2, after: "A" })]));
  assert.equal(G.layout(r).items.filter((x) => x.tag === "path").length, 1);
});

test("toSVG escapes names and is well formed", () => {
  const r = G.schedule({ name: "R&D <plan>", tasks: [T('Say "hi" & <b>', { start: "2027-01-04", days: 2 })] });
  const svg = G.toSVG(r);
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.ok(svg.includes("R&amp;D &lt;plan&gt;"));
  assert.ok(!svg.includes("<b>"));
  assert.ok(svg.trim().endsWith("</svg>"));
});

// --- Exports ----------------------------------------------------------------

test("CSV has a header, computed dates and guards formulas", () => {
  const r = G.schedule(plan([T("=SUM(A1)", { start: "2027-01-04", days: 2, group: "x, y" })]));
  const lines = G.toCSV(r).split("\r\n");
  assert.equal(lines[0], G.COLUMNS.join(","));
  assert.equal(lines[1], `'=SUM(A1),"x, y",2027-01-04,2,2027-01-05,,,0,Yes`);
});

test("Markdown has the dates, the table, the critical path and the checks", () => {
  const md = G.toMarkdown(G.schedule(sample("website-relaunch")));
  assert.match(md, /^## Relaunching the website/);
  assert.match(md, /ends Tue 2 Mar 2027: 42 working days/);
  assert.match(md, /Critical path: Kick-off → /);
  assert.match(md, /- Warning: Visual design starts before Wireframes ends/);
});

test("Markdown escapes pipes", () => {
  const md = G.toMarkdown(G.schedule(plan([T("a|b", { start: "2027-01-04" })])));
  assert.ok(md.includes("a\\|b"));
});

// --- Import -----------------------------------------------------------------

test("parseDelimited handles tabs, quotes and blank lines", () => {
  assert.deepEqual(G.parseDelimited('a\tb\n\n"c\td"\te'), [["a", "b"], ["c\td", "e"]]);
  assert.deepEqual(G.parseDelimited("a;b;c\n1;2;3"), [["a", "b", "c"], ["1", "2", "3"]]);
});

test("importPlan reads named columns in any order", () => {
  const out = G.importPlan("Depends on\tTask\tStart\tDuration\tPhase\n\tDesign\t4 Jan 2027\t5d\tPlan\nDesign\tBuild\t\t10\tBuild");
  assert.equal(out.plan.tasks.length, 2);
  assert.deepEqual(out.plan.tasks[1], { name: "Build", group: "Build", start: "", days: 10, end: "", after: "Design", milestone: false, done: 0 });
  assert.equal(out.plan.tasks[0].start, "2027-01-04");
});

test("importPlan with no header uses the export column order", () => {
  const out = G.importPlan("Design,Plan,2027-01-04,5\nReview,Plan,,1,,Design,yes,50%");
  assert.match(out.notes[0], /no header row/);
  assert.equal(out.plan.tasks[1].milestone, true);
  assert.equal(out.plan.tasks[1].done, 50);
});

test("importPlan notes bad dates and unknown columns", () => {
  const out = G.importPlan("Task,Start,Owner\nA,someday,Sam");
  assert.ok(out.notes.some((n) => /Owner/.test(n)));
  assert.ok(out.notes.some((n) => /someday/.test(n)));
});

test("importPlan: zero days means a milestone", () => {
  const out = G.importPlan("Task,Start,Working days\nLaunch,2027-01-04,0");
  assert.equal(out.plan.tasks[0].milestone, true);
});

test("the CSV export imports back to the same schedule", () => {
  const first = G.schedule(sample("website-relaunch"));
  const again = G.schedule(G.importPlan(G.toCSV(first)).plan);
  assert.deepEqual(again.rows.map((r) => [iso(r.start), iso(r.end)]), first.rows.map((r) => [iso(r.start), iso(r.end)]));
  assert.equal(again.projectEnd, first.projectEnd);
});

test("importPlan with nothing usable", () => {
  assert.equal(G.importPlan("").plan, null);
  assert.equal(G.importPlan("Task,Start\n").plan, null);
});

// --- End date or working days -------------------------------------------------

test("a typed end date wins over working days, with a check that they disagree", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 5, end: "2027-01-29" })]));
  assert.equal(iso(row(r, "A").end), "2027-01-29");
  assert.equal(row(r, "A").days, 20);
  const x = r.issues.find((i) => i.kind === "end-days-disagree");
  assert.equal(x.level, "warning");
  assert.equal(x.title, "A: the end date and working days disagree");
  assert.match(x.text, /5 working days, but Mon 4 Jan 2027 to Fri 29 Jan 2027 is 20 working days\. The end date was used/);
  assert.equal(G.fixField(x), "days");
});

test("an end date and working days that agree raise no check", () => {
  const r = G.schedule(plan([T("A", { start: "2027-01-04", days: 5, end: "2027-01-08" })]));
  assert.deepEqual(kinds(r), []);
  assert.equal(iso(row(r, "A").end), "2027-01-08");
});

test("importPlan keeps working days when they agree with the end date, and both when they don't", () => {
  const out = G.importPlan("Task,Start,Working days,End\nA,2027-01-04,5,2027-01-08\nB,2027-01-04,5,2027-01-29\nC,,3,2027-01-15");
  assert.deepEqual(out.plan.tasks.map((t) => [t.days, t.end]), [[5, ""], [5, "2027-01-29"], [3, "2027-01-15"]]);
  assert.ok(out.notes.some((n) => /^Row 2: the end date and working days disagree \(5 working days, but the dates span 20 working days\)\. The end date was used\.$/.test(n)));
  assert.ok(out.notes.some((n) => /^Row 3 has an end date and working days but no start/.test(n)));
  const r = G.schedule(out.plan);
  assert.equal(iso(row(r, "B").end), "2027-01-29");
  assert.ok(r.issues.some((x) => x.kind === "end-days-disagree" && x.task === 1));
});

// --- Row-number links follow their task -----------------------------------------

const links = (p) => G.normalize(p).tasks.map((t) => t.after);

test("moving a task rewrites #n links in every task", () => {
  const p = plan([T("A"), T("B", { after: "#1" }), T("C", { after: "#2; A, row 1, task 2, 99" })]);
  const moved = G.moveTask(p, 0, 1);
  assert.deepEqual(moved.tasks.map((t) => t.name), ["B", "A", "C"]);
  assert.deepEqual(links(moved), ["#2", "", "#1, A, row 2, task 1, 99"]);
  const r = G.schedule(moved);
  assert.deepEqual(r.rows[0].deps, [1]);
  assert.deepEqual(G.resolveAfter(G.normalize(moved), 2).deps, [0, 1]);
});

test("removing a task drops #n links to it, says so, and renumbers the rest", () => {
  const p = plan([T("A"), T("B", { after: "#1" }), T("C", { after: "#1, #2, A" }), T("D", { after: "#3" })]);
  const res = G.removeTaskReport(p, 0);
  assert.deepEqual(res.plan.tasks.map((t) => t.name), ["B", "C", "D"]);
  assert.deepEqual(links(res.plan), ["", "#1, A", "#2"]);
  assert.deepEqual(res.dropped, [{ task: 0, token: "#1" }, { task: 1, token: "#1" }]);
  assert.deepEqual(G.removeTask(p, 0), res.plan);
  assert.deepEqual(G.removeTaskReport(p, 9).dropped, []);
});

test("a link to a later row survives the removal of an earlier one", () => {
  const p = plan([T("A"), T("B"), T("C", { after: "#2" })]);
  const out = G.removeTask(p, 0);
  assert.equal(G.resolveAfter(out, 1).deps[0], 0);
  assert.equal(out.tasks[G.resolveAfter(out, 1).deps[0]].name, "B");
});

test("Insert below adds a task under a row, waiting for it, and renumbers links", () => {
  const p = plan([T("A", { group: "Plan" }), T("B", { group: "Build", after: "#1" }), T("C", { after: "#2" })]);
  const out = G.addTask(p, 1);
  assert.deepEqual(out.tasks.map((t) => t.name), ["A", "", "B", "C"]);
  assert.equal(out.tasks[1].group, "Plan");
  assert.equal(out.tasks[1].after, "A");
  assert.deepEqual(links(out).slice(2), ["#1", "#3"]);
  assert.equal(G.addTask(p).tasks[3].after, "C");
  assert.equal(G.addTask(p, 0).tasks[0].after, "");
});

test("relink leaves names and numbers that aren't rows alone", () => {
  const p = plan([T("A", { after: "Design; 2027 plan, 42" }), T("B")]);
  const out = G.relink(p, (k) => (k === 0 ? 1 : 0));
  assert.equal(out.plan.tasks[0].after, "Design; 2027 plan, 42");
  assert.deepEqual(out.dropped, []);
});

// --- Add to the plan --------------------------------------------------------------

test("appendPlan adds imported tasks after the plan and moves their #n links", () => {
  const p = plan([T("A", { start: "2027-01-04" }), T("B", { after: "#1" })]);
  const extra = G.importPlan("Task,Depends on\nX,\nY,#1").plan;
  const res = G.appendPlan(p, extra);
  assert.equal(res.added, 2);
  assert.deepEqual(res.plan.tasks.map((t) => [t.name, t.after]), [["A", ""], ["B", "#1"], ["X", ""], ["Y", "#3"]]);
});

test("appendPlan replaces a plan with nothing in it and stops at the limit", () => {
  const empty = G.appendPlan({ name: "Mine", tasks: [G.blankTask()] }, plan([T("X", { after: "#1" })]));
  assert.equal(empty.plan.name, "Mine");
  assert.deepEqual(empty.plan.tasks.map((t) => t.name), ["X"]);
  const full = { tasks: Array.from({ length: G.MAX_TASKS - 1 }, (_, i) => T(`T${i}`)) };
  const res = G.appendPlan(full, plan([T("X"), T("Y")]));
  assert.equal(res.added, 1);
  assert.equal(res.over, 1);
  assert.equal(res.plan.tasks.length, G.MAX_TASKS);
});

// --- Checks link to the field -----------------------------------------------------

test("fixField picks the field that fixes each check", () => {
  const r = G.schedule(plan([
    T("A", { start: "2027-01-04", after: "B" }), T("B", { start: "2027-01-04", after: "A" }),
    T("C", { start: "2027-01-04", after: "Ghost" }), T("D", { start: "2027-01-04", days: null }),
    T("", { start: "2027-01-04" }), T("E", { start: "2027-01-08", days: null, end: "2027-01-04" }),
  ]));
  const map = Object.fromEntries(r.issues.map((x) => [x.kind, G.fixField(x)]));
  assert.deepEqual(map, { loop: "after", "end-before-start": "end", "unknown-dep": "after", "no-length": "days", "no-name": "name" });
  assert.equal(G.fixField({ kind: "no-start" }), "start");
  assert.equal(G.fixField({ kind: "self" }), "after");
  assert.equal(G.fixField({ kind: "early-start" }), "start");
  assert.equal(G.fixField({ kind: "nope" }), "name");
  assert.equal(G.FIELD_NAME.after, "Depends on");
});

// --- Copy formatted and downloads -------------------------------------------------

test("Copy formatted HTML: a bordered table with a header row, escaped, critical tasks in bold", () => {
  const r = G.schedule({ name: "R&D <plan>", tasks: [T('Say "hi" <b>', { start: "2027-01-04", days: 2 }), T("Next", { days: 1, after: "#1" })] });
  const html = G.toHTMLTable(r);
  assert.match(html, /^<h2>R&amp;D &lt;plan&gt;<\/h2>\n<p>Starts Mon 4 Jan 2027 and ends Wed 6 Jan 2027: 3 working days\.<\/p>\n<table style="border-collapse:collapse">/);
  assert.ok(!html.includes("<b>"));
  assert.ok(html.includes("Say &quot;hi&quot; &lt;b&gt;"));
  assert.equal((html.match(/<th /g) || []).length, G.COLUMNS.length);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
  assert.equal((html.match(/<td /g) || []).length, G.COLUMNS.length * 2);
  assert.match(html, /background:#eef2f7">Task<\/th>/);
  assert.match(html, /font-weight:bold">Next<\/td>/);
  assert.match(html, /<p><strong>Critical path:<\/strong> Say &quot;hi&quot; &lt;b&gt; → Next<\/p>\n$/);
  assert.doesNotMatch(G.toHTMLTable(G.schedule(plan([]))), /<h2>|<p>/);
});

test("Copy formatted text: tab-separated rows for Excel, formulas guarded, no byte order mark", () => {
  const tsv = G.toTSV(G.schedule(plan([T("=SUM(A1)", { start: "2027-01-04", days: 2, group: "a\tb" })])));
  const lines = tsv.trim().split("\r\n");
  assert.equal(lines[0], G.COLUMNS.join("\t"));
  assert.deepEqual(lines[1].split("\t"), ["'=SUM(A1)", "a b", "2027-01-04", "2", "2027-01-05", "", "", "0", "Yes"]);
  assert.ok(!tsv.startsWith("\uFEFF"));
});

test("the CSV download starts with a byte order mark; the box doesn't", () => {
  const r = G.schedule({ name: "Café move", tasks: [T("A", { start: "2027-01-04" })] });
  const f = G.exportFile(r, "csv");
  assert.equal(f.text, `\uFEFF${G.toCSV(r)}`);
  assert.equal(f.type, "text/csv;charset=utf-8");
  assert.equal(f.name, "caf-move.csv");
  assert.equal(G.toCSV(r).charCodeAt(0), "T".charCodeAt(0));
  const md = G.exportFile(G.schedule(plan([])), "md");
  assert.equal(md.name, "gantt-chart.md");
  assert.equal(md.type, "text/markdown;charset=utf-8");
});

// --- Samples dated from today -----------------------------------------------------

test("samples start on the Monday three weeks before today, so the today line shows", () => {
  for (const day of ["2027-01-25", "2027-01-31", "2026-12-10", "2030-06-12"]) {
    const today = G.parseDate(day);
    const start = G.sampleStart(today);
    assert.equal(G.weekday(start), 1, day);
    assert.ok(today - start >= 21 && today - start < 28, day);
    for (const s of SAMPLES) {
      const r = G.schedule(G.samplePlan(s, today));
      assert.equal(r.projectStart, start, `${s.id} ${day}`);
      assert.ok(G.layout(r, { today }).items.some((x) => x.text === "Today"), `${s.id} ${day}`);
      assert.equal(r.counted, s.plan.tasks.length);
    }
  }
  assert.equal(G.weekday(G.sampleStart()), 1);
  assert.ok(SAMPLES.every((s) => s.plan.tasks.every((t) => !t.start)));
});

test("a sample's weekend start and pushed task don't depend on the day it's opened", () => {
  for (const day of ["2027-01-25", "2026-12-10", "2028-02-29"]) {
    const r = G.schedule(G.samplePlan(SAMPLES[0], G.parseDate(day)));
    assert.deepEqual(kinds(r).sort(), ["early-start", "weekend-start"], day);
    assert.equal(r.totalDays, 42, day);
  }
});
