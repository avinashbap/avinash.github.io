// Projects, sharing and comments: the storage key, the summary for My
// workspace, the people and stories a comment can be about, the project
// pack, damaged saved work and the hand-off from Prioritization. Run with:
// node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../src/capacity.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");

const KEY = "avinashba.sprint-capacity.v1";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

const sample = (id) => C.normalize(SAMPLES.find((s) => s.id === id).plan);
const stored = (plan) => JSON.parse(C.serializeWork(plan));

// --- The storage key

test("without the workspace (Node, or a page without it) the key is the one the tool always used", () => {
  assert.equal(C.STORAGE_KEY, KEY);
  assert.equal(C.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the key comes from the page's project", () => {
  const file = require.resolve("../src/capacity.js");
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    delete require.cache[file];
    const fresh = require(file);
    assert.equal(fresh.STORAGE_KEY, "avinashba.sprint-capacity.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.sprint-capacity.v1.p-abcd1234.backup");
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    require(file);
  }
});

test("the page loads the workspace script before the tool's own scripts", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(scripts[0], "../shared/workspace.js");
  assert.ok(scripts.indexOf("src/capacity.js") > 0);
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
});

// --- Summary for My workspace

test("workInfo gives the plan's name and its people, hours, forecast and stories", () => {
  assert.deepEqual(C.workInfo(sample("five-person-team")), { title: "Sprint 14: order history", summary: "5 people, 226.9 hours, forecast 31 points, 6 stories" });
  assert.equal(C.workInfo(sample("shared-team")).summary, "4 people, 125.3 hours, 5 stories");
  assert.deepEqual(C.workInfo(C.blankPlan()), { title: "", summary: "Nothing planned yet" });
  assert.equal(C.workInfo({ members: [{ name: "Sam", hoursPerDay: 5, availability: 100 }], meetingHours: 0, days: 2, stories: [{ name: "A", points: 3 }] }).summary, "1 person, 10 hours, 1 story");
  for (const s of SAMPLES) assert.ok(C.workInfo(s.plan).summary.length <= 60, s.id);
  const biggest = { days: 60, meetingHours: 0, members: Array.from({ length: 80 }, () => ({ hoursPerDay: 24, availability: 100 })), velocity: [10000, 10000, 10000], stories: Array.from({ length: 300 }, () => ({ name: "x", points: 1 })) };
  assert.ok(C.workInfo(biggest).summary.length <= 60, C.workInfo(biggest).summary);
});

test("workInfo never throws on bad input", () => {
  for (const bad of [null, undefined, "text", 5, [], { members: "x" }]) {
    const info = C.workInfo(bad);
    assert.equal(info.title, "");
    assert.equal(typeof info.summary, "string");
    assert.ok(info.summary.length > 0 && info.summary.length <= 60);
  }
});

// --- Items for comments

test("commentItems lists each person, then each planned story", () => {
  const list = C.commentItems(sample("five-person-team"));
  assert.deepEqual(list[0], { id: "person:alex", label: "Alex (Developer)", kind: "person", index: 0, field: "member-0-name" });
  assert.deepEqual(list[5], { id: "story:see past orders on the account page", label: "Story: See past orders on the account page", kind: "story", index: 0, field: "story-0-name" });
  assert.equal(list.filter((x) => x.kind === "person").length, 5);
  assert.equal(list.filter((x) => x.kind === "story").length, 6);
});

test("ids follow a person or story when the rows are reordered; repeats, unnamed and blank rows are handled", () => {
  const p = C.normalize({ members: [{ name: "Sam" }, { name: "" }, { name: "sam" }], stories: [{ name: "A", points: 3 }, { name: "", points: "" }, { name: "", points: 2 }] });
  const list = C.commentItems(p);
  assert.deepEqual(list.map((x) => x.id), ["person:sam", "person-row:2", "person:sam~2", "story:a", "story-row:3"]);
  assert.equal(list[1].label, "Person 2");
  assert.equal(list[4].label, "Story: Story 3");
  const moved = C.commentItems(C.moveMember(p, 2, -1));
  assert.equal(moved.find((x) => x.id === "person-row:3").index, 2);
  assert.deepEqual(C.commentItems(C.blankPlan()), []);
  assert.deepEqual(C.commentItems(null), []);
  assert.ok(C.commentItems({ members: [{ name: "x".repeat(400) }] })[0].id.length <= 200);
});

