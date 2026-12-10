// Run with: node --test
// Projects (../shared/workspace.js): the storage key, the line on My
// workspace, the things a comment can be about, the project pack, share
// links and what the page opens with.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const M = require("../src/storymap.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const root = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(root, "src", "app.js"), "utf8");
const sample = (id) => M.normalize(SAMPLES.find((s) => s.id === id).map);
const stored = (map) => JSON.parse(M.serializeWork(map));

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// Runs the tool's core scripts the way a page (or the project pack) does,
// with a stand-in workspace that puts the page in another project.
function loadInPage(workspace) {
  const self = { AvinashWorkspace: workspace };
  const context = vm.createContext({ self });
  for (const file of W.toolById("story-map").scripts) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
  }
  return self.StoryMap;
}

// ---------------------------------------------------------------------------
// The storage key

test("in Node the key is the one from before projects", () => {
  assert.equal(M.STORAGE_KEY, "avinashba.story-map.v1");
  assert.equal(M.BACKUP_KEY, "avinashba.story-map.v1.backup");
  assert.equal(M.TOOL_ID, "story-map");
});

test("in the page the key is the page's project's, and the backup follows it", () => {
  const SM = loadInPage({ key: (t) => `avinashba.${t}.v1.p-abcd1234` });
  assert.equal(SM.STORAGE_KEY, "avinashba.story-map.v1.p-abcd1234");
  assert.equal(SM.BACKUP_KEY, "avinashba.story-map.v1.p-abcd1234.backup");
  assert.equal(SM.STORAGE_KEY, W.dataKey("story-map", "p-abcd1234"));
  assert.equal(typeof SM.pack, "function", "the project pack finds pack() in the listed scripts");
  assert.ok(Array.isArray(SM.SAMPLES), "the samples load with it");
});

test("in the page without the workspace, or a broken one, the old key is used", () => {
  assert.equal(loadInPage(undefined).STORAGE_KEY, "avinashba.story-map.v1");
  assert.equal(loadInPage({}).STORAGE_KEY, "avinashba.story-map.v1");
});

test("the workspace lists this tool's core scripts as the page loads them", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const srcs = [...html.matchAll(/<script src="(src\/[^"]+)"/g)].map((x) => x[1]).filter((s) => s !== "src/app.js");
  assert.deepEqual(srcs, W.toolById("story-map").scripts);
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
});

// ---------------------------------------------------------------------------
// The line on My workspace

test("summary counts stories, activities and releases in plain words", () => {
  assert.deepEqual(SAMPLES.map((s) => M.summary(s.map)), [
    "18 stories, 4 activities, 3 releases",
    "13 stories, 3 activities, 2 releases",
    "23 stories, 4 activities, 3 releases",
    "16 stories, 4 activities, 3 releases",
  ]);
  assert.equal(M.summary(TEMPLATES[0].map), "No stories yet, 4 activities");
  assert.equal(M.summary(M.blankMap()), "Empty map");
  const one = M.addStory(M.normalize({ releases: [{ id: "r1", name: "MVP" }], activities: [{ name: "Find", steps: [{ name: "Search" }] }] }), 0, 0, "Search by name", "r1");
  assert.equal(M.summary(one), "1 story, 1 activity, 1 release");
  assert.equal(M.summary(null), "Empty map");
});

test("summary stays within 60 characters for the biggest map", () => {
  const big = { releases: [], activities: [] };
  for (let r = 0; r < 20; r++) big.releases.push({ id: `r${r + 1}`, name: `Release ${r + 1}` });
  for (let a = 0; a < 30; a++) {
    big.activities.push({ name: `A${a}`, steps: Array.from({ length: 30 }, (_, s) => ({ name: `S${s}`, stories: Array.from({ length: 80 }, (_, i) => ({ text: `Story ${a}-${s}-${i}`, release: "r1" })) })) });
  }
  const line = M.summary(big);
  assert.equal(line, "24000 stories, 20 activities, 10 releases");
  assert.ok(line.length <= 60);
});

