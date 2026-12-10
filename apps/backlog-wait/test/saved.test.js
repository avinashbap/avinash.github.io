// Run with: node --test
// Saved work in this browser's storage, and what the page opens with.
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");

// A stand-in for localStorage.
function memoryStorage(initial) {
  const items = new Map(Object.entries(initial || {}));
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

// Storage that's blocked or full: every call throws.
const throwing = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("full"); },
  removeItem() { throw new Error("blocked"); },
};

const mine = { ...S.EMPTY, name: "Bugs to fix", waiting: "45", finished: "5", period: "sprint", arrivals: "6", finishMore: "10" };
const signOff = SAMPLES.find((s) => s.id === "sign-off");

test("the storage key and the saved format", () => {
  assert.equal(S.STORAGE_KEY, "avinashba.backlog-wait.v1");
  const data = JSON.parse(S.serialize(mine));
  assert.equal(data.version, 1);
  assert.deepEqual(data.raw, mine);
});

test("saved work reads back exactly", () => {
  assert.deepEqual(S.parseSaved(S.serialize(mine)), mine);
  for (const s of SAMPLES) assert.deepEqual(S.parseSaved(S.serialize(s.raw)), s.raw, s.id);
  assert.deepEqual(S.parseSaved(S.serialize(S.EMPTY)), { ...S.EMPTY });
});

test("only the known fields are saved, as text", () => {
  const data = JSON.parse(S.serialize({ ...mine, waiting: 45, arrivals: null, extra: "x" }));
  assert.equal(data.raw.waiting, "45");
  assert.equal(data.raw.arrivals, "");
  assert.ok(!("extra" in data.raw));
});

test("malformed saved data is ignored", () => {
  for (const text of ["", "{", "not json", "null", "42", "[]", '"text"', "{}"]) {
    assert.equal(S.parseSaved(text), null, text);
  }
});

test("saved data from another version is ignored", () => {
  const data = JSON.parse(S.serialize(mine));
  for (const version of [0, 2, "1", null, undefined]) {
    assert.equal(S.parseSaved(JSON.stringify({ ...data, version })), null, String(version));
  }
});

test("saved data with missing or odd fields is ignored", () => {
  const values = JSON.parse(S.serialize(mine)).raw;
  const without = { ...values };
  delete without.finished;
  assert.equal(S.parseSaved(JSON.stringify({ version: 1, raw: without })), null, "missing field");
  assert.equal(S.parseSaved(JSON.stringify({ version: 1 })), null, "no values at all");
  assert.equal(S.parseSaved(JSON.stringify({ version: 1, raw: [] })), null, "a list");
  assert.equal(S.parseSaved(JSON.stringify({ version: 1, raw: { ...values, waiting: 45 } })), null, "a number, not text");
  assert.equal(S.parseSaved(JSON.stringify({ version: 1, raw: { ...values, period: "fortnight" } })), null, "unknown period");
});

test("long saved values are cut short, as they are in links", () => {
  const raw = S.parseSaved(S.serialize({ ...mine, name: "n".repeat(300), waiting: "9".repeat(100) }));
  assert.equal(raw.name.length, 80);
  assert.equal(raw.waiting.length, 30);
});

test("loadSaved returns saved work and removes data it can't use", () => {
  const good = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  assert.deepEqual(S.loadSaved(good), mine);
  assert.ok(good.items.has(S.STORAGE_KEY), "good data is kept");

  assert.equal(S.loadSaved(memoryStorage()), null, "nothing saved");

  const broken = memoryStorage({ [S.STORAGE_KEY]: "{broken" });
  assert.equal(S.loadSaved(broken), null);
  assert.ok(!broken.items.has(S.STORAGE_KEY), "malformed data is removed");

  const old = memoryStorage({ [S.STORAGE_KEY]: JSON.stringify({ version: 2, raw: mine }), other: "kept" });
  assert.equal(S.loadSaved(old), null);
  assert.ok(!old.items.has(S.STORAGE_KEY), "another version is removed");
  assert.equal(old.items.get("other"), "kept", "other keys are left alone");
});

test("save writes to the storage key", () => {
  const storage = memoryStorage();
  assert.equal(S.save(storage, mine), true);
  assert.deepEqual(S.parseSaved(storage.items.get(S.STORAGE_KEY)), mine);
});

test("storage that throws, or isn't there, never breaks anything", () => {
  assert.equal(S.loadSaved(throwing), null);
  assert.equal(S.save(throwing, mine), false);
  assert.equal(S.loadSaved(null), null);
  assert.equal(S.save(null, mine), false);
  assert.equal(S.loadSaved(undefined), null);
  // Bad data in storage that also refuses to remove it.
  const stuck = { getItem: () => "{broken", setItem() {}, removeItem() { throw new Error("blocked"); } };
  assert.equal(S.loadSaved(stuck), null);
  assert.equal(S.startState("", throwing, SAMPLES).source, "example");
  assert.equal(S.startState("", null, SAMPLES).source, "example");
});

test("the blank form: what Start over leaves", () => {
  const v = S.validate(S.EMPTY);
  assert.equal(v.empty, true);
  assert.equal(v.queue, null);
  assert.deepEqual(v.levers, { finishMore: 0, fewerIn: 0, remove: 0 });
  assert.equal(S.isBlank(S.EMPTY), true);
  assert.equal(S.isBlank({ ...S.EMPTY, period: "month", finishMore: "", remove: "0%" }), true, "the period alone isn't work");
  assert.equal(S.isBlank({ ...S.EMPTY, name: "Bugs" }), false);
  assert.equal(S.isBlank({ ...S.EMPTY, waiting: "3" }), false);
  assert.equal(S.isBlank({ ...S.EMPTY, fewerIn: "10" }), false);
  assert.equal(S.isBlank(S.DEFAULTS), false);
});

