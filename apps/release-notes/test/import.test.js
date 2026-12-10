// Run with: node --test
// Jira and Azure DevOps column names, this tool's own CSV read back in, the
// Fix Version, and the HR portal sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../src/notes.js");
const { SAMPLES } = require("../src/samples.js");

// --- Column names --------------------------------------------------------------

test("headKey reads column names the way Jira and Azure DevOps write them", () => {
  assert.equal(N.headKey("﻿ Issue  Key "), "issue key");
  assert.equal(N.headKey("Fix Version/s"), "fix version");
  assert.equal(N.headKey("Custom field (Story Points)"), "story points");
  assert.equal(N.headKey("Work Item Type:"), "work item type");
});

test("a Jira-style export: Issue key, Summary, Issue Type and one Fix Version", () => {
  const csv = [
    "Summary,Issue key,Issue id,Issue Type,Status,Fix Version/s,Custom field (Story Points),Description",
    'Add order tracking page,SHOP-12,10012,Story,Done,2.5,3,"Long text, with a comma"',
    "Login loops on phones,SHOP-15,10015,Bug,Done,2.5,1,",
    "Faster search,SHOP-18,10018,Improvement,Done,2.5,2,",
    "Clean up logging,SHOP-20,10020,Sub-task,Done,2.5,,",
  ].join("\n");
  const out = N.parseInput(csv);
  assert.deepEqual(out.items.map((i) => [i.ref, i.category, i.type]), [
    ["SHOP-12", "new", "Story"], ["SHOP-15", "fixed", "Bug"], ["SHOP-18", "improved", "Improvement"], ["SHOP-20", "internal", "Sub-task"],
  ]);
  assert.equal(out.items[0].original, "Add order tracking page");
  assert.equal(out.release, "2.5");
  assert.match(out.notes[0], /“Issue key”, “Summary” and “Issue Type”/);
});

test("an Azure DevOps-style export: ID, Work Item Type and Title", () => {
  const tsv = [
    "ID\tWork Item Type\tTitle\tState\tIteration Path",
    "301\tProduct Backlog Item\tShow open tickets on the dashboard\tDone\tDesk\\Sprint 4",
    "302\tBug\tFix the export button\tDone\tDesk\\Sprint 4",
    "303\tTest Case\tCheck the export on every browser\tDone\tDesk\\Sprint 4",
    "304\tChange Request\tUpdate the ticket form labels\tDone\tDesk\\Sprint 4",
  ].join("\n");
  const out = N.parseInput(tsv);
  assert.deepEqual(out.items.map((i) => [i.ref, i.category]), [["301", "new"], ["302", "fixed"], ["303", "internal"], ["304", "improved"]]);
  assert.equal(out.release, undefined);
});

test("Requirement, Feature or Task can be the title column", () => {
  assert.equal(N.findColumns(["Ref", "Requirement"]).title, 1);
  assert.equal(N.findColumns(["#", "Feature", "Type"]).title, 1);
  assert.equal(N.findColumns(["Task", "Owner"]).title, 0);
  assert.equal(N.findColumns(["Title", "Task"]).title, 0);
});

test("a Fix Version column with several values doesn't set the version", () => {
  const out = N.parseInput("Summary,Fix Version/s\nA,1.0\nB,1.1");
  assert.equal(out.release, undefined);
  assert.equal(out.items.length, 2);
});

// --- This tool's own CSV reads back in ---------------------------------------------

function editedWork() {
  let w = N.normalize({ title: "Portal", version: "2.0", date: "2026-12-01", audience: "customers", youCanNow: true, items: [] });
  w.items = N.parseInput([
    "ID\tTitle\tType",
    "AB-1\tAllow users to export invoices, as PDF\tStory",
    "AB-2\tFix the \"Save\" button on phones\tBug",
    "AB-3\tCache API responses for the dashboard\tImprovement",
    "AB-4\tRefactor the order service\tTask",
    "AB-5\tSpeed up the search page\tImprovement",
  ].join("\n"), w).items;
  w = N.setText(w, 1, "-Fixed the Save button on phones; it works again.");
  w = N.setCategory(w, 4, "new");
  w = N.markNotTechnical(w, 2);
  w = N.addItem(w, "fixed");
  w = N.setText(w, 5, "=Café totals no longer round twice.");
  return w;
}

