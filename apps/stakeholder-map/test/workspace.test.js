// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// the note on My workspace, the things a comment can be about, the project
// pack, share links and saved work that can't be read.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const M = require("../src/map.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");
const WS = require("../../shared/workspace.js");

const KEY = "avinashba.stakeholder-map.v1";
const sample = (id) => SAMPLES.find((s) => s.id === id).map;
const stored = (map) => JSON.parse(S.serializeWork(map));

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace the key is the one the tool always used", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("with the workspace the key is the page's project's key, and the backup follows it", () => {
  const file = require.resolve("../src/storage.js");
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => WS.dataKey(tool, "p-abcd1234") };
  try {
    const P = require("../src/storage.js");
    assert.equal(P.STORAGE_KEY, "avinashba.stakeholder-map.v1.p-abcd1234");
    assert.equal(P.BACKUP_KEY, "avinashba.stakeholder-map.v1.p-abcd1234.backup");
    const st = memoryStorage();
    P.saveWork(st, sample("office-move"));
    assert.deepEqual([...st.data.keys()], ["avinashba.stakeholder-map.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    require("../src/storage.js");
  }
});

test("the workspace lists the tool with this page's global and scripts", () => {
  const t = WS.toolById("stakeholder-map");
  assert.equal(t.global, "StakeholderMap");
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const own = [...html.matchAll(/<script src="(src\/[^"]+)"/g)].map((m) => m[1]).filter((s) => s !== "src/app.js");
  assert.deepEqual([...t.scripts], own);
});

// ---------------------------------------------------------------------------
// The note on My workspace

test("workSummary counts stakeholders in plain words, in 60 characters or fewer", () => {
  assert.equal(M.workSummary(M.blankMap()), "No stakeholders yet");
  assert.equal(M.workSummary(sample("ordering-system")), "8 stakeholders, 1 to watch");
  assert.equal(M.workSummary(sample("expense-claims")), "7 stakeholders, 1 to watch");
  assert.equal(M.workSummary(sample("office-move")), "7 stakeholders, 1 to watch");
  const one = { name: "", people: [{ name: "Sponsor", influence: null, interest: 4 }] };
  assert.equal(M.workSummary(one), "1 stakeholder, 1 not rated yet");
  const many = { name: "", people: Array.from({ length: 900 }, (_, i) => ({ name: `P${i}`, influence: 5, interest: i % 2 ? 5 : null, attitude: "resistant" })) };
  assert.ok(M.workSummary(many).length <= 60);
  assert.equal(M.workSummary(many), "900 stakeholders, 450 to watch, 450 not rated yet");
});

// ---------------------------------------------------------------------------
// Comments

test("commentItems lists each person, with ids that stay with the person", () => {
  const items = M.commentItems(sample("ordering-system"));
  assert.equal(items.length, 8);
  assert.deepEqual(items[0], { id: "person:project sponsor", label: "Project sponsor", index: 0 });
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  const moved = sample("ordering-system");
  moved.people = moved.people.slice().reverse();
  const after = M.commentItems(moved);
  assert.equal(after.find((i) => i.id === "person:project sponsor").index, 7);
});

