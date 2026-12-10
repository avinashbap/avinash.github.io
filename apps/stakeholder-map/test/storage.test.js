// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../src/map.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.stakeholder-map.v1";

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

const mine = () => ({ name: "Mine", people: [{ name: "Sponsor", influence: 5, interest: 5, attitude: "supportive", notes: "" }] });

test("the key and version are the site's", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.STORAGE_VERSION, 1);
});

test("serializeWork and parseWork round-trip", () => {
  const raw = S.serializeWork(mine());
  assert.equal(JSON.parse(raw).version, 1);
  assert.deepEqual(S.parseWork(raw), M.normalize(mine()));
});

test("parseWork rejects bad data", () => {
  assert.equal(S.parseWork(""), null);
  assert.equal(S.parseWork("{not json"), null);
  assert.equal(S.parseWork(JSON.stringify({ version: 2, map: mine() })), null);
  assert.equal(S.parseWork(JSON.stringify({ version: 1, map: { name: "x" } })), null);
  assert.equal(S.parseWork(JSON.stringify({ version: 1 })), null);
});

test("parseWork cleans what it reads", () => {
  const raw = JSON.stringify({ version: 1, map: { name: "x", people: [{ name: "A", influence: 99 }] } });
  assert.equal(S.parseWork(raw).people[0].influence, 5);
});

test("saveWork and loadWork use the key", () => {
  const st = memoryStorage();
  assert.equal(S.saveWork(st, mine()), true);
  assert.ok(st.data.has(KEY));
  assert.deepEqual(S.loadWork(st), M.normalize(mine()));
});

test("loadWork removes bad saved data", () => {
  const st = memoryStorage({ [KEY]: "garbage" });
  assert.equal(S.loadWork(st), null);
  assert.equal(st.data.has(KEY), false);
});

test("blocked or missing storage never throws", () => {
  assert.equal(S.saveWork(blockedStorage(), mine()), false);
  assert.equal(S.loadWork(blockedStorage()), null);
  assert.equal(S.saveWork(null, mine()), false);
  assert.equal(S.loadWork(null), null);
  assert.equal(S.openStorage(null), null);
  assert.equal(S.openStorage({ get localStorage() { throw new Error("blocked"); } }), null);
});

test("isBlankWork spots the empty map", () => {
  assert.equal(S.isBlankWork(M.blankMap()), true);
  assert.equal(S.isBlankWork(mine()), false);
});

test("saveBackup keeps a copy under its own key and leaves the saved work alone", () => {
  const st = memoryStorage();
  S.saveWork(st, M.blankMap());
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
  assert.equal(S.saveBackup(st, mine()), true);
  assert.deepEqual(S.parseWork(st.data.get(`${KEY}.backup`)), M.normalize(mine()));
  assert.deepEqual(S.loadWork(st), M.blankMap());
  assert.equal(S.clearBackup(st), true);
  assert.equal(st.data.has(`${KEY}.backup`), false);
});

test("the backup helpers never throw on blocked or missing storage", () => {
  assert.equal(S.saveBackup(blockedStorage(), mine()), false);
  assert.equal(S.clearBackup(blockedStorage()), false);
  assert.equal(S.saveBackup(null, mine()), false);
  assert.equal(S.clearBackup(null), false);
});

test("keepableWork gives saved work only when it isn't empty", () => {
  assert.equal(S.keepableWork(memoryStorage()), null);
  const st = memoryStorage();
  S.saveWork(st, M.blankMap());
  assert.equal(S.keepableWork(st), null);
  S.saveWork(st, mine());
  assert.deepEqual(S.keepableWork(st), M.normalize(mine()));
  assert.equal(S.keepableWork(null), null);
});

test("people not rated yet are saved and read back as not rated", () => {
  const st = memoryStorage();
  S.saveWork(st, { name: "x", people: [M.blankPerson()] });
  assert.deepEqual(S.loadWork(st).people[0], M.blankPerson());
});

test("a sample link wins over saved work", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  const start = S.startingPoint("#sample=office-move", st, SAMPLES, "ordering-system");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "office-move");
  assert.equal(start.map.name, "Office move");
  assert.ok(st.data.has(KEY), "saved work is left alone");
});

test("an unknown sample link falls through to saved work", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  assert.equal(S.startingPoint("#sample=nope", st, SAMPLES, "ordering-system").from, "saved");
});

test("other hashes are ignored", () => {
  assert.equal(S.startingPoint("#how-private", memoryStorage(), SAMPLES, "ordering-system").from, "example");
});

test("a first visit shows the default sample as an example", () => {
  const start = S.startingPoint("", memoryStorage(), SAMPLES, "ordering-system");
  assert.equal(start.from, "example");
  assert.equal(start.sampleId, "ordering-system");
});

test("after Start over the page opens empty", () => {
  const st = memoryStorage();
  S.saveWork(st, M.blankMap());
  const start = S.startingPoint("", st, SAMPLES, "ordering-system");
  assert.equal(start.from, "empty");
  assert.deepEqual(start.map, M.blankMap());
});

test("with no samples and nothing saved it opens empty", () => {
  assert.equal(S.startingPoint("", null, null, "x").from, "empty");
});
