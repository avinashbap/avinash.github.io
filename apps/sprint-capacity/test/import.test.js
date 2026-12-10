// Run with: node --test
// Importing planned stories (pasted, opened, or sent by another tool) and
// the part-time team sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/capacity.js");
const { SAMPLES } = require("../src/samples.js");
const I = require("../../shared/import.js");
const H = require("../../shared/handoff.js");

const sample = (id) => C.normalize(SAMPLES.find((s) => s.id === id).plan);

// What the import panel does with pasted text.
function records(text) {
  const table = I.parseTable(text);
  const guess = I.guessColumns(table.rows[0] || [], C.STORY_FIELDS);
  return { guess, ...I.toRecords(table, guess.map, guess.hasHeader, C.STORY_FIELDS) };
}

// A plan as the page holds it: numbers as typed, so "80%" is still text.
const typed = () => ({
  name: "Sprint 3", days: "10", normalDays: "10", meetingHours: "6", lowCapacity: "70",
  members: [{ name: "Sam", role: "Developer", availability: "80%", daysOff: "", hoursPerDay: "abc" }],
  velocity: ["20", "", ""],
  stories: [{ name: "Mine", points: "5" }, { name: "", points: "" }],
});

// Tracker headers

test("a Jira export: Summary and Custom field (Story Points)", () => {
  const r = records("Issue key,Summary,Issue Type,Status,Custom field (Story Points),Sprint\nEC-1,Submit a claim,Story,To Do,5,Sprint 1\nEC-2,Approve a claim,Story,To Do,,Sprint 1");
  assert.deepEqual(r.guess.map, { title: 1, points: 4 });
  const res = C.importStories(C.blankPlan(), r.records, "add");
  assert.deepEqual(res.plan.stories, [{ name: "Submit a claim", points: 5 }, { name: "Approve a claim", points: "" }]);
});

test("a Jira team-managed export: Story point estimate", () => {
  const r = records("Summary\tStory point estimate\nSubmit a claim\t3");
  assert.deepEqual(r.guess.map, { title: 0, points: 1 });
});

test("Azure DevOps exports: Title with Story Points, or with Effort", () => {
  const agile = records("ID,Work Item Type,Title,State,Story Points,Iteration Path\n301,User Story,Export for payroll,New,8,Claims\\Sprint 1");
  assert.deepEqual(agile.guess.map, { title: 2, points: 4 });
  const scrum = records("ID,Work Item Type,Title,State,Effort\n302,Product Backlog Item,Reminder emails,Approved,2");
  assert.deepEqual(scrum.guess.map, { title: 2, points: 4 });
  assert.deepEqual(C.importStories(C.blankPlan(), scrum.records, "add").plan.stories, [{ name: "Reminder emails", points: 2 }]);
});

// Add and replace

test("Add keeps every story, drops only empty rows, and leaves the rest of the plan as typed", () => {
  const before = typed();
  const res = C.importStories(before, [{ title: "New one", points: "3" }, { title: "Odd", points: "XL" }, { title: "Comma", points: "1,5" }], "add");
  assert.deepEqual(res.plan.stories, [{ name: "Mine", points: "5" }, { name: "New one", points: 3 }, { name: "Odd", points: "" }, { name: "Comma", points: 1.5 }]);
  assert.equal(res.added, 3);
  assert.equal(res.badPoints, 1);
  assert.match(C.importNotes(res).join(" "), /1 story's points weren't a number, so it's blank/);
  // The team and the sprint aren't touched, so their typed values and notes stay.
  assert.equal(res.plan.members[0].availability, "80%");
  assert.equal(res.plan.members[0].hoursPerDay, "abc");
  assert.equal(before.stories.length, 2, "the plan passed in isn't changed");
});

test("Replace swaps the planned stories only", () => {
  const res = C.importStories(typed(), [{ title: "Only this", points: "8" }], "replace");
  assert.deepEqual(res.plan.stories, [{ name: "Only this", points: 8 }]);
  assert.equal(res.plan.name, "Sprint 3");
  assert.deepEqual(res.plan.velocity, ["20", "", ""]);
});

test("a total row isn't a story, and stories past the limit are counted", () => {
  assert.equal(C.importStories(C.blankPlan(), [{ title: "A", points: "2" }, { title: "Planned total", points: "2" }, { title: "Total", points: "2" }], "add").added, 1);
  const full = { ...C.blankPlan(), stories: Array.from({ length: C.MAX_STORIES - 1 }, (_, i) => ({ name: `s${i}`, points: 1 })) };
  const capped = C.importStories(full, [{ title: "a" }, { title: "b" }], "add");
  assert.deepEqual([capped.added, capped.dropped], [1, 1]);
  assert.match(C.importNotes(capped).join(" "), /1 row didn't fit: a plan can have up to 200 stories/);
});

test("the planned stories in this tool's CSV read back in", () => {
  const p = sample("five-person-team");
  p.stories.push({ name: "=Totals, by month", points: 2 });
  const csv = C.toCSV(p);
  const block = csv.slice(csv.indexOf("Story,Points"));
  assert.match(block, /'=Totals, by month/);
  const back = C.importStories(C.blankPlan(), records(block).records, "add");
  assert.deepEqual(back.plan.stories, p.stories);
});

// Receiving a hand-off (14: from Prioritization)

const payload = (text) => H.accept(JSON.stringify(H.make({ from: "prioritization", to: "sprint-capacity", label: "3 stories", format: "csv", text, data: { title: "Backlog" } }, 1000)), "sprint-capacity", 2000);
const SENT = "Story,Points\r\nReset my own password,3\r\nLaptop request form,5\r\nShared mailbox access,\r\n";

test("stories sent here start a new plan when nothing is saved", () => {
  const got = C.fromHandoff(null, payload(SENT));
  assert.equal(got.fresh, true);
  assert.equal(got.added, 3);
  const p = C.normalize(got.plan);
  assert.deepEqual(p.stories, [{ name: "Reset my own password", points: 3 }, { name: "Laptop request form", points: 5 }, { name: "Shared mailbox access", points: "" }]);
  assert.equal(p.members.length, 1);
  assert.equal(C.forecast(p).planned, 8);
});

test("stories sent here are added to the saved plan's stories", () => {
  const saved = sample("five-person-team");
  const got = C.fromHandoff(saved, payload(SENT));
  assert.equal(got.fresh, false);
  assert.equal(got.plan.stories.length, saved.stories.length + 3);
  assert.equal(got.plan.name, saved.name);
  assert.deepEqual(got.plan.members, saved.members);
});

test("a blank saved plan counts as nothing saved", () => {
  assert.equal(C.fromHandoff(C.blankPlan(), payload(SENT)).fresh, true);
});

test("a hand-off in another format, or with no rows, adds nothing", () => {
  assert.equal(C.fromHandoff(null, { format: "lines", text: "A" }), null);
  assert.equal(C.fromHandoff(null, null), null);
  assert.equal(C.fromHandoff(null, payload("Story,Points\r\n")).added, 0);
});

// The part-time team sample

test("shared-team sample: no velocity yet, so it plans by hours", () => {
  const r = C.forecast(sample("shared-team"));
  assert.equal(r.points, null);
  assert.deepEqual(r.warnings.map((w) => w.kind), ["no-velocity"]);
  assert.equal(r.planned, 23);
  assert.ok(r.total > 100 && r.total < 140, `total ${r.total}`);
  assert.equal(r.people.find((x) => x.label === "Lena").available, 27.2);
});
