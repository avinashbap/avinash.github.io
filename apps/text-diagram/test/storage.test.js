// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  STORAGE_KEY,
  DEFAULT_SAMPLE,
  serializeWork,
  parseWork,
  readWork,
  writeWork,
  addressHasState,
  startPlan,
} = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");
const { encodeShare } = require("../src/share.js");

const ids = SAMPLES.map((s) => s.id);

// A stand-in for localStorage that records what was done to it.
function memoryStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  const calls = [];
  return {
    data,
    calls,
    getItem(k) {
      calls.push(["get", k]);
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      calls.push(["set", k]);
      data.set(k, String(v));
    },
    removeItem(k) {
      calls.push(["remove", k]);
      data.delete(k);
    },
  };
}

// Storage the browser has blocked or filled up: every call throws.
const throwingStorage = {
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
  removeItem() {
    throw new Error("SecurityError");
  },
};

test("the key and default sample are the agreed ones", () => {
  assert.equal(STORAGE_KEY, "avinashba.text-diagram.v1");
  assert.equal(DEFAULT_SAMPLE, "online-order");
  assert.ok(ids.includes(DEFAULT_SAMPLE), "the default sample exists");
});

test("saved work is JSON with a version, and reads back exactly", () => {
  const text = "title Hi\nKunde -> Laden: Bestellung für Müller 😀\n\n  indented";
  const raw = serializeWork(text);
  assert.deepEqual(JSON.parse(raw), { version: 1, text });
  assert.deepEqual(parseWork(raw), { text });
  assert.deepEqual(parseWork(serializeWork("")), { text: "" }, "an empty diagram is valid saved work");
});

test("saved data that isn't usable is ignored", () => {
  const bad = [
    null,
    undefined,
    42,
    "",
    "not json",
    "{",
    "null",
    "[]",
    '"just a string"',
    "123",
    JSON.stringify({ version: 2, text: "A -> B" }),
    JSON.stringify({ version: "1", text: "A -> B" }),
    JSON.stringify({ text: "A -> B" }),
    JSON.stringify({ version: 1 }),
    JSON.stringify({ version: 1, text: 5 }),
    JSON.stringify({ version: 1, text: null }),
    JSON.stringify([{ version: 1, text: "A -> B" }]),
  ];
  for (const raw of bad) assert.equal(parseWork(raw), null, String(raw));
});

test("reading valid work returns it and leaves it in place", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serializeWork("A -> B: hi") });
  assert.deepEqual(readWork(storage), { text: "A -> B: hi" });
  assert.ok(storage.data.has(STORAGE_KEY));
});

test("malformed or other-version saved data is removed", () => {
  for (const raw of ["{oops", JSON.stringify({ version: 2, text: "x" }), JSON.stringify({ version: 1 })]) {
    const storage = memoryStorage({ [STORAGE_KEY]: raw, other: "kept" });
    assert.equal(readWork(storage), null, raw);
    assert.ok(!storage.data.has(STORAGE_KEY), `${raw} was removed`);
    assert.equal(storage.data.get("other"), "kept", "other keys are left alone");
  }
});

test("nothing saved reads as nothing, and removes nothing", () => {
  const storage = memoryStorage();
  assert.equal(readWork(storage), null);
  assert.deepEqual(storage.calls, [["get", STORAGE_KEY]]);
});

test("missing or blocked storage never throws", () => {
  assert.equal(readWork(null), null);
  assert.equal(readWork(undefined), null);
  assert.equal(readWork(throwingStorage), null);
  assert.equal(writeWork(null, "A -> B"), false);
  assert.equal(writeWork(throwingStorage, "A -> B"), false);
  // Readable, but removing bad data fails.
  const stuck = { getItem: () => "{bad", removeItem: throwingStorage.removeItem };
  assert.equal(readWork(stuck), null);
});

test("writing saves under the key, as valid saved work", () => {
  const storage = memoryStorage();
  assert.equal(writeWork(storage, "A -> B"), true);
  assert.deepEqual(parseWork(storage.data.get(STORAGE_KEY)), { text: "A -> B" });
  assert.equal(writeWork(storage, ""), true, "Start over saves the empty tool");
  assert.deepEqual(readWork(storage), { text: "" });
});

