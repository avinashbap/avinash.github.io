// Run with: node --test
// The project bar's side of the page (../shared/workspace.js): the storage
// key, the note after each save, the figures a comment can be about, share
// links and the project pack.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const IDS = SAMPLES.map((s) => s.id);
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

// A sample as the page would save it.
function stateOf(sample) {
  const s = S.emptyState();
  s.words = { ...sample.words };
  for (const k of Object.keys(s.counts)) s.counts[k] = String(sample.counts[k]);
  s.costs = { unit: sample.costs.unit, falseAlarm: String(sample.costs.falseAlarm), miss: String(sample.costs.miss) };
  s.targets = { precision: String(sample.targets.precision), recall: String(sample.targets.recall) };
  return s;
}

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace script, the key is the one used before projects", () => {
  assert.equal(S.STATE_KEY, "avinashba.ai-accuracy-explainer.v1");
  assert.equal(S.BACKUP_KEY, "avinashba.ai-accuracy-explainer.v1.backup");
  assert.equal(W.dataKey("ai-accuracy-explainer", "default"), S.STATE_KEY, "My work uses the same key, so nothing moves");
});

test("with the workspace script on the page, the key is the page's project's", () => {
  const file = require.resolve("../src/state.js");
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => W.dataKey(tool, "p-abcd1234") };
  try {
    const P = require(file);
    assert.equal(P.STATE_KEY, "avinashba.ai-accuracy-explainer.v1.p-abcd1234");
    assert.equal(P.BACKUP_KEY, "avinashba.ai-accuracy-explainer.v1.p-abcd1234.backup");
    const store = memoryStorage();
    P.saveState(store, P.emptyState());
    assert.deepEqual([...store.data.keys()], ["avinashba.ai-accuracy-explainer.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
  }
});

test("the tool is in the workspace's list with the scripts its page loads", () => {
  const t = W.toolById("ai-accuracy-explainer");
  assert.equal(t.global, "AccuracyExplainer");
  const scripts = [...read("index.html").matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/workspace.js", ...t.scripts, "src/app.js"]);
  assert.equal(t.scripts[t.scripts.length - 1], "src/state.js", "pack() is in the last core file, after the maths it uses");
});

// ---------------------------------------------------------------------------
// The note after each save

test("describeWork gives what the AI flags and the headline numbers in plain words", () => {
  assert.deepEqual(S.describeWork(stateOf(SAMPLES[0])), { title: "orders likely to ship late", summary: "500 tested: precision 80%, recall 60%" });
  assert.deepEqual(S.describeWork(stateOf(SAMPLES[1])), { title: "invoices likely to be incorrect", summary: "2,000 tested: precision 21%, recall 63%" });
  for (const s of SAMPLES) assert.ok(S.describeWork(stateOf(s)).summary.length <= 60, s.id);
  assert.deepEqual(S.describeWork(S.emptyState()), { title: "", summary: "Nothing entered yet" });
  const words = S.emptyState();
  words.words.flags = "  claims   to check ";
  assert.deepEqual(S.describeWork(words), { title: "claims to check", summary: "No test results yet" });
  const bad = stateOf(SAMPLES[0]);
  bad.counts.tp = "seventy";
  assert.equal(S.describeWork(bad).summary, "No test results yet", "a count that needs fixing");
  const none = stateOf(SAMPLES[0]);
  none.counts = { tp: "0", fp: "0", fn: "0", tn: "0" };
  assert.equal(S.describeWork(none).summary, "No test results yet", "all zero");
  const edge = stateOf(SAMPLES[0]);
  edge.counts = { tp: "0", fp: "0", fn: "5", tn: "5" };
  assert.equal(S.describeWork(edge).summary, "10 tested: precision n/a, recall 0%");
  assert.deepEqual(S.describeWork(null), { title: "", summary: "" });
  assert.deepEqual(S.describeWork({ version: 1 }), { title: "", summary: "" });
});

test("the page tells the project bar after every save, and registers once", () => {
  const app = read("src/app.js");
  const save = app.slice(app.indexOf("function saveNow()"), app.indexOf("function readState()"));
  assert.match(save, /if \(A\.saveState\(storage\(\), state\) && W\) W\.saved\(TOOL, A\.describeWork\(state\)\);/);
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /W\.register\(TOOL, \{ items, focusItem, isSample: \(\) => showing !== null, flush: flushSave \}\)/);
  assert.match(app, /const TOOL = "ai-accuracy-explainer";/);
});

// ---------------------------------------------------------------------------
// Figures a comment can be about

test("items are the four counts, precision and recall, and the two targets", () => {
  const items = S.figureItems(stateOf(SAMPLES[0]));
  assert.deepEqual(items, [
    { id: "count-tp", label: "Flagged, and it really was late (true positives): 72" },
    { id: "count-fp", label: "Flagged, but it wasn't late (false positives): 18" },
    { id: "count-fn", label: "Not flagged, but it was late (false negatives): 48" },
    { id: "count-tn", label: "Not flagged, and it wasn't late (true negatives): 362" },
    { id: "precision", label: "Precision (when it flags, is it right?): 80%" },
    { id: "recall", label: "Recall (does it catch the real cases?): 60%" },
    { id: "target-precision", label: "Precision target: 80%" },
    { id: "target-recall", label: "Recall target: 70%" },
  ]);
});

test("without results, precision and recall aren't items, and blank boxes say so", () => {
  const items = S.figureItems(S.emptyState());
  assert.deepEqual(items.map((i) => i.id), ["count-tp", "count-fp", "count-fn", "count-tn", "target-precision", "target-recall"]);
  assert.equal(items[0].label, "Flagged, and it really was a real case (true positives): blank");
  const blank = S.emptyState();
  blank.targets.recall = "";
  assert.equal(S.figureItems(blank)[5].label, "Recall target: blank");
  assert.deepEqual(S.figureItems(null), []);
  assert.deepEqual(S.figureItems({ version: 2 }), []);
});

test("Go to finds the box or the card for each item", () => {
  const app = read("src/app.js");
  const html = read("index.html");
  const focus = app.slice(app.indexOf("function focusItem(id)"), app.indexOf("function refreshBar()"));
  assert.match(focus, /id\.startsWith\("count-"\) \? id\.slice\(6\)/);
  assert.match(focus, /\$\(`metric-\$\{id\}`\)/);
  for (const id of ["tp", "fp", "fn", "tn", "target-precision", "target-recall"]) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(app, /id: `metric-\$\{i\.key\}`, tabindex: "-1"/, "the metric cards can take focus");
});

// ---------------------------------------------------------------------------
// Share links

test("a #share= link wins over everything, and opening it reads no storage", () => {
  const store = memoryStorage({ [S.STATE_KEY]: S.serializeState(stateOf(SAMPLES[0])) });
  for (const hash of ["#share=z.abc", "share=j.abc", "#share="]) {
    assert.deepEqual(S.decideStart({ hash, storage: store, sampleIds: IDS }), { kind: "share" }, hash);
  }
  assert.deepEqual(store.calls, [], "storage wasn't touched");
  assert.equal(S.hasShareLink("#data=abc"), false);
  assert.equal(S.hasShareLink("#sample=late-orders"), false);
  // After the bar reads the link, it is out of the address and the usual order applies.
  assert.equal(S.decideStart({ hash: "", storage: store, sampleIds: IDS }).kind, "restored");
});

test("a shared copy is checked like saved work, and long boxes are cut short", () => {
  const good = stateOf(SAMPLES[0]);
  assert.deepEqual(S.readShared(good), S.parseState(S.serializeState(good)));
  const long = stateOf(SAMPLES[0]);
  long.words.flags = "x".repeat(5000);
  long.pairs = "yes,no\n".repeat(20000);
  const r = S.readShared(long);
  assert.equal(r.words.flags.length, 200);
  assert.equal(r.pairs, "", "a huge paste isn't kept");
  for (const bad of [null, 1, "x", [], {}, { version: 2 }, { ...good, counts: { tp: 1 } }, { ...good, scope: "some" }]) {
    assert.equal(S.readShared(bad), null, JSON.stringify(bad));
  }
});

test("the shared copy shows like a sample, with the agreed note, and the old Copy link button is gone", () => {
  const app = read("src/app.js");
  const html = read("index.html");
  assert.equal(S.NOTE_TEXT.shared, "This is a shared copy. It isn't saved until you change it.");
  assert.match(app, /W\.receiveShare\(TOOL\)/);
  assert.match(app, /showing = "shared";\s*showNote\("shared"\);/);
  assert.doesNotMatch(html, /id="copy-link"/, "Share in the project bar is the one way to share");
  assert.doesNotMatch(app, /copy-link/);
  assert.match(html, /<div class="ws-bar" id="ws-bar" hidden><\/div>/);
  // A #share= link pasted into an open page only changes the #: the project
  // bar reloads the page for it, so the page opens it at the start, never
  // half-way through.
  assert.match(read("../shared/workspace.js"), /addEventListener\("hashchange", \(\) => \{\s*if \(!hasShare\(\) \|\| !page\.tool\) return;\s*flushAll\(\);\s*win\.location\.reload\(\);/);
  assert.doesNotMatch(app, /"hashchange"/, "the page leaves it to the reload");
  assert.equal((app.match(/openShareLink\(/g) || []).length, 2, "defined once, called once, at the start");
  // Older #data= links still open.
  assert.equal(S.decideStart({ hash: `#${S.linkHash(stateOf(SAMPLES[0]))}`, storage: memoryStorage(), sampleIds: IDS }).kind, "link");
});

// ---------------------------------------------------------------------------
// Bad saved data

test("saved data that is garbage, the wrong shape or another version gives the empty tool and a note", () => {
  const bad = ["not json", "[1,2]", "null", JSON.stringify({ version: 1, words: "late" }), JSON.stringify({ ...S.emptyState(), version: 3 }),
    JSON.stringify({ ...S.emptyState(), counts: { tp: 1, fp: 2, fn: 3, tn: 4 } })];
  for (const raw of bad) {
    const store = memoryStorage({ [S.STATE_KEY]: raw });
    assert.deepEqual(S.decideStart({ hash: "", storage: store, sampleIds: IDS }), { kind: "unreadable" }, raw);
  }
  assert.match(S.NOTE_TEXT.unreadable, /^The work saved in this browser couldn't be read, so the tool starts empty\./);
  const app = read("src/app.js");
  assert.match(app, /start\.kind === "unreadable"\) \{[\s\S]*?applyState\(A\.emptyState\(\)\);\s*showNote\("unreadable"\);/);
});

// ---------------------------------------------------------------------------
// The project pack

function assertPackMarkdown(markdown, label) {
  assert.equal(typeof markdown, "string", label);
  assert.doesNotMatch(markdown, /^#{1,2} /m, `${label}: no # or ## headings`);
  assert.doesNotMatch(markdown, /\]\(|<[a-z]/i, `${label}: no links or HTML`);
}

test("pack() explains every sample: feature, results table, every number, trap, costs and criterion", () => {
  for (const s of SAMPLES) {
    const p = S.pack(stateOf(s));
    assert.ok(p, s.id);
    assert.equal(p.title, s.words.flags, s.id);
    assertPackMarkdown(p.markdown, s.id);
    for (const h of ["### The test results", "### Every number, explained", "### The accuracy trap", "### The cost of mistakes", "### Draft acceptance criterion"]) {
      assert.ok(p.markdown.includes(`\n${h}\n`), `${s.id}: ${h}`);
    }
    assert.match(p.markdown, /^\| Flagged \| /m, s.id);
    assert.match(p.markdown, /^\| --- \| --- \| --- \| --- \|$/m, `${s.id}: the table has a header row`);
    assert.equal(p.svg, undefined);
  }
  const p = S.pack(stateOf(SAMPLES[0]));
  assert.match(p.markdown, /^\*\*What the AI flags:\*\* orders likely to ship late\.$/m);
  assert.match(p.markdown, /^\| Flagged \| 72 caught \| 18 false alarm \| 90 \|$/m);
  assert.match(p.markdown, /^- Today 80% of flags are correct, against a target of 80%\./m);
});

test("pack() leaves out what isn't there, and typed text can't become formatting", () => {
  const noCosts = stateOf(SAMPLES[0]);
  noCosts.costs = { unit: "", falseAlarm: "", miss: "" };
  noCosts.targets = { precision: "", recall: "" };
  const p = S.pack(noCosts);
  assert.ok(!p.markdown.includes("### The cost of mistakes"));
  assert.ok(!p.markdown.includes("### Draft acceptance criterion"));
  const noCounts = S.emptyState();
  noCounts.words.flags = "claims | *to* check";
  const q = S.pack(noCounts);
  assert.equal(q.title, "claims | *to* check");
  assert.match(q.markdown, /claims \\\| \\\*to\\\* check/);
  assert.match(q.markdown, /no test results to explain yet/);
});

test("loaded as on a page, pack() works from the global, and the key follows the project", () => {
  const page = loadAsPage("ai-accuracy-explainer");
  const saved = stateOf(SAMPLES[1]);
  assert.equal(page.AccuracyExplainer.pack(saved).markdown, S.pack(saved).markdown);
  assert.equal(page.AccuracyExplainer.STATE_KEY, "avinashba.ai-accuracy-explainer.v1");
  const inProject = loadAsPage("ai-accuracy-explainer", { AvinashWorkspace: { key: (tool) => W.dataKey(tool, "p-abcd1234") } });
  assert.equal(inProject.AccuracyExplainer.STATE_KEY, "avinashba.ai-accuracy-explainer.v1.p-abcd1234");
});

test("the page script compiles", () => {
  assert.doesNotThrow(() => new vm.Script(read("src/app.js"), { filename: "src/app.js" }));
});

test("pack() is null for nothing usable, and never throws", () => {
  const garbage = [null, undefined, 0, "", "x", [], {}, { version: 1 }, { version: 2, words: {} }, S.emptyState(),
    { ...S.emptyState(), counts: "1,2,3,4" }, { toString: null, valueOf: null }];
  for (const g of garbage) assert.equal(S.pack(g), null, String(JSON.stringify(g)).slice(0, 40));
});
