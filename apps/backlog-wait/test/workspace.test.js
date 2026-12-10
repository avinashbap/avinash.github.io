// Run with: node --test
// Projects, sharing and comments: the storage key, the summary for My
// workspace, the queue figures a comment can be about, the project pack and
// damaged saved work.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.backlog-wait.v1";

function memoryStorage(initial) {
  const items = new Map(Object.entries(initial || {}));
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

const sample = (id) => ({ ...SAMPLES.find((s) => s.id === id).raw });
const stored = (raw) => JSON.parse(S.serialize(raw));

// --- The storage key

test("without the workspace (Node, or a page without it) the key is the one the tool always used", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the key comes from the page's project", () => {
  const file = require.resolve("../src/state.js");
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    delete require.cache[file];
    const fresh = require(file);
    assert.equal(fresh.STORAGE_KEY, "avinashba.backlog-wait.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.backlog-wait.v1.p-abcd1234.backup");
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    require(file);
  }
});

test("the page loads the workspace script first, and the pack's wording before state.js", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(scripts[0], "../shared/workspace.js");
  assert.ok(scripts.indexOf("src/explain.js") < scripts.indexOf("src/state.js"));
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
});

// --- Summary for My workspace

test("workInfo gives the queue's name and the wait in plain words", () => {
  assert.deepEqual(S.workInfo(sample("sign-off")), { title: "Stories waiting for business sign-off", summary: "30 waiting, wait about 3 weeks, growing" });
  assert.equal(S.workInfo(sample("triage")).summary, "60 waiting, wait about 4 weeks, shrinking");
  assert.equal(S.workInfo(sample("access")).summary, "24 waiting, wait about 3 days, steady");
  assert.equal(S.workInfo({ ...S.EMPTY, waiting: "30", finished: "10" }).summary, "30 waiting, wait about 3 weeks");
  assert.equal(S.workInfo({ ...S.EMPTY, waiting: "0", finished: "10", arrivals: "5" }).summary, "0 waiting, no wait");
  assert.deepEqual(S.workInfo(S.EMPTY), { title: "", summary: "No numbers yet" });
  assert.equal(S.workInfo({ ...S.EMPTY, waiting: "lots", finished: "10" }).summary, "Not worked out yet: check the numbers");
  for (const s of SAMPLES) assert.ok(S.workInfo(s.raw).summary.length <= 60, s.id);
  assert.ok(S.workInfo({ ...S.EMPTY, waiting: "999999999", finished: "0.001", arrivals: "0" }).summary.length <= 60);
});

test("workInfo never throws on bad input", () => {
  for (const bad of [null, undefined, "text", 5, [], { waiting: { a: 1 } }]) {
    const info = S.workInfo(bad);
    assert.equal(typeof info.title, "string");
    assert.equal(typeof info.summary, "string");
  }
});

// --- Items for comments

test("commentItems names the backlog, the finishes, the arrivals and the forecast", () => {
  assert.deepEqual(S.commentItems(sample("triage")), [
    { id: "backlog", label: "Backlog: items waiting now", field: "waiting" },
    { id: "finishes", label: "Finishes: items finished each sprint", field: "finished" },
    { id: "arrivals", label: "Arrivals: new items arriving each sprint", field: "arrivals" },
    { id: "forecast", label: "Forecast: the wait for a new item", field: "answer" },
  ]);
  assert.deepEqual(S.commentItems(null).map((x) => x.id), ["backlog", "finishes", "arrivals", "forecast"]);
  assert.equal(S.commentItems({ ...S.EMPTY, period: "nope" })[1].label, "Finishes: items finished each week");
});

test("every comment item points at a field on the page", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  for (const it of S.commentItems(S.EMPTY)) assert.match(html, new RegExp(`id="${it.field}"`), it.id);
});

// --- Project pack

