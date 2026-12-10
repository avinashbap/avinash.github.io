// Run with: node --test
// The paste import (tracker headers, notes, reading this tool's own CSV
// back) and the hand-offs to and from other tools.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/prioritize.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");

const board = (method, items, name) => ({ name: name || "", method, items });
const sample = (id) => P.normalize(SAMPLES.find((s) => s.id === id).board);

// What each method's CSV carries for an item, to compare before and after.
const kept = (b) => {
  const fields = ["ref", "name", "notes", ...P.METHODS[b.method].fields];
  return P.rank(b).rows.map((r) => Object.fromEntries(fields.map((f) => [f, r.item[f]])));
};

// Tracker headers

test("a Jira export: Custom field (Story Points) is the job size, Comment the notes", () => {
  const csv = "Summary,Issue key,Issue Type,Status,Custom field (Story Points),Comment\nFaster search,CP-1,Story,To Do,5,Asked for by the sales team\nExport to PDF,CP-2,Story,To Do,3,";
  const out = P.importItems(csv, "wsjf");
  assert.deepEqual(out.items.map((i) => [i.ref, i.name, i.size, i.notes]), [
    ["CP-1", "Faster search", "5", "Asked for by the sales team"],
    ["CP-2", "Export to PDF", "3", ""],
  ]);
});

test("a Jira team-managed export: Story point estimate is the job size", () => {
  const out = P.importItems("Issue key\tSummary\tStory point estimate\nCP-9\tBulk edit\t8", "wsjf");
  assert.deepEqual([out.items[0].ref, out.items[0].name, out.items[0].size], ["CP-9", "Bulk edit", "8"]);
});

test("an Azure DevOps export: ID, Title, Effort and a # column", () => {
  const out = P.importItems("ID,Work Item Type,Title,State,Effort\n2041,Product Backlog Item,Single sign-on,New,8", "rice");
  assert.deepEqual([out.items[0].ref, out.items[0].name, out.items[0].effort], ["2041", "Single sign-on", "8"]);
  const hash = P.importItems("#,Requirement,Notes\n7,Audit log,Needed for the yearly review", "rice");
  assert.deepEqual([hash.items[0].ref, hash.items[0].name, hash.items[0].notes], ["7", "Audit log", "Needed for the yearly review"]);
});

test("headerKey reads Jira's wrapped and plural column names", () => {
  assert.equal(P.headerKey("Custom field (Story Points)"), "story points");
  assert.equal(P.headerKey("Fix Version/s"), "fix version");
  assert.equal(P.headerKey("Confidence (%)"), "confidence");
  assert.equal(P.headerField("Custom field (Story Points)"), "size");
  assert.equal(P.headerField("Comments"), "notes");
});

// Notes on an item

test("notes are kept, shown as a column only when an item has them, and exported", () => {
  const b = board("value-effort", [{ name: "Search", notes: "From the review, keep", value: "8", effort: "2" }, { name: "Export", value: "4", effort: "2" }]);
  assert.equal(P.hasNotes(b), true);
  assert.equal(P.hasNotes(board("rice", [{ name: "a" }])), false);
  assert.match(P.toCSV(b), /^Rank,Item,Notes,Value,Effort,Score,Quadrant,Checks\r\n1,Search,"From the review, keep",8,2,4,/);
  assert.match(P.toMarkdown(b), /\| Rank \| Item \| Notes \| Value \|/);
  assert.equal(P.setField(b, 1, "notes", "  added   later ").items[1].notes, "added later");
  assert.equal(P.isUsed(P.normalizeItem({ notes: "only a note" })), true);
});

// This tool's own CSV reads back