// --- Project pack

test("pack shows every sample's summary, team, stories and warnings", () => {
  for (const s of SAMPLES) {
    const out = C.pack(stored(s.plan));
    assert.ok(out, s.id);
    assert.equal(out.title, s.plan.name);
    assert.match(out.markdown, /^- Sprint length: /);
    assert.match(out.markdown, /\n\| Person \| Role \|/);
    assert.doesNotMatch(out.markdown, /^#{1,2} /m, "no # or ## headings");
    assert.doesNotMatch(out.markdown, /<[a-z]/i, "no HTML");
    assert.doesNotMatch(out.markdown, /\]\(/, "no links");
  }
  assert.match(C.pack(stored(sample("five-person-team"))).markdown, /^### Warnings$/m);
  assert.match(C.pack(stored(sample("five-person-team"))).markdown, /\n\| Story \| Points \|/);
});

test("pack is null for a blank plan and for anything that isn't a saved plan", () => {
  assert.equal(C.pack(stored(C.blankPlan())), null);
  for (const bad of [null, undefined, "garbage", 7, [], {}, { version: 2, plan: { members: [] } }, { version: 1, plan: { members: "x" } }, { version: 1, plan: [] }]) {
    assert.equal(C.pack(bad), null, JSON.stringify(bad));
  }
});

test("pack copes with a huge or odd saved plan", () => {
  const huge = { version: 1, plan: { name: "Big | plan", days: "lots", members: Array.from({ length: 500 }, (_, i) => ({ name: `P${i}`, availability: { a: 1 } })), velocity: ["x", 5], stories: Array.from({ length: 5000 }, (_, i) => ({ name: `S${i}`, points: [1] })) } };
  const out = C.pack(huge);
  assert.equal(out.title, "Big | plan");
  assert.equal(out.markdown.split("\n").filter((l) => /^\| P\d+ \|/.test(l)).length, C.MAX_MEMBERS);
});

test("the toMarkdown export itself is unchanged: # name and ## Warnings", () => {
  const md = C.toMarkdown(sample("five-person-team"));
  assert.match(md, /^# Sprint 14: order history\n/);
  assert.match(md, /^## Warnings$/m);
});

// --- Bad saved data

test("saved work that can't be read opens an empty plan, not the example", () => {
  for (const raw of ["{not json", "[]", JSON.stringify({ version: 1, plan: { members: 3 } }), JSON.stringify({ version: 9, plan: { members: [] } }), "x".repeat(200000)]) {
    const start = C.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, "five-person-team");
    assert.equal(start.from, "damaged");
    assert.equal(C.isBlankWork(start.plan), true);
  }
  assert.equal(C.startingPoint("#sample=holiday-sprint", memoryStorage({ [KEY]: "{bad" }), SAMPLES, "five-person-team").from, "link");
});

// --- What a share link carries

test("a share link carries the saved value, and workFrom reads it back", () => {
  const plan = sample("holiday-sprint");
  assert.deepEqual(C.workFrom(JSON.parse(JSON.stringify(stored(plan)))), plan);
  for (const bad of [null, "x", [], { plan }, { version: 1 }, { version: 1, plan: { members: {} } }]) {
    assert.equal(C.workFrom(bad), null);
  }
});

// --- Hand-off 14 from Prioritization (story IDs aren't kept: a planned story has no ID)

const fromPrio = (text) => H.accept(JSON.stringify(H.make({ from: "prioritization", to: "sprint-capacity", label: "", format: "csv", text, data: { title: "Returns" } }, 1000)), "sprint-capacity", 2000);

test("hand-off 14 still brings in Story and Points", () => {
  const got = C.fromHandoff(null, fromPrio("Story,Points\r\nStart a return,3\r\nTrack a refund,\r\n"));
  assert.equal(got.added, 2);
  assert.deepEqual(got.plan.stories, [{ name: "Start a return", points: 3 }, { name: "Track a refund", points: "" }]);
});

test("an ID column sent with the stories is left out, never added to the names", () => {
  const got = C.fromHandoff(null, fromPrio("ID,Story,Points\r\nS-1,Start a return,3\r\nS-2,Track a refund,5\r\n"));
  assert.equal(got.added, 2);
  assert.deepEqual(got.plan.stories.map((s) => s.name), ["Start a return", "Track a refund"]);
});
