// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../src/gantt.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.gantt-chart.v1";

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

const mine = () => G.normalize({ name: "Mine", tasks: [{ name: "t", start: "2027-01-04", days: 3 }] });

test("the storage key", () => {
  assert.equal(G.STORAGE_KEY, KEY);
});

test("save and load round trip", () => {
  const s = memoryStorage();
  assert.equal(G.saveWork(s, mine()), true);
  assert.deepEqual(G.loadWork(s), mine());
});

test("loadWork removes bad data", () => {
  const s = memoryStorage({ [KEY]: "{not json" });
  assert.equal(G.loadWork(s), null);
  assert.equal(s.data.has(KEY), false);
});

test("parseWork rejects another version or missing fields", () => {
  assert.equal(G.parseWork(JSON.stringify({ version: 2, plan: mine() })), null);
  assert.equal(G.parseWork(JSON.stringify({ version: 1, plan: { name: "x" } })), null);
  assert.equal(G.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(G.saveWork(blockedStorage(), mine()), false);
  assert.equal(G.loadWork(blockedStorage()), null);
  assert.equal(G.saveWork(null, mine()), false);
  assert.equal(G.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = G.startingPoint("", memoryStorage(), SAMPLES, "website-relaunch");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "website-relaunch");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  G.saveWork(s, mine());
  const start = G.startingPoint("", s, SAMPLES, "website-relaunch");
  assert.equal(start.from, "saved");
  assert.equal(start.plan.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  G.saveWork(s, mine());
  const start = G.startingPoint("#sample=office-move", s, SAMPLES, "website-relaunch");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "office-move");
  assert.equal(G.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(G.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "website-relaunch").from, "example");
  assert.equal(G.startingPoint("#how-private", memoryStorage(), SAMPLES, "website-relaunch").from, "example");
});

test("after Start over the blank chart is saved and reopens empty", () => {
  const s = memoryStorage();
  G.saveWork(s, G.blankPlan());
  assert.equal(G.isBlankWork(G.loadWork(s)), true);
  assert.equal(G.startingPoint("", s, SAMPLES, "website-relaunch").from, "empty");
});

test("a sample never writes to storage by itself", () => {
  const s = memoryStorage();
  G.saveWork(s, mine());
  const before = new Map(s.data);
  assert.equal(G.startingPoint("#sample=office-move", s, SAMPLES, "website-relaunch").from, "link");
  G.samplePlan(SAMPLES[0]);
  assert.deepEqual(s.data, before);
});

test("startingPoint dates the samples from today", () => {
  const start = G.startingPoint("", memoryStorage(), SAMPLES, "website-relaunch", G.parseDate("2027-01-25"));
  assert.equal(start.plan.tasks[0].start, "2027-01-04");
});

test("savedWork and backupWork keep only non-blank saved work", () => {
  const s = memoryStorage();
  assert.equal(G.BACKUP_KEY, "avinashba.gantt-chart.v1.backup");
  assert.equal(G.savedWork(s), null);
  assert.equal(G.backupWork(s), null);
  G.saveWork(s, G.blankPlan());
  assert.equal(G.backupWork(s), null);
  assert.equal(s.data.has(G.BACKUP_KEY), false);
  G.saveWork(s, mine());
  assert.deepEqual(G.backupWork(s), mine());
  assert.deepEqual(G.parseWork(s.data.get(G.BACKUP_KEY)), mine());
  assert.equal(G.backupWork(blockedStorage()), null);
});