for (const s of SAMPLES) {
  for (const method of P.METHOD_IDS) {
    test(`the CSV of ${s.id} with ${method} imports back with the same items`, () => {
      const b = P.normalize(s.board);
      b.method = method;
      const out = P.importItems(P.toCSV(b), method);
      assert.deepEqual(kept({ name: "", method, items: out.items }), kept(b));
      // Rank, Score and the other worked-out columns are left out quietly.
      assert.doesNotMatch(out.notes.join(" "), /wasn't recognised/);
    });
  }
}

test("the CSV round trip keeps refs, notes, commas, quotes and guarded formulas", () => {
  const b = board("rice", [
    { ref: "CP-1", name: "=SUM(A1) report", notes: "Say \"hi\", then wave", reach: "100", impact: "1", confidence: "80%", effort: "2" },
    { ref: "CP-2", name: "-5 days to close", notes: "@finance asked", reach: "50", impact: "2", confidence: "50%", effort: "1" },
    { ref: "CP-3", name: "Not scored yet", notes: "", reach: "", impact: "", confidence: "", effort: "" },
  ]);
  const csv = P.toCSV(b);
  assert.match(csv, /'=SUM\(A1\) report/);
  const out = P.importItems(csv, "rice");
  assert.deepEqual(kept({ name: "", method: "rice", items: out.items }), kept(b));
  assert.match(out.notes.join(" "), /Rank, Score and Checks are worked out again here/);
});

test("an export from before the Checks column doesn't turn its Notes into item notes", () => {
  const old = "Rank,Item,Value,Effort,Score,Quadrant,Notes\r\n1,Search,8,2,4,Quick win,Tied with Export.\r\n";
  const out = P.importItems(old, "value-effort");
  assert.equal(out.items[0].name, "Search");
  assert.equal(out.items[0].notes, "");
});

test("a Group column in someone else's file isn't called worked out", () => {
  const out = P.importItems("Item,Group\nSearch,Keep", "rice");
  assert.match(out.notes.join(" "), /“Group” wasn't recognised/);
});

// Hand-off 13: to the roadmap

const csvRows = (text) => text.trim().split("\r\n").map((l) => l.split(","));

test("to the roadmap with MoSCoW: Must is Now, Should Next, Could Later, Won't left out", () => {
  const out = P.handoffTo(sample("service-desk-requests"), "roadmap");
  assert.equal(out.payload.from, "prioritization");
  assert.equal(out.payload.to, "roadmap");
  assert.equal(out.payload.format, "csv");
  assert.deepEqual(out.payload.data, { title: "IT service desk: improvements for next quarter" });
  const rows = csvRows(out.payload.text);
  assert.deepEqual(rows[0], ["Item", "Column", "Theme", "Outcome"]);
  assert.deepEqual(rows.slice(1).map((r) => r[1]), ["Now", "Now", "Next", "Next", "Next", "Later", "Later"]);
  assert.equal(rows[1][0], "Reset my own password");
  assert.ok(!out.payload.text.includes("Chat assistant"));
  assert.deepEqual([out.count, out.left], [7, 1]);
  assert.ok(rows.slice(1).every((r) => r[2] === "" && r[3] === ""));
});

test("to the roadmap with a score: ranks split in thirds, ties stay together, unranked go to Later", () => {
  const b = board("value-effort", [
    { name: "A", value: "9", effort: "1" },
    { name: "B", value: "8", effort: "1" },
    { name: "C", value: "8", effort: "1" },
    { name: "D", value: "6", effort: "2" },
    { name: "E", value: "4", effort: "2" },
    { name: "F", value: "2", effort: "2" },
    { name: "G", value: "", effort: "2" },
  ]);
  const rows = csvRows(P.handoffTo(b, "roadmap").payload.text).slice(1);
  // 6 ranked: ranks 1, 2, 2, 4, 5, 6. Now is ranks 1-2, Next 3-4, Later the rest.
  assert.deepEqual(rows.map((r) => `${r[0]}:${r[1]}`), ["A:Now", "B:Now", "C:Now", "D:Next", "E:Later", "F:Later", "G:Later"]);
  const one = csvRows(P.handoffTo(board("rice", [{ name: "Only", reach: "1", impact: "1", confidence: "1", effort: "1" }]), "roadmap").payload.text);
  assert.deepEqual(one[1], ["Only", "Now", "", ""]);
});

test("nothing to send gives no payload", () => {
  assert.equal(P.handoffTo(P.blankBoard(), "roadmap").payload, null);
  assert.equal(P.handoffTo(P.blankBoard(), "sprint-capacity").payload, null);
  const allWont = board("moscow", [{ name: "x", moscow: "wont" }]);
  assert.deepEqual([P.handoffTo(allWont, "roadmap").count, P.handoffTo(allWont, "roadmap").payload], [0, null]);
  assert.equal(P.handoffTo(sample("website-features"), "nowhere").payload, null);
});

test("the payload survives the shared hand-off checks", () => {
  const p = H.make(P.handoffTo(sample("website-features"), "roadmap").payload, 1000);
  assert.ok(H.accept(JSON.stringify(p), "roadmap", 2000));
  assert.equal(H.accept(JSON.stringify(p), "sprint-capacity", 2000), null);
});

// Hand-off 14: to the sprint plan

test("to the sprint plan: rank order, effort as points, Won't left out", () => {
  const out = P.handoffTo(sample("service-desk-requests"), "sprint-capacity");
  const rows = csvRows(out.payload.text);
  assert.deepEqual(rows[0], ["Story", "Points"]);
  assert.deepEqual(rows.slice(1), [
    ["Reset my own password", "3"],
    ["Laptop request form with manager approval", "5"],
    ["Assign tickets by category automatically", "3"],
    ["Equipment checklist for new starters", "2"],
    // No effort, so its job size is used.
    ["Shared mailbox access requests", "3"],
    ["Status page for system outages", "2"],
    ["Short survey after each closed ticket", "1"],
  ]);
  assert.equal(out.left, 1);
});

test("to the sprint plan with WSJF: job size is the points, effort when it's blank", () => {
  const b = board("wsjf", [
    { name: "A", value: "8", time: "5", risk: "3", size: "5", effort: "9" },
    { name: "B", value: "3", time: "2", risk: "1", size: "", effort: "2" },
    { name: "C, with a comma", value: "1", time: "1", risk: "1", size: "", effort: "lots" },
  ]);
  const text = P.handoffTo(b, "sprint-capacity").payload.text;
  assert.equal(text, 'Story,Points\r\nA,5\r\nB,2\r\n"C, with a comma",\r\n');
});

// Receiving: "Item,Notes" from Notes to Stories (3) or Usage Review Sorter (15)

const payload = (text, data) => H.accept(JSON.stringify(H.make({ from: "usage-review-sorter", to: "prioritization", label: "", format: "csv", text, data }, 1000)), "prioritization", 2000);

test("items sent here become the whole backlog when nothing is saved", () => {
  const got = P.mergeHandoff(null, payload("Item,Notes\r\nMonthly sales report,Rebuild: used every week\r\nOld stock list,\"Keep: finance checks it, yearly\"\r\n", { title: "Reports to keep" }));
  assert.equal(got.fresh, true);
  assert.equal(got.added, 2);
  assert.equal(got.board.name, "Reports to keep");
  assert.equal(got.board.method, "rice");
  assert.deepEqual(got.board.items.map((i) => [i.name, i.notes]), [["Monthly sales report", "Rebuild: used every week"], ["Old stock list", "Keep: finance checks it, yearly"]]);
});

test("items sent here are added after the saved backlog, which keeps its name and method", () => {
  const saved = P.normalize(board("moscow", [{ name: "Mine", moscow: "must", effort: "3" }, { name: "" }], "Q3"));
  const got = P.mergeHandoff(saved, payload("Item,Notes\nNew one,From notes"));
  assert.equal(got.fresh, false);
  assert.deepEqual(got.board.items.map((i) => i.name), ["Mine", "New one"]);
  assert.equal(got.board.name, "Q3");
  assert.equal(got.board.method, "moscow");
  assert.equal(got.board.items[0].moscow, "must");
});

test("a blank saved backlog counts as nothing saved, and keeps its method", () => {
  const got = P.mergeHandoff(P.blankBoard("wsjf"), payload("Item\nA\nB"));
  assert.equal(got.fresh, true);
  assert.equal(got.board.method, "wsjf");
  assert.deepEqual(got.board.items.map((i) => i.name), ["A", "B"]);
});

test("a hand-off in another format, or with no rows, adds nothing", () => {
  assert.equal(P.mergeHandoff(null, { format: "lines", text: "A\nB" }), null);
  assert.equal(P.mergeHandoff(null, null), null);
  assert.equal(P.mergeHandoff(null, payload("Item,Notes\r\n")).added, 0);
});

test("a full backlog takes what fits and counts the rest", () => {
  const saved = board("rice", Array.from({ length: P.MAX_ITEMS - 1 }, (_, i) => ({ name: `x${i}` })));
  const got = P.mergeHandoff(saved, payload("Item\nA\nB\nC"));
  assert.deepEqual([got.added, got.dropped], [1, 2]);
});

// The IT service desk sample

test("service-desk-requests sorts with MoSCoW, keeps Musts at half the effort and flags a missing effort", () => {
  const b = sample("service-desk-requests");
  assert.equal(b.method, "moscow");
  const c = P.moscowCheck(b);
  assert.equal(c.over, false);
  assert.equal(Math.round(c.share * 100), 50);
  assert.equal(c.unknown, 1);
  assert.equal(P.hasNotes(b), true);
  const res = P.rank(b);
  assert.equal(res.rows[0].label, "Reset my own password");
  assert.ok(res.rows.some((r) => r.warnings.some((w) => w.field === "effort")));
});

// End to end with the receivers (both are in this repository): what this
// tool sends is what the roadmap and the sprint planner bring in.

const R = require("../../roadmap/src/roadmap.js");
const C = require("../../sprint-capacity/src/capacity.js");
const through = (out, to) => H.accept(JSON.stringify(H.make(out.payload, 1000)), to, 2000);

test("hand-off 13 end to end: the roadmap gets Now, Next and Later, named after the backlog", () => {
  const got = R.fromHandoff(null, through(P.handoffTo(sample("service-desk-requests"), "roadmap"), "roadmap"));
  assert.equal(got.added, 7);
  assert.equal(got.roadmap.name, "IT service desk: improvements for next quarter");
  assert.deepEqual(R.columnCounts(got.roadmap), { now: 2, next: 3, later: 2 });
  assert.deepEqual(got.unknown, []);
});

test("hand-off 13 end to end with RICE: thirds of the ranking", () => {
  const got = R.fromHandoff(null, through(P.handoffTo(sample("website-features"), "roadmap"), "roadmap"));
  assert.equal(got.added, 8);
  assert.deepEqual(R.columnCounts(got.roadmap), { now: 3, next: 2, later: 3 });
});

test("hand-off 14 end to end: the sprint planner gets the stories in rank order with their points", () => {
  const got = C.fromHandoff(null, through(P.handoffTo(sample("service-desk-requests"), "sprint-capacity"), "sprint-capacity"));
  assert.equal(got.added, 7);
  const p = C.normalize(got.plan);
  assert.equal(p.stories[0].name, "Reset my own password");
  assert.equal(C.forecast(p).planned, 19);
});
