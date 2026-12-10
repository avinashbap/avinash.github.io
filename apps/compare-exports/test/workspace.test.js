// Run with: node --test
// The project bar (../shared/workspace.js): this tool saves nothing it
// loads, so it takes part through comments only. The Start over flag moves
// out of the tool's place in a project, a shared link opens the page empty,
// comment items name groups, columns, rules and rows, and the pack is empty.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { parse } = require("../src/csv.js");
const C = require("../src/compare.js");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");
const WS = require("../../shared/workspace.js");

const OLD = "avinashba.compare-exports.v1";
const FLAG = '{"version":1,"cleared":true}';

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// Compares a sample the way the page does by default.
function compareSample(id, options = {}) {
  const s = SAMPLES.find((x) => x.id === id);
  const before = parse(s.before.text);
  const after = parse(s.after.text);
  const { pairs } = C.matchColumns(before.headers, after.headers);
  const keys = C.suggestKeys(before, after, pairs, options).keys.map((i) => pairs[i]);
  const result = C.compare(before, after, { pairs, keys, options });
  const rowKey = (d) => (d.before > -1 ? C.keyText(before.rows[d.before], result.keys, "before") : C.keyText(after.rows[d.after], result.keys, "after"));
  return { result, rowKey };
}

// state.js loaded the way the page loads it, with or without workspace.js.
function loadState(withWorkspace) {
  const context = vm.createContext({});
  context.self = context;
  const files = (withWorkspace ? ["../../shared/workspace.js"] : []).concat(WS.toolById("compare-exports").scripts.map((s) => `../${s}`));
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), context, { filename: f });
  return context.CompareExports;
}

// ---------------------------------------------------------------------------
// The Start over flag

test("without the workspace the flag stays under the tool's old key", () => {
  assert.equal(S.STORAGE_KEY, OLD);
  assert.equal(loadState(false).STORAGE_KEY, OLD);
  assert.equal(S.moveOldFlag(memoryStorage({ [OLD]: FLAG })), false, "nothing to move");
});

test("with the workspace the flag has its own key, outside every project's place for work", () => {
  const X = loadState(true);
  assert.equal(X.STORAGE_KEY, `${OLD}.cleared`);
  assert.notEqual(X.STORAGE_KEY, WS.dataKey("compare-exports", "default"));
  assert.doesNotMatch(X.STORAGE_KEY, /\.v1\.p-[a-z0-9]{8}/, "not a project's key");
  const st = memoryStorage();
  X.rememberCleared(st);
  assert.deepEqual([...st.data.keys()], [`${OLD}.cleared`]);
  assert.equal(X.startupChoice("", st, X.SAMPLES).show, "empty");
});

test("an old flag is moved to its own key, and anything else under the old key is left alone", () => {
  const X = loadState(true);
  const st = memoryStorage({ [OLD]: FLAG });
  assert.equal(X.moveOldFlag(st), true);
  assert.equal(st.data.has(OLD), false);
  assert.equal(st.data.get(`${OLD}.cleared`), FLAG);
  assert.equal(X.startupChoice("", st, X.SAMPLES).show, "empty", "Start over is still remembered");
  for (const other of ['{"version":2}', "not the flag", '{"version":1,"cleared":true,"before":"id\\n1"}']) {
    const kept = memoryStorage({ [OLD]: other });
    assert.equal(X.moveOldFlag(kept), false);
    assert.equal(kept.data.get(OLD), other);
    assert.equal(kept.data.has(`${OLD}.cleared`), false);
  }
  assert.equal(X.moveOldFlag(null), false);
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  assert.equal(X.moveOldFlag(blocked), false);
});

// ---------------------------------------------------------------------------
// Share links

test("a shared link opens the page empty: it wins over a sample link, the flag and the example", () => {
  assert.deepEqual(S.startupChoice("#share=z.abc", memoryStorage(), SAMPLES), { show: "shared" });
  assert.deepEqual(S.startupChoice("#share=", memoryStorage({ [OLD]: FLAG }), SAMPLES), { show: "shared" });
  assert.equal(S.startupChoice("#sample=customers", memoryStorage(), SAMPLES).show, "sample");
  assert.equal(S.startupChoice("#shared", memoryStorage(), SAMPLES).show, "example", "only #share= counts");
});

// ---------------------------------------------------------------------------
// Comments