test("pack shows every sample's wait, numbers, what-ifs and projection", () => {
  for (const s of SAMPLES) {
    const out = S.pack(stored(s.raw));
    assert.ok(out, s.id);
    assert.equal(out.title, s.raw.name);
    assert.match(out.markdown, /^\*\*A new item joining now will wait /);
    assert.match(out.markdown, /^#### The numbers$/m);
    assert.match(out.markdown, /^- Items waiting now: /m);
    assert.match(out.markdown, /^#### The next 12 /m);
    assert.match(out.markdown, /^\| .+ \|$/m);
    assert.doesNotMatch(out.markdown, /^#{1,3} /m, "no #, ## or ### headings");
    assert.doesNotMatch(out.markdown, /<[a-z]/i, "no HTML");
    assert.doesNotMatch(out.markdown, /\]\(/, "no links");
  }
  assert.match(S.pack(stored(sample("sign-off"))).markdown, /^#### What if we$/m);
  assert.doesNotMatch(S.pack(stored(sample("triage"))).markdown.split("#### What if we")[0], /What if/);
});

test("pack without arrivals gives the wait and the numbers, and no projection", () => {
  const out = S.pack(stored({ ...S.EMPTY, name: "Reviews", waiting: "30", finished: "10" }));
  assert.equal(out.title, "Reviews");
  assert.match(out.markdown, /New items arriving: not given/);
  assert.doesNotMatch(out.markdown, /\| /);
});

test("pack is null for a blank form, numbers that don't work out, and anything that isn't saved work", () => {
  assert.equal(S.pack(stored(S.EMPTY)), null);
  assert.equal(S.pack(stored({ ...S.EMPTY, waiting: "x", finished: "10" })), null);
  for (const bad of [null, undefined, "garbage", 7, [], {}, { version: 2, raw: sample("sign-off") }, { version: 1, raw: [] }, { version: 1, raw: { ...sample("sign-off"), waiting: 30 } }, { version: 1, raw: { ...sample("sign-off"), period: "year" } }]) {
    assert.equal(S.pack(bad), null, JSON.stringify(bad));
  }
});

test("pack copes with huge or odd saved values", () => {
  const out = S.pack({ version: 1, raw: { ...sample("sign-off"), name: "x".repeat(10000), waiting: "9".repeat(5000), extra: { a: 1 } } });
  assert.equal(out, null, "a number past the limit can't be worked out");
  const odd = S.pack({ version: 1, raw: { ...sample("sign-off"), name: "Name with | bar and **stars**" } });
  assert.equal(odd.title, "Name with | bar and **stars**");
  assert.doesNotMatch(odd.markdown, /stars/, "the name is the title, not part of the text");
});

// --- Bad saved data

test("saved work that can't be read opens a blank form on the page, not the example", () => {
  for (const text of ["{not json", "[]", JSON.stringify({ version: 1, raw: { waiting: "3" } }), JSON.stringify({ version: 9, raw: S.EMPTY }), "x".repeat(200000)]) {
    const storage = memoryStorage({ [KEY]: text });
    const start = S.startState("", storage, SAMPLES, { blankWhenDamaged: true });
    assert.equal(start.source, "damaged");
    assert.equal(start.note, "damaged");
    assert.deepEqual(start.raw, { ...S.EMPTY });
    assert.equal(S.isBlank(start.raw), true);
  }
  assert.equal(S.startState("", memoryStorage(), SAMPLES, { blankWhenDamaged: true }).source, "example");
  assert.equal(S.startState("#sample=triage", memoryStorage({ [KEY]: "{bad" }), SAMPLES, { blankWhenDamaged: true }).source, "sample");
  assert.equal(S.startState("", null, SAMPLES, { blankWhenDamaged: true }).source, "example");
});

// --- What a share link carries

test("a share link carries the saved value, and workFrom reads it back", () => {
  const raw = sample("invoices");
  assert.deepEqual(S.workFrom(JSON.parse(JSON.stringify(stored(raw)))), raw);
  for (const bad of [null, "x", [], { raw }, { version: 1 }, { version: 1, raw: { ...raw, finished: 10 } }]) {
    assert.equal(S.workFrom(bad), null);
  }
});
