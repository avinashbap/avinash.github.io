// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/splitter.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.story-splitter.v1";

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

const mine = () => R.normalize({ input: { title: "Mine", story: "As a user, I want to log in, so that I see my orders." }, edits: {}, custom: [] });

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
  assert.equal(R.parseWork(JSON.stringify({ version: 2, work: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, work: { edits: {} } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "online-checkout");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "online-checkout");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "online-checkout");
  assert.equal(start.from, "saved");
  assert.equal(start.work.input.title, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=manage-customer-accounts", s, SAMPLES, "online-checkout");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "manage-customer-accounts");
  assert.equal(R.loadWork(s).input.title, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "online-checkout").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "online-checkout").from, "example");
});

test("after Start over the blank work is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankWork());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "online-checkout").from, "empty");
});

// ---------------------------------------------------------------------------
// Samples never overwrite saved work

test("the backup key sits next to the storage key", () => {
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
});

test("loadOwnWork returns saved work only when it has something in it", () => {
  const s = memoryStorage();
  assert.equal(R.loadOwnWork(s), null);
  R.saveWork(s, R.blankWork());
  assert.equal(R.loadOwnWork(s), null);
  R.saveWork(s, mine());
  assert.equal(R.loadOwnWork(s).input.title, "Mine");
  assert.equal(R.loadOwnWork(null), null);
});

test("backupWork copies saved work to the backup key and leaves it in place", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const copied = R.backupWork(s);
  assert.equal(copied.input.title, "Mine");
  assert.equal(s.data.get(`${KEY}.backup`), s.data.get(KEY));
  assert.deepEqual(R.parseWork(s.data.get(`${KEY}.backup`)), mine());
});

test("backupWork keeps nothing when there's no saved work, or only blank work", () => {
  const s = memoryStorage();
  assert.equal(R.backupWork(s), null);
  R.saveWork(s, R.blankWork());
  assert.equal(R.backupWork(s), null);
  assert.equal(s.data.has(`${KEY}.backup`), false);
});

test("backupWork never throws when storage is blocked or missing", () => {
  assert.equal(R.backupWork(blockedStorage()), null);
  assert.equal(R.backupWork(null), null);
  const readOnly = memoryStorage();
  R.saveWork(readOnly, mine());
  readOnly.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.equal(R.backupWork(readOnly).input.title, "Mine");
});

test("edited text with no story left still counts as work", () => {
  const w = R.normalize({ input: {}, edits: { "workflow:1-x": { text: "As a user, I want this kept", pos: 1 } } });
  assert.equal(R.isBlankWork(w), false);
  assert.equal(R.isBlankWork(R.normalize({ input: {}, edits: { "crud:view": { keep: false } } })), true);
});

test("a sample link leaves saved work alone, and its starting point names the sample", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const before = s.data.get(KEY);
  const start = R.startingPoint("#sample=online-checkout", s, SAMPLES, "online-checkout");
  assert.equal(start.from, "link");
  assert.equal(s.data.get(KEY), before);
  assert.equal(s.data.has(`${KEY}.backup`), false);
});
