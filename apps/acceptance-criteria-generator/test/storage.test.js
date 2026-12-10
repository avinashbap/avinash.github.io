// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/criteria.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.acceptance-criteria-generator.v1";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => void data.set(k, String(v)), removeItem: (k) => void data.delete(k) };
}
function blockedStorage() {
  const fail = () => { throw new Error("SecurityError"); };
  return { getItem: fail, setItem: fail, removeItem: fail };
}
function myWork() {
  const w = S.sampleWork(SAMPLES[0]);
  w.story.asA = "shopper";
  w.scenarios[0].title = "My own title";
  return w;
}

test("the key and version are the site's", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.STORAGE_VERSION, 1);
});

test("serializeWork and parseWork round-trip", () => {
  const w = myWork();
  const raw = S.serializeWork(w);
  assert.equal(JSON.parse(raw).version, 1);
  assert.deepEqual(S.parseWork(raw), C.normalize(w));
});

test("parseWork rejects malformed JSON, other versions and missing fields", () => {
  const good = JSON.parse(S.serializeWork(myWork()));
  for (const raw of [undefined, null, 42, "", "{", "null", "[]", "{}",
    JSON.stringify({ ...good, version: 2 }), JSON.stringify({ work: good.work }),
    JSON.stringify({ version: 1, work: [] }), JSON.stringify({ version: 1, work: { story: {} } }),
    JSON.stringify({ version: 1, work: { scenarios: [] } })]) {
    assert.equal(S.parseWork(raw), null, String(raw));
  }
});

test("saveWork and loadWork round-trip, leaving other keys alone", () => {
  const storage = memoryStorage({ other: "kept" });
  assert.equal(S.saveWork(storage, myWork()), true);
  assert.deepEqual(S.loadWork(storage), C.normalize(myWork()));
  assert.equal(storage.data.get("other"), "kept");
  assert.equal(S.loadWork(memoryStorage()), null);
});

test("loadWork removes bad data", () => {
  const storage = memoryStorage({ [KEY]: "{oops" });
  assert.equal(S.loadWork(storage), null);
  assert.equal(storage.data.has(KEY), false);
});

test("blocked, full or missing storage never throws", () => {
  assert.equal(S.loadWork(blockedStorage()), null);
  assert.equal(S.saveWork(blockedStorage(), myWork()), false);
  assert.equal(S.saveWork(null, myWork()), false);
  const full = memoryStorage();
  full.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(S.saveWork(full, myWork()), false);
  const stuck = memoryStorage({ [KEY]: "{oops" });
  stuck.removeItem = () => { throw new Error("SecurityError"); };
  assert.equal(S.loadWork(stuck), null);
});

test("openStorage returns localStorage, or null when blocked", () => {
  const storage = memoryStorage();
  assert.equal(S.openStorage({ localStorage: storage }), storage);
  const blocked = {};
  Object.defineProperty(blocked, "localStorage", { get() { throw new Error("SecurityError"); } });
  assert.equal(S.openStorage(blocked), null);
  assert.equal(S.openStorage(undefined), null);
});

test("isBlankWork is true only for the empty work", () => {
  assert.equal(S.isBlankWork(C.blankWork()), true);
  assert.equal(S.isBlankWork(myWork()), false);
  assert.equal(S.isBlankWork({ ...C.blankWork(), rules: "x" }), false);
});

test("a first visit opens the default sample as an example, with scenarios", () => {
  for (const storage of [memoryStorage(), null, blockedStorage()]) {
    const start = S.startingPoint("", storage, SAMPLES, "online-order");
    assert.equal(start.from, "example");
    assert.equal(start.sampleId, "online-order");
    assert.ok(start.work.scenarios.length > 5);
  }
});

test("saved work comes back when the address names no sample", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myWork());
  for (const hash of ["", "#how-private", "#sample=nope", "#sample="]) {
    const start = S.startingPoint(hash, storage, SAMPLES, "online-order");
    assert.equal(start.from, "saved", hash);
    assert.equal(start.work.story.asA, "shopper");
  }
});

test("after Start over the saved empty work opens as empty", () => {
  const storage = memoryStorage();
  S.saveWork(storage, C.blankWork());
  assert.equal(S.startingPoint("", storage, SAMPLES, "online-order").from, "empty");
});

test("a sample link wins over saved work and leaves it alone", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myWork());
  const before = storage.data.get(KEY);
  const start = S.startingPoint("#sample=password-reset", storage, SAMPLES, "online-order");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "password-reset");
  assert.equal(start.work.story.asA, "account holder");
  assert.equal(storage.data.get(KEY), before);
});

test("with no samples it opens the empty work", () => {
  assert.equal(S.startingPoint("", memoryStorage(), [], "x").from, "empty");
  assert.equal(S.startingPoint("", null, undefined, "x").from, "empty");
});

test("sample work is a copy, so editing it can't change a sample", () => {
  const w = S.startingPoint("", memoryStorage(), SAMPLES, "online-order").work;
  w.story.asA = "changed";
  assert.equal(SAMPLES[0].story.asA, "customer");
});

// ---------------------------------------------------------------------------
// The backup made when an example becomes the work

test("the backup key sits next to the work's key", () => {
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("savedWork returns saved work only when it isn't blank", () => {
  const storage = memoryStorage();
  assert.equal(S.savedWork(storage), null);
  S.saveWork(storage, C.blankWork());
  assert.equal(S.savedWork(storage), null);
  S.saveWork(storage, myWork());
  assert.deepEqual(S.savedWork(storage), C.normalize(myWork()));
  assert.equal(S.savedWork(null), null);
});

test("keepBackup copies the saved work to the backup key and returns it", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myWork());
  const before = storage.data.get(KEY);
  const kept = S.keepBackup(storage);
  assert.deepEqual(kept, C.normalize(myWork()));
  assert.equal(storage.data.get(`${KEY}.backup`), before);
  assert.equal(storage.data.get(KEY), before, "the work itself is left alone");
  assert.equal(S.parseWork(storage.data.get(`${KEY}.backup`)).story.asA, "shopper");
});

test("keepBackup does nothing when there is no saved work, or only blank work", () => {
  const empty = memoryStorage();
  assert.equal(S.keepBackup(empty), null);
  assert.equal(empty.data.has(`${KEY}.backup`), false);
  const blank = memoryStorage();
  S.saveWork(blank, C.blankWork());
  assert.equal(S.keepBackup(blank), null);
  assert.equal(blank.data.has(`${KEY}.backup`), false);
});

test("keepBackup never throws, and still returns the work when the copy can't be stored", () => {
  assert.equal(S.keepBackup(null), null);
  assert.equal(S.keepBackup(blockedStorage()), null);
  const full = memoryStorage();
  S.saveWork(full, myWork());
  full.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(S.keepBackup(full).story.asA, "shopper");
});
