// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// the note on My workspace, the things a comment can be about, the project
// pack, share links and saved work that can't be read.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Q = require("../src/interview.js");
const { SAMPLES } = require("../src/samples.js");
const WS = require("../../shared/workspace.js");

const KEY = "avinashba.interview-questions.v1";
const sample = (id) => Q.normalize(SAMPLES.find((s) => s.id === id).agenda);
const stored = (agenda) => JSON.parse(Q.serializeWork(agenda));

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

test("without the workspace the key is the one the tool always used", () => {
  assert.equal(Q.STORAGE_KEY, KEY);
  assert.equal(Q.BACKUP_KEY, `${KEY}.backup`);
});

test("with the workspace the key is the page's project's key, and the backup follows it", () => {
  const file = require.resolve("../src/interview.js");
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => WS.dataKey(tool, "p-abcd1234") };
  try {
    const R = require("../src/interview.js");
    assert.equal(R.STORAGE_KEY, "avinashba.interview-questions.v1.p-abcd1234");
    assert.equal(R.BACKUP_KEY, "avinashba.interview-questions.v1.p-abcd1234.backup");
    const st = memoryStorage();
    R.saveWork(st, sample("reporting-interview"));
    assert.deepEqual([...st.data.keys()], ["avinashba.interview-questions.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    require("../src/interview.js");
  }
});

test("the workspace lists the tool with this page's global and scripts", () => {
  const t = WS.toolById("interview-questions");
  assert.equal(t.global, "Interview");
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const own = [...html.matchAll(/<script src="(src\/[^"]+)"/g)].map((m) => m[1]).filter((s) => s !== "src/app.js");
  assert.deepEqual([...t.scripts], own);
});

// ---------------------------------------------------------------------------
// The note on My workspace

test("workSummary names the meeting and counts questions, in 60 characters or fewer", () => {
  assert.equal(Q.workSummary(Q.blankAgenda()), "No questions yet");
  assert.equal(Q.workSummary(null), "No questions yet");
  assert.equal(Q.workSummary(sample("returns-workshop")), "Requirements workshop: 11 questions, 4 with notes");
  assert.equal(Q.workSummary(sample("reporting-interview")), "Process walkthrough: 8 questions, 0 with notes");
  assert.equal(Q.workSummary({ title: "Kick-off", items: [] }), "Kickoff: no questions yet");
  const one = Q.addQuestion(Q.blankAgenda(), Q.QUESTIONS[0].id);
  assert.equal(Q.workSummary(one), "Kickoff: 1 question, 0 with notes");
  for (const m of Q.MEETINGS) {
    const many = Q.normalize({ meeting: m.id, items: Q.QUESTIONS.slice(0, 200).map((q) => ({ qid: q.id, notes: "x" })) });
    assert.ok(Q.workSummary(many).length <= 60, m.id);
  }
});

// ---------------------------------------------------------------------------
// Comments

test("commentItems lists each question and each line of its notes", () => {
  const a = sample("returns-workshop");
  const items = Q.commentItems(a);
  const noteLines = a.items.reduce((n, x) => n + x.notes.split("\n").filter((l) => l.trim()).length, 0);
  assert.equal(items.length, a.items.length + noteLines);
  assert.deepEqual(items[0], { id: "q:process-2", label: "Question 1 (asked): What starts the process? What tells you it's time to begin?", index: 0, line: -1 });
  assert.equal(items[1].label, "Question 1 note: A customer asks online or by phone. Returns from shops come in a weekly batch.");
  assert.equal(items[1].index, 0);
  assert.equal(items[1].line, 0);
  assert.ok(items[1].id.startsWith("q:process-2/note:"));
  const own = items.find((x) => x.label.startsWith("Question 5 (follow up later):"));
  assert.equal(own.id, "q:own:do we refund the delivery charge, and in which cases?");
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  for (const x of items) assert.ok(x.id.length <= 200 && x.label.length <= 200, x.id);
});

test("an item keeps its id when questions move, and a note line is found at its line", () => {
  const a = sample("returns-workshop");
  const moved = Q.moveItem(a, 0, 3);
  const q = Q.commentItems(moved).find((x) => x.id === "q:process-2");
  assert.equal(q.index, 3);
  const notes = Q.normalize({ items: [{ text: "Own question", notes: "first\n\n  \nsecond\nfirst" }] });
  const its = Q.commentItems(notes);
  assert.deepEqual(its.map((x) => [x.line, x.label]), [[-1, "Question 1: Own question"], [0, "Question 1 note: first"], [3, "Question 1 note: second"], [4, "Question 1 note: first"]]);
  assert.equal(its[3].id, `${its[1].id}#2`, "a repeated line gets its own id");
});

test("commentItems stops at 500 items", () => {
  const big = Q.normalize({ items: Q.QUESTIONS.slice(0, 200).map((q) => ({ qid: q.id, notes: "a\nb\nc\nd" })) });
  assert.equal(Q.commentItems(big).length, 500);
  assert.deepEqual(Q.commentItems(null), []);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack gives every sample a title and Markdown in the pack's subset", () => {
  for (const s of SAMPLES) {
    const a = Q.normalize(s.agenda);
    const p = Q.pack(stored(a));
    assert.ok(p, s.id);
    assert.equal(p.title, a.title);
    assert.doesNotMatch(p.markdown, /^#{1,2} /m, `${s.id}: no top-level headings`);
    assert.doesNotMatch(p.markdown, /^> /m, `${s.id}: no block quotes`);
    assert.doesNotMatch(p.markdown, /<[a-z/]/i, `${s.id}: no HTML`);
    assert.doesNotMatch(p.markdown, /\]\(|https?:/, `${s.id}: no links`);
    assert.match(p.markdown, /^### Questions$/m);
    assert.match(p.markdown, /^- \*\*Meeting:\*\* /m);
    assert.equal((p.markdown.match(/^\d+\. /gm) || []).length, a.items.length);
    const withNotes = a.items.filter((x) => x.notes.trim()).length;
    assert.equal((p.markdown.match(/^#### \d+\. /gm) || []).length, withNotes);
    if (withNotes) assert.match(p.markdown, /^### Notes and answers$/m);
  }
});

test("pack escapes what would turn into formatting", () => {
  const a = Q.normalize({ title: "Q3 *pilot*", items: [{ text: "Who owns field_name?", notes: "Ask *finance*\n`code` | pipe" }] });
  const p = Q.pack(Q.serializeWork(a));
  assert.equal(p.title, "Q3 *pilot*");
  assert.match(p.markdown, /^1\. Who owns field\\_name\? _\(Your own question\)_$/m);
  assert.match(p.markdown, /^- Ask \\\*finance\\\*$/m);
  assert.match(p.markdown, /^- \\`code\\` \\\| pipe$/m);
});

test("pack is null for empty work and for anything that isn't a saved agenda, and never throws", () => {
  const deep = {};
  let at = deep;
  for (let i = 0; i < 5000; i++) at = at.next = {};
  const bad = [
    undefined, null, "", "garbage", "{not json", 42, false, [], {}, deep,
    { version: 2, agenda: sample("reporting-interview") },
    { version: 1 },
    { version: 1, agenda: [] },
    { version: 1, agenda: { title: "x", items: "all" } },
    stored(Q.blankAgenda()),
    "x".repeat(5100000),
  ];
  for (const v of bad) assert.equal(Q.pack(v), null, typeof v === "string" ? v.slice(0, 20) : JSON.stringify(v && Object.keys(v)));
  const titled = Q.pack({ version: 1, agenda: { title: "Only a title", items: [] } });
  assert.match(titled.markdown, /_No questions yet\._/);
  const odd = Q.pack({ version: 1, agenda: { title: ["x"], minutes: "lots", items: [{ qid: "nope", text: 5, notes: ["a"] }, "nothing", null] } });
  assert.ok(odd, "odd values are cleaned, not refused");
});

test("pack works from the scripts the workspace loads, on the tool's global", () => {
  const context = vm.createContext({});
  context.self = context;
  const files = ["../../shared/workspace.js", ...WS.toolById("interview-questions").scripts.map((s) => `../${s}`)];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), context, { filename: f });
  const p = context.Interview.pack(stored(sample("invoice-walkthrough")));
  assert.equal(p.title, "Supplier invoice approval: how it works today");
  assert.match(p.markdown, /^### Notes and answers$/m);
});

// ---------------------------------------------------------------------------
// Share links, and saved work that can't be read

test("a share link's work wins over a sample link and saved work", () => {
  const st = memoryStorage();
  Q.saveWork(st, sample("reporting-interview"));
  const start = Q.startingPoint("#sample=returns-workshop", st, SAMPLES, "returns-workshop", stored(sample("invoice-walkthrough")));
  assert.equal(start.from, "shared");
  assert.equal(start.agenda.title, "Supplier invoice approval: how it works today");
  assert.equal(start.sampleId, null);
  assert.equal(Q.loadWork(st).title, sample("reporting-interview").title, "the saved work is left alone");
});

test("a share link without an agenda this tool can open falls through to the usual start", () => {
  const st = memoryStorage();
  Q.saveWork(st, sample("reporting-interview"));
  for (const shared of [{ version: 1 }, [], "agenda", { version: 1, agenda: { items: "x" } }]) {
    assert.equal(Q.startingPoint("", st, SAMPLES, "returns-workshop", shared).from, "saved");
    assert.equal(Q.startingPoint("#sample=invoice-walkthrough", st, SAMPLES, "returns-workshop", shared).from, "link");
  }
});

test("saved work that can't be read opens an empty agenda, says so, and never throws", () => {
  for (const raw of ["garbage", "{", "[]", "null", '"text"', JSON.stringify({ version: 1, agenda: { items: 3 } }), JSON.stringify({ version: 9, agenda: sample("reporting-interview") }), "x".repeat(5100000)]) {
    const st = memoryStorage({ [KEY]: raw });
    const start = Q.startingPoint("", st, SAMPLES, "returns-workshop");
    assert.equal(start.from, "damaged", raw.slice(0, 20));
    assert.deepEqual(start.agenda, Q.blankAgenda());
    assert.equal(st.data.has(KEY), false, "removed, as before");
  }
  assert.equal(Q.startingPoint("", memoryStorage({ [KEY]: " " }), SAMPLES, "returns-workshop").from, "example");
  assert.deepEqual(Q.readSaved(memoryStorage({ [KEY]: "{oops" })), { agenda: null, damaged: true });
  assert.deepEqual(Q.readSaved(null), { agenda: null, damaged: false });
});

// ---------------------------------------------------------------------------
// The page

const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page registers the project bar and tells it about every save", () => {
  assert.match(app, /W\.register\(TOOL, \{[\s\S]*items:[\s\S]*focusItem[\s\S]*goToItem\(item\.index, item\.line\)[\s\S]*isSample: \(\) => sampleOnScreen,[\s\S]*flush: flushSave,/);
  assert.match(app, /if \(Q\.saveWork\(storage, agenda\) && W\) W\.saved\(TOOL, \{ title: agenda\.title, summary: Q\.workSummary\(agenda\) \}\);/);
  assert.equal((app.match(/Q\.saveWork\(/g) || []).length, 1, "every save goes through saveNow");
});

test("a share link comes before a hand-off, and a hand-off before the usual start", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const handoff = app.indexOf('AvinashHandoff.receive("interview-questions")');
  const start = app.indexOf("Q.startingPoint(location.hash");
  assert.ok(share > -1 && handoff > share && start > handoff);
  assert.match(app, /This is a shared copy\. It isn't saved until you change it\./);
});