test("the CSV download reads back in to the same items, edits, groups and marks", () => {
  const w = editedWork();
  assert.ok(w.items[1].edited && w.items[4].category === "new" && w.items[2].notTechnical.length);
  const file = N.exportFile(w, "csv");
  const out = N.parseInput(file.text, w);
  assert.deepEqual(out.items, w.items);
  assert.match(out.notes[0], /^Read 6 items from a Release Notes Formatter CSV/);
});

test("the round trip also works for the team, and through Make the notes on a fresh list", () => {
  const w = { ...editedWork(), audience: "team" };
  const back = N.parseInput(N.toCSV(w), w);
  assert.deepEqual(back.items, N.normalize(w).items);
  // Into a list that doesn't write "You can now", the lines are kept as they were.
  const fresh = N.normalize({ items: [] });
  const again = N.parseInput(N.toCSV(w), fresh);
  assert.deepEqual(again.items.map((i) => i.text), N.normalize(w).items.map((i) => i.text));
  assert.ok(again.items[0].edited);
});

test("own CSV rows with no line and no title are skipped; unknown groups are sorted by the rules", () => {
  const csv = "Group,Line,Ticket,Original title,Type,Shown,Looks technical,Marked not technical\nNew,,,,,No,,\nSomething else,,X-9,Fix the login,,Yes,,\nfixed,Fixed totals.,,,,Yes,,";
  const out = N.parseInput(csv);
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].category, "fixed");
  // A line someone emptied stays empty, as it was; ↺ rewrites it from the title.
  assert.equal(out.items[0].text, "");
  assert.equal(out.items[0].edited, true);
  assert.equal(N.resetText({ items: out.items }, 0).items[0].text, "Fixed the login.");
  assert.equal(out.items[1].category, "fixed");
  assert.ok(out.notes.some((n) => /^Skipped line 2: it has no text\.$/.test(n)));
});

test("an own CSV from before Marked not technical still reads", () => {
  const csv = "Group,Line,Ticket,Original title,Type,Shown,Looks technical\nImproved,Faster search.,AB-9,Faster search,Improvement,Yes,";
  const it = N.parseInput(csv).items[0];
  assert.deepEqual([it.category, it.text, it.ref, it.edited, it.notTechnical], ["improved", "Faster search.", "AB-9", false, []]);
});

// --- The HR portal sample ---------------------------------------------------------------

test("the HR portal sample reads an Azure DevOps export and is dated from today", () => {
  const s = SAMPLES.find((x) => x.id === "hr-portal-3-1");
  const w = N.fromSample(s, "2026-12-10");
  assert.equal(w.date, "2026-12-09");
  assert.equal(w.items.length, 12);
  assert.ok(w.items.every((i) => /^45\d\d$/.test(i.ref)));
  assert.equal(w.items.find((i) => i.type === "Test Case").category, "internal");
  assert.ok(w.items.filter((i) => i.type === "Change Request").every((i) => i.category === "improved"));
  assert.ok(N.counts(w).technical >= 2);
  const md = N.toMarkdown(w);
  assert.match(md, /^# What's new in HR self-service portal 3\.1\n\nReleased 9 December 2026\./);
  assert.match(md, /- Now lets managers approve leave requests from the email\./);
  assert.doesNotMatch(md, /45\d\d|sign-on|Regression/);
});

test("every sample's release date is set from today", () => {
  for (const s of SAMPLES) {
    assert.equal(typeof s.work.dateIn, "number", s.id);
    assert.ok(!("date" in s.work), s.id);
    assert.equal(N.fromSample(s, "2027-03-01").date, N.addDays("2027-03-01", s.work.dateIn));
  }
  assert.equal(N.fromSample(SAMPLES[0]).date, N.addDays(N.todayString(), SAMPLES[0].work.dateIn));
});
