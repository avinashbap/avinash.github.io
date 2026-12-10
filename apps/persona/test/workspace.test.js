// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// the note on My workspace, the things a comment can be about, the project
// pack, share links and saved work that can't be read.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const P = require("../src/persona.js");
const { SAMPLES } = require("../src/samples.js");
const WS = require("../../shared/workspace.js");

const KEY = "avinashba.persona.v1";
const sample = (id) => SAMPLES.find((s) => s.id === id).set;
const stored = (set) => JSON.parse(P.serializeWork(set));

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
  assert.equal(P.STORAGE_KEY, KEY);
  assert.equal(P.BACKUP_KEY, `${KEY}.backup`);
});

test("with the workspace the key is the page's project's key, and the backup follows it", () => {
  const file = require.resolve("../src/persona.js");
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => WS.dataKey(tool, "p-abcd1234") };
  try {
    const R = require("../src/persona.js");
    assert.equal(R.STORAGE_KEY, "avinashba.persona.v1.p-abcd1234");
    assert.equal(R.BACKUP_KEY, "avinashba.persona.v1.p-abcd1234.backup");
    const st = memoryStorage();
    R.saveWork(st, sample("clinic-receptionist"));
    assert.deepEqual([...st.data.keys()], ["avinashba.persona.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    require("../src/persona.js");
  }
});

test("the workspace lists the tool with this page's global and scripts", () => {
  const t = WS.toolById("persona");
  assert.equal(t.global, "Persona");
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const own = [...html.matchAll(/<script src="(src\/[^"]+)"/g)].map((m) => m[1]).filter((s) => s !== "src/app.js");
  assert.deepEqual([...t.scripts], own);
});

// ---------------------------------------------------------------------------
// The note on My workspace

test("workSummary counts personas and checks in plain words, in 60 characters or fewer", () => {
  assert.equal(P.workSummary(P.blankSet()), "No personas yet");
  assert.equal(P.workSummary(null), "No personas yet");
  assert.equal(P.workSummary(sample("shopper-and-manager")), "2 personas, 2 warnings");
  assert.equal(P.workSummary(sample("clinic-receptionist")), "1 persona, 2 warnings");
  const unnamed = { name: "", personas: [{ label: "", basedOn: "x" }] };
  assert.match(P.workSummary(unnamed), /^1 persona, 1 problem, \d+ warnings$/);
  const done = { name: "", personas: [{ label: "Shopper", basedOn: "Interviews", goals: ["Save time"], says: ["a"], thinks: ["b"], does: ["c"], feels: ["d"] }] };
  assert.equal(P.workSummary(done), "1 persona, all checks pass");
  const full = { name: "", personas: Array.from({ length: 12 }, () => ({ label: "" })) };
  assert.ok(P.workSummary(full).length <= 60);
});

// ---------------------------------------------------------------------------
// Comments

test("commentItems lists each persona and each of its sections", () => {
  const items = P.commentItems(sample("shopper-and-manager"));
  assert.equal(items.length, 2 * (1 + P.SECTIONS.length));
  assert.equal(P.SECTIONS.length, 15);
  assert.deepEqual(items[0], { id: "persona:careful online shopper", label: "Careful online shopper", persona: 0, field: "label" });
  assert.deepEqual(items[1], { id: "persona:careful online shopper/role", label: "Careful online shopper: Role", persona: 0, field: "role" });
  assert.ok(items.some((x) => x.label === "Busy store manager: Goals" && x.persona === 1 && x.field === "goals"));
  assert.ok(items.some((x) => x.label === "Busy store manager: Thinks" && x.field === "thinks"));
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
});

test("an item keeps its id when personas move, and repeated names are told apart", () => {
  const set = sample("shopper-and-manager");
  const moved = P.movePersona(set, 0, 1);
  const goals = P.commentItems(moved).find((x) => x.id === "persona:careful online shopper/goals");
  assert.equal(goals.persona, 1);
  const twins = { name: "", personas: [{ label: "Clerk" }, { label: "clerk" }, { label: "" }] };
  const ids = P.commentItems(twins).filter((x) => x.field === "label").map((x) => x.id);
  assert.deepEqual(ids, ["persona:clerk", "persona:clerk#2", "persona:persona 3"]);
  assert.ok(P.commentItems(twins).length <= 500);
  assert.equal(P.commentItems({ name: "", personas: Array.from({ length: 30 }, () => ({})) }).length, 12 * 16, "twelve personas at most");
});

// ---------------------------------------------------------------------------
// The project pack

test("pack gives every sample a title and Markdown in the pack's subset", () => {
  for (const s of SAMPLES) {
    const p = P.pack(stored(s.set));
    assert.ok(p, s.id);
    assert.equal(p.title, s.set.name);
    assert.doesNotMatch(p.markdown, /^#{1,2} /m, `${s.id}: no top-level headings`);
    assert.doesNotMatch(p.markdown, /^> /m, `${s.id}: no block quotes`);
    assert.doesNotMatch(p.markdown, /<[a-z/]/i, `${s.id}: no HTML, not even <br>`);
    assert.doesNotMatch(p.markdown, /\]\(|https?:/, `${s.id}: no links`);
    for (const persona of s.set.personas) assert.match(p.markdown, new RegExp(`^### ${persona.label}$`, "m"));
    assert.match(p.markdown, /^#### Empathy map$/m);
    assert.match(p.markdown, /^\| Part \| Notes \|$/m);
    assert.match(p.markdown, /^\| Says \| .+ \|$/m);
    assert.ok(p.markdown.startsWith(`${P.workSummary(s.set)}.`));
  }
});

test("pack escapes what would turn into formatting or split a table cell", () => {
  const set = { name: "Q3 | web", personas: [{ label: "Power_user *beta*", basedOn: "x", says: ["a | b", "`code`"] }] };
  const p = P.pack(P.serializeWork(set));
  assert.equal(p.title, "Q3 | web");
  assert.match(p.markdown, /^### Power\\_user \\\*beta\\\*$/m);
  assert.match(p.markdown, /^\| Says \| a \\\| b; \\`code\\` \|$/m);
});

test("pack is null for empty work and for anything that isn't saved personas, and never throws", () => {
  const deep = {};
  let at = deep;
  for (let i = 0; i < 5000; i++) at = at.next = {};
  const bad = [
    undefined, null, "", "garbage", "{not json", 42, false, [], {}, deep,
    { version: 2, set: sample("clinic-receptionist") },
    { version: 1 },
    { version: 1, set: [] },
    { version: 1, set: { name: "x", personas: "all" } },
    { version: 1, set: { name: "", personas: [] } },
    stored(P.blankSet()),
    "x".repeat(5100000),
  ];
  for (const v of bad) assert.equal(P.pack(v), null, typeof v === "string" ? v.slice(0, 20) : JSON.stringify(v && Object.keys(v)));
  const odd = P.pack({ version: 1, set: { name: ["x"], personas: [{ label: 5, goals: "one\ntwo", says: [{}, null, 3] }, "nobody"] } });
  assert.ok(odd, "odd values are cleaned, not refused");
  assert.match(odd.markdown, /^- one$/m);
});

test("pack works from the scripts the workspace loads, on the tool's global", () => {
  const context = vm.createContext({});
  context.self = context;
  const files = ["../../shared/workspace.js", ...WS.toolById("persona").scripts.map((s) => `../${s}`)];
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, f), "utf8"), context, { filename: f });
  const p = context.Persona.pack(stored(sample("invoice-approval")));
  assert.equal(p.title, "Approving and paying supplier invoices");
  assert.match(p.markdown, /^### Budget holder$/m);
});

// ---------------------------------------------------------------------------
// Share links, and saved work that can't be read

test("a share link's work wins over a sample link and saved work", () => {
  const st = memoryStorage();
  P.saveWork(st, sample("clinic-receptionist"));
  const start = P.startingPoint("#sample=shopper-and-manager", st, SAMPLES, "shopper-and-manager", stored(sample("invoice-approval")));
  assert.equal(start.from, "shared");
  assert.equal(start.set.name, "Approving and paying supplier invoices");
  assert.equal(start.sampleId, null);
  assert.equal(P.loadWork(st).name, "Booking and changing appointments at a clinic", "the saved work is left alone");
});

test("a share link without personas this tool can open falls through to the usual start", () => {
  const st = memoryStorage();
  P.saveWork(st, sample("clinic-receptionist"));
  for (const shared of [{ version: 1 }, [], "set", { version: 1, set: { personas: "x" } }]) {
    assert.equal(P.startingPoint("", st, SAMPLES, "shopper-and-manager", shared).from, "saved");
    assert.equal(P.startingPoint("#sample=invoice-approval", st, SAMPLES, "shopper-and-manager", shared).from, "link");
  }
  assert.equal(P.startingPoint("", memoryStorage(), SAMPLES, "shopper-and-manager", null).from, "example");
});

test("saved work that can't be read opens one empty persona, says so, and never throws", () => {
  for (const raw of ["garbage", "{", "[]", "null", '"text"', JSON.stringify({ version: 1, set: { personas: 3 } }), JSON.stringify({ version: 9, set: sample("clinic-receptionist") }), "x".repeat(5100000)]) {
    const st = memoryStorage({ [KEY]: raw });
    const start = P.startingPoint("", st, SAMPLES, "shopper-and-manager");
    assert.equal(start.from, "damaged", raw.slice(0, 20));
    assert.deepEqual(start.set, P.blankSet());
    assert.equal(st.data.has(KEY), false, "removed, as before");
  }
  assert.equal(P.startingPoint("", memoryStorage({ [KEY]: "  " }), SAMPLES, "shopper-and-manager").from, "example");
  assert.deepEqual(P.readSaved(memoryStorage({ [KEY]: "{oops" })), { set: null, damaged: true });
  assert.deepEqual(P.readSaved(null), { set: null, damaged: false });
});

// ---------------------------------------------------------------------------
// The page

const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page registers the project bar and tells it about every save", () => {
  assert.match(app, /W\.register\(TOOL, \{[\s\S]*items:[\s\S]*focusItem[\s\S]*goTo\(item\.persona, item\.field, -1\)[\s\S]*isSample: \(\) => sampleOnScreen,[\s\S]*flush: flushSave,/);
  assert.match(app, /if \(P\.saveWork\(storage, set\) && W\) W\.saved\(TOOL, \{ title: set\.name, summary: P\.workSummary\(set\) \}\);/);
  assert.equal((app.match(/P\.saveWork\(/g) || []).length, 1, "every save goes through saveNow");
});

test("a share link is read before the usual start, and its copy says it isn't saved", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const start = app.indexOf("P.startingPoint(location.hash");
  assert.ok(share > -1 && start > share);
  assert.match(app, /This is a shared copy\. It isn't saved until you change it\./);
});