test("the page tells the workspace after every save, with the map's name and summary", () => {
  assert.match(app, /if \(M\.saveWork\(storage, map\)\) noteSaved\(\);/);
  assert.match(app, /W\.saved\(M\.TOOL_ID, \{ title: map\.name, summary: M\.summary\(map\) \}\)/);
  assert.equal((app.match(/M\.saveWork\(/g) || []).length, 1, "saveNow is the only place the map is saved");
});

// ---------------------------------------------------------------------------
// Comments: the things a comment can be about

test("comment items: each activity, then its steps, each with its stories", () => {
  const m = sample("online-grocery");
  const items = M.commentItems(m);
  assert.equal(items.length, m.activities.length + M.flatSteps(m).length + M.allStories(m).filter((x) => x.story.text).length);
  assert.deepEqual(items.slice(0, 4), [
    { id: "activity:find groceries", label: "Activity: Find groceries", target: "act-0" },
    { id: "step:find groceries/search", label: "Step: Search (Find groceries)", target: "step-0-0" },
    { id: "story:search products by name", label: "Story: Search products by name", target: "story-0-0-0" },
    { id: "story:suggest spellings for typos", label: "Story: Suggest spellings for typos", target: "story-0-0-1" },
  ]);
  for (const s of SAMPLES) {
    const list = M.commentItems(s.map);
    assert.equal(new Set(list.map((x) => x.id)).size, list.length, `${s.id}: ids are unique`);
    for (const x of list) {
      assert.match(x.target, /^(act-\d+|step-\d+-\d+|story-\d+-\d+-\d+)$/);
      assert.ok(x.label.length > 0 && x.id.length <= 200);
    }
  }
});

test("the targets are the ids the page gives the map's fields", () => {
  assert.match(app, /textInput\(`act-\$\{a\}`/);
  assert.match(app, /textInput\(`step-\$\{a\}-\$\{s\}`/);
  assert.match(app, /const id = `story-\$\{a\}-\$\{s\}-\$\{i\}`;/);
  assert.match(app, /h\("textarea", \{ id, class: "story-text"/);
});

test("a comment's item keeps its id when the story, step or activity moves", () => {
  const m = sample("online-grocery");
  const before = M.commentItems(m);
  const moved = M.moveStoryAcross(M.moveActivity(m, 0, 1), 1, 0, 0, 1).map;
  const after = new Map(M.commentItems(moved).map((x) => [x.id, x]));
  assert.deepEqual([...after.keys()].sort(), before.map((x) => x.id).sort());
  assert.equal(after.get("activity:find groceries").target, "act-1");
  assert.equal(after.get("story:search products by name").target, "story-1-1-2", "the story moved to the next step");
  const renamed = M.setStoryText(m, 0, 0, 0, "Search products by brand");
  assert.ok(!M.commentItems(renamed).some((x) => x.id === "story:search products by name"), "a reworded story is a new item");
});

test("comment items: repeats get #2, unnamed things go by their place, empty stories are left out", () => {
  const m = M.normalize({
    releases: [{ id: "r1", name: "MVP" }],
    activities: [
      { name: "", steps: [{ name: "", stories: [{ text: "", release: "r1" }, { text: "Pay", release: "r1" }] }] },
      { name: "Buy", steps: [{ name: "Pay", stories: [{ text: "pay ", release: "r1" }] }] },
    ],
  });
  assert.deepEqual(M.commentItems(m), [
    { id: "activity:#1", label: "Activity: Activity 1", target: "act-0" },
    { id: "step:#1/#1", label: "Step: Step 1 (Activity 1)", target: "step-0-0" },
    { id: "story:pay", label: "Story: Pay", target: "story-0-0-1" },
    { id: "activity:buy", label: "Activity: Buy", target: "act-1" },
    { id: "step:buy/pay", label: "Step: Pay (Buy)", target: "step-1-0" },
    { id: "story:pay#2", label: "Story: pay", target: "story-1-0-0" },
  ]);
  assert.deepEqual(M.commentItems(null), []);
});

// ---------------------------------------------------------------------------
// The project pack

function checkSubset(md) {
  for (const l of md.split("\n")) {
    assert.doesNotMatch(l, /^#{1,2} /, `no # or ## heading: ${l}`);
    assert.doesNotMatch(l, /^#{5,}/, `no heading below ####: ${l}`);
    assert.doesNotMatch(l, /^>/, `no quote: ${l}`);
  }
  assert.doesNotMatch(md, /(^|[^\\])<[a-zA-Z/!]/, "no HTML");
  assert.doesNotMatch(md, /(^|[^\\])\]\(/, "no links");
}

test("pack gives every sample a title and Markdown in the pack's subset", () => {
  for (const s of SAMPLES) {
    const p = M.pack(stored(s.map));
    assert.ok(p, s.id);
    assert.equal(p.title, s.map.name);
    assert.ok(p.markdown.startsWith(`${M.summary(s.map)}.\n\n**Backbone:** `));
    assert.match(p.markdown, /^### MVP \(\d+ stor(y|ies)\)$/m);
    assert.match(p.markdown, /^#### /m);
    checkSubset(p.markdown);
  }
  const grocery = M.pack(stored(sample("online-grocery"))).markdown;
  assert.match(grocery, /\*\*Missing from this release:\*\* Get the delivery\./);
  assert.match(grocery, /### Not planned yet \(1 story\)\n\n#### Check out\n\n- \*\*Pay:\*\* Pay with a voucher\n$/);
});

test("pack of a map with no name or no stories, and of the untouched template", () => {
  const p = M.pack(stored(M.normalize({ releases: [{ id: "r1", name: "MVP" }], activities: [{ name: "Find", steps: [{ name: "Search" }] }] })));
  assert.equal(p.title, "");
  assert.equal(p.markdown, "No stories yet, 1 activity.\n\n**Backbone:** Find (Search)\n\n### MVP (0 stories)\n\nNo stories yet.\n\n**Missing from this release:** Find.\n");
  checkSubset(p.markdown);
  assert.equal(M.pack(stored(TEMPLATES[0].map)), null, "nothing is written on it yet");
});

test("pack escapes the map's own words", () => {
  const m = M.addStory(sample("online-grocery"), 0, 0, "<script>alert(1)</script> [click](javascript:x) **bold** _i_ `c` | pipe", "r1");
  const p = M.pack(stored({ ...m, name: "# Big <b>map</b>" }));
  assert.equal(p.title, "# Big <b>map</b>", "the title is text; the pack escapes it");
  assert.ok(p.markdown.includes("\\<script\\>alert(1)\\</script\\> \\[click\\](javascript:x) \\*\\*bold\\*\\* \\_i\\_ \\`c\\` \\| pipe"));
  checkSubset(p.markdown);
});

test("pack returns null for an empty map and for anything that isn't a saved map, without throwing", () => {
  const huge = { version: 1, map: { releases: [], activities: [] } };
  const garbage = [
    undefined, null, "", "x", "{\"version\":1}", 42, true, [], {}, [1, 2],
    { version: 2, map: { releases: [], activities: [] } },
    { version: 1 }, { version: 1, map: [] }, { version: 1, map: { activities: "x", releases: [] } },
    { version: 1, map: { activities: [], releases: {} } },
    stored(M.blankMap()),
    { version: 1, map: { activities: [], releases: [] } },
  ];
  for (const g of garbage) assert.equal(M.pack(g), null, JSON.stringify(g));
  const trap = { version: 1, get map() { throw new Error("no"); } };
  assert.equal(M.pack(trap), null);
  // A huge value comes back at the usual size.
  for (let a = 0; a < 100000; a++) huge.map.activities.push({ name: "x".repeat(1000), steps: [{ name: "s", stories: ["Story"] }] });
  const p = M.pack(huge);
  assert.ok(p);
  assert.equal((p.markdown.match(/^#### /gm) || []).length, M.MAX_ACTIVITIES);
  assert.ok(p.markdown.length < 100000);
});

// ---------------------------------------------------------------------------
// Share links and what the page opens with

test("readShared reads what a share link carries, and nothing else", async () => {
  const map = sample("customer-returns");
  const code = await W.encodeShare(W.makeShare({ tool: "story-map", data: stored(map), title: map.name, project: { uid: "p-abcd1234", name: "Returns" } }));
  const back = W.readShare(await W.decodeShare(code));
  assert.deepEqual(M.readShared(back.data), map);
  for (const g of [null, "x", [], {}, { version: 1, map: null }, { version: 3, map: {} }]) assert.equal(M.readShared(g), null);
});

test("saved work that can't be read opens an empty map, not the example", () => {
  for (const raw of ["{not json", "[]", JSON.stringify({ version: 2, map: M.blankMap() }), JSON.stringify({ version: 1, map: { activities: 3 } }), "x".repeat(100000)]) {
    const s = memoryStorage({ [M.STORAGE_KEY]: raw });
    const start = M.startingPoint("", s, SAMPLES, "online-grocery");
    assert.equal(start.from, "damaged", raw.slice(0, 40));
    assert.deepEqual(start.map, M.blankMap());
  }
  assert.equal(M.startingPoint("", memoryStorage({ [M.STORAGE_KEY]: "  " }), SAMPLES, "online-grocery").from, "example", "blank is nothing saved");
  const linked = M.startingPoint("#sample=customer-returns", memoryStorage({ [M.STORAGE_KEY]: "{not json" }), SAMPLES, "online-grocery");
  assert.equal(linked.from, "link", "a sample link still wins");
});

test("the page opens a share link first, then a hand-off, then a sample link, saved work or the example", () => {
  const order = ["W.hasShare()", "W.receiveShare(M.TOOL_ID)", "M.readShared(s.data)", 'showSample("shared")', 'AvinashHandoff.receive("story-map")', "M.startingPoint(location.hash"];
  const at = order.map((x) => app.indexOf(x));
  for (const [i, x] of at.entries()) assert.ok(x > 0, `missing ${order[i]}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(app, /W\.register\(M\.TOOL_ID, \{ items: commentItems, focusItem, isSample: \(\) => sampleShowing, flush: flushSave \}\)/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\."/);
  assert.match(app, /else if \(begin\.from === "damaged"\) showNote\(NOTE\.damaged\);/);
});
