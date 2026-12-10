// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/roadmap.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.roadmap.v1";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

function blockedStorage() {
  const fail = () => {
    throw new Error("SecurityError");
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

const mine = () => R.normalize({ name: "Mine", themes: [{ id: "t1", name: "Goal" }], items: [{ title: "x", column: "now", theme: "t1", outcome: "y", confidence: "high" }] });

test("the storage key", () => {
  assert.equal(R.STORAGE_KEY, KEY);
});

test("save and load round trip", () => {
  const s = memoryStorage();
  assert.equal(R.saveWork(s, mine()), true);
  assert.deepEqual(R.loadWork(s), mine());
});

test("loadWork removes bad data", () => {
  const s = memoryStorage({ [KEY]: "{not json" });
  assert.equal(R.loadWork(s), null);
  assert.equal(s.data.has(KEY), false);
});

test("parseWork rejects another version or missing fields", () => {
  assert.equal(R.parseWork(JSON.stringify({ version: 2, roadmap: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, roadmap: { themes: [] } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "customer-portal");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "customer-portal");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "customer-portal");
  assert.equal(start.from, "saved");
  assert.equal(start.roadmap.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=mobile-app", s, SAMPLES, "customer-portal");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "mobile-app");
  assert.equal(R.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "customer-portal").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "customer-portal").from, "example");
});

test("after Start over the blank chart is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankRoadmap());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "customer-portal").from, "empty");
});

test("the Group by theme choice is saved, and older saved roadmaps without it still load", () => {
  const s = memoryStorage();
  R.saveWork(s, { ...mine(), grouped: true });
  assert.equal(R.loadWork(s).grouped, true);
  const old = { version: 1, roadmap: { name: "Old", themes: [{ id: "t1", name: "Goal" }], items: [{ title: "x", column: "now", theme: "t1", outcome: "y", confidence: "high" }] } };
  const s2 = memoryStorage({ [KEY]: JSON.stringify(old) });
  const loaded = R.loadWork(s2);
  assert.equal(loaded.name, "Old");
  assert.equal(loaded.grouped, false);
});

test("a blank roadmap with only Group by theme turned on is still blank", () => {
  assert.equal(R.isBlankWork({ ...R.blankRoadmap(), grouped: true }), true);
});

test("backupWork copies non-blank saved work to the backup key", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  assert.equal(R.BACKUP_KEY, KEY + ".backup");
  assert.deepEqual(R.backupWork(s), mine());
  assert.deepEqual(R.parseWork(s.data.get(R.BACKUP_KEY)), mine());
});

test("backupWork does nothing when there's no saved work, or it's blank", () => {
  const empty = memoryStorage();
  assert.equal(R.backupWork(empty), null);
  assert.equal(empty.data.has(R.BACKUP_KEY), false);
  const blank = memoryStorage();
  R.saveWork(blank, R.blankRoadmap());
  assert.equal(R.backupWork(blank), null);
  assert.equal(blank.data.has(R.BACKUP_KEY), false);
});

test("backupWork never throws", () => {
  assert.equal(R.backupWork(null), null);
  assert.equal(R.backupWork(blockedStorage()), null);
  const s = memoryStorage();
  R.saveWork(s, mine());
  s.setItem = () => {
    throw new Error("QuotaExceeded");
  };
  assert.deepEqual(R.backupWork(s), mine());
});
