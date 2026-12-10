// Projects, sharing and comments: the storage key, the summary for My
// workspace, the themes and items a comment can be about, the project pack,
// damaged saved work and the hand-off from Prioritization. Run with:
// node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const R = require("../src/roadmap.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");

const KEY = "avinashba.roadmap.v1";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

const sample = (id) => R.normalize(SAMPLES.find((s) => s.id === id).roadmap);
const stored = (map) => JSON.parse(R.serializeWork(map));

// --- The storage key

test("without the workspace (Node, or a page without it) the key is the one the tool always used", () => {
  assert.equal(R.STORAGE_KEY, KEY);
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the key comes from the page's project", () => {
  const file = require.resolve("../src/roadmap.js");
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    delete require.cache[file];
    const fresh = require(file);
    assert.equal(fresh.STORAGE_KEY, "avinashba.roadmap.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.roadmap.v1.p-abcd1234.backup");
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    require(file);
  }
});

test("the page loads the workspace script before the tool's own scripts", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(scripts[0], "../shared/workspace.js");
  assert.ok(scripts.indexOf("src/roadmap.js") > 0);
  assert.deepEqual(scripts, ["../shared/workspace.js", "../shared/import.js", "../shared/handoff.js", "../shared/image.js", "src/roadmap.js", "src/samples.js", "src/app.js"]);
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
});

// --- Summary for My workspace

test("workInfo gives the roadmap's name and a count in plain words", () => {
  assert.deepEqual(R.workInfo(sample("customer-portal")), { title: "Customer portal roadmap", summary: "10 items in 3 themes, 6 in Now" });
  assert.deepEqual(R.workInfo(sample("mobile-app")).summary, "7 items in 3 themes, 3 in Now");
  assert.deepEqual(R.workInfo(R.blankRoadmap()), { title: "", summary: "No items yet" });
  assert.equal(R.workInfo({ themes: [{ id: "t1", name: "" }], items: [{ title: "A", column: "later" }] }).summary, "1 item, 0 in Now");
  for (const s of SAMPLES) assert.ok(R.workInfo(s.roadmap).summary.length <= 60, s.id);
});

test("workInfo never throws on bad input", () => {
  for (const bad of [null, undefined, "text", 5, [], { items: "x" }]) {
    assert.deepEqual(R.workInfo(bad), { title: "", summary: "No items yet" });
  }
});

// --- Items for comments

test("commentItems lists each theme, then each item with its column", () => {
  const list = R.commentItems(sample("customer-portal"));
  assert.deepEqual(list.slice(0, 3).map((x) => [x.id, x.label]), [
    ["theme:t1", "Theme: Fewer support calls"],
    ["theme:t2", "Theme: Faster ordering"],
    ["theme:t3", "Theme: Trust and security"],
  ]);
  assert.deepEqual(list[3], { id: "item:order tracking page", label: "Order tracking page (Now)", kind: "item", index: 0 });
  assert.equal(list.filter((x) => x.kind === "item").length, 10);
});

test("an item's comment id follows it when the list is reordered; repeated, unnamed and blank items are handled", () => {
  const m = R.normalize({
    themes: [{ id: "t1", name: "" }],
    items: [{ title: "A", column: "now" }, { title: "B" }, { title: "a" }, { title: "", outcome: "people are happier" }, { title: "" }],
  });
  const list = R.commentItems(m);
  assert.deepEqual(list.map((x) => x.id), ["theme:t1", "item:a", "item:b", "item:a~2", "row:4"]);
  assert.equal(list[0].label, "Theme: Theme 1");
  assert.equal(list[4].label, "Item 4 (Later)");
  const moved = R.commentItems(R.moveItem(m, 1, -1));
  assert.equal(moved.find((x) => x.id === "item:b").index, 0);
  assert.deepEqual(R.commentItems(null), []);
  assert.ok(R.commentItems({ themes: [], items: [{ title: "x".repeat(400) }] })[0].id.length <= 200);
});

// --- Project pack

