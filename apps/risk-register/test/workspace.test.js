// Projects, sharing and comments: the storage key, the note for My
// workspace, the project pack, comment items and what the page opens with.
// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/risk.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const W = require("../../shared/workspace.js");

const KEY = "avinashba.risk-register.v1";
const DEF = "system-migration";
const TODAY = "2026-12-10";

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// The value a share link or a project file carries: the register as stored.
const stored = (reg) => JSON.parse(R.serializeWork(reg));
const sampleReg = (s) => R.sampleRegister(s, TODAY);
const mine = () => R.normalize({ name: "Mine", risks: [{ title: "t", likelihood: 4, impact: 2 }] });

// Loads risk.js again as a tool page would, with a stand-in workspace.
function loadWith(workspace) {
  const file = require.resolve("../src/risk.js");
  delete require.cache[file];
  global.AvinashWorkspace = workspace;
  try {
    return require(file);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
  }
}

test("outside a tool page the storage key is the one the tool always used", () => {
  assert.equal(R.STORAGE_KEY, KEY);
  assert.equal(R.BACKUP_KEY, `${KEY}.backup`);
});

test("on a tool page the storage key belongs to the page's project", () => {
  const M = loadWith({ key: (tool) => W.dataKey(tool, "p-abcd1234") });
  assert.equal(M.STORAGE_KEY, "avinashba.risk-register.v1.p-abcd1234");
  assert.equal(M.BACKUP_KEY, "avinashba.risk-register.v1.p-abcd1234.backup");
  // "My work" keeps the old key, so work saved before projects is in it.
  assert.equal(loadWith(W).STORAGE_KEY, KEY);
});

test("the workspace knows this tool by its global and core scripts", () => {
  const tool = W.toolById(R.TOOL_ID);
  assert.equal(tool.global, "Risk");
  assert.ok(tool.scripts.includes("src/risk.js"));
  assert.equal(typeof R.pack, "function");
});

test("workInfo gives the register's name and a short count", () => {
  assert.deepEqual(R.workInfo(sampleReg(SAMPLES[0])), { title: "Moving orders and accounts to the new system", summary: "6 risks, 1 critical, 2 high, 1 closed" });
  assert.deepEqual(R.workInfo(sampleReg(SAMPLES[1])), { title: "Moving the team to the new office", summary: "5 risks, 2 high, 1 closed" });
  assert.deepEqual(R.workInfo(R.templateRegister(TEMPLATES[0])), { title: "", summary: "6 risks, 6 not rated" });
  assert.deepEqual(R.workInfo(mine()), { title: "Mine", summary: "1 risk" });
  assert.deepEqual(R.workInfo(R.blankRegister()), { title: "", summary: "No risks yet" });
  assert.deepEqual(R.workInfo(null), { title: "", summary: "No risks yet" });
});

test("critical and high count open risks only, and the summary stays short", () => {
  const closedHigh = R.normalize({ risks: [{ title: "a", likelihood: 5, impact: 5, status: "closed" }, { title: "b", likelihood: 4, impact: 4 }] });
  assert.equal(R.workInfo(closedHigh).summary, "2 risks, 1 high, 1 closed");
  const risks = [];
  for (let i = 0; i < 200; i++) risks.push({ title: `r${i}`, likelihood: i % 3 ? 5 : null, impact: i % 3 === 1 ? 5 : 3, status: i % 2 ? "closed" : "open" });
  assert.ok(R.workInfo({ name: "n".repeat(500), risks }).summary.length <= 60);
});

