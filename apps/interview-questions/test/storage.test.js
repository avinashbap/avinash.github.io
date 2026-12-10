// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../src/interview.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.interview-questions.v1";
const DEFAULT = "returns-workshop";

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

const mine = () => Q.normalize({ title: "Mine", meeting: "review", audience: "T", items: [{ qid: "goals-1", notes: "an answer" }] });

test("the storage key", () => {
  assert.equal(Q.STORAGE_KEY, KEY);
});

test("save and load round trip", () => {
  const s = memoryStorage();
  assert.equal(Q.saveWork(s, mine()), true);
  assert.deepEqual(Q.loadWork(s), mine());
});

test("loadWork removes bad data", () => {
  const s = memoryStorage({ [KEY]: "{not json" });
  assert.equal(Q.loadWork(s), null);
  assert.equal(s.data.has(KEY), false);
});

test("parseWork rejects another version or missing fields", () => {
  assert.equal(Q.parseWork(JSON.stringify({ version: 2, agenda: mine() })), null);
  assert.equal(Q.parseWork(JSON.stringify({ version: 1, agenda: { title: "x" } })), null);
  assert.equal(Q.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(Q.saveWork(blockedStorage(), mine()), false);
  assert.equal(Q.loadWork(blockedStorage()), null);
  assert.equal(Q.saveWork(null, mine()), false);
  assert.equal(Q.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = Q.startingPoint("", memoryStorage(), SAMPLES, DEFAULT);
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, DEFAULT);
});

test("saved work comes back", () => {
  const s = memoryStorage();
  Q.saveWork(s, mine());
  const start = Q.startingPoint("", s, SAMPLES, DEFAULT);
  assert.equal(start.from, "saved");
  assert.equal(start.agenda.title, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  Q.saveWork(s, mine());
  const start = Q.startingPoint("#sample=reporting-interview", s, SAMPLES, DEFAULT);
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "reporting-interview");
  assert.equal(Q.loadWork(s).title, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(Q.startingPoint("#sample=nope", memoryStorage(), SAMPLES, DEFAULT).from, "example");
  assert.equal(Q.startingPoint("#how-private", memoryStorage(), SAMPLES, DEFAULT).from, "example");
});

test("after Start over the blank agenda is saved and reopens empty", () => {
  const s = memoryStorage();
  Q.saveWork(s, Q.blankAgenda());
  assert.equal(Q.isBlankWork(Q.loadWork(s)), true);
  assert.equal(Q.startingPoint("", s, SAMPLES, DEFAULT).from, "empty");
});
