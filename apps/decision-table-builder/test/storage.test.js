// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../src/table.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.decision-table-builder.v1";
const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).table);

// A stand-in for localStorage that keeps items in a Map.
function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// Storage that is blocked: every call throws, as in some private windows.
function blockedStorage() {
  const fail = () => {
    throw new Error("SecurityError");
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

function myTable() {
  const t = sample("late-orders");
  t.name = "My own rules";
  t.rules[1].outcome = "Ship today";
  return t;
}

// ---------------------------------------------------------------------------
// Saving and reading

test("the key and version are the site's", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.STORAGE_VERSION, 1);
});

test("serializeWork stores the table with version 1, and parseWork reads it back", () => {
  const t = myTable();
  const raw = S.serializeWork(t);
  const data = JSON.parse(raw);
  assert.equal(data.version, 1);
  assert.deepEqual(data.table, t);
  assert.deepEqual(S.parseWork(raw), t);
  assert.deepEqual(S.parseWork(S.serializeWork(T.blankTable())), T.normalize(T.blankTable()));
});

test("parseWork rejects malformed JSON, other versions and missing fields", () => {
  const good = JSON.parse(S.serializeWork(myTable()));
  const without = (field) => {
    const copy = JSON.parse(JSON.stringify(good));
    delete copy.table[field];
    return JSON.stringify(copy);
  };
  for (const raw of [
    undefined, null, 42, "", "{", "not json", "null", "[]", '"text"', "{}",
    JSON.stringify({ ...good, version: 2 }),
    JSON.stringify({ ...good, version: "1" }),
    JSON.stringify({ table: good.table }),
    JSON.stringify({ version: 1 }),
    JSON.stringify({ version: 1, table: null }),
    JSON.stringify({ version: 1, table: [] }),
    JSON.stringify({ version: 1, table: "x" }),
    without("conditions"),
    without("rules"),
    JSON.stringify({ version: 1, table: { conditions: "x", rules: [] } }),
  ]) {
    assert.equal(S.parseWork(raw), null, String(raw));
  }
});

test("parseWork cleans junk inside an otherwise valid table", () => {
  const raw = JSON.stringify({
    version: 1,
    table: { conditions: [{ name: " A ", values: ["x", "X", 3] }, null], rules: [{ when: ["X"], outcome: "a\nb" }, 7], hitPolicy: "odd" },
  });
  const t = S.parseWork(raw);
  assert.deepEqual(t.conditions[0], { name: "A", values: ["x", "3"], phrase: "" });
  assert.deepEqual(t.rules[0], { when: ["x", T.ANY], outcome: "a b", handledBy: "", notes: "" });
  assert.equal(t.hitPolicy, "unique");
  T.analyze(t);
});

test("saveWork and loadWork round-trip through storage", () => {
  const storage = memoryStorage({ other: "kept" });
  assert.equal(S.saveWork(storage, myTable()), true);
  assert.equal(JSON.parse(storage.data.get(KEY)).version, 1);
  assert.deepEqual(S.loadWork(storage), myTable());
  assert.equal(storage.data.get("other"), "kept");
  assert.equal(S.loadWork(memoryStorage()), null, "nothing saved");
});

test("loadWork removes malformed data and data from another version", () => {
  for (const bad of ["{oops", JSON.stringify({ version: 2, table: myTable() }), JSON.stringify({ version: 1 })]) {
    const storage = memoryStorage({ [KEY]: bad, other: "kept" });
    assert.equal(S.loadWork(storage), null, bad);
    assert.equal(storage.data.has(KEY), false, bad);
    assert.equal(storage.data.get("other"), "kept");
  }
});

test("blocked, full or missing storage never throws", () => {
  assert.equal(S.loadWork(blockedStorage()), null);
  assert.equal(S.saveWork(blockedStorage(), myTable()), false);
  assert.equal(S.loadWork(null), null);
  assert.equal(S.saveWork(null, myTable()), false);

  // Full: reading works, writing throws.
  const full = memoryStorage();
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.equal(S.saveWork(full, myTable()), false);

  // Bad data that can't be removed is still ignored.
  const stuck = memoryStorage({ [KEY]: "{oops" });
  stuck.removeItem = () => {
    throw new Error("SecurityError");
  };
  assert.equal(S.loadWork(stuck), null);
});

test("openStorage returns localStorage, or null when it's blocked or missing", () => {
  const storage = memoryStorage();
  assert.equal(S.openStorage({ localStorage: storage }), storage);
  const blocked = {};
  Object.defineProperty(blocked, "localStorage", {
    get() {
      throw new Error("SecurityError");
    },
  });
  assert.equal(S.openStorage(blocked), null);
  assert.equal(S.openStorage({}), null);
  assert.equal(S.openStorage(undefined), null);
});

