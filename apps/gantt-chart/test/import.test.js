// Run with: node --test
// Jira and Azure DevOps column names, estimates, this tool's own CSV read
// back in as the same plan, the Software project template and the
// month-end close sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../src/gantt.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");

const D = (s) => G.parseDate(s);
const iso = G.isoDate;
const kinds = (r) => r.issues.map((x) => x.kind);

// --- Column names ---------------------------------------------------------------

test("headKey reads column names the way Jira and Azure DevOps write them", () => {
  assert.equal(G.headKey("﻿Custom field (Start date)"), "start date");
  assert.equal(G.headKey("Fix Version/s"), "fix version");
  assert.equal(G.headKey(" Target  Date: "), "target date");
});

test("a Jira-style export: Summary, Epic Link, Start date, Due date, Original Estimate, Status", () => {
  const csv = [
    "Issue key,Summary,Issue Type,Status,Epic Link,Custom field (Start date),Due date,Original Estimate",
    "OPS-1,Choose the new tool,Task,Done,OPS-100,04/Jan/27 9:00 AM,,144000",
    "OPS-2,Set up accounts,Task,In Progress,OPS-100,11/Jan/27 9:00 AM,15/Jan/27 5:00 PM,",
    "OPS-3,Train the team,Task,To Do,OPS-101,18/Jan/27 9:00 AM,,1w 2d 4h",
  ].join("\n");
  const out = G.importPlan(csv);
  assert.deepEqual(out.notes, []);
  assert.deepEqual(out.plan.tasks.map((t) => [t.name, t.group, t.start, t.days, t.end, t.done]), [
    ["Choose the new tool", "OPS-100", "2027-01-04", 5, "", 100],
    ["Set up accounts", "OPS-100", "2027-01-11", null, "2027-01-15", 0],
    ["Train the team", "OPS-101", "2027-01-18", 8, "", 0],
  ]);
});

test("an Azure DevOps-style export: Title, Parent, Start Date, Target Date, Original Estimate in hours, State", () => {
  const tsv = [
    "ID\tWork Item Type\tTitle\tState\tParent\tStart Date\tTarget Date\tOriginal Estimate",
    "501\tTask\tDraft the close calendar\tClosed\t500\t1/4/2027 12:00:00 AM\t\t16",
    "502\tTask\tAgree it with the controllers\tActive\t500\t1/6/2027 12:00:00 AM\t1/8/2027 12:00:00 AM\t24",
    "503\tTask\tPublish it\tNew\t500\t\t\t4",
  ].join("\n");
  const out = G.importPlan(tsv);
  assert.deepEqual(out.plan.tasks.map((t) => [t.name, t.group, t.start, t.days, t.end, t.done]), [
    ["Draft the close calendar", "500", "2027-01-04", 2, "", 100],
    ["Agree it with the controllers", "500", "2027-01-06", 3, "", 0],
    ["Publish it", "500", "", 1, "", 0],
  ]);
  // ID and Work Item Type are recognised and left out quietly; the US dates
  // get one note between them.
  assert.deepEqual(out.notes, ["3 dates, such as “1/4/2027”, were read as month/day/year."]);
  assert.deepEqual(G.importPlan("Task,Start\nA,1/4/2027").notes, ["Row 1, start: “1/4/2027” was read as month/day/year."]);
});

test("Working days beat Original Estimate, and each column is used once", () => {
  const p = G.pickColumns(["Summary", "Task", "Working days", "Original Estimate", "Start", "Planned start"]);
  assert.equal(p.cols.name, 1);
  assert.equal(p.cols.days, 2);
  assert.equal(p.cols.estimate, 3);
  assert.equal(p.cols.start, 4);
  assert.deepEqual(p.unknown, [0]);
  const out = G.importPlan("Task,Working days,Original Estimate\nA,3,80");
  assert.equal(out.plan.tasks[0].days, 3);
});

test("a planned start is a start when there's no Start column", () => {
  const out = G.importPlan("Task,Planned start,Planned end\nA,2027-01-04,2027-01-06");
  assert.deepEqual([out.plan.tasks[0].start, out.plan.tasks[0].end], ["2027-01-04", "2027-01-06"]);
});

