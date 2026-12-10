// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const State = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");

const { STORAGE_KEY, serialize, parse, validate, storageOf, loadWork, saveWork, linkedSample, startState, NOTES } = State;

// A stand-in for localStorage that keeps items in a Map.
function memoryStorage(items) {
  const map = new Map(Object.entries(items || {}));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

// Storage that is blocked: every call throws, as in some private windows.
const throwingStorage = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("blocked"); },
  removeItem() { throw new Error("blocked"); },
};

const start = (hash, storage) => startState({ hash, storage, samples: SAMPLES, defaultId: State.DEFAULT_SAMPLE });
const example = SAMPLES.find((s) => s.id === "online-shop");

test("the key and the default sample are the ones the page uses", () => {
  assert.equal(STORAGE_KEY, "avinashba.story-checker.v1");
  assert.equal(State.DEFAULT_SAMPLE, "online-shop");
  assert.ok(example, "the default sample exists");
});

test("serialize writes version 1 and the text, and parse reads it back", () => {
  const raw = serialize("As a nurse, I want to see my shifts.");
  assert.deepEqual(JSON.parse(raw), { version: 1, text: "As a nurse, I want to see my shifts." });
  assert.deepEqual(parse(raw), { version: 1, text: "As a nurse, I want to see my shifts." });
  assert.deepEqual(parse(serialize("")), { version: 1, text: "" });
  assert.deepEqual(JSON.parse(serialize(undefined)), { version: 1, text: "" });
});

test("parse ignores malformed JSON, other versions and missing fields", () => {
  for (const raw of ["", "{", "not json", "null", "42", '"text"', "[]", "[1]", null, undefined, 5]) {
    assert.equal(parse(raw), null, String(raw));
  }
  assert.equal(parse(JSON.stringify({ version: 2, text: "a" })), null);
  assert.equal(parse(JSON.stringify({ version: "1", text: "a" })), null);
  assert.equal(parse(JSON.stringify({ text: "a" })), null);
  assert.equal(parse(JSON.stringify({ version: 1 })), null);
  assert.equal(parse(JSON.stringify({ version: 1, text: 7 })), null);
  assert.equal(parse(JSON.stringify({ version: 1, text: null })), null);
  // Extra fields are dropped, not kept.
  assert.deepEqual(parse(JSON.stringify({ version: 1, text: "a", other: true })), { version: 1, text: "a" });
  assert.deepEqual(validate({ version: 1, text: "b" }), { version: 1, text: "b" });
});

test("saveWork and loadWork round-trip through storage", () => {
  const storage = memoryStorage();
  assert.equal(saveWork(storage, "My stories"), true);
  assert.equal(storage.map.get(STORAGE_KEY), '{"version":1,"text":"My stories"}');
  assert.deepEqual(loadWork(storage), { version: 1, text: "My stories" });
  assert.equal(loadWork(memoryStorage()), null);
});

test("bad saved data is ignored and removed", () => {
  for (const raw of ["{oops", JSON.stringify({ version: 2, text: "old" }), JSON.stringify({ version: 1 })]) {
    const storage = memoryStorage({ [STORAGE_KEY]: raw, "something-else": "kept" });
    assert.equal(loadWork(storage), null, raw);
    assert.equal(storage.map.has(STORAGE_KEY), false, raw);
    assert.equal(storage.map.get("something-else"), "kept");
  }
});

test("storage that is missing or throws never breaks anything", () => {
  assert.equal(loadWork(null), null);
  assert.equal(loadWork(throwingStorage), null);
  assert.equal(saveWork(null, "text"), false);
  assert.equal(saveWork(throwingStorage, "text"), false);
  assert.equal(storageOf(null), null);
  assert.equal(storageOf({}), null);
  const blocked = {};
  Object.defineProperty(blocked, "localStorage", { get() { throw new Error("SecurityError"); } });
  assert.equal(storageOf(blocked), null);
  const storage = memoryStorage();
  assert.equal(storageOf({ localStorage: storage }), storage);
  assert.deepEqual(start("", throwingStorage), { from: "example", text: example.text, note: "example", sampleId: "online-shop" });
});

test("a failed save removes the older copy, so a reload can't bring back stale work", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serialize("older stories") });
  storage.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(saveWork(storage, "a very long paste"), false);
  assert.equal(storage.map.has(STORAGE_KEY), false);
});

