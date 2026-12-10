// Run with: node --test
// Projects, share links, comments and the project pack (../shared/workspace.js):
// the storage key, the project's notes, the items a comment can be about,
// the pack, and reading shared or damaged work.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const T = require("../src/table.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.decision-table-builder.v1";
const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).table);
const stored = (table) => JSON.parse(S.serializeWork(table));

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// ---------------------------------------------------------------------------
// The storage key

test("in Node the key is the one used before projects, for My work", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("in the page the key comes from the project bar's project", () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "storage.js"), "utf8");
  const asked = [];
  const self = {
    DecisionTable: { ...T },
    AvinashWorkspace: { key: (tool) => (asked.push(tool), `avinashba.${tool}.v1.p-abcd1234`) },
  };
  vm.runInNewContext(code, { self });
  assert.deepEqual(asked, ["decision-table-builder"]);
  assert.equal(self.DecisionTable.STORAGE_KEY, "avinashba.decision-table-builder.v1.p-abcd1234");
  assert.equal(self.DecisionTable.BACKUP_KEY, "avinashba.decision-table-builder.v1.p-abcd1234.backup");
});

test("without the project bar's script the page keeps the old key", () => {
  const code = fs.readFileSync(path.join(__dirname, "..", "src", "storage.js"), "utf8");
  const self = { DecisionTable: { ...T } };
  vm.runInNewContext(code, { self });
  assert.equal(self.DecisionTable.STORAGE_KEY, KEY);
});

// ---------------------------------------------------------------------------
// The project's notes

test("summary counts rules, conditions and different outcomes in plain words", () => {
  assert.deepEqual(SAMPLES.map((s) => T.summary(s.table)), [
    "5 rules, 3 conditions, 4 outcomes",
    "5 rules, 3 conditions, 3 outcomes",
    "5 rules, 3 conditions, 3 outcomes",
    "4 rules, 3 conditions, 4 outcomes",
  ]);
  assert.equal(T.summary(T.blankTable()), "No rules yet, 2 conditions");
  assert.equal(T.summary({}), "No rules yet");
  assert.equal(T.summary({ conditions: [{ name: "A", values: ["x"] }], rules: [{ when: ["x"], outcome: "" }] }), "1 rule, 1 condition, 0 outcomes");
  assert.equal(T.summary({ conditions: [{ name: "A", values: ["x", "y"] }], rules: [{ when: ["x"], outcome: "Go" }, { when: ["y"], outcome: "go" }] }), "2 rules, 1 condition, 1 outcome");
  for (const s of SAMPLES) assert.ok(T.summary(s.table).length <= 60);
  const big = T.normalize({ conditions: Array.from({ length: 200 }, (_, i) => ({ name: `C${i}`, values: ["a"] })), rules: Array.from({ length: 9999 }, (_, i) => ({ when: [], outcome: `o${i}` })) });
  assert.ok(T.summary(big).length <= 60, T.summary(big));
});