test("pack gives every risk, ranked, with the checks, for every sample", () => {
  for (const s of SAMPLES) {
    const reg = sampleReg(s);
    const p = R.pack(stored(reg), TODAY);
    assert.ok(p, s.id);
    assert.equal(p.title, reg.name);
    const lines = p.markdown.split("\n");
    assert.match(lines[0], new RegExp(`^${reg.risks.length} risks: `), s.id);
    assert.ok(lines.includes(`| ${R.COLUMNS.join(" | ")} |`), s.id);
    assert.equal(lines.filter((l) => /^\| \d+ \|/.test(l)).length, reg.risks.length, s.id);
    assert.ok(lines.includes("### Checks"), s.id);
    // Only the subset the project pack reads: no top-level headings, HTML or links.
    assert.equal(lines.some((l) => /^#{1,2} /.test(l)), false, s.id);
    assert.equal(/<[a-z!/]/i.test(p.markdown), false, s.id);
    assert.equal(/\]\(/.test(p.markdown), false, s.id);
  }
});

test("pack works out overdue actions from the day it's given", () => {
  const p = R.pack(stored(sampleReg(SAMPLES[0])), TODAY);
  assert.match(p.markdown, /Supplier support ends early: the action is overdue/);
  const later = R.pack(stored(sampleReg(SAMPLES[0])), new Date(2026, 10, 1));
  assert.equal(/Supplier support ends early: the action is overdue/.test(later.markdown), false);
  assert.ok(R.pack(stored(sampleReg(SAMPLES[0]))));
  assert.ok(R.pack(stored(sampleReg(SAMPLES[0])), "not a date"));
});

test("pack escapes text that would read as formatting", () => {
  const reg = R.normalize({ name: "R", risks: [{ title: "A *b* | c", cause: "<script>x</script> [l](u)", likelihood: 2, impact: 2, owner: "`o`" }] });
  const p = R.pack(stored(reg), TODAY);
  assert.match(p.markdown, /A \\\*b\\\* \\\| c/);
  assert.match(p.markdown, /\\<script\\>x\\<\/script\\> \\\[l\\\]\(u\)/);
  assert.match(p.markdown, /\\`o\\`/);
});

test("pack returns null for empty or unusable work, and never throws", () => {
  const bad = [undefined, null, "", "garbage", 42, true, [], {}, { version: 1 }, { version: 2, register: { risks: [] } },
    { version: 1, register: { risks: "x" } }, { version: 1, register: [] }, stored(R.blankRegister()), stored({ name: "Only a name", risks: [] }),
    { get version() { throw new Error("boom"); } }];
  bad.forEach((v, i) => assert.equal(R.pack(v, TODAY), null, `value ${i}`));
});

test("pack caps huge saved work", () => {
  const risks = Array.from({ length: 5000 }, (_, i) => ({ title: `${"x".repeat(5000)} ${i}`, cause: "c".repeat(50000), likelihood: 3, impact: 3 }));
  const p = R.pack({ version: 1, register: { name: "Big", risks } }, TODAY);
  assert.ok(p);
  assert.equal(p.markdown.split("\n").filter((l) => /^\| \d+ \|/.test(l)).length, R.MAX_RISKS);
});

test("comment items are the risks, in register order", () => {
  const items = R.commentItems(sampleReg(SAMPLES[0]));
  assert.equal(items.length, 6);
  assert.deepEqual(items[0], { id: "risk:old data doesn't fit the new system", label: "Old data doesn't fit the new system", index: 0 });
  for (const x of items) assert.ok(x.id.length <= 200 && x.label.length > 0);
  assert.equal(new Set(items.map((x) => x.id)).size, items.length);
});

test("a risk keeps its comment id when it moves; untitled risks go by number", () => {
  const reg = R.normalize({ risks: [{ title: "First" }, { title: "" }, { title: "first" }, { title: "Third" }] });
  const items = R.commentItems(reg);
  assert.deepEqual(items.map((x) => x.id), ["risk:first", "risk-no:2", "risk:first~2", "risk:third"]);
  assert.equal(items[1].label, "Risk 2");
  const moved = R.commentItems(R.moveRisk(reg, 3, -1));
  assert.equal(moved.find((x) => x.id === "risk:third").index, 2);
  assert.deepEqual(R.commentItems(null), []);
});

test("a share link's register wins over a sample link and saved work, and isn't saved", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  const before = new Map(s.data);
  const shared = stored(sampleReg(SAMPLES[2]));
  const start = R.startingPoint("#sample=office-move", s, SAMPLES, DEF, TODAY, shared);
  assert.equal(start.from, "shared");
  assert.equal(start.sampleId, null);
  assert.equal(start.register.name, "Upgrading the finance system");
  assert.deepEqual(s.data, before);
});

test("a share link that doesn't hold a register is passed over", () => {
  const s = memoryStorage();
  R.saveWork(s, mine());
  for (const shared of [{ version: 1, work: { items: [] } }, ["a"], { version: 9, register: { risks: [] } }]) {
    assert.equal(R.startingPoint("", s, SAMPLES, DEF, TODAY, shared).from, "saved");
    assert.equal(R.startingPoint("#sample=office-move", s, SAMPLES, DEF, TODAY, shared).from, "link");
  }
  assert.equal(R.startingPoint("", memoryStorage(), SAMPLES, DEF, TODAY, null).from, "example");
});

test("a saved register that can't be read opens as an empty one, not the example", () => {
  const huge = JSON.stringify({ version: 1, register: { risks: "x".repeat(2e6) } });
  for (const raw of ["{not json", "garbage", "[]", "42", JSON.stringify({ version: 2, register: { risks: [] } }), huge]) {
    const start = R.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, DEF, TODAY);
    assert.equal(start.from, "damaged", raw.slice(0, 40));
    assert.deepEqual(start.register, R.blankRegister());
    assert.equal(start.sampleId, null);
  }
  assert.equal(R.startingPoint("", memoryStorage({ [KEY]: "" }), SAMPLES, DEF, TODAY).from, "example");
});

