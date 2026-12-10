// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/persona.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.persona.v1";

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

const mine = () => R.normalize({ name: "Mine", personas: [{ label: "Shopper", goals: ["Save time"] }] });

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
  assert.equal(R.parseWork(JSON.stringify({ version: 2, set: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, set: { name: "x" } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "shopper-and-manager");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "shopper-and-manager");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "shopper-and-manager");
  assert.equal(start.from, "saved");
  assert.equal(start.set.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=clinic-receptionist", s, SAMPLES, "shopper-and-manager");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "clinic-receptionist");
  assert.equal(R.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "shopper-and-manager").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "shopper-and-manager").from, "example");
});

test("after Start over the blank set is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankSet());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "shopper-and-manager").from, "empty");
});

test("saveBackup keeps the earlier work under its own key and leaves the saved work alone", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const other = R.normalize({ name: "Other", personas: [{ label: "X" }] });
  assert.equal(R.saveBackup(s, other), true);
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
  assert.equal(R.parseWork(s.data.get(`${KEY}.backup`)).name, "Other");
  assert.equal(R.loadWork(s).name, "Mine");
  assert.equal(R.saveBackup(blockedStorage(), mine()), false);
  assert.equal(R.saveBackup(null, mine()), false);
});

test("clearBackup removes the backup and never throws", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  R.saveBackup(s, mine());
  assert.equal(R.clearBackup(s), true);
  assert.equal(s.data.has(`${KEY}.backup`), false);
  assert.equal(R.loadWork(s).name, "Mine", "the saved work stays");
  assert.equal(R.clearBackup(blockedStorage()), false);
  assert.equal(R.clearBackup(null), false);
});

test("keepableWork gives saved work, but not the empty set or nothing", () => {
  const s = memoryStorage();
  assert.equal(R.keepableWork(s), null);
  R.saveWork(s, R.blankSet());
  assert.equal(R.keepableWork(s), null);
  R.saveWork(s, mine());
  assert.equal(R.keepableWork(s).name, "Mine");
  assert.equal(R.keepableWork(blockedStorage()), null);
});

test("opening a sample link doesn't write to storage", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const before = s.data.get(KEY);
  R.startingPoint("#sample=shopper-and-manager", s, SAMPLES, "shopper-and-manager");
  assert.equal(s.data.get(KEY), before);
  assert.equal(s.data.size, 1);
});
