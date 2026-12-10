// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../src/notes.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.release-notes.v1";
const DEF = "customer-portal-2-4";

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

const mine = () => N.normalize({ title: "Mine", version: "1.0", items: [{ text: "Hello.", category: "fixed", edited: true }] });

test("the storage key", () => {
  assert.equal(N.STORAGE_KEY, KEY);
});

test("save and load round trip", () => {
  const s = memoryStorage();
  assert.equal(N.saveWork(s, mine()), true);
  assert.deepEqual(N.loadWork(s), mine());
});

test("loadWork removes bad data", () => {
  const s = memoryStorage({ [KEY]: "{not json" });
  assert.equal(N.loadWork(s), null);
  assert.equal(s.data.has(KEY), false);
});

test("parseWork rejects another version or missing fields", () => {
  assert.equal(N.parseWork(JSON.stringify({ version: 2, work: mine() })), null);
  assert.equal(N.parseWork(JSON.stringify({ version: 1, work: { title: "x" } })), null);
  assert.equal(N.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(N.saveWork(blockedStorage(), mine()), false);
  assert.equal(N.loadWork(blockedStorage()), null);
  assert.equal(N.saveWork(null, mine()), false);
  assert.equal(N.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = N.startingPoint("", memoryStorage(), SAMPLES, DEF);
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, DEF);
  assert.ok(start.work.items.length > 5);
});

test("saved work comes back", () => {
  const s = memoryStorage();
  N.saveWork(s, mine());
  const start = N.startingPoint("", s, SAMPLES, DEF);
  assert.equal(start.from, "saved");
  assert.equal(start.work.title, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  N.saveWork(s, mine());
  const start = N.startingPoint("#sample=internal-sprint-12", s, SAMPLES, DEF);
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "internal-sprint-12");
  assert.equal(N.loadWork(s).title, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(N.startingPoint("#sample=nope", memoryStorage(), SAMPLES, DEF).from, "example");
  assert.equal(N.startingPoint("#how-private", memoryStorage(), SAMPLES, DEF).from, "example");
});

test("after Start over the blank work is saved and reopens empty", () => {
  const s = memoryStorage();
  N.saveWork(s, N.blankWork());
  assert.equal(N.isBlankWork(N.loadWork(s)), true);
  assert.equal(N.startingPoint("", s, SAMPLES, DEF).from, "empty");
});

test("no samples and no storage gives blank work", () => {
  assert.equal(N.startingPoint("", null, [], DEF).from, "empty");
});

test("a sample never writes to storage by itself", () => {
  const s = memoryStorage();
  N.saveWork(s, mine());
  const before = new Map(s.data);
  const start = N.startingPoint("#sample=internal-sprint-12", s, SAMPLES, DEF);
  N.fromSample(SAMPLES[0]);
  assert.equal(start.from, "link");
  assert.deepEqual(s.data, before);
});

test("savedWork is the saved work only when it isn't blank", () => {
  const s = memoryStorage();
  assert.equal(N.savedWork(s), null);
  N.saveWork(s, N.blankWork());
  assert.equal(N.savedWork(s), null);
  N.saveWork(s, mine());
  assert.equal(N.savedWork(s).title, "Mine");
  assert.equal(N.savedWork(null), null);
});

test("backupWork copies non-blank saved work to the backup key", () => {
  const s = memoryStorage();
  assert.equal(N.BACKUP_KEY, `${KEY}.backup`);
  assert.equal(N.backupWork(s), null);
  assert.equal(s.data.has(N.BACKUP_KEY), false);
  N.saveWork(s, N.blankWork());
  assert.equal(N.backupWork(s), null);
  assert.equal(s.data.has(N.BACKUP_KEY), false);
  N.saveWork(s, mine());
  assert.deepEqual(N.backupWork(s), mine());
  assert.deepEqual(N.parseWork(s.data.get(N.BACKUP_KEY)), mine());
  assert.equal(N.backupWork(blockedStorage()), null);
});
