// Projects, sharing and comments: the storage key, the summary for My
// workspace, the items a comment can be about, the project pack, and the
// hand-offs with story IDs. Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../src/prioritize.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");

const KEY = "avinashba.prioritization.v1";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

const sample = (id) => P.normalize(SAMPLES.find((s) => s.id === id).board);
const stored = (board) => JSON.parse(P.serializeWork(board));

// --- The storage key

test("without the workspace (Node, or a page without it) the key is the one the tool always used", () => {
  assert.equal(P.STORAGE_KEY, KEY);
  assert.equal(P.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the key comes from the page's project", () => {
  const file = require.resolve("../src/prioritize.js");
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    delete require.cache[file];
    const fresh = require(file);
    assert.equal(fresh.STORAGE_KEY, "avinashba.prioritization.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.prioritization.v1.p-abcd1234.backup");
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
  assert.ok(scripts.indexOf("src/prioritize.js") > 0);
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
});

// --- Summary for My workspace

test("workInfo gives the backlog's name and a count in plain words", () => {
  assert.deepEqual(P.workInfo(sample("website-features")), { title: "Website relaunch: what to build first", summary: "8 items, 7 ranked with RICE" });
  assert.deepEqual(P.workInfo(sample("service-desk-requests")).summary, "8 items ranked with MoSCoW");
  assert.deepEqual(P.workInfo(P.blankBoard()), { title: "", summary: "No items yet" });
  assert.equal(P.workInfo({ method: "wsjf", items: [{ name: "A" }] }).summary, "1 item, none ranked yet");
  for (const s of SAMPLES) assert.ok(P.workInfo(s.board).summary.length <= 60, s.id);
});

test("workInfo never throws on bad input", () => {
  for (const bad of [null, undefined, "text", 5, [], { items: "x" }]) {
    const info = P.workInfo(bad);
    assert.equal(info.title, "");
    assert.equal(info.summary, "No items yet");
  }
});

// --- Items for comments

test("commentItems lists every item with a name or Ref, skipping blank rows", () => {
  const b = P.normalize({ items: [{ name: "Search" }, { name: "" }, { ref: "CP-7", name: "Filters" }, { ref: "CP-8" }, { reach: "5" }] });
  assert.deepEqual(P.commentItems(b), [
    { id: "item:search", label: "Search", index: 0 },
    { id: "ref:CP-7", label: "CP-7: Filters", index: 2 },
    { id: "ref:CP-8", label: "CP-8", index: 3 },
    { id: "row:5", label: "Item 5", index: 4 },
  ]);
});

test("a comment's item id follows the item when the list is reordered, and repeated names stay apart", () => {
  const b = P.normalize({ items: [{ name: "A" }, { name: "B" }, { name: "A" }] });
  const before = P.commentItems(b);
  assert.deepEqual(before.map((x) => x.id), ["item:a", "item:b", "item:a~2"]);
  const moved = P.moveItem(b, 1, -1);
  const after = P.commentItems(moved);
  assert.equal(after.find((x) => x.id === "item:b").index, 0);
  assert.ok(P.commentItems(sample("website-features")).length === 8);
});

test("commentItems never throws and keeps ids short", () => {
  assert.deepEqual(P.commentItems(null), []);
  assert.deepEqual(P.commentItems("x"), []);
  const long = P.commentItems({ items: [{ name: "x".repeat(500) }] });
  assert.ok(long[0].id.length <= 200);
});

// --- Project pack

test("pack shows every sample's ranking as a Markdown table under its name", () => {
  for (const s of SAMPLES) {
    const out = P.pack(stored(s.board));
    assert.ok(out, s.id);
    assert.equal(out.title, s.board.name);
    assert.match(out.markdown, /^Method: /);
    assert.match(out.markdown, /\n\| Rank \| Item \|/);
    assert.doesNotMatch(out.markdown, /^#{1,2} /m, "no # or ## headings");
    assert.doesNotMatch(out.markdown, /<[a-z]/i, "no HTML");
    assert.doesNotMatch(out.markdown, /\]\(/, "no links");
  }
});

test("pack is null for a blank backlog and for anything that isn't a saved backlog", () => {
  assert.equal(P.pack(stored(P.blankBoard())), null);
  for (const bad of [null, undefined, "garbage", 7, [], {}, { version: 2, board: { items: [] } }, { version: 1, board: { items: "x" } }, { version: 1, board: [] }]) {
    assert.equal(P.pack(bad), null, JSON.stringify(bad));
  }
});

test("pack copes with a huge or odd saved backlog", () => {
  const huge = { version: 1, board: { name: "Big", method: "nope", items: Array.from({ length: 5000 }, (_, i) => ({ name: `Item ${i} | with a bar`, reach: { x: 1 }, impact: [1] })) } };
  const out = P.pack(huge);
  assert.equal(out.title, "Big");
  assert.equal(out.markdown.split("\n").filter((l) => l.startsWith("| ")).length, 2 + P.MAX_ITEMS);
  assert.match(out.markdown, /Item 0 \\\| with a bar/);
  assert.deepEqual(P.pack({ version: 1, board: { name: "Named only", items: [] } }), { title: "Named only", markdown: "No items yet.\n" });
});

// --- Bad saved data

test("saved work that can't be read opens an empty backlog, not the example", () => {
  for (const raw of ["{not json", "[]", JSON.stringify({ version: 1, board: { items: 3 } }), JSON.stringify({ version: 9, board: { items: [] } }), "x".repeat(200000)]) {
    const s = memoryStorage({ [KEY]: raw });
    const start = P.startingPoint("", s, SAMPLES, "website-features");
    assert.equal(start.from, "damaged");
    assert.equal(P.isBlankWork(start.board), true);
  }
  assert.equal(P.startingPoint("", memoryStorage({ [KEY]: "  " }), SAMPLES, "website-features").from, "example");
});

test("a sample link still wins over damaged saved work", () => {
  const s = memoryStorage({ [KEY]: "{not json" });
  assert.equal(P.startingPoint("#sample=website-features", s, SAMPLES, "website-features").from, "link");
});

// --- What a share link carries

test("a share link carries the saved value, and workFrom reads it back", () => {
  const board = sample("internal-tool-requests");
  assert.deepEqual(P.workFrom(JSON.parse(JSON.stringify(stored(board)))), board);
  for (const bad of [null, "x", [], { board: board }, { version: 1 }, { version: 1, board: { items: {} } }]) {
    assert.equal(P.workFrom(bad), null);
  }
});

// --- Story IDs from Notes to Stories (hand-off 3), and on to 13 and 14

const fromNotes = (text) => H.accept(JSON.stringify(H.make({ from: "notes-to-stories", to: "prioritization", label: "", format: "csv", text, data: { title: "Returns workshop" } }, 1000)), "prioritization", 2000);

test("hand-off 3 as Item,Notes: items and notes, no Ref", () => {
  const got = P.mergeHandoff(null, fromNotes("Item,Notes\r\nStart a return,\"As a customer, I want to start a return\"\r\nTrack a refund,As a customer I want to track my refund\r\n"));
  assert.equal(got.added, 2);
  assert.equal(got.board.name, "Returns workshop");
  assert.deepEqual(got.board.items.map((i) => [i.ref, i.name, i.notes]), [
    ["", "Start a return", "As a customer, I want to start a return"],
    ["", "Track a refund", "As a customer I want to track my refund"],
  ]);
});

test("hand-off 3 as ID,Item,Notes: the story ID is kept as each item's Ref, never in its name", () => {
  const got = P.mergeHandoff(null, fromNotes("ID,Item,Notes\r\nS-1,Start a return,\"As a customer, I want to start a return\"\r\nS-2,Track a refund,As a customer I want to track my refund\r\n"));
  assert.equal(got.added, 2);
  assert.deepEqual(got.board.items.map((i) => [i.ref, i.name, i.notes]), [
    ["S-1", "Start a return", "As a customer, I want to start a return"],
    ["S-2", "Track a refund", "As a customer I want to track my refund"],
  ]);
  assert.ok(got.board.items.every((i) => !/S-\d/.test(i.name)));
  assert.equal(P.hasRefs(got.board), true);
  assert.match(P.toCSV(got.board), /^Rank,Ref,Item,Notes,/);
});

test("stories with IDs go on to the roadmap (13) and the sprint planner (14) by name", () => {
  const got = P.mergeHandoff(null, fromNotes("ID,Item,Notes\r\nS-1,Start a return,a\r\nS-2,Track a refund,b\r\nS-3,Print a label,c\r\n"));
  const b = got.board;
  b.method = "value-effort";
  b.items[0].value = "8"; b.items[0].effort = "2";
  b.items[1].value = "5"; b.items[1].effort = "5";
  b.items[2].value = "2"; b.items[2].effort = "3";
  const R = require("../../roadmap/src/roadmap.js");
  const C = require("../../sprint-capacity/src/capacity.js");
  const through = (out, to) => H.accept(JSON.stringify(H.make(out.payload, 1000)), to, 2000);
  const road = R.fromHandoff(null, through(P.handoffTo(b, "roadmap"), "roadmap"));
  assert.equal(road.added, 3);
  assert.equal(road.roadmap.name, "Returns workshop");
  const titles = JSON.stringify(road.roadmap);
  assert.match(titles, /Start a return/);
  assert.doesNotMatch(titles, /S-1/);
  const sprint = C.fromHandoff(null, through(P.handoffTo(b, "sprint-capacity"), "sprint-capacity"));
  assert.equal(sprint.added, 3);
  assert.deepEqual(C.normalize(sprint.plan).stories.map((s) => s.name), ["Start a return", "Track a refund", "Print a label"]);
});
