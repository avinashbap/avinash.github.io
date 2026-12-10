// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/capacity.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.sprint-capacity.v1";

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

const mine = () => R.normalize({ name: "Mine", members: [{ name: "Sam", role: "Developer", availability: 70, daysOff: 1, hoursPerDay: 7 }] });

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
  assert.equal(R.parseWork(JSON.stringify({ version: 2, plan: mine() })), null);
  assert.equal(R.parseWork(JSON.stringify({ version: 1, plan: { name: "x" } })), null);
  assert.equal(R.parseWork(""), null);
});

test("blocked or missing storage never throws", () => {
  assert.equal(R.saveWork(blockedStorage(), mine()), false);
  assert.equal(R.loadWork(blockedStorage()), null);
  assert.equal(R.saveWork(null, mine()), false);
  assert.equal(R.openStorage({ get localStorage() { throw new Error("no"); } }), null);
});

test("first visit opens the default sample as an example", () => {
  const start = R.startingPoint("", memoryStorage(), SAMPLES, "five-person-team");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "five-person-team");
});

test("saved work comes back", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("", s, SAMPLES, "five-person-team");
  assert.equal(start.from, "saved");
  assert.equal(start.plan.name, "Mine");
});

test("a sample link wins over saved work", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const start = R.startingPoint("#sample=holiday-sprint", s, SAMPLES, "five-person-team");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "holiday-sprint");
  assert.equal(R.loadWork(s).name, "Mine");
});

test("an unknown sample link or other hash is ignored", () => {
  assert.equal(R.startingPoint("#sample=nope", memoryStorage(), SAMPLES, "five-person-team").from, "example");
  assert.equal(R.startingPoint("#how-private", memoryStorage(), SAMPLES, "five-person-team").from, "example");
});

test("after Start over the blank plan is saved and reopens empty", () => {
  const s = memoryStorage();
  R.saveWork(s, R.blankPlan());
  assert.equal(R.isBlankWork(R.loadWork(s)), true);
  assert.equal(R.startingPoint("", s, SAMPLES, "five-person-team").from, "empty");
});

test("saved typed strings come back as numbers", () => {
  const s = memoryStorage();
  R.saveWork(s, { name: " Typed ", days: "9", members: [{ name: "A", availability: "75", daysOff: "1", hoursPerDay: "8" }], velocity: ["20", "", "x"] });
  const back = R.loadWork(s);
  assert.equal(back.name, "Typed");
  assert.equal(back.days, 9);
  assert.equal(back.members[0].availability, 75);
  assert.deepEqual(back.velocity, [20, "", ""]);
});

test("the backup key sits next to the storage key", () => {
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
});

test("backupWork copies saved work to the backup key before a sample replaces it", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const earlier = R.backupWork(s);
  assert.equal(earlier.name, "Mine");
  assert.deepEqual(R.parseWork(s.data.get(`${KEY}.backup`)), mine());
  assert.equal(R.loadWork(s).name, "Mine");
});

test("backupWork skips blank or missing work and never throws", () => {
  const s = memoryStorage();
  assert.equal(R.backupWork(s), null);
  R.saveWork(s, R.blankPlan());
  assert.equal(R.backupWork(s), null);
  assert.equal(s.data.has(`${KEY}.backup`), false);
  assert.equal(R.backupWork(blockedStorage()), null);
  assert.equal(R.backupWork(null), null);
  const full = { ...memoryStorage({ [KEY]: R.serializeWork(mine()) }), setItem: () => { throw new Error("QuotaExceeded"); } };
  assert.equal(R.backupWork(full).name, "Mine");
});

test("loading a sample never writes to storage", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const before = s.data.get(KEY);
  R.startingPoint("#sample=holiday-sprint", s, SAMPLES, "five-person-team");
  assert.equal(s.data.get(KEY), before);
});