test("pack shows every sample under ### column headings, with the checks", () => {
  for (const s of SAMPLES) {
    const out = R.pack(stored(s.roadmap));
    assert.ok(out, s.id);
    assert.equal(out.title, s.roadmap.name);
    assert.match(out.markdown, /^### Now$/m);
    assert.match(out.markdown, /^### Next$/m);
    assert.match(out.markdown, /^### Later$/m);
    assert.match(out.markdown, /^Checks: .+\.$/m);
    assert.doesNotMatch(out.markdown, /^#{1,2} /m, "no # or ## headings");
    assert.doesNotMatch(out.markdown, /<[a-z]/i, "no HTML");
    assert.doesNotMatch(out.markdown, /\]\(/, "no links");
  }
});

test("pack puts themes under #### when the roadmap is grouped by theme", () => {
  const out = R.pack(stored({ ...sample("customer-portal"), grouped: true }));
  assert.match(out.markdown, /^#### Fewer support calls$/m);
  assert.doesNotMatch(out.markdown, /^#{1,2} /m);
});

test("pack is null for a blank roadmap and for anything that isn't a saved roadmap", () => {
  assert.equal(R.pack(stored(R.blankRoadmap())), null);
  for (const bad of [null, undefined, "garbage", 7, [], {}, { version: 2, roadmap: { themes: [], items: [] } }, { version: 1, roadmap: { themes: [], items: "x" } }, { version: 1, roadmap: [] }]) {
    assert.equal(R.pack(bad), null, JSON.stringify(bad));
  }
});

test("pack copes with a huge or odd saved roadmap", () => {
  const huge = { version: 1, roadmap: { name: "Big <b>", themes: Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, name: `Goal ${i}` })), items: Array.from({ length: 5000 }, (_, i) => ({ title: `Item ${i}`, column: ["now", "next", "x"][i % 3], theme: "t1", outcome: { a: 1 } })) } };
  const out = R.pack(huge);
  assert.equal(out.title, "Big <b>");
  assert.equal(out.markdown.split("\n").filter((l) => l.startsWith("- ")).length, R.MAX_ITEMS);
});

test("the toMarkdown export itself is unchanged: # name and ## columns", () => {
  const md = R.toMarkdown(sample("customer-portal"));
  assert.match(md, /^# Customer portal roadmap\n/);
  assert.match(md, /^## Now$/m);
});

// --- Bad saved data

test("saved work that can't be read opens an empty roadmap, not the example", () => {
  for (const raw of ["{not json", "[]", JSON.stringify({ version: 1, roadmap: { themes: [], items: 3 } }), JSON.stringify({ version: 9, roadmap: { themes: [], items: [] } }), "x".repeat(200000)]) {
    const start = R.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, "customer-portal");
    assert.equal(start.from, "damaged");
    assert.equal(R.isBlankWork(start.roadmap), true);
  }
  assert.equal(R.startingPoint("#sample=mobile-app", memoryStorage({ [KEY]: "{bad" }), SAMPLES, "customer-portal").from, "link");
});

// --- What a share link carries

test("a share link carries the saved value, and workFrom reads it back", () => {
  const map = sample("hr-system");
  assert.deepEqual(R.workFrom(JSON.parse(JSON.stringify(stored(map)))), map);
  for (const bad of [null, "x", [], { roadmap: map }, { version: 1 }, { version: 1, roadmap: { themes: {}, items: [] } }]) {
    assert.equal(R.workFrom(bad), null);
  }
});

// --- Hand-off 13 from Prioritization (story IDs aren't kept: a roadmap item has no ID)

const fromPrio = (text) => H.accept(JSON.stringify(H.make({ from: "prioritization", to: "roadmap", label: "", format: "csv", text, data: { title: "Returns" } }, 1000)), "roadmap", 2000);

test("hand-off 13 still brings in Item, Column, Theme and Outcome", () => {
  const got = R.fromHandoff(null, fromPrio("Item,Column,Theme,Outcome\r\nStart a return,Now,,\r\nTrack a refund,Next,,\r\n"));
  assert.equal(got.added, 2);
  assert.equal(got.roadmap.name, "Returns");
  assert.deepEqual(got.roadmap.items.map((i) => [i.title, i.column]), [["Start a return", "now"], ["Track a refund", "next"]]);
});

test("an ID column sent with the items is left out, never added to the names", () => {
  const got = R.fromHandoff(null, fromPrio("ID,Item,Column,Theme,Outcome\r\nS-1,Start a return,Now,,\r\nS-2,Track a refund,Later,,\r\n"));
  assert.equal(got.added, 2);
  assert.deepEqual(got.roadmap.items.map((i) => i.title), ["Start a return", "Track a refund"]);
});