test("a first visit shows the worked example with the example note", () => {
  assert.deepEqual(start("", memoryStorage()), { from: "example", text: example.text, note: "example", sampleId: "online-shop" });
  assert.deepEqual(start("#", null), { from: "example", text: example.text, note: "example", sampleId: "online-shop" });
});

test("saved work comes back with the restored note", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serialize("As a nurse, I want to see my shifts.") });
  assert.deepEqual(start("", storage), { from: "saved", text: "As a nurse, I want to see my shifts.", note: "restored", sampleId: null });
});

test("after Start over, the empty tool comes back with no note, not the example", () => {
  const storage = memoryStorage();
  saveWork(storage, "");
  assert.deepEqual(start("", storage), { from: "saved", text: "", note: null, sampleId: null });
  saveWork(storage, "  \n ");
  assert.equal(start("", storage).note, null);
});

test("a #sample link wins over saved work and the example, and leaves the saved work alone", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serialize("My stories") });
  const library = SAMPLES.find((s) => s.id === "library-loan");
  assert.deepEqual(start("#sample=library-loan", storage), { from: "link", text: library.text, note: "example", sampleId: "library-loan" });
  assert.deepEqual(loadWork(storage), { version: 1, text: "My stories" });
});

test("other things after the # only move the page, so saved work still comes back", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serialize("My stories") });
  for (const hash of ["#output", "#feedback", "#how-private", "#sample=no-such-sample", "#sample="]) {
    assert.equal(start(hash, storage).from, "saved", hash);
  }
  assert.equal(start("#output", memoryStorage()).from, "example");
});

test("linkedSample only reads #sample=<id> for a sample that exists", () => {
  assert.equal(linkedSample("#sample=online-shop", SAMPLES).id, "online-shop");
  assert.equal(linkedSample("#sample=online-shop&x=1", SAMPLES), null);
  assert.equal(linkedSample("sample=online-shop", SAMPLES), null);
  assert.equal(linkedSample("", SAMPLES), null);
  assert.equal(linkedSample(undefined, SAMPLES), null);
  assert.equal(linkedSample("#sample=online-shop", undefined), null);
});

test("the notes read exactly as written", () => {
  assert.equal(NOTES.example, "This is an example, so you can see how it works. Start over to clear it and use your own.");
  assert.equal(NOTES.restored, "Your work from last time is back. It's saved only in this browser, on this computer.");
});

test("with no samples and nothing saved, the tool starts empty", () => {
  assert.deepEqual(startState({ hash: "", storage: null, samples: [] }), { from: "empty", text: "", note: null, sampleId: null });
  assert.deepEqual(startState(), { from: "empty", text: "", note: null, sampleId: null });
});

test("the backup key sits next to the main key", () => {
  assert.equal(State.BACKUP_KEY, "avinashba.story-checker.v1.backup");
});

test("backupWork keeps a copy of earlier stories, and never a blank one", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serialize("My stories") });
  assert.equal(State.backupWork(storage, "My stories"), true);
  assert.deepEqual(parse(storage.map.get(State.BACKUP_KEY)), { version: 1, text: "My stories" });
  assert.deepEqual(loadWork(storage), { version: 1, text: "My stories" }, "the main save is untouched");
  assert.equal(State.backupWork(storage, "  \n"), false);
  assert.deepEqual(parse(storage.map.get(State.BACKUP_KEY)), { version: 1, text: "My stories" }, "a blank copy doesn't replace it");
  assert.equal(State.backupWork(null, "x"), false);
  assert.equal(State.backupWork(throwingStorage, "x"), false);
});

test("savedText gives saved stories only when they aren't blank", () => {
  assert.equal(State.savedText(memoryStorage({ [STORAGE_KEY]: serialize("My stories") })), "My stories");
  assert.equal(State.savedText(memoryStorage({ [STORAGE_KEY]: serialize("  \n") })), "");
  assert.equal(State.savedText(memoryStorage()), "");
  assert.equal(State.savedText(null), "");
  assert.equal(State.savedText(throwingStorage), "");
});

test("opening a sample link leaves saved stories in place, so Back to my work can bring them back", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serialize("My stories") });
  const linked = start("#sample=leave-request", storage);
  assert.equal(linked.sampleId, "leave-request");
  assert.equal(State.savedText(storage), "My stories");
  assert.equal(storage.map.has(State.BACKUP_KEY), false, "nothing is backed up until the sample is changed");
});
