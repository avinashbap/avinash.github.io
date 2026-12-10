// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/prioritize.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.prioritization.v1";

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

const mine = () => R.normalize({ name: "Mine", method: "wsjf", items: [{ name: "t", value: "3" }] });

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
  assert.equal(R.parseWork(JSON.stringify({ version: 2, board: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, board: { name: "x" } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "website-features");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "website-features");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "website-features");
  assert.equal(start.from, "saved");
  assert.equal(start.board.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=internal-tool-requests", s, SAMPLES, "website-features");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "internal-tool-requests");
  assert.equal(R.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "website-features").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "website-features").from, "example");
});

test("after Start over the blank backlog is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankBoard());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "website-features").from, "empty");
});

test("backupWork copies non-blank saved work to the backup key", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const earlier = R.backupWork(s);
  assert.equal(earlier.name, "Mine");
  assert.equal(R.BACKUP_KEY, KEY + ".backup");
  assert.deepEqual(R.parseWork(s.data.get(KEY + ".backup")), mine());
  assert.equal(s.data.get(KEY), s.data.get(KEY + ".backup"));
});

test("backupWork keeps nothing when there's no saved work or it's blank", () => {
  const none = memoryStorage();
  assert.equal(R.backupWork(none), null);
  assert.equal(none.data.has(KEY + ".backup"), false);
  const blank = memoryStorage();
  R.saveWork(blank, R.blankBoard());
  assert.equal(R.backupWork(blank), null);
  assert.equal(blank.data.has(KEY + ".backup"), false);
});

test("backupWork never throws when storage is blocked or full", () => {
  assert.equal(R.backupWork(blockedStorage()), null);
  assert.equal(R.backupWork(null), null);
  const full = memoryStorage();
  R.saveWork(full, mine());
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.equal(R.backupWork(full).name, "Mine");
});

test("a saved Ref survives the round trip", () => {
  const s = memoryStorage();
  R.saveWork(s, { name: "", method: "rice", items: [{ ref: "CP-7", name: "Search" }] });
  assert.equal(R.loadWork(s).items[0].ref, "CP-7");
  assert.equal(R.parseWork(JSON.stringify({ version: 1, board: { items: [{ name: "old" }] } })).items[0].ref, "");
});