test("isBlankWork is true only for the empty table Start over leaves", () => {
  assert.equal(S.isBlankWork(T.blankTable()), true);
  assert.equal(S.isBlankWork(S.parseWork(S.serializeWork(T.blankTable()))), true);
  assert.equal(S.isBlankWork({ ...T.blankTable(), name: "Refunds" }), false);
  assert.equal(S.isBlankWork(myTable()), false);
});

// ---------------------------------------------------------------------------
// What the page opens with

test("a first visit opens the default sample as an example", () => {
  for (const [hash, storage] of [["", memoryStorage()], ["#", memoryStorage()], ["", null], ["", blockedStorage()]]) {
    const start = S.startingPoint(hash, storage, SAMPLES, "late-orders");
    assert.equal(start.from, "example");
    assert.equal(start.sampleId, "late-orders");
    assert.deepEqual(start.table, sample("late-orders"));
  }
});

test("saved work comes back when the address names no sample", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myTable());
  for (const hash of ["", "#how-private", "#feedback", "#sample=no-such-sample", "#sample="]) {
    const start = S.startingPoint(hash, storage, SAMPLES, "late-orders");
    assert.equal(start.from, "saved", hash);
    assert.deepEqual(start.table, myTable());
  }
});

test("after Start over the saved empty table opens without a note", () => {
  const storage = memoryStorage();
  S.saveWork(storage, T.blankTable());
  const start = S.startingPoint("", storage, SAMPLES, "late-orders");
  assert.equal(start.from, "empty");
  assert.deepEqual(start.table, T.normalize(T.blankTable()));
});

test("a sample link wins over saved work and leaves it alone", () => {
  const storage = memoryStorage();
  S.saveWork(storage, myTable());
  const before = storage.data.get(KEY);
  const start = S.startingPoint("#sample=free-shipping", storage, SAMPLES, "late-orders");
  assert.equal(start.from, "link");
  assert.equal(start.sampleId, "free-shipping");
  assert.deepEqual(start.table, sample("free-shipping"));
  assert.equal(storage.data.get(KEY), before);
});

test("bad saved data falls back to the example and is removed", () => {
  for (const bad of ["{oops", JSON.stringify({ version: 2, table: myTable() }), JSON.stringify({ version: 1, table: { rules: [] } })]) {
    const storage = memoryStorage({ [KEY]: bad });
    const start = S.startingPoint("", storage, SAMPLES, "late-orders");
    assert.equal(start.from, "example", bad);
    assert.equal(storage.data.has(KEY), false, bad);
  }
});

test("with no default sample it opens the empty table", () => {
  const start = S.startingPoint("", memoryStorage(), [], "late-orders");
  assert.equal(start.from, "empty");
  assert.deepEqual(start.table, T.normalize(T.blankTable()));
  assert.equal(S.startingPoint("", null, undefined, "x").from, "empty");
});

test("the starting table is a copy, so editing it can't change a sample", () => {
  const start = S.startingPoint("", memoryStorage(), SAMPLES, "late-orders");
  start.table.rules[0].outcome = "Changed";
  assert.notEqual(SAMPLES.find((s) => s.id === "late-orders").table.rules[0].outcome, "Changed");
});

// ---------------------------------------------------------------------------
// Keeping the earlier work when a sample becomes the user's work

test("backupSavedWork copies real saved work to the backup key and returns it", () => {
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
  const storage = memoryStorage();
  S.saveWork(storage, myTable());
  const raw = storage.data.get(KEY);
  const kept = S.backupSavedWork(storage);
  assert.deepEqual(kept, myTable());
  assert.equal(storage.data.get(S.BACKUP_KEY), raw);
  assert.equal(storage.data.get(KEY), raw, "the saved work itself is left alone");
});

test("backupSavedWork keeps nothing when there's nothing worth keeping", () => {
  const blank = memoryStorage();
  S.saveWork(blank, T.blankTable());
  for (const storage of [memoryStorage(), blank, memoryStorage({ [KEY]: "{oops" })]) {
    assert.equal(S.backupSavedWork(storage), null);
    assert.equal(storage.data.has(S.BACKUP_KEY), false);
  }
});

test("backupSavedWork never throws when storage is missing, blocked or full", () => {
  assert.equal(S.backupSavedWork(null), null);
  assert.equal(S.backupSavedWork(blockedStorage()), null);
  // Full: the copy can't be written, but the work still comes back for Undo.
  const full = memoryStorage();
  S.saveWork(full, myTable());
  full.setItem = () => {
    throw new Error("QuotaExceededError");
  };
  assert.deepEqual(S.backupSavedWork(full), myTable());
});
