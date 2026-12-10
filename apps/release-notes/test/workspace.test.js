// Projects, sharing and comments: the storage key, the note for My
// workspace, the project pack, comment items and what the page opens with.
// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../src/notes.js");
const { SAMPLES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const KEY = "avinashba.release-notes.v1";
const DEF = "customer-portal-2-4";
const TODAY = "2026-12-10";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// The value a share link or a project file carries: the work as stored.
const stored = (work) => JSON.parse(N.serializeWork(work));
const sampleWork = (s) => N.fromSample(s, TODAY);
const mine = () => N.normalize({ title: "Mine", version: "1.0", items: [{ text: "Hello.", category: "fixed", edited: true }] });

// Loads notes.js again as a tool page would, with a stand-in workspace.
function loadWith(workspace) {
  const file = require.resolve("../src/notes.js");
  delete require.cache[file];
  global.AvinashWorkspace = workspace;
  try {
    return require(file);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
  }
}

test("outside a tool page the storage key is the one the tool always used", () => {
  assert.equal(N.STORAGE_KEY, KEY);
  assert.equal(N.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the storage key belongs to the page's project", () => {
  const M = loadWith({ key: (tool) => W.dataKey(tool, "p-abcd1234") });
  assert.equal(M.STORAGE_KEY, "avinashba.release-notes.v1.p-abcd1234");
  assert.equal(M.BACKUP_KEY, "avinashba.release-notes.v1.p-abcd1234.backup");
  // "My work" keeps the old key, so work saved before projects is in it.
  assert.equal(loadWith(W).STORAGE_KEY, KEY);
});

test("the workspace knows this tool by its global and core scripts", () => {
  const tool = W.toolById(N.TOOL_ID);
  assert.equal(tool.global, "Notes");
  assert.ok(tool.scripts.includes("src/notes.js"));
  assert.equal(typeof N.pack, "function");
});

test("workInfo gives the release's name and a short count", () => {
  assert.deepEqual(N.workInfo(sampleWork(SAMPLES[0])), { title: "Customer portal 2.4", summary: "10 lines: 3 new, 3 improved, 2 fixed, 2 internal" });
  assert.deepEqual(N.workInfo(sampleWork(SAMPLES[1])), { title: "Orders admin tool Sprint 12", summary: "9 lines: 2 new, 2 improved, 2 fixed, 3 internal" });
  assert.deepEqual(N.workInfo(mine()), { title: "Mine 1.0", summary: "1 line: 1 fixed" });
  assert.deepEqual(N.workInfo(N.blankWork()), { title: "", summary: "No lines yet" });
  assert.deepEqual(N.workInfo("not work"), { title: "", summary: "No lines yet" });
});

test("the summary is never longer than 60 characters", () => {
  const items = [];
  for (const category of N.CATEGORIES) for (let i = 0; i < 75; i++) items.push({ text: `Line ${i}`, category });
  const info = N.workInfo({ title: "x".repeat(500), version: "y".repeat(500), items });
  assert.ok(info.summary.length <= 60, info.summary);
  assert.match(info.summary, /^300 lines: 75 new, 75 improved, 75 fixed, 75 internal/);
});

test("pack gives the notes as published for every sample", () => {
  for (const s of SAMPLES) {
    const p = N.pack(stored(sampleWork(s)));
    assert.ok(p, s.id);
    assert.equal(p.title, N.workInfo(sampleWork(s)).title);
    const lines = p.markdown.split("\n");
    assert.match(lines[0], /^### What's new in /, s.id);
    assert.ok(lines.some((l) => /^#### (New|Improved|Fixed)$/.test(l)), s.id);
    // Only the subset the project pack reads: no top-level headings, HTML or links.
    assert.equal(lines.some((l) => /^#{1,2} /.test(l)), false, s.id);
    assert.equal(/<[a-z!/]/i.test(p.markdown), false, s.id);
    assert.equal(/\]\(/.test(p.markdown), false, s.id);
  }
});

test("pack says how many internal lines are left out for customers", () => {
  const p = N.pack(stored(sampleWork(SAMPLES[0])));
  assert.match(p.markdown, /_2 internal lines are left out for customers\._/);
  assert.equal(/Behind the scenes/.test(p.markdown), false);
  const team = N.pack(stored(sampleWork(SAMPLES[1])));
  assert.match(team.markdown, /^#### Behind the scenes$/m);
  assert.equal(/left out/.test(team.markdown), false);
});

test("pack escapes text that would read as formatting", () => {
  const w = N.normalize({ title: "A *bold* <b>", items: [{ text: "Use `code` and [links](x) | pipes", category: "new", edited: true }] });
  const p = N.pack(stored(w));
  assert.match(p.markdown, /\\\*bold\\\* \\<b\\>/);
  assert.match(p.markdown, /\\`code\\` and \\\[links\\\]\(x\) \\\| pipes/);
});

test("pack returns null for empty or unusable work, and never throws", () => {
  const bad = [undefined, null, "", "garbage", 42, true, [], {}, { version: 1 }, { version: 2, work: { items: [] } },
    { version: 1, work: { items: "x" } }, { version: 1, work: [] }, stored(N.blankWork()),
    { get version() { throw new Error("boom"); } }];
  bad.forEach((v, i) => assert.equal(N.pack(v), null, `value ${i}`));
});

test("pack caps huge saved work", () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({ text: `${"x".repeat(5000)} ${i}`, category: "new", edited: true }));
  const p = N.pack({ version: 1, work: { title: "Big", items } });
  assert.ok(p);
  assert.equal(p.markdown.split("\n").filter((l) => l.startsWith("- ")).length, N.MAX_ITEMS);
  assert.ok(p.markdown.length < N.MAX_ITEMS * 310 + 1000);
});

test("comment items are the groups, then each line with words", () => {
  const items = N.commentItems(sampleWork(SAMPLES[0]));
  assert.deepEqual(items.slice(0, 4).map((x) => x.label), ["The New group", "The Improved group", "The Fixed group", "The Behind the scenes group"]);
  assert.deepEqual(items.slice(0, 4).map((x) => x.id), ["group:new", "group:improved", "group:fixed", "group:internal"]);
  assert.equal(items.length, 4 + 10);
  assert.deepEqual(items[4], { id: "ref:cp-1201", label: "You can now download invoices as PDF. (CP-1201)", index: 0, group: "new" });
  for (const x of items) assert.ok(x.id.length <= 200 && x.label.length > 0);
  assert.equal(new Set(items.map((x) => x.id)).size, items.length);
});

test("a line keeps its comment id when it moves or is edited", () => {
  const w = N.normalize({ items: [
    { original: "Fix login", text: "Fixed login.", category: "fixed" },
    { original: "Fix logout", text: "Fixed logout.", category: "fixed" },
  ] });
  const before = N.commentItems(w).filter((x) => x.index >= 0);
  const moved = N.commentItems(N.setText(N.moveItem(w, 0, 1), 1, "Logging in works again.")).filter((x) => x.index >= 0);
  assert.equal(moved.find((x) => x.id === before[0].id).index, 1);
  assert.equal(moved.find((x) => x.id === before[0].id).label, "Logging in works again.");
});

test("lines with the same words get their own ids, and empty lines are left out", () => {
  const w = N.normalize({ items: [{ text: "Same.", category: "new" }, { text: "Same.", category: "new" }, { text: "", category: "new" }] });
  const lines = N.commentItems(w).filter((x) => x.index >= 0);
  assert.deepEqual(lines.map((x) => x.id), ["line:same.", "line:same.~2"]);
  assert.deepEqual(lines.map((x) => x.index), [0, 1]);
});

test("a share link's work wins over a sample link and saved work, and isn't saved", () => {
  const s = memoryStorage();
  N.saveWork(s, mine());
  const before = new Map(s.data);
  const shared = stored(sampleWork(SAMPLES[2]));
  const start = N.startingPoint("#sample=internal-sprint-12", s, SAMPLES, DEF, TODAY, shared);
  assert.equal(start.from, "shared");
  assert.equal(start.sampleId, null);
  assert.equal(N.workInfo(start.work).title, "HR self-service portal 3.1");
  assert.deepEqual(s.data, before);
});

test("a share link that doesn't hold release notes is passed over", () => {
  const s = memoryStorage();
  N.saveWork(s, mine());
  for (const shared of [{ version: 1, register: { risks: [] } }, ["a"], { version: 9, work: { items: [] } }]) {
    assert.equal(N.startingPoint("", s, SAMPLES, DEF, TODAY, shared).from, "saved");
    assert.equal(N.startingPoint("#sample=internal-sprint-12", s, SAMPLES, DEF, TODAY, shared).from, "link");
  }
  assert.equal(N.startingPoint("", memoryStorage(), SAMPLES, DEF, TODAY, null).from, "example");
});

test("saved work that can't be read opens as an empty list, not the example", () => {
  const huge = JSON.stringify({ version: 1, work: { items: "x".repeat(2e6) } });
  for (const raw of ["{not json", "garbage", "[]", "42", JSON.stringify({ version: 2, work: { items: [] } }), huge]) {
    const start = N.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, DEF, TODAY);
    assert.equal(start.from, "damaged", raw.slice(0, 40));
    assert.deepEqual(start.work, N.blankWork());
    assert.equal(start.sampleId, null);
  }
  // Nothing saved, or a blank value, still opens the example.
  assert.equal(N.startingPoint("", memoryStorage({ [KEY]: "  " }), SAMPLES, DEF, TODAY).from, "example");
});

test("huge saved work with the right shape is capped, not refused", () => {
  const items = Array.from({ length: 1000 }, () => ({ text: "y".repeat(10000), category: "nope", notTechnical: Array(100).fill("z") }));
  const start = N.startingPoint("", memoryStorage({ [KEY]: JSON.stringify({ version: 1, work: { title: "t".repeat(9999), items } }) }), SAMPLES, DEF, TODAY);
  assert.equal(start.from, "saved");
  assert.equal(start.work.items.length, N.MAX_ITEMS);
  assert.equal(start.work.title.length, 120);
  assert.equal(start.work.items[0].text.length, 300);
  assert.equal(start.work.items[0].category, "new");
  assert.equal(start.work.items[0].notTechnical.length, 20);
});

test("workFrom reads the stored shape only", () => {
  assert.deepEqual(N.workFrom(stored(mine())), mine());
  assert.equal(N.workFrom(mine()), null);
  assert.equal(N.workFrom(null), null);
  assert.equal(N.rawWork(null), null);
  assert.equal(N.rawWork(memoryStorage({ [KEY]: "abc" })), "abc");
});