test("commentItems leaves out empty rows, numbers unnamed rows and tells repeated names apart", () => {
  const map = { name: "", people: [
    { name: "Finance lead" },
    { name: "" },
    { name: "", notes: "Someone from IT" },
    { name: "finance  LEAD" },
  ] };
  assert.deepEqual(M.commentItems(map), [
    { id: "person:finance lead", label: "Finance lead", index: 0 },
    { id: "row:3", label: "Stakeholder 3", index: 2 },
    { id: "person:finance lead#2", label: "finance  LEAD", index: 3 },
  ]);
  assert.deepEqual(M.commentItems(null), []);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack gives every sample a title and Markdown in the pack's subset", () => {
  for (const s of SAMPLES) {
    const p = S.pack(stored(s.map));
    assert.ok(p, s.id);
    assert.equal(p.title, s.map.name);
    assert.doesNotMatch(p.markdown, /^#{1,2} /m, `${s.id}: no top-level headings`);
    assert.match(p.markdown, /^### Engagement plan$/m);
    assert.match(p.markdown, /^#### Manage closely \(high influence, high interest\)$/m);
    assert.match(p.markdown, /^\| Stakeholder \| Influence \| Interest \| Attitude \| Quadrant \| Notes \|$/m);
    assert.doesNotMatch(p.markdown, /<[a-z/]/i, `${s.id}: no HTML`);
    assert.doesNotMatch(p.markdown, /\]\(|https?:/, `${s.id}: no links`);
    for (const person of s.map.people) assert.ok(p.markdown.includes(person.name), person.name);
    assert.ok(p.markdown.startsWith(`${M.workSummary(s.map)}.`));
  }
});

test("pack reads the stored value as text too, and keeps a pipe in a name inside its cell", () => {
  const map = { name: "Billing | phase 2", people: [{ name: "Ops | night shift", influence: 2, interest: 2 }] };
  const p = S.pack(S.serializeWork(map));
  assert.equal(p.title, "Billing | phase 2");
  assert.match(p.markdown, /\| Ops \\\| night shift \| 2 \| 2 \|/);
});

test("pack is null for empty work and for anything that isn't a saved map, and never throws", () => {
  const deep = {};
  let at = deep;
  for (let i = 0; i < 5000; i++) at = at.next = {};
  const bad = [
    undefined, null, "", "garbage", "{not json", 42, true, [], {}, deep,
    { version: 2, map: sample("office-move") },
    { version: 1 },
    { version: 1, map: null },
    { version: 1, map: { name: "x", people: "everyone" } },
    { version: 1, map: { name: "", people: [] } },
    { version: 1, map: { name: "", people: [{}, { name: "" }] } },
    "x".repeat(5100000),
    JSON.stringify({ version: 1, map: { name: "x".repeat(5100000), people: [] } }),
  ];
  for (const v of bad) assert.equal(S.pack(v), null, typeof v === "string" ? v.slice(0, 20) : JSON.stringify(v && Object.keys(v)));
  const odd = S.pack({ version: 1, map: { name: 7, people: [{ name: { a: 1 }, influence: "high", interest: 99, attitude: "angry", notes: ["x"] }, "nobody", null] } });
  assert.ok(odd, "odd values are cleaned, not refused");
  assert.equal(odd.title, "7");
});

test("pack keeps a huge list to the first 1,000 people", () => {
  const people = Array.from({ length: 1500 }, (_, i) => ({ name: `Person ${i + 1}`, influence: 1, interest: 1 }));
  const p = S.pack({ version: 1, map: { name: "Big", people } });
  assert.ok(p.markdown.includes("| Person 1000 |"));
  assert.ok(!p.markdown.includes("| Person 1001 |"));
});

test("pack works from the scripts the workspace loads, on the tool's global", () => {
  const context = vm.createContext({});
  context.self = context;
  const files = ["../../shared/workspace.js", ...WS.toolById("stakeholder-map").scripts.map((s) => `../${s}`)];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), context, { filename: f });
  const p = context.StakeholderMap.pack(stored(sample("expense-claims")));
  assert.equal(p.title, "New expense claims process");
  assert.match(p.markdown, /Line managers/);
});

// ---------------------------------------------------------------------------
// Share links, and saved work that can't be read

test("a share link's work wins over a sample link and saved work", () => {
  const st = memoryStorage();
  S.saveWork(st, sample("office-move"));
  const start = S.startingPoint("#sample=ordering-system", st, SAMPLES, "ordering-system", stored(sample("expense-claims")));
  assert.equal(start.from, "shared");
  assert.equal(start.map.name, "New expense claims process");
  assert.equal(start.sampleId, null);
  assert.equal(S.loadWork(st).name, "Office move", "the saved work is left alone");
});

test("a share link without a map this tool can open falls through to the usual start", () => {
  const st = memoryStorage();
  S.saveWork(st, sample("office-move"));
  for (const shared of [{ version: 1 }, [], "map", { version: 1, map: { people: "x" } }]) {
    assert.equal(S.startingPoint("", st, SAMPLES, "ordering-system", shared).from, "saved");
    assert.equal(S.startingPoint("#sample=expense-claims", st, SAMPLES, "ordering-system", shared).from, "link");
  }
  assert.equal(S.startingPoint("", memoryStorage(), SAMPLES, "ordering-system", null).from, "example");
});

test("saved work that can't be read opens an empty map, says so, and never throws", () => {
  for (const raw of ["garbage", "{", "[]", "null", '"text"', JSON.stringify({ version: 1, map: { people: 3 } }), JSON.stringify({ version: 9, map: sample("office-move") }), "x".repeat(5100000)]) {
    const st = memoryStorage({ [KEY]: raw });
    const start = S.startingPoint("", st, SAMPLES, "ordering-system");
    assert.equal(start.from, "damaged", raw.slice(0, 20));
    assert.deepEqual(start.map, M.blankMap());
    assert.equal(st.data.has(KEY), false, "removed, as before");
  }
  const blankRaw = memoryStorage({ [KEY]: "   " });
  assert.equal(S.startingPoint("", blankRaw, SAMPLES, "ordering-system").from, "example", "a blank value counts as nothing saved");
});

test("readSaved tells nothing saved apart from saved work that can't be read", () => {
  assert.deepEqual(S.readSaved(memoryStorage()), { map: null, damaged: false });
  assert.deepEqual(S.readSaved(memoryStorage({ [KEY]: "{oops" })), { map: null, damaged: true });
  assert.deepEqual(S.readSaved(null), { map: null, damaged: false });
  const st = memoryStorage();
  S.saveWork(st, sample("office-move"));
  assert.equal(S.readSaved(st).map.name, "Office move");
});

// ---------------------------------------------------------------------------
// The page

const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page registers the project bar and tells it about every save", () => {
  assert.match(app, /W\.register\(TOOL, \{[\s\S]*items:[\s\S]*focusItem[\s\S]*isSample: \(\) => sampleOnScreen,[\s\S]*flush: flushSave,/);
  assert.match(app, /if \(M\.saveWork\(storage, map\) && W\) W\.saved\(TOOL, \{ title: [^}]+, summary: M\.workSummary\(map\) \}\);/);
  assert.equal((app.match(/M\.saveWork\(/g) || []).length, 1, "every save goes through saveNow");
});

test("a share link is read before the usual start, and its copy says it isn't saved", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const start = app.indexOf("M.startingPoint(location.hash");
  assert.ok(share > -1 && start > share);
  assert.match(app, /This is a shared copy\. It isn't saved until you change it\./);
});