test("commentItems lists the kinds of difference, changed columns, rules, then rows by key", () => {
  const { result, rowKey } = compareSample("customers");
  const items = S.commentItems(result, rowKey);
  const types = items.map((x) => x.type);
  assert.deepEqual([...new Set(types)], ["group", "column", "rule", "row"], "in that order");
  assert.equal(items.filter((x) => x.type === "rule").length, 6);
  assert.deepEqual(items.find((x) => x.type === "rule"), { id: "rule:opt-trim", label: "Rule: Trim spaces", type: "rule", target: "opt-trim" });
  for (const g of items.filter((x) => x.type === "group")) assert.match(g.id, /^kind:(changed|removed|added|keys)$/);
  const changedCols = result.columns.filter((c) => c.changed);
  assert.equal(items.filter((x) => x.type === "column").length, changedCols.length);
  const col = items.find((x) => x.type === "column");
  assert.equal(col.label, `Changes in “${changedCols[0].name}”`);
  assert.equal(col.target, changedCols[0].before);
  const rows = items.filter((x) => x.type === "row");
  const rowDiffs = result.diffs.filter((d) => ["changed", "removed", "added"].includes(d.kind));
  assert.equal(rows.length, rowDiffs.length);
  const first = rows[0];
  const d = result.diffs[first.target];
  assert.equal(first.id, `row:${d.kind}:${rowKey(d).toLowerCase()}`);
  assert.match(first.label, /^Row .+ \((changed|only in Before|only in After)\)$/);
  assert.equal(new Set(items.map((x) => x.id)).size, items.length);
});

test("the same files give the same ids, so a comment finds its row again", () => {
  const a = compareSample("hr-migration");
  const b = compareSample("hr-migration");
  assert.deepEqual(S.commentItems(a.result, a.rowKey).map((x) => x.id), S.commentItems(b.result, b.rowKey).map((x) => x.id));
});

test("commentItems stops at 200, skips rows with no key, and never throws", () => {
  const diffs = Array.from({ length: 500 }, (_, i) => ({ kind: "changed", before: i, after: i, columns: [0] }));
  const big = S.commentItems({ diffs, columns: [{ name: "Email", changed: 500, before: 1 }] }, (d) => `C-${d.before}`);
  assert.equal(big.length, 200);
  assert.ok(big.every((x) => x.id.length <= 200 && x.label.length <= 200));
  const repeats = S.commentItems({ diffs: [{ kind: "added" }, { kind: "added" }, { kind: "removed" }, { kind: "changed" }], columns: [] }, (d) => (d.kind === "changed" ? "" : "same"));
  assert.deepEqual(repeats.filter((x) => x.type === "row").map((x) => x.id), ["row:added:same", "row:added:same#2", "row:removed:same"]);
  assert.equal(S.commentItems(null).length, 6, "the rules, even before anything is compared");
  assert.equal(S.commentItems({ diffs: "x", columns: 5 }).length, 6);
  assert.equal(S.commentItems({ diffs: [{ kind: "changed" }], columns: [] }, () => { throw new Error("no"); }).filter((x) => x.type === "row").length, 0);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack is always empty, because a project holds no exports", () => {
  for (const v of [undefined, null, "", FLAG, JSON.parse(FLAG), { before: "id\n1", after: "id\n2" }, 42, []]) assert.equal(S.pack(v), null);
  assert.equal(loadState(true).pack({ version: 1, cleared: true }), null, "works on the tool's global");
});

// ---------------------------------------------------------------------------
// The page

const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page registers the bar for comments, with an example counting as a sample, and never calls saved", () => {
  assert.match(app, /W\.register\(TOOL, \{[\s\S]*items:[\s\S]*focusItem,[\s\S]*isSample: \(\) => Boolean\(before\.example \|\| after\.example\),/);
  assert.doesNotMatch(app, /W\.saved\(|receiveShare/);
  assert.match(app, /"data-diff": String\(i\)/, "Go to can find a row");
});

test("the page moves an old flag before it reads it, and says why a shared link opens empty", () => {
  const move = app.indexOf("X.moveOldFlag(storage())");
  const start = app.indexOf("X.startupChoice(location.hash");
  assert.ok(move > -1 && start > move);
  assert.match(app, /doesn't keep the exports you load, so a shared link has nothing in it for this page to show/);
});

test("the privacy section says comments are kept, with the name of what they're about", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /Comments are the one exception\./);
  assert.match(html, /a row's key/);
});
