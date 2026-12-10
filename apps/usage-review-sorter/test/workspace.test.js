// Run with: node --test
// The project bar's side of the page (../shared/workspace.js): the storage
// key, the note after each save, the items and groups a comment can be
// about, share links and the project pack.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const S = require("../src/sorter.js");
const St = require("../src/store.js");
const { SAMPLES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const root = path.join(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

// Runs the tool's core files the way a page (or the project pack) does:
// no module system, everything on the page's global.
function loadAsPage(TOOL_ID, extra) {
  const ctx = vm.createContext(Object.assign({}, extra));
  ctx.self = ctx;
  for (const f of W.toolById(TOOL_ID).scripts) vm.runInContext(read(f), ctx, { filename: f });
  return ctx;
}
const KEY = St.STORAGE_KEY;
const plan = (hash, storage) => St.startPlan({ hash, storage, keptText: "", samples: SAMPLES, example: "order-system" });

function memoryStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  const calls = [];
  return {
    data,
    calls,
    getItem: (k) => (calls.push(["get", k]), data.has(k) ? data.get(k) : null),
    setItem: (k, v) => (calls.push(["set", k]), data.set(k, String(v))),
    removeItem: (k) => (calls.push(["remove", k]), data.delete(k)),
  };
}

// A sample as the page saves it, then read back as the project pack gets it.
function savedSample(id) {
  const { rows, format } = S.parseInventory(SAMPLES.find((s) => s.id === id).text);
  return JSON.parse(St.serializeState({ rows, format, text: "", rules: null }));
}

function analysesOf(id) {
  return S.analyze(S.parseInventory(SAMPLES.find((s) => s.id === id).text).rows);
}

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace script, the key is the one used before projects", () => {
  assert.equal(St.STORAGE_KEY, "avinashba.usage-review-sorter.v1");
  assert.equal(St.BACKUP_KEY, "avinashba.usage-review-sorter.v1.backup");
  assert.equal(W.dataKey("usage-review-sorter", "default"), St.STORAGE_KEY, "My work uses the same key, so nothing moves");
});

test("with the workspace script on the page, the key is the page's project's", () => {
  const file = require.resolve("../src/store.js");
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => W.dataKey(tool, "p-abcd1234") };
  try {
    const P = require(file);
    assert.equal(P.STORAGE_KEY, "avinashba.usage-review-sorter.v1.p-abcd1234");
    assert.equal(P.BACKUP_KEY, "avinashba.usage-review-sorter.v1.p-abcd1234.backup");
    const store = memoryStorage();
    P.saveState(store, { rows: [], format: {}, text: "x", rules: null });
    assert.deepEqual([...store.data.keys()], ["avinashba.usage-review-sorter.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
  }
});

test("the tool is in the workspace's list with the scripts its page loads", () => {
  const t = W.toolById("usage-review-sorter");
  assert.equal(t.global, "UsageReviewSorter");
  const scripts = [...read("index.html").matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/workspace.js", "../shared/handoff.js", ...t.scripts, "src/app.js"]);
  assert.equal(t.scripts[t.scripts.length - 1], "src/store.js", "pack() is in the last core file, after the sorter it uses");
});

// ---------------------------------------------------------------------------
// The note after each save

test("describeWork counts the items and where they went, in plain words", () => {
  const of = (id) => St.describeWork(S.summarize(analysesOf(id)));
  assert.deepEqual(of("order-system"), { title: "", summary: "15 items: 4 migrate, 3 redesign, 3 automate, 3 retire" });
  assert.deepEqual(of("reports-cleanup"), { title: "", summary: "50 items: 13 migrate, 9 redesign, 9 automate, 12 retire" });
  assert.deepEqual(of("hr-thin"), { title: "", summary: "8 items: 2 migrate, 1 retire, 5 not decided" });
  assert.deepEqual(St.describeWork(S.summarize([])), { title: "", summary: "No items yet" });
  assert.deepEqual(St.describeWork(null), { title: "", summary: "No items yet" });
  const big = { listed: 2000, byGroup: [{ group: "Migrate", count: 1300 }, { group: "Redesign", count: 200 }, { group: "Automate", count: 200 }, { group: "Retire", count: 250 }, { group: "Not decided", count: 50 }] };
  assert.deepEqual(St.describeWork(big), { title: "", summary: "2,000 items: 1,950 decided, 50 not decided" }, "too long for every group");
  assert.deepEqual(St.describeWork({ listed: 1, byGroup: [{ group: "Not decided", count: 1 }] }), { title: "", summary: "1 item: 1 not decided" });
  for (const s of SAMPLES) assert.ok(St.describeWork(S.summarize(analysesOf(s.id))).summary.length <= 60, s.id);
});

test("the page tells the project bar after every save, from the summary it already has, and registers once", () => {
  const app = read("src/app.js");
  const save = app.slice(app.indexOf("function saveNow()"), app.indexOf("function restore(state)"));
  assert.match(save, /if \(S\.saveState\(storage, \{ rows, format, text: input\.value, rules \}\) && W\) W\.saved\(TOOL, S\.describeWork\(summary\)\);/);
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /W\.register\(TOOL, \{ items, focusItem, isSample: \(\) => showing !== null, flush: flushSave \}\)/);
  assert.match(app, /const TOOL = "usage-review-sorter";/);
});

// ---------------------------------------------------------------------------
// Items a comment can be about

test("items are the five groups, then every item in the sheet's order", () => {
  const items = St.reviewItems(analysesOf("order-system"));
  assert.deepEqual(items.slice(0, 5).map((i) => i.label), ["Group: Migrate", "Group: Redesign", "Group: Automate", "Group: Retire", "Group: Not decided"]);
  assert.deepEqual(items.slice(0, 5).map((i) => i.id), ["group:migrate", "group:redesign", "group:automate", "group:retire", "group:not-decided"]);
  assert.deepEqual(items[5], { id: "item:order entry screen", label: "Item 1: Order entry screen", rowId: items[5].rowId });
  assert.equal(items.length, 5 + 15);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "ids are unique");
});