test("the address carries state only for known samples and share links", async () => {
  const share = await encodeShare(SAMPLES[0].text);
  const yes = ["sample=online-order", "#sample=leave-request", "t=QQ", share, `#${share}`, share.replace("=", "%3D")];
  for (const h of yes) assert.equal(addressHasState(h, ids), true, h);
  const no = ["", "#", "how-private", "#feedback", "sample=no-such-sample", "sample=", "t=has spaces", "x=abc", "t"];
  for (const h of no) assert.equal(addressHasState(h, ids), false, h);
  assert.equal(addressHasState("sample=online-order"), false, "with no sample list, no sample is known");
});

test("a share link wins, and opening it neither reads nor changes saved work", async () => {
  const share = await encodeShare("Shared -> Diagram: hello");
  const saved = serializeWork("My own -> Diagram: keep me");
  const storage = memoryStorage({ [STORAGE_KEY]: saved });
  assert.deepEqual(startPlan(`#${share}`, storage, ids), { from: "address", note: null });
  assert.deepEqual(storage.calls, [], "storage wasn't touched");
  assert.equal(storage.data.get(STORAGE_KEY), saved);
});

test("a sample link wins over saved work and the example", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serializeWork("A -> B") });
  assert.deepEqual(startPlan("#sample=library-loan", storage, ids), { from: "address", note: null });
  assert.deepEqual(startPlan("#sample=library-loan", throwingStorage, ids), { from: "address", note: null });
});

test("with nothing in the address, saved work comes back with the restored note", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: serializeWork("A -> B: mine") });
  assert.deepEqual(startPlan("", storage, ids), { from: "saved", text: "A -> B: mine", note: "restored" });
  assert.deepEqual(startPlan("#how-private", storage, ids), { from: "saved", text: "A -> B: mine", note: "restored" }, "a place on the page isn't a link");
  assert.deepEqual(startPlan("#sample=gone", storage, ids).from, "saved", "an unknown sample isn't a link");
});

test("after Start over, the empty tool comes back with no note", () => {
  const storage = memoryStorage();
  writeWork(storage, "");
  assert.deepEqual(startPlan("", storage, ids), { from: "saved", text: "", note: null });
  writeWork(storage, "  \n ");
  assert.equal(startPlan("", storage, ids).note, null, "blank text is the empty tool too");
});

test("a first visit shows the example", () => {
  const example = { from: "example", sample: "online-order", note: "example" };
  assert.deepEqual(startPlan("", memoryStorage(), ids), example);
  assert.deepEqual(startPlan("", null, ids), example, "no storage at all");
  assert.deepEqual(startPlan("", throwingStorage, ids), example, "storage that throws");
});

// Was "the example shows instead": the workspace spec asks for the empty tool
// and a note, so the person knows their saved diagram couldn't be read.
test("malformed saved work is dropped, and the tool starts empty with a note instead of the example", () => {
  const storage = memoryStorage({ [STORAGE_KEY]: '{"version":1,"text":' });
  assert.deepEqual(startPlan("", storage, ids), { from: "saved", text: "", note: "unreadable" });
  assert.ok(!storage.data.has(STORAGE_KEY));
  const old = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ version: 0, text: "A -> B" }) });
  assert.deepEqual(startPlan("", old, ids), { from: "saved", text: "", note: "unreadable" });
  assert.ok(!old.data.has(STORAGE_KEY));
  // Nothing saved at all is still a first visit.
  assert.equal(startPlan("", memoryStorage({ [STORAGE_KEY]: "  " }), ids).from, "example", "blank isn't unreadable work");
});

test("backupWork copies saved work that isn't blank to the backup key, and nothing else", () => {
  const { BACKUP_KEY, backupWork } = require("../src/storage.js");
  assert.equal(BACKUP_KEY, "avinashba.text-diagram.v1.backup");
  const s = memoryStorage({ [STORAGE_KEY]: serializeWork("A -> B: mine") });
  assert.equal(backupWork(s), "A -> B: mine");
  assert.deepEqual(parseWork(s.data.get(BACKUP_KEY)), { text: "A -> B: mine" });
  assert.equal(parseWork(s.data.get(STORAGE_KEY)).text, "A -> B: mine", "the saved work itself is untouched");

  const blank = memoryStorage({ [STORAGE_KEY]: serializeWork("  \n") });
  assert.equal(backupWork(blank), null);
  assert.equal(blank.data.has(BACKUP_KEY), false);
  assert.equal(backupWork(memoryStorage()), null);
  assert.equal(backupWork(null), null);
  // Storage that reads but won't write still hands back the text, for Undo.
  const full = memoryStorage({ [STORAGE_KEY]: serializeWork("x") });
  full.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(backupWork(full), "x");
});
