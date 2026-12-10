// Run with: node --test
// Importing rows (pasted, opened, or sent by another tool) and the
// HR system sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/roadmap.js");
const { SAMPLES } = require("../src/samples.js");
const I = require("../../shared/import.js");
const H = require("../../shared/handoff.js");

const sample = (id) => R.normalize(SAMPLES.find((s) => s.id === id).roadmap);

// What the import panel does with pasted text: read it, guess the columns,
// make records.
function records(text) {
  const table = I.parseTable(text);
  const guess = I.guessColumns(table.rows[0] || [], R.IMPORT_FIELDS);
  return { guess, ...I.toRecords(table, guess.map, guess.hasHeader, R.IMPORT_FIELDS) };
}

const mine = () => R.normalize({
  name: "Mine",
  themes: [{ id: "t1", name: "Faster ordering" }, { id: "t2", name: "" }],
  items: [{ title: "Reorder", column: "now", theme: "t1", outcome: "repeat orders take a minute", confidence: "high" }, { title: "", outcome: "" }],
});

// Columns and statuses

test("columnFromStatus reads Now, Next and Later and Jira and Azure DevOps statuses", () => {
  const cases = {
    Now: "now", NEXT: "next", later: "later",
    "In Progress": "now", Doing: "now", Active: "now", "In Review": "now", Committed: "now",
    "To Do": "next", "to-do": "next", Selected: "next", "Selected for Development": "next", Ready: "next", New: "next", Approved: "next",
    Backlog: "later", Open: "later", Proposed: "later", "On hold": "later",
    Done: "done", Closed: "done", Removed: "done", Resolved: "done", "Won't Do": "done", Cancelled: "done",
    "Ready for QA": "next", "Waiting for customer": null, "": "",
  };
  for (const [v, want] of Object.entries(cases)) assert.equal(R.columnFromStatus(v), want, v);
});

test("readConfidence reads words, letters, numbers and percentages", () => {
  assert.equal(R.readConfidence("High"), "high");
  assert.equal(R.readConfidence("L"), "low");
  assert.equal(R.readConfidence("Low confidence"), "low");
  assert.equal(R.readConfidence("90%"), "high");
  assert.equal(R.readConfidence("1"), "low");
  assert.equal(R.readConfidence(""), "medium");
  assert.equal(R.readConfidence("maybe"), "medium");
});

// Tracker headers

test("a Jira export: Summary, Status, Parent summary and Custom field columns", () => {
  const r = records("Issue key,Summary,Issue Type,Status,Parent,Parent summary,Custom field (Story Points)\nCP-1,Order tracking,Story,In Progress,10001,Fewer support calls,5\nCP-2,Saved addresses,Story,To Do,10002,Faster ordering,3\nCP-3,Old banner,Task,Done,,,1\nCP-4,Gift cards,Story,Backlog,,,8");
  assert.equal(r.guess.hasHeader, true);
  assert.deepEqual(r.guess.map, { title: 1, status: 3, theme: 5, outcome: -1, confidence: -1 });
  const res = R.importRecords(R.blankRoadmap(), r.records, "add");
  assert.deepEqual(res.roadmap.items.map((it) => [it.title, it.column, R.themeLabel(res.roadmap, it.theme)]), [
    ["Order tracking", "now", "Fewer support calls"],
    ["Saved addresses", "next", "Faster ordering"],
    ["Gift cards", "later", "No theme"],
  ]);
  assert.equal(res.done, 1);
  assert.deepEqual(res.newThemes, ["Fewer support calls", "Faster ordering"]);
  // The blank roadmap's empty starter theme is gone.
  assert.deepEqual(res.roadmap.themes.map((t) => t.name), ["Fewer support calls", "Faster ordering"]);
  assert.match(R.importNotes(res).join(" "), /1 done item was left out/);
});

test("an Azure DevOps export: Title, State and Area Path", () => {
  const r = records("ID\tWork Item Type\tTitle\tState\tArea Path\n201\tFeature\tSelf-service password reset\tActive\tService desk\n202\tFeature\tOutage status page\tNew\tService desk\n203\tFeature\tLegacy fax line\tRemoved\tService desk");
  assert.deepEqual(r.guess.map, { title: 2, status: 3, theme: 4, outcome: -1, confidence: -1 });
  const res = R.importRecords(R.blankRoadmap(), r.records, "add");
  assert.deepEqual(res.roadmap.items.map((it) => it.column), ["now", "next"]);
  assert.deepEqual(res.roadmap.themes.map((t) => t.name), ["Service desk"]);
  assert.equal(res.done, 1);
});