test("readEstimate: Jira seconds, Azure DevOps hours, and written units", () => {
  assert.equal(G.readEstimate("28800"), 1);
  assert.equal(G.readEstimate("144000"), 5);
  assert.equal(G.readEstimate("16"), 2);
  assert.equal(G.readEstimate("4"), 1);
  assert.equal(G.readEstimate("2w"), 10);
  assert.equal(G.readEstimate("1w 2d 4h"), 8);
  assert.equal(G.readEstimate("3 days"), 3);
  assert.equal(G.readEstimate("90m"), 1);
  assert.equal(G.readEstimate("soon"), null);
  assert.equal(G.readEstimate("0"), null);
  assert.equal(G.importPlan("Task,Original Estimate\nA,lots").notes.some((n) => /“lots” isn't an estimate/.test(n)), true);
});

test("many unknown columns make one note", () => {
  const out = G.importPlan("Task,Start,Owner,Created,Updated,Reporter,Labels,Priority,Votes\nA,2027-01-04,x,x,x,x,x,x,x");
  const notes = out.notes.filter((n) => /recognised/.test(n));
  assert.equal(notes.length, 1);
  assert.equal(notes[0], "The columns “Owner”, “Created”, “Updated”, “Reporter”, “Labels” and 2 more weren't recognised, so they were left out.");
});

test("Jira's dd/Mon/yy and dates with a time read as dates", () => {
  assert.equal(iso(D("15/Jan/27 3:15 PM")), "2027-01-15");
  assert.equal(iso(D("1/15/2027 12:00:00 AM")), "2027-01-15");
  assert.equal(iso(D("15-Mar-2027")), "2027-03-15");
});

// --- This tool's own CSV reads back in ---------------------------------------------

const asSet = (p) => G.normalize({ ...p, name: "" });

test("the CSV download reads back in to the same plan, with every quirk kept", () => {
  const before = G.normalize({
    name: "Round trip",
    tasks: [
      { name: "Kick-off, with a comma", group: "Plan", start: "2027-01-04", days: null, end: "", after: "", milestone: true, done: 100 },
      { name: "Weekend start", group: "Plan", start: "2027-01-09", days: 3, end: "", after: "", milestone: false, done: 40 },
      { name: "Set by an end date", group: "Build", start: "", days: null, end: "2027-01-22", after: "#1", milestone: false, done: 0 },
      { name: "Pushed", group: "Build", start: "2027-01-05", days: 2, end: "", after: "Set by an end date", milestone: false, done: 0 },
      { name: "Days and end disagree", group: "Build", start: "2027-01-11", days: 5, end: "2027-01-29", after: "", milestone: false, done: 0 },
      { name: "Days and end agree", group: "Build", start: "2027-01-11", days: 5, end: "2027-01-15", after: "", milestone: false, done: 0 },
      { name: "", group: "", start: "", days: 2, end: "", after: "#4", milestone: false, done: 0 },
      { name: "=Looks like a formula", group: "\"Quoted\" group", start: "", days: null, end: "", after: "Pushed; #6", milestone: false, done: 0 },
      { name: "Go live", group: "Launch", start: "", days: 5, end: "", after: "#7, #8", milestone: true, done: 0 },
    ],
  });
  const first = G.schedule(before);
  assert.ok(kinds(first).includes("weekend-start") && kinds(first).includes("early-start") && kinds(first).includes("end-days-disagree"));
  const file = G.exportFile(first, "csv");
  const out = G.importPlan(file.text);
  assert.deepEqual(out.plan, asSet(before));
  assert.deepEqual(out.notes, []);
  const again = G.schedule(out.plan);
  assert.deepEqual(again.rows.map((r) => [iso(r.start), iso(r.end)]), first.rows.map((r) => [iso(r.start), iso(r.end)]));
  assert.deepEqual(kinds(again), kinds(first));
});

test("rows with nothing in them are left out of the CSV and #n links follow their task", () => {
  const before = G.normalize({ tasks: [
    { name: "A", start: "2027-01-04", days: 2 },
    { name: "", days: 5 },
    { name: "B", days: 1, after: "#1" },
    { name: "C", days: 1, after: "#3, #2" },
  ] });
  const out = G.importPlan(G.toCSV(G.schedule(before))).plan;
  assert.deepEqual(out.tasks.map((t) => [t.name, t.after]), [["A", ""], ["B", "#1"], ["C", "#2"]]);
  assert.deepEqual(G.schedule(out).rows.map((r) => iso(r.end)), ["2027-01-05", "2027-01-06", "2027-01-07"]);
});

test("every sample's CSV reads back in to the same plan", () => {
  for (const s of SAMPLES) {
    const p = G.samplePlan(s, D("2027-01-25"));
    assert.deepEqual(G.importPlan(G.toCSV(G.schedule(p))).plan, asSet(p), s.id);
  }
});

// --- The Software project template --------------------------------------------------

test("the Software project template starts next Monday and runs in order", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ["software-project"]);
  assert.equal(iso(G.nextMonday(D("2026-12-10"))), "2026-12-14");
  assert.equal(iso(G.nextMonday(D("2026-12-14"))), "2026-12-21");
  assert.equal(iso(G.nextMonday(D("2026-12-13"))), "2026-12-14");
  const p = G.templatePlan(TEMPLATES[0], D("2026-12-10"));
  assert.equal(p.name, "");
  assert.deepEqual(p.tasks.map((t) => t.name), ["Requirements", "Design", "Build", "Test", "User acceptance testing", "Training", "Go-live", "Hypercare"]);
  const r = G.schedule(p);
  assert.deepEqual(r.issues, []);
  assert.equal(iso(r.projectStart), "2026-12-14");
  assert.ok(p.tasks.slice(1).every((t) => t.after && !t.start));
  assert.ok(r.rows.find((x) => x.name === "Go-live").milestone);
  assert.ok(r.rows.filter((x) => x.critical).length >= 6);
  assert.ok(!SAMPLES.some((s) => s.id === TEMPLATES[0].id));
});

// --- The month-end close sample ------------------------------------------------------

test("the month-end close sample is under way and finds one task pencilled in too early", () => {
  const s = SAMPLES.find((x) => x.id === "month-end-close");
  for (const day of ["2026-12-10", "2027-06-02"]) {
    const today = D(day);
    const r = G.schedule(G.samplePlan(s, today));
    assert.deepEqual(kinds(r), ["early-start"], day);
    assert.equal(r.rows[r.issues[0].task].name, "Accruals checklist");
    assert.ok(G.layout(r, { today }).items.some((x) => x.text === "Today"), day);
    assert.equal(r.totalDays, 37, day);
  }
});