test("item ids come from the names, so they survive a reload; a repeated name gets its own id", () => {
  const first = St.reviewItems(analysesOf("reports-cleanup")).map((i) => i.id);
  const again = St.reviewItems(analysesOf("reports-cleanup")).map((i) => i.id);
  assert.deepEqual(again, first, "fresh row ids, same item ids");
  const twice = S.analyze(S.parseInventory("Item\nOrder screen\nOrder  screen\nInvoice job").rows);
  assert.deepEqual(St.reviewItems(twice).slice(5).map((i) => i.id), ["item:order screen", "item:order screen#2", "item:invoice job"]);
  // The template's example row and rows without a name aren't on the board.
  const hr = St.reviewItems(analysesOf("hr-thin"));
  assert.ok(!hr.some((i) => /^Item 1:/.test(i.label)), "the example row is left out");
  assert.deepEqual(St.reviewItems(null).length, 5);
});

test("Go to opens the Board at the item's card or the group's column", () => {
  const app = read("src/app.js");
  const focus = app.slice(app.indexOf("function focusItem(id)"), app.indexOf("function refreshBar()"));
  assert.match(focus, /selectTab\("board"\)/);
  assert.match(focus, /it\.group \? \$\(`lane-\$\{GROUP_CLASS\[it\.group\]\}`\) : \$\(`card-\$\{it\.rowId\}`\)/);
  assert.match(app, /id: `card-\$\{a\.row\.id\}`, tabindex: "-1"/);
  assert.match(app, /h\("h2", \{ class: "lane__title", id, tabindex: "-1" \}/);
});

// ---------------------------------------------------------------------------
// Share links

test("a #share= link wins over everything, and opening it reads no storage", () => {
  const store = memoryStorage({ [KEY]: St.serializeState({ rows: S.parseInventory("Item\nA").rows, format: {}, text: "", rules: null }) });
  for (const hash of ["#share=z.abc", "share=j.abc", "#share="]) assert.deepEqual(plan(hash, store), { kind: "share" }, hash);
  assert.deepEqual(store.calls, [], "storage wasn't touched");
  assert.equal(St.hasShareLink("#sample=order-system"), false);
  assert.equal(St.hasShareLink("#how-it-works"), false);
  assert.equal(plan("#sample=hr-thin", store).kind, "sample");
  // After the bar reads the link, it is out of the address and the usual order applies.
  assert.equal(plan("", store).kind, "saved");
});

test("a shared copy is checked like saved work and capped at the rows a sheet can have", () => {
  const good = savedSample("order-system");
  const r = St.readShared(good);
  assert.equal(r.rows.length, 15);
  assert.equal(r.hasWork, true);
  const many = { ...good, rows: Array.from({ length: St.MAX_ROWS + 50 }, (_, i) => ({ item: `Item ${i}` })) };
  assert.equal(St.readShared(many).rows.length, St.MAX_ROWS);
  for (const bad of [null, 1, "x", [], {}, { version: 2, rows: [], format: {} }, { ...good, rows: [{ item: 5 }] }, { ...good, rows: "a,b" }, { ...good, format: null }]) {
    assert.equal(St.readShared(bad), null, JSON.stringify(bad).slice(0, 60));
  }
});

test("the shared copy shows like a sample, with the agreed note and Back to my work", () => {
  const app = read("src/app.js");
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\.",/);
  assert.match(app, /W\.receiveShare\(TOOL\)/);
  assert.match(app, /showing = "shared";\s*showNote\("shared"\);/);
  assert.match(app, /const saved = kind === "example" \|\| kind === "shared" \? S\.loadState\(storage\) : null;/);
  // A #share= link pasted into an open page only changes the #: the project
  // bar reloads the page for it, so the page opens it at the start, never
  // half-way through.
  assert.match(read("../shared/workspace.js"), /addEventListener\("hashchange", \(\) => \{\s*if \(!hasShare\(\) \|\| !page\.tool\) return;\s*flushAll\(\);\s*win\.location\.reload\(\);/);
  assert.doesNotMatch(app, /"hashchange"/, "the page leaves it to the reload");
  assert.equal((app.match(/openShareLink\(/g) || []).length, 2, "defined once, called once, at the start");
  assert.match(read("index.html"), /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
});

// ---------------------------------------------------------------------------
// Bad saved data

test("saved data that is garbage, the wrong shape or another version gives the empty tool and a note", () => {
  const bad = ["not json", "[1,2]", "null", "42", JSON.stringify({ version: 1, rows: "a" }), JSON.stringify({ version: 1, rows: [], format: {}, text: 5 }),
    JSON.stringify({ version: 1, rows: [{ item: ["x"] }], format: {} })];
  for (const raw of bad) {
    const store = memoryStorage({ [KEY]: raw });
    assert.deepEqual(plan("", store), { kind: "unreadable" }, raw);
    assert.equal(store.data.has(KEY), false);
  }
  const app = read("src/app.js");
  assert.match(app, /unreadable: "The work saved in this browser couldn't be read, so the tool starts empty\./);
  assert.match(app, /plan\.kind === "unreadable"\) \{[\s\S]*?importText\(""\);\s*showNote\("unreadable"\);/);
});

// ---------------------------------------------------------------------------
// The project pack

function assertPackMarkdown(markdown, label) {
  assert.equal(typeof markdown, "string", label);
  assert.doesNotMatch(markdown, /^#{1,2} /m, `${label}: no # or ## headings`);
  assert.doesNotMatch(markdown, /\]\(|<[a-z]/i, `${label}: no links or HTML`);
}

test("pack() is the meeting summary for every sample, one heading level down", () => {
  for (const s of SAMPLES) {
    const p = St.pack(savedSample(s.id));
    assert.ok(p, s.id);
    assert.equal(p.title, "");
    assertPackMarkdown(p.markdown, s.id);
    const md = S.markdownSummary(analysesOf(s.id));
    assert.equal(p.markdown, md.replace(/^# Usage review summary\n+/, "").replace(/^## /gm, "### ").trim(), s.id);
    assert.match(p.markdown, /^\| Group \| Items \| Share \|$/m, s.id);
    assert.match(p.markdown, /^### /m, s.id);
  }
  assert.match(St.pack(savedSample("order-system")).markdown, /^Of 15 items, 4 can move as they are/);
});

test("pack() keeps the rule changes saved with the rows", () => {
  const saved = savedSample("order-system");
  const plain = St.pack(saved).markdown;
  const rules = S.cloneRules();
  for (const id of Object.keys(rules.points)) rules.points[id] = 0;
  const changed = JSON.parse(St.serializeState({ ...St.parseState(JSON.stringify(saved)), rules }));
  assert.notEqual(St.pack(changed).markdown, plain);
});

test("loaded as on a page, pack() works from the global, and the key follows the project", () => {
  const page = loadAsPage("usage-review-sorter");
  const saved = savedSample("reports-cleanup");
  assert.equal(page.UsageReviewSorter.pack(saved).markdown, St.pack(saved).markdown);
  assert.equal(page.UsageReviewSorter.STORAGE_KEY, "avinashba.usage-review-sorter.v1");
  const inProject = loadAsPage("usage-review-sorter", { AvinashWorkspace: { key: (tool) => W.dataKey(tool, "p-abcd1234") } });
  assert.equal(inProject.UsageReviewSorter.STORAGE_KEY, "avinashba.usage-review-sorter.v1.p-abcd1234");
});

test("the page script compiles", () => {
  assert.doesNotThrow(() => new vm.Script(read("src/app.js"), { filename: "src/app.js" }));
});

test("pack() is null for nothing usable, and never throws", () => {
  const garbage = [null, undefined, 0, "", "x", [], {}, { version: 1 }, { version: 2, rows: [], format: {} },
    JSON.parse(St.serializeState({ rows: [], format: {}, text: "Item\n", rules: null })),
    { version: 1, rows: [{ item: "" }], format: {} }, { toString: null, valueOf: null }];
  for (const g of garbage) assert.equal(St.pack(g), null, String(JSON.stringify(g)).slice(0, 40));
});