test("the page tells the project bar after every save, with the table's name", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.match(app, /saveFailed = !T\.saveWork\(storage, table\);\s*\/\/[^\n]*\n\s*if \(!saveFailed && W && typeof W\.saved === "function"\) W\.saved\(TOOL_ID, \{ title: table\.name, summary: T\.summary\(table\) \}\);/);
  assert.match(app, /W\.register\(TOOL_ID, \{\s*items: [^\n]*\n\s*focusItem,\s*isSample: \(\) => sampleShowing,\s*flush: flushSave,/);
  assert.match(app, /const TOOL_ID = "decision-table-builder";/);
});

// ---------------------------------------------------------------------------
// What a comment can be about

test("comment items: each condition, the outcome and each rule, with unique ids", () => {
  const items = T.commentItems(sample("late-orders"));
  assert.deepEqual(items.map((x) => x.id), [
    "condition:days late",
    "condition:order value",
    "condition:customer",
    "outcome",
    "rule:days late=less than 2",
    "rule:customer=standard;days late=2 or more;order value=under $500",
    "rule:customer=standard;days late=2 or more;order value=$500 or more",
    "rule:customer=key account",
    "rule:customer=new;days late=2 or more;order value=under $500",
  ]);
  assert.deepEqual(items.slice(0, 4).map((x) => x.label), ["Condition: Days late", "Condition: Order value", "Condition: Customer", "Outcome: What happens"]);
  assert.equal(items[7].label, "Rule 4: Customer Key account → Decide case by case");
  assert.deepEqual(items.map((x) => x.target), ["cond-name-0", "cond-name-1", "cond-name-2", "outcome", "rule-0", "rule-1", "rule-2", "rule-3", "rule-4"]);
  for (const s of SAMPLES) {
    const list = T.commentItems(s.table);
    assert.equal(new Set(list.map((x) => x.id)).size, list.length, s.id);
    assert.ok(list.every((x) => x.id.length <= 200 && x.label && x.label.length <= 200), s.id);
  }
});

test("comment item targets are boxes the page draws", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(app, /id: `cond-name-\$\{i\}`/);
  assert.match(app, /h\("tr", \{ id: `rule-\$\{i\}` \}/);
  assert.match(html, /<input type="text" id="outcome"/);
});

test("comment item ids stay the same when rules or conditions move", () => {
  const t = sample("late-orders");
  const before = new Map(T.commentItems(t).map((x) => [x.id, x.label]));
  const moved = JSON.parse(JSON.stringify(t));
  moved.rules.reverse();
  [moved.conditions[0], moved.conditions[2]] = [moved.conditions[2], moved.conditions[0]];
  for (const r of moved.rules) [r.when[0], r.when[2]] = [r.when[2], r.when[0]];
  moved.rules[0].outcome = "Something else";
  const after = T.commentItems(moved);
  assert.deepEqual(new Set(after.map((x) => x.id)), new Set(before.keys()));
  assert.equal(after.find((x) => x.id === "rule:days late=less than 2").label, "Rule 5: Days late Less than 2 → No action");
  // A new condition says Any in every rule, so the rules keep their ids.
  const wider = JSON.parse(JSON.stringify(t));
  wider.conditions.push({ name: "Region", values: ["North", "South"] });
  for (const r of wider.rules) r.when.push(T.ANY);
  const ids = T.commentItems(wider).map((x) => x.id);
  for (const id of before.keys()) assert.ok(ids.includes(id), id);
});

test("comment items: repeats get a number, unnamed conditions and Any-only rules still get ids", () => {
  const t = T.normalize({
    conditions: [{ name: "", values: ["Yes", "No"] }, { name: "Paid", values: ["Yes", "No"] }, { name: "paid", values: ["Yes"] }],
    rules: [{ when: ["Any", "Any", "Any"], outcome: "" }, { when: ["Yes", "Any", "Any"], outcome: "A" }, { when: ["Yes", "Any", "Any"], outcome: "B" }],
  });
  assert.deepEqual(T.commentItems(t).map((x) => x.id), [
    "condition:#1", "condition:paid", "condition:paid#2", "outcome",
    "rule:any", "rule:condition 1=yes", "rule:condition 1=yes#2",
  ]);
  assert.equal(T.commentItems(t)[4].label, "Rule 1: any case → no outcome yet");
  assert.deepEqual(T.commentItems(null).map((x) => x.id), ["outcome"]);
  const long = T.commentItems({ conditions: [{ name: "x".repeat(500), values: ["y".repeat(500)] }], rules: [{ when: ["y".repeat(500)], outcome: "z".repeat(500) }] });
  assert.ok(long.every((x) => x.id.length <= 200 && x.label.length <= 160));
});

// ---------------------------------------------------------------------------
// The project pack

test("pack gives every sample's name and a Markdown section in the pack's subset", () => {
  for (const s of SAMPLES) {
    const p = S.pack(stored(s.table));
    assert.ok(p, s.id);
    assert.equal(p.title, s.table.name);
    const md = p.markdown;
    assert.doesNotMatch(md, /^#{1,2} /m, `${s.id}: no # or ## headings`);
    assert.doesNotMatch(md, /<[a-z/!]/i, `${s.id}: no HTML`);
    assert.doesNotMatch(md, /\]\(|https?:/, `${s.id}: no links`);
    assert.doesNotMatch(md, /^>/m, `${s.id}: no quotes`);
    assert.match(md, /^### Conditions$/m);
    assert.match(md, /^### Rules$/m);
    assert.match(md, /^\| Rule \| /m);
    assert.match(md, /^Hit policy: /m);
    assert.match(md, /^### Checks\n\nChecked \d+ combinations/m);
    assert.ok(md.startsWith(`**${T.summary(s.table)}.**`), s.id);
  }
  const md = S.pack(stored(sample("late-orders"))).markdown;
  assert.match(md, /^- \*\*Customer:\*\* Standard, Key account, New$/m);
  assert.match(md, /\| 4 \| Any \| Any \| Key account \| Decide case by case \| Person decides \| AI shows the order history \|/);
  assert.match(md, /Checked 12 combinations: 1 gap and 1 conflict\./);
});

test("pack escapes Markdown marks and HTML in the table's own words", () => {
  const t = T.normalize({
    name: "<b>Bold</b>",
    conditions: [{ name: "**Tier** | _a_", values: ["`x`", "[y](z)"] }],
    rules: [{ when: ["`x`"], outcome: "<script>alert(1)</script>", notes: "# not a heading" }],
  });
  const p = S.pack(stored(t));
  assert.equal(p.title, "<b>Bold</b>", "the title is text; the pack escapes it");
  assert.ok(p.markdown.includes("\\*\\*Tier\\*\\* \\| \\_a\\_"));
  assert.ok(p.markdown.includes("\\`x\\`, \\[y\\](z)"));
  assert.ok(p.markdown.includes("\\<script\\>alert(1)\\</script\\>"));
  assert.ok(p.markdown.includes("| \\# not a heading |"));
  assert.doesNotMatch(p.markdown, /(^|[^\\])<[a-z/]/im);
});

test("pack is null for nothing, an empty table, or anything that isn't a stored table, and never throws", () => {
  const huge = { version: 1, table: { conditions: [], rules: Array.from({ length: 10001 }, () => ({})) } };
  const wide = { version: 1, table: { conditions: Array.from({ length: 201 }, () => ({ name: "c", values: [] })), rules: [] } };
  const long = { version: 1, table: { conditions: [{ name: "c", values: Array.from({ length: 5001 }, (_, i) => `v${i}`) }], rules: [] } };
  const cyclic = { version: 1, table: { conditions: [], rules: [] } };
  cyclic.table.self = cyclic;
  for (const bad of [null, undefined, "x", 42, true, [], {}, { version: 1 }, { version: 2, table: sample("late-orders") },
    { version: 1, table: [] }, { version: 1, table: { conditions: "a", rules: [] } }, { version: 1, table: { conditions: [], rules: {} } },
    stored(T.blankTable()), huge, wide, long]) {
    assert.equal(S.pack(bad), null, JSON.stringify(bad && bad.table ? { version: bad.version } : bad));
  }
  assert.doesNotThrow(() => S.pack(cyclic));
  const trap = { version: 1, get table() { throw new Error("no"); } };
  assert.equal(S.pack(trap), null);
  // Junk inside a real table is cleaned, not fatal.
  const junk = S.pack({ version: 1, table: { name: 7, conditions: [null, { name: "A", values: [1, null, "b"] }], rules: [null, { when: "x", outcome: { a: 1 } }] } });
  assert.ok(junk);
  assert.equal(junk.title, "7");
});

test("pack takes a today date without needing it", () => {
  assert.deepEqual(S.pack(stored(sample("free-shipping")), "2026-12-10"), S.pack(stored(sample("free-shipping"))));
});

test("toMarkdown is unchanged by the pack's Markdown", () => {
  const md = T.toMarkdown(sample("late-orders"));
  assert.match(md, /^## Which late orders to expedite\n\n\| Rule \| Days late \|/);
  assert.doesNotMatch(md, /###/);
});

// ---------------------------------------------------------------------------
// Shared work and what the page opens with

test("readShared reads a shared table like a stored one and refuses anything else", () => {
  assert.deepEqual(S.readShared(stored(sample("leave-requests"))), sample("leave-requests"));
  for (const bad of [null, undefined, "x", 3, [], {}, { version: 2, table: sample("late-orders") }, { version: 1, table: { rules: [] } },
    { version: 1, table: { conditions: [], rules: Array.from({ length: 10001 }, () => ({})) } }]) {
    assert.equal(S.readShared(bad), null);
  }
  assert.equal(S.readShared({ version: 1, get table() { throw new Error("no"); } }), null);
});

test("saved work that can't be read opens the empty table, marked damaged", () => {
  const blank = T.normalize(T.blankTable());
  for (const bad of ["{oops", "garbage", "[]", "42", JSON.stringify({ version: 2, table: sample("late-orders") }),
    JSON.stringify({ version: 1, table: { rules: [] } }), JSON.stringify({ version: 1, table: { conditions: [], rules: Array.from({ length: 10001 }, () => ({})) } })]) {
    const storage = memoryStorage({ [KEY]: bad });
    const start = S.openingPoint("", storage, SAMPLES, "late-orders");
    assert.equal(start.from, "damaged", bad.slice(0, 40));
    assert.deepEqual(start.table, blank);
    assert.equal(start.sampleId, null);
  }
});

test("openingPoint otherwise opens what startingPoint does, and a sample link still wins", () => {
  const saved = memoryStorage();
  S.saveWork(saved, sample("free-shipping"));
  assert.deepEqual(S.openingPoint("", saved, SAMPLES, "late-orders"), S.startingPoint("", saved, SAMPLES, "late-orders"));
  assert.equal(S.openingPoint("", memoryStorage(), SAMPLES, "late-orders").from, "example");
  assert.equal(S.openingPoint("#sample=leave-requests", memoryStorage({ [KEY]: "{oops" }), SAMPLES, "late-orders").from, "link");
  const blocked = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("SecurityError"); }, removeItem() {} };
  assert.equal(S.openingPoint("", blocked, SAMPLES, "late-orders").from, "example");
  assert.equal(S.openingPoint("", null, SAMPLES, "late-orders").from, "example");
});

test("the page opens a share link first, then the usual start, and says when a link holds no table", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const share = app.indexOf("W.hasShare()");
  const opening = app.indexOf("T.openingPoint(location.hash");
  assert.ok(share > 0 && opening > share, "the share link is looked at before saved work and samples");
  assert.match(app, /shared = await W\.receiveShare\(TOOL_ID\);/);
  assert.match(app, /const t = shared \? T\.readShared\(shared\.data\) : null;/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\.",/);
  assert.match(app, /shared: "This shared copy is now your work\. Your earlier work is kept: Undo brings it back\.",/);
  assert.match(app, /damaged: "The decision table saved in this browser couldn't be read, so this starts with an empty table\.",/);
  assert.match(app, /"That shared link didn't hold a decision table that could be opened\."/);
  assert.doesNotMatch(app, /\.innerHTML|insertAdjacentHTML/);
});