test("a huge saved register with the right shape is capped, not refused", () => {
  const risks = Array.from({ length: 1000 }, () => ({ title: "y".repeat(10000), cause: "z".repeat(10000), likelihood: 99, impact: "high", response: "nope", status: "nope" }));
  const start = R.startingPoint("", memoryStorage({ [KEY]: JSON.stringify({ version: 1, register: { name: "n".repeat(9999), risks } }) }), SAMPLES, DEF, TODAY);
  assert.equal(start.from, "saved");
  assert.equal(start.register.risks.length, R.MAX_RISKS);
  assert.equal(start.register.name.length, 200);
  const r = start.register.risks[0];
  assert.deepEqual([r.title.length, r.cause.length, r.likelihood, r.impact, r.response, r.status], [200, 1000, 3, 3, "", "open"]);
});

test("workFrom reads the stored shape only", () => {
  assert.deepEqual(R.workFrom(stored(mine())), mine());
  assert.equal(R.workFrom(mine()), null);
  assert.equal(R.workFrom(null), null);
  assert.equal(R.rawWork(null), null);
  assert.equal(R.rawWork(memoryStorage({ [KEY]: "abc" })), "abc");
});

test("the CSV and Markdown exports are unchanged by the pack's options", () => {
  const md = R.toMarkdown(sampleReg(SAMPLES[0]), "all", TODAY);
  assert.match(md, /^# Moving orders and accounts to the new system\n/);
  assert.match(md, /\n## Checks\n/);
});

test("the page has a Download PNG button by the other downloads and loads image.js before its own scripts", () => {
  const page = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "index.html"), "utf8");
  assert.match(page, /<button type="button" id="download">Download<\/button>\s*<button type="button" id="download-png">Download PNG<\/button>/);
  const srcs = [...page.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  const at = srcs.indexOf("../shared/image.js");
  assert.ok(at > 0 && srcs.slice(at + 1).every((s) => s.startsWith("src/")), srcs.join(", "));
  assert.ok(srcs.slice(0, at).every((s) => s.startsWith("../shared/")));
});