test("an unknown status goes to Later and is named in the notes", () => {
  const res = R.importRecords(R.blankRoadmap(), records("Item,Status\nA,Waiting for customer\nB,Waiting for customer\nC,").records, "add");
  assert.deepEqual(res.roadmap.items.map((it) => it.column), ["later", "later", "later"]);
  assert.deepEqual(res.unknown, ["Waiting for customer"]);
  assert.match(R.importNotes(res).join(" "), /“Waiting for customer” isn't a column or status this knows, so it went to Later/);
});

// Add and replace

test("Add keeps every item and theme, matches theme names and drops only empty rows", () => {
  const res = R.importRecords(mine(), [
    { title: "Bulk upload", status: "Next", theme: "faster ordering", outcome: "so that large accounts order at once", confidence: "Low" },
    { title: "Two-step sign-in", status: "Later", theme: "Trust", outcome: "", confidence: "" },
  ], "add");
  const m = res.roadmap;
  assert.deepEqual(m.items.map((it) => it.title), ["Reorder", "Bulk upload", "Two-step sign-in"]);
  assert.deepEqual(m.themes.map((t) => t.name), ["Faster ordering", "", "Trust"]);
  assert.equal(m.items[1].theme, "t1");
  assert.equal(m.items[1].outcome, "large accounts order at once");
  assert.equal(m.items[1].confidence, "low");
  assert.equal(m.items[2].theme, "t3");
  assert.equal(m.name, "Mine");
});

test("Replace swaps the items and keeps the themes", () => {
  const res = R.importRecords(mine(), [{ title: "Only this", status: "Now", theme: "Faster ordering" }], "replace");
  assert.deepEqual(res.roadmap.items.map((it) => it.title), ["Only this"]);
  assert.deepEqual(res.roadmap.themes.map((t) => t.name), ["Faster ordering", ""]);
});

test("themes past the limit leave the item with no theme, and items past the limit are counted", () => {
  const recs = Array.from({ length: 10 }, (_, i) => ({ title: `Item ${i}`, status: "Next", theme: `Theme ${i}` }));
  const res = R.importRecords(R.blankRoadmap(), recs, "add");
  assert.equal(res.roadmap.themes.length, R.MAX_THEMES);
  assert.equal(res.noRoom, 2);
  assert.match(R.importNotes(res).join(" "), /up to 8 themes, so 2 items have no theme/);
  const full = R.normalize({ themes: [], items: Array.from({ length: R.MAX_ITEMS - 1 }, (_, i) => ({ title: `x${i}` })) });
  const capped = R.importRecords(full, [{ title: "a" }, { title: "b" }], "add");
  assert.deepEqual([capped.added, capped.dropped], [1, 1]);
});

// This tool's own CSV reads back

for (const s of SAMPLES) {
  test(`the CSV of ${s.id} imports back with the same items and themes`, () => {
    const m = sample(s.id);
    const back = R.importRecords(R.blankRoadmap(), records(R.toCSV(m)).records, "add").roadmap;
    // The CSV lists Now, then Next, then Later, and names the themes.
    const view = (x) => R.COLUMNS.flatMap((c) => R.board(x)[c].map((it) => [it.title, it.column, it.theme ? R.themeLabel(x, it.theme) : "", it.outcome, it.confidence]));
    assert.deepEqual(view(back), view(m));
    const used = new Set(m.items.filter((it) => R.isUsed(it)).map((it) => it.theme).filter(Boolean));
    assert.deepEqual(back.themes.map((t) => t.name).sort(), m.themes.filter((t) => used.has(t.id)).map((t) => t.name).sort());
  });
}

test("a guarded formula in the CSV comes back without the apostrophe", () => {
  const m = R.normalize({ themes: [{ id: "t1", name: "-Costs" }], items: [{ title: "=Totals page", column: "now", theme: "t1", outcome: "+10% fewer calls", confidence: "high" }] });
  const csv = R.toCSV(m);
  assert.match(csv, /'=Totals page/);
  const back = R.importRecords(R.blankRoadmap(), records(csv).records, "add").roadmap;
  assert.equal(back.items[0].title, "=Totals page");
  assert.equal(back.items[0].outcome, "+10% fewer calls");
  assert.equal(back.themes[0].name, "-Costs");
});

// Receiving a hand-off (13: from Prioritization)

const payload = (text, data) => H.accept(JSON.stringify(H.make({ from: "prioritization", to: "roadmap", label: "3 items", format: "csv", text, data }, 1000)), "roadmap", 2000);
const SENT = "Item,Column,Theme,Outcome\r\nReset my own password,Now,,\r\nAssign tickets automatically,Next,,\r\nStatus page,Later,,\r\n";

test("items sent here become the whole roadmap when nothing is saved", () => {
  const got = R.fromHandoff(null, payload(SENT, { title: "IT service desk" }));
  assert.equal(got.fresh, true);
  assert.equal(got.added, 3);
  assert.equal(got.roadmap.name, "IT service desk");
  assert.deepEqual(got.roadmap.themes, []);
  assert.deepEqual(got.roadmap.items.map((it) => [it.title, it.column, it.theme, it.outcome, it.confidence]), [
    ["Reset my own password", "now", "", "", "medium"],
    ["Assign tickets automatically", "next", "", "", "medium"],
    ["Status page", "later", "", "", "medium"],
  ]);
});

test("items sent here are added to the saved roadmap, which keeps its name and themes", () => {
  const got = R.fromHandoff(mine(), payload(SENT, { title: "IT service desk" }));
  assert.equal(got.fresh, false);
  assert.equal(got.roadmap.name, "Mine");
  assert.deepEqual(got.roadmap.items.map((it) => it.title), ["Reorder", "Reset my own password", "Assign tickets automatically", "Status page"]);
  assert.equal(got.roadmap.themes.length, 2);
});

test("a blank saved roadmap counts as nothing saved", () => {
  const got = R.fromHandoff(R.blankRoadmap(), payload(SENT));
  assert.equal(got.fresh, true);
  assert.equal(got.roadmap.items.length, 3);
  assert.equal(got.roadmap.name, "");
});

test("a hand-off in another format, or with only done items, adds nothing", () => {
  assert.equal(R.fromHandoff(null, { format: "lines", text: "A" }), null);
  assert.equal(R.fromHandoff(null, null), null);
  const done = R.fromHandoff(null, payload("Item,Column\nOld,Done\n"));
  assert.deepEqual([done.added, done.done], [0, 1]);
});

// The HR system sample

test("hr-system finds a missing outcome, an outcome that describes the work and low confidence in Now", () => {
  const k = R.check(sample("hr-system")).issues.map((x) => x.kind);
  for (const want of ["no-outcome", "output-outcome", "low-now"]) assert.ok(k.includes(want), want);
  assert.ok(!k.includes("too-many-now"));
  assert.deepEqual(R.columnCounts(sample("hr-system")), { now: 5, next: 2, later: 2 });
});