test("a blank name survives a link, so a refresh after Start over doesn't invent one", () => {
  assert.equal(S.toHash(S.EMPTY), "#per=week&name=");
  assert.deepEqual(S.fromHash(S.toHash(S.EMPTY)).raw, { ...S.EMPTY });
  const typed = { ...S.EMPTY, waiting: "5", finished: "2" };
  assert.equal(S.toHash(typed), "#q=5&done=2&per=week&name=");
  assert.equal(S.fromHash(S.toHash(typed)).raw.name, "");
  // Links made before still open with the default name.
  assert.equal(S.fromHash("#q=30&done=10").raw.name, S.DEFAULT_NAME);
});

test("a first visit opens with the sign-off example and its note", () => {
  const start = S.startState("", memoryStorage(), SAMPLES);
  assert.equal(start.source, "example");
  assert.equal(start.note, "example");
  assert.equal(S.DEFAULT_SAMPLE, "sign-off");
  assert.deepEqual(start.raw, signOff.raw);
  start.raw.waiting = "999";
  assert.equal(signOff.raw.waiting, "30", "the sample itself isn't changed");
  // Hashes that aren't state, like an in-page link, count as nothing.
  assert.equal(S.startState("#how-private", memoryStorage(), SAMPLES).source, "example");
  assert.equal(S.startState("#", memoryStorage(), SAMPLES).source, "example");
});

test("saved work comes back with the restored note", () => {
  const storage = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  const start = S.startState("", storage, SAMPLES);
  assert.equal(start.source, "saved");
  assert.equal(start.note, "restored");
  assert.deepEqual(start.raw, mine);
  assert.equal(S.startState("#feedback", storage, SAMPLES).source, "saved");
});

test("after Start over, a refresh shows the blank form with no note", () => {
  const storage = memoryStorage();
  S.save(storage, S.EMPTY);
  const start = S.startState("", storage, SAMPLES);
  assert.equal(start.source, "saved");
  assert.equal(start.note, null);
  assert.deepEqual(start.raw, { ...S.EMPTY });
});

test("a link with numbers wins over saved work, and leaves it saved", () => {
  const storage = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  const start = S.startState("#q=30&done=10&per=week&in=12", storage, SAMPLES);
  assert.equal(start.source, "link");
  assert.equal(start.note, null);
  assert.deepEqual(start.raw, { ...S.DEFAULTS, arrivals: "12" });
  assert.deepEqual(S.loadSaved(storage), mine);
});

test("a sample link wins over saved work; an unknown sample doesn't", () => {
  const storage = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  const triage = S.startState("#sample=triage", storage, SAMPLES);
  assert.equal(triage.source, "sample");
  assert.equal(triage.note, null);
  assert.deepEqual(triage.raw, SAMPLES.find((s) => s.id === "triage").raw);
  assert.equal(S.startState("#sample=nope", storage, SAMPLES).source, "saved");
  assert.equal(S.startState("#sample=nope", memoryStorage(), SAMPLES).source, "example");
});

test("broken saved data on start falls back to the example and is cleared", () => {
  const storage = memoryStorage({ [S.STORAGE_KEY]: JSON.stringify({ version: 1, raw: { waiting: "3" } }) });
  const start = S.startState("", storage, SAMPLES);
  assert.equal(start.source, "example");
  assert.ok(!storage.items.has(S.STORAGE_KEY));
});

test("without samples, the page opens blank", () => {
  const start = S.startState("", memoryStorage(), []);
  assert.equal(start.source, "empty");
  assert.deepEqual(start.raw, { ...S.EMPTY });
  assert.equal(S.startState("", memoryStorage(), undefined).source, "empty");
});

// Samples and links never overwrite saved work: before the first change to
// one, the saved numbers are copied to a backup key.

test("backupWork copies non-blank saved work to the backup key and returns it", () => {
  assert.equal(S.BACKUP_KEY, "avinashba.backlog-wait.v1.backup");
  const storage = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  assert.deepEqual(S.backupWork(storage), mine);
  assert.deepEqual(S.parseSaved(storage.items.get(S.BACKUP_KEY)), mine);
  assert.deepEqual(S.loadSaved(storage), mine, "the saved work itself is untouched");
});

test("backupWork does nothing when there's no saved work or it's blank", () => {
  const none = memoryStorage();
  assert.equal(S.backupWork(none), null);
  assert.ok(!none.items.has(S.BACKUP_KEY));
  const blank = memoryStorage({ [S.STORAGE_KEY]: S.serialize(S.EMPTY) });
  assert.equal(S.backupWork(blank), null);
  assert.ok(!blank.items.has(S.BACKUP_KEY));
});

test("backupWork never throws when storage is blocked, full or missing", () => {
  assert.equal(S.backupWork(throwing), null);
  assert.equal(S.backupWork(null), null);
  const full = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  full.setItem = () => { throw new Error("full"); };
  assert.deepEqual(S.backupWork(full), mine, "still returned, so the Undo step keeps it");
});

test("a sample's numbers aren't saved work: opening one leaves storage alone", () => {
  const storage = memoryStorage({ [S.STORAGE_KEY]: S.serialize(mine) });
  const start = S.startState("#sample=sign-off", storage, SAMPLES);
  assert.equal(start.source, "sample");
  assert.deepEqual(S.loadSaved(storage), mine);
  assert.ok(!storage.items.has(S.BACKUP_KEY));
});
