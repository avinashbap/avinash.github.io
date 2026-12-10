// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.notes-to-stories.v1";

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
const mine = () => S.normalizeWork({ title: "Mine", notes: "Customers need x", roles: "customer", items: [{ id: "i1", type: "story", role: "customer", goal: "x" }] });

test("the key is namespaced and versioned", () => {
  assert.equal(S.STORAGE_KEY, KEY);
});
test("save then load round-trips the work", () => {
  const st = memoryStorage();
  assert.equal(S.saveWork(st, mine()), true);
  assert.deepEqual(S.loadWork(st), mine());
});
test("blocked storage neither throws nor saves", () => {
  assert.equal(S.saveWork(blockedStorage(), mine()), false);
  assert.equal(S.loadWork(blockedStorage()), null);
  assert.equal(S.saveWork(null, mine()), false);
});
test("openStorage returns null when localStorage throws", () => {
  const win = {};
  Object.defineProperty(win, "localStorage", { get() { throw new Error("blocked"); } });
  assert.equal(S.openStorage(win), null);
});
test("bad saved data is ignored and removed", () => {
  for (const raw of ["{nope", JSON.stringify({ version: 2, work: {} }), JSON.stringify({ version: 1, work: { items: "x" } })]) {
    const st = memoryStorage({ [KEY]: raw });
    assert.equal(S.loadWork(st), null);
    assert.equal(st.data.has(KEY), false);
  }
});
test("normalizeWork fills fields and fixes unknown types", () => {
  const w = S.normalizeWork({ items: [{ type: "weird", text: 5 }, "junk"] });
  assert.equal(w.items.length, 1);
  assert.equal(w.items[0].type, "note");
  assert.equal(w.items[0].text, "");
  assert.equal(w.items[0].id, "i1");
  assert.equal(typeof w.roles, "string");
});
test("isBlankWork is true only for the empty work", () => {
  assert.equal(S.isBlankWork(S.blankWork()), true);
  assert.equal(S.isBlankWork(mine()), false);
});
test("a sample link wins over saved work", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  const p = S.startingPoint("#sample=booking-kickoff", st, SAMPLES, "returns-workshop");
  assert.equal(p.from, "link");
  assert.equal(p.sampleId, "booking-kickoff");
  assert.ok(p.work.items.length > 5);
});
test("saved work opens when there's no link", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  const p = S.startingPoint("#how-private", st, SAMPLES, "returns-workshop");
  assert.equal(p.from, "saved");
  assert.deepEqual(p.work, mine());
});
test("an unknown sample link falls back to saved work", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  assert.equal(S.startingPoint("#sample=nope", st, SAMPLES, "returns-workshop").from, "saved");
});
test("after Start over the page opens empty, not with the example", () => {
  const st = memoryStorage();
  S.saveWork(st, S.blankWork());
  assert.equal(S.startingPoint("", st, SAMPLES, "returns-workshop").from, "empty");
});
test("a first visit opens the example, already sorted", () => {
  const p = S.startingPoint("", memoryStorage(), SAMPLES, "returns-workshop");
  assert.equal(p.from, "example");
  assert.equal(p.work.title, "Customer returns workshop");
  assert.ok(p.work.items.some((i) => i.type === "question"));
});
test("with no samples it opens empty", () => {
  assert.equal(S.startingPoint("", memoryStorage(), [], "x").from, "empty");
});

// Samples must not overwrite saved work
test("the backup key sits next to the storage key", () => {
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});
test("opening a sample link reads storage but writes nothing", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  const before = new Map(st.data);
  S.startingPoint("#sample=booking-kickoff", st, SAMPLES, "returns-workshop");
  assert.deepEqual(st.data, before);
});
test("keepEarlierWork copies the saved work to the backup and returns it", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  assert.deepEqual(S.keepEarlierWork(st), mine());
  assert.deepEqual(S.parseWork(st.data.get(S.BACKUP_KEY)), mine());
  assert.deepEqual(S.loadWork(st), mine(), "the saved work itself is left alone");
});
test("keepEarlierWork keeps nothing when the saved work is blank or missing", () => {
  const st = memoryStorage();
  assert.equal(S.keepEarlierWork(st), null);
  S.saveWork(st, S.blankWork());
  assert.equal(S.keepEarlierWork(st), null);
  assert.equal(st.data.has(S.BACKUP_KEY), false);
  assert.equal(S.keepEarlierWork(blockedStorage()), null);
  assert.equal(S.keepEarlierWork(null), null);
});
test("savedWork is the saved work only when it isn't blank", () => {
  const st = memoryStorage();
  assert.equal(S.savedWork(st), null);
  S.saveWork(st, S.blankWork());
  assert.equal(S.savedWork(st), null);
  S.saveWork(st, mine());
  assert.deepEqual(S.savedWork(st), mine());
});
test("a reload after editing a sample opens the edited work, not the sample", () => {
  const st = memoryStorage();
  S.saveWork(st, mine());
  const shown = S.startingPoint("#sample=booking-kickoff", st, SAMPLES, "returns-workshop");
  // The first edit: the earlier work is kept, the edit saved, the link dropped.
  assert.ok(S.keepEarlierWork(st));
  const edited = Object.assign({}, shown.work, { title: "My booking notes" });
  S.saveWork(st, edited);
  assert.equal(S.isSampleLink("#sample=booking-kickoff"), true);
  const reload = S.startingPoint("", st, SAMPLES, "returns-workshop");
  assert.equal(reload.from, "saved");
  assert.equal(reload.work.title, "My booking notes");
  assert.deepEqual(S.parseWork(st.data.get(S.BACKUP_KEY)), mine());
});
test("isSampleLink spots only sample links", () => {
  assert.equal(S.isSampleLink("#sample=returns-workshop"), true);
  assert.equal(S.isSampleLink("#how-private"), false);
  assert.equal(S.isSampleLink(""), false);
});
test("sameWork ignores item ids", () => {
  const a = mine();
  const b = mine();
  b.items[0].id = "i9";
  assert.equal(S.sameWork(a, b), true);
  b.items[0].goal = "y";
  assert.equal(S.sameWork(a, b), false);
});
