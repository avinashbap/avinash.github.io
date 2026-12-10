// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/storymap.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.story-map.v1";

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

const mine = () => R.normalize({ name: "Mine", releases: [{ id: "r1", name: "MVP" }], activities: [{ name: "a", steps: [{ name: "s", stories: [{ text: "t", release: "r1" }] }] }] });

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
  assert.equal(R.parseWork(JSON.stringify({ version: 2, map: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, map: { activities: [] } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "online-grocery");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "online-grocery");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "online-grocery");
  assert.equal(start.from, "saved");
  assert.equal(start.map.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=appointment-booking", s, SAMPLES, "online-grocery");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "appointment-booking");
  assert.equal(R.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "online-grocery").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "online-grocery").from, "example");
});

test("after Start over the blank map is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankMap());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "online-grocery").from, "empty");
});
