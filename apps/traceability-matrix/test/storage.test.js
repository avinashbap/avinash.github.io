// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../src/trace.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.traceability-matrix.v1";
const DEFAULT = "customer-account";
const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).matrix);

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

function myMatrix() {
  const m = sample("customer-account");
  m.name = "My own matrix";
  return T.toggleLink(m, "REQ-4", "story", "US-5");
}

test("the key and version are the site's", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.STORAGE_VERSION, 1);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("backupSavedWork copies saved work to the backup key", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myMatrix());
  const raw = storage.data.get(KEY);
  assert.deepEqual(S.backupSavedWork(storage), myMatrix());
  assert.equal(storage.data.get(S.BACKUP_KEY), raw);
  assert.equal(storage.data.get(KEY), raw, "the saved work itself is left alone");
});

test("backupSavedWork keeps nothing when there's nothing worth keeping", () => {
  const blank = memoryStorage();
  S.saveWork(blank, T.blankMatrix());
  assert.equal(S.backupSavedWork(blank), null);
  assert.equal(blank.data.has(S.BACKUP_KEY), false);

  const none = memoryStorage();
  assert.equal(S.backupSavedWork(none), null);
  assert.equal(none.data.size, 0);

  const bad = memoryStorage({ [KEY]: "{oops" });
  assert.equal(S.backupSavedWork(bad), null);
  assert.equal(bad.data.has(S.BACKUP_KEY), false);
});

test("backupSavedWork never throws", () => {
  assert.equal(S.backupSavedWork(blockedStorage()), null);
  assert.equal(S.backupSavedWork(null), null);
  const full = memoryStorage();
  S.saveWork(full, myMatrix());
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.deepEqual(S.backupSavedWork(full), myMatrix(), "still returned, so Undo can bring it back");
});

test("serializeWork and parseWork round-trip", () => {
  const raw = S.serializeWork(myMatrix());
  assert.equal(JSON.parse(raw).version, 1);
  assert.deepEqual(S.parseWork(raw), myMatrix());
});

test("parseWork rejects malformed data, other versions and missing fields", () => {
  for (const raw of [undefined, null, "", "{", "[]", "{}", JSON.stringify({ version: 2, matrix: myMatrix() }),
    JSON.stringify({ version: 1 }), JSON.stringify({ version: 1, matrix: { items: {} } }),
    JSON.stringify({ version: 1, matrix: { requirements: [] } })]) {
    assert.equal(S.parseWork(raw), null, String(raw));
  }
});

test("saveWork and loadWork use the key and keep other items", () => {
  const storage = memoryStorage({ other: "kept" });
  assert.equal(S.saveWork(storage, myMatrix()), true);
  assert.ok(storage.data.has(KEY));
  assert.deepEqual(S.loadWork(storage), myMatrix());
  assert.equal(storage.data.get("other"), "kept");
});

test("loadWork removes bad data", () => {
  const storage = memoryStorage({ [KEY]: "{oops" });
  assert.equal(S.loadWork(storage), null);
  assert.equal(storage.data.has(KEY), false);
});

test("blocked or missing storage never throws", () => {
  assert.equal(S.loadWork(blockedStorage()), null);
  assert.equal(S.saveWork(blockedStorage(), myMatrix()), false);
  assert.equal(S.saveWork(null, myMatrix()), false);
  assert.equal(S.openStorage({}), null);
  const blocked = {};
  Object.defineProperty(blocked, "localStorage", { get() { throw new Error("SecurityError"); } });
  assert.equal(S.openStorage(blocked), null);
});

test("isBlankWork", () => {
  assert.equal(S.isBlankWork(T.blankMatrix()), true);
  assert.equal(S.isBlankWork(myMatrix()), false);
  assert.equal(S.isBlankWork({ ...T.blankMatrix(), extras: { design: true, release: false } }), false);
});

test("a first visit opens the default sample as an example", () => {
  const start = S.startingPoint("", memoryStorage(), SAMPLES, DEFAULT);
  assert.equal(start.from, "example");
  assert.deepEqual(start.matrix, sample(DEFAULT));
});

test("saved work comes back unless a sample is linked", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myMatrix());
  for (const hash of ["", "#how-private", "#sample=nope"]) assert.equal(S.startingPoint(hash, storage, SAMPLES, DEFAULT).from, "saved");
  const linked = S.startingPoint("#sample=order-checkout", storage, SAMPLES, DEFAULT);
  assert.equal(linked.from, "link");
  assert.deepEqual(linked.matrix, sample("order-checkout"));
});

test("after Start over the empty matrix opens", () => {
  const storage = memoryStorage();
  S.saveWork(storage, T.blankMatrix());
  assert.equal(S.startingPoint("", storage, SAMPLES, DEFAULT).from, "empty");
});

test("the starting matrix is a copy", () => {
  const start = S.startingPoint("", memoryStorage(), SAMPLES, DEFAULT);
  start.matrix.requirements[0].text = "Changed";
  assert.notEqual(SAMPLES[0].matrix.requirements[0].text, "Changed");
});
