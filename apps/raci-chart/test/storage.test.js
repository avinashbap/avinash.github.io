// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/raci.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.raci-chart.v1";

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

const mine = () => R.normalize({ name: "Mine", roles: ["a", "b"], tasks: [{ name: "t", cells: ["A", "R"] }] });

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
  assert.equal(R.parseWork(JSON.stringify({ version: 2, chart: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, chart: { roles: [] } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "feature-release");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "feature-release");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "feature-release");
  assert.equal(start.from, "saved");
  assert.equal(start.chart.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=monthly-reporting", s, SAMPLES, "feature-release");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "monthly-reporting");
  assert.equal(R.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "feature-release").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "feature-release").from, "example");
});

test("after Start over the blank chart is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankChart());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "feature-release").from, "empty");
});

// Samples don't overwrite saved work

test("the backup key sits next to the storage key", () => {
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
});

test("backupSavedWork copies saved work that isn't blank and returns it", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const raw = s.data.get(KEY);
  assert.deepEqual(R.backupSavedWork(s), mine());
  assert.equal(s.data.get(R.BACKUP_KEY), raw);
  assert.equal(s.data.get(KEY), raw, "the saved work itself is left alone");
});

test("backupSavedWork leaves blank work, nothing saved and bad data alone", () => {
  const blank = memoryStorage();
  R.saveWork(blank, R.blankChart());
  assert.equal(R.backupSavedWork(blank), null);
  assert.equal(blank.data.has(R.BACKUP_KEY), false);

  const empty = memoryStorage();
  assert.equal(R.backupSavedWork(empty), null);
  assert.equal(empty.data.has(R.BACKUP_KEY), false);

  const bad = memoryStorage({ [KEY]: "{not json" });
  assert.equal(R.backupSavedWork(bad), null);
  assert.equal(bad.data.has(R.BACKUP_KEY), false);
});

test("backupSavedWork never throws when storage is blocked or full", () => {
  assert.equal(R.backupSavedWork(blockedStorage()), null);
  assert.equal(R.backupSavedWork(null), null);
  const full = memoryStorage();
  R.saveWork(full, mine());
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.deepEqual(R.backupSavedWork(full), mine(), "still returned, so Undo can bring it back");
});

test("loading a sample never writes to storage", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const before = JSON.stringify([...s.data]);
  R.startingPoint("#sample=monthly-reporting", s, SAMPLES, "feature-release");
  R.startingPoint("", memoryStorage(), SAMPLES, "feature-release");
  assert.equal(JSON.stringify([...s.data]), before);
});
