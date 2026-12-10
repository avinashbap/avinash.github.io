// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key
// for the page's project, the words on the project bar, the things a
// comment can be about, the project pack, reading shared or damaged work,
// story ids in pasted rows, and the size limits.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const T = require("../src/trace.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.traceability-matrix.v1";
const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).matrix);
const stored = (m) => JSON.parse(S.serializeWork(m));
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

function memoryStorage(items = {}) {
  const data = new Map(Object.entries(items));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// Loads the tool's core scripts as the page does, with or without the
// workspace loaded first, and returns the page's global.
function loadInPage(workspace) {
  const self = workspace ? { AvinashWorkspace: workspace } : {};
  const context = vm.createContext({ self });
  for (const file of ["trace.js", "samples.js", "storage.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "src", file), "utf8"), context, { filename: file });
  }
  return self.Trace;
}

// --- the storage key ---------------------------------------------------------

test("without the workspace the key is the one used before projects", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
  const page = loadInPage(null);
  assert.equal(page.STORAGE_KEY, KEY);
});

test("in the page the key comes from the workspace, for the page's project", () => {
  const asked = [];
  const page = loadInPage({ key: (t) => (asked.push(t), `avinashba.${t}.v1.p-abcd1234`) });
  assert.deepEqual(asked, ["traceability-matrix"]);
  assert.equal(page.STORAGE_KEY, "avinashba.traceability-matrix.v1.p-abcd1234");
  assert.equal(page.BACKUP_KEY, "avinashba.traceability-matrix.v1.p-abcd1234.backup");
  assert.equal(typeof page.pack, "function", "pack is on the global from a core script");
  assert.equal(typeof page.commentItems, "function");
  const s = memoryStorage();
  assert.equal(page.saveWork(s, sample("customer-account")), true);
  assert.deepEqual([...s.data.keys()], ["avinashba.traceability-matrix.v1.p-abcd1234"]);
});

// --- the summary on the project bar -----------------------------------------

test("summary counts requirements and gaps in a few words", () => {
  assert.equal(T.summary(sample("customer-account")), "5 requirements, 2 not covered");
  assert.equal(T.summary(sample("order-checkout")), "6 requirements, 2 not covered");
  assert.equal(T.summary(sample("expense-claims")), "6 requirements, 2 not covered");
  assert.equal(T.summary(T.blankMatrix()), "No requirements yet");
  assert.equal(T.summary({ ...T.blankMatrix(), items: { story: [{ id: "US-1", text: "x" }], test: [], design: [], release: [] } }), "No requirements yet, 1 item");
  const one = T.setLink(T.setLink(T.addEntry(T.addEntry(T.addEntry(T.blankMatrix(), "requirement", "r"), "story", "s"), "test", "t"), "REQ-1", "story", "US-1", true), "REQ-1", "test", "TC-1", true);
  assert.equal(T.summary(one), "1 requirement, all covered");
  for (const s of SAMPLES) assert.ok(T.summary(s.matrix).length <= 60);
  assert.equal(T.summary("garbage"), "No requirements yet", "never throws");
});

test("the page tells the workspace after every save, with the name and summary", () => {
  assert.match(app, /if \(T\.saveWork\(storage, matrix\) && W && typeof W\.saved === "function"\) \{\s*W\.saved\(TOOL_ID, \{ title: matrix\.name, summary: T\.summary\(matrix\) \}\);/);
  assert.match(app, /const TOOL_ID = "traceability-matrix";/);
});

// --- comments ----------------------------------------------------------------

test("comments can be about each requirement and each item that's switched on", () => {
  const items = T.commentItems(sample("customer-account"));
  assert.equal(items.length, 5 + 5 + 5);
  assert.deepEqual(items[0], { id: "req:REQ-1", label: "Requirement REQ-1: A customer can create an account with an email address.", target: "entry-requirement-0" });
  assert.deepEqual(items[5], { id: "story:US-1", label: "User story US-1: Sign up with email", target: "entry-story-0" });
  assert.deepEqual(items[10], { id: "test:TC-1", label: "Test TC-1: New account with a valid email", target: "entry-test-0" });
  assert.equal(new Set(items.map((i) => i.id)).size, items.length, "ids are unique");
  for (const it of items) assert.match(it.target, /^entry-(requirement|story|test|design|release)-\d+$/);

  const withExtras = T.commentItems(sample("order-checkout"));
  assert.ok(withExtras.some((i) => i.id === "design:DES-1" && i.label === "Design DES-1: Basket and payment screens"));
  assert.ok(withExtras.some((i) => i.id === "release:REL-2" && i.label === "Release REL-2: Second release"));
  const off = { ...sample("order-checkout"), extras: { design: false, release: false } };
  assert.ok(!T.commentItems(off).some((i) => /^(design|release):/.test(i.id)), "hidden kinds aren't offered");
  assert.deepEqual(T.commentItems("nonsense"), []);
});

test("a comment stays with its entry when the list is reordered; long text is cut", () => {
  const m = sample("customer-account");
  const moved = T.moveEntry(m, "requirement", "REQ-3", -1);
  const at = (list, id) => list.find((i) => i.id === id);
  assert.equal(at(T.commentItems(m), "req:REQ-3").target, "entry-requirement-2");
  assert.equal(at(T.commentItems(moved), "req:REQ-3").target, "entry-requirement-1");
  const long = T.setText(m, "requirement", "REQ-1", "word ".repeat(100));
  const label = at(T.commentItems(long), "req:REQ-1").label;
  assert.ok(label.length <= 160 && label.endsWith("…"));
  const bare = T.setText(m, "story", "US-1", "");
  assert.equal(at(T.commentItems(bare), "story:US-1").label, "User story US-1");
});

test("the page registers with the project bar and gives each entry field the id Go to uses", () => {
  assert.match(app, /W\.register\(TOOL_ID, \{\s*items: \(\) => T\.commentItems\(matrix\)\.map\(\(\{ id, label \}\) => \(\{ id, label \}\)\),\s*focusItem,\s*isSample: \(\) => sampleShowing,\s*flush: flushSave,\s*\}\)/);
  assert.match(app, /id: T\.entryFieldId\(kind, i\), class: "entry-text"/);
  assert.equal(T.entryFieldId("story", 3), "entry-story-3");
  assert.match(app, /function refreshBar\(\) \{\s*if \(bar\) bar\.refresh\(\);/);
});

// --- the project pack --------------------------------------------------------

test("pack gives every sample's name and a Markdown summary in the pack's subset", () => {
  for (const s of SAMPLES) {
    const p = S.pack(stored(T.normalize(s.matrix)));
    assert.ok(p, s.id);
    assert.equal(p.title, s.matrix.name);
    const md = p.markdown;
    assert.ok(md.startsWith(T.summaryLine(T.analyze(T.normalize(s.matrix)))), s.id);
    assert.doesNotMatch(md, /^#{1,2} /m, "no # or ## headings");
    assert.doesNotMatch(md, /^#{5,}/m);
    assert.doesNotMatch(md, /<[a-z/!]/i, "no HTML");
    assert.doesNotMatch(md, /\]\(/, "no links");
    assert.doesNotMatch(md, /^>/m, "no quotes");
    assert.match(md, /^\| Requirement ID \| Requirement \| User stories \| Tests /m);
    assert.match(md, /^### Gaps$/m);
    assert.match(md, /^### Requirements$/m);
    for (const r of s.matrix.requirements) assert.ok(md.includes(`- **${r.id}:**`), r.id);
  }
});

test("pack lists the gaps and every item with its text", () => {
  const md = S.pack(stored(sample("customer-account"))).markdown;
  assert.match(md, /^- \*\*No user story \(1\):\*\* REQ-4$/m);
  assert.match(md, /^- \*\*No test \(2\):\*\* REQ-3, REQ-4$/m);
  assert.match(md, /^- \*\*User stories that trace to no requirement \(1\):\*\* US-5$/m);
  assert.match(md, /^### User stories\n\n- \*\*US-1:\*\* Sign up with email$/m);
  assert.match(md, /^- \*\*TC-5:\*\* Old sign-up page redirects$/m);
  const designs = S.pack(stored(sample("order-checkout"))).markdown;
  assert.match(designs, /^- \*\*No design \(3\):\*\* REQ-12, REQ-14, REQ-15$/m);
  assert.match(designs, /^### Releases$/m);
});

test("pack escapes text so it shows as typed", () => {
  const m = T.normalize({
    name: "A | B",
    requirements: [{ id: "R_1", text: "Use *bold* and `code` | pipes \\ and <b>tags</b>" }],
    items: { story: [{ id: "S-1", text: "_under_" }] },
    links: [{ req: "R_1", kind: "story", item: "S-1" }],
  });
  const p = S.pack(stored(m));
  assert.equal(p.title, "A | B", "the title is plain text; the pack escapes it");
  assert.ok(p.markdown.includes("- **R\\_1:** Use \\*bold\\* and \\`code\\` \\| pipes \\\\ and <b>tags</b>"));
  assert.ok(p.markdown.includes("- **S-1:** \\_under\\_"));
  const covered = T.normalize({ ...m, items: { story: m.items.story, test: [{ id: "T-1", text: "" }] }, links: [...m.links, { req: "R_1", kind: "test", item: "T-1" }] });
  const md = S.pack(stored(covered)).markdown;
  assert.match(md, /^None: every requirement has a user story and a test/m);
  assert.match(md, /^- \*\*T-1\*\*$/m, "an item with no text is just its id");
});

test("pack is null for empty or unusable work, and never throws", () => {
  const huge = { version: 1, matrix: { requirements: new Array(200000).fill(0), items: {} } };
  const bigButTidy = { version: 1, matrix: { requirements: Array.from({ length: 2001 }, (_, i) => ({ id: `R-${i}`, text: "x" })), items: {} } };
  const tooManyLinks = { version: 1, matrix: { requirements: [{ id: "R-1" }], items: { story: [{ id: "S-1" }] }, links: new Array(50001).fill({ req: "R-1", kind: "story", item: "S-1" }) } };
  for (const bad of [null, undefined, "x", 42, true, [], {}, { version: 2, matrix: sample("customer-account") },
    { version: 1 }, { version: 1, matrix: [] }, { version: 1, matrix: { requirements: "x", items: {} } },
    { version: 1, matrix: { requirements: [], items: null } }, stored(T.blankMatrix()),
    { version: 1, matrix: { name: "Only a name", requirements: [], items: {} } },
    { version: 1, matrix: { requirements: [null, 1, "a", { id: "" }], items: { story: [[]] } } },
    huge, bigButTidy, tooManyLinks, new Array(100000)]) {
    assert.equal(S.pack(bad), null, JSON.stringify(bad && bad.matrix ? Object.keys(bad.matrix) : bad));
  }
  assert.equal(S.pack(stored(sample("customer-account")), "2026-12-10").title, "Customer account", "today is accepted and not needed");
  const itemsOnly = S.pack({ version: 1, matrix: { name: "", requirements: [], items: { test: [{ id: "TC-1", text: "Login" }] } } });
  assert.equal(itemsOnly.title, "");
  assert.match(itemsOnly.markdown, /^Add a requirement to see coverage\.\n\n\| /);
  assert.match(itemsOnly.markdown, /^- \*\*TC-1:\*\* Login$/m);
});

test("analyze gives the same links and orphans as linkedItems and linkedRequirements", () => {
  let seed = 7;
  const rand = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  const matrices = SAMPLES.map((s) => T.normalize(s.matrix));
  for (let t = 0; t < 20; t++) {
    const ids = (p, n) => Array.from({ length: n }, (_, i) => ({ id: `${p}-${i}`, text: "" }));
    const m = T.normalize({
      extras: { design: rand(2) === 1, release: rand(2) === 1 },
      requirements: ids("R", 1 + rand(8)),
      items: { story: ids("US", rand(6)), test: ids("TC", rand(6)), design: ids("D", rand(4)), release: ids("REL", rand(3)) },
    });
    for (let i = 0; i < 25; i++) {
      const k = T.KINDS[rand(4)];
      if (!m.items[k].length) continue;
      m.links.push({ req: m.requirements[rand(m.requirements.length)].id, kind: k, item: m.items[k][rand(m.items[k].length)].id });
    }
    matrices.push(T.normalize(m));
  }
  for (const m of matrices) {
    const a = T.analyze(m);
    for (const r of a.rows) {
      for (const k of T.KINDS) assert.deepEqual(r.linked[k], a.kinds.includes(k) ? T.linkedItems(m, r.id, k) : []);
    }
    for (const k of T.KINDS) {
      assert.deepEqual(a.orphans[k], a.kinds.includes(k) ? m.items[k].filter((i) => !T.linkedRequirements(m, k, i.id).length).map((i) => i.id) : []);
    }
  }
});

test("a large matrix within the limits is quick to sum up", () => {
  const n = 2000;
  const m = {
    version: 1,
    matrix: {
      requirements: Array.from({ length: n }, (_, i) => ({ id: `R-${i}`, text: `Requirement ${i}` })),
      items: { story: Array.from({ length: n }, (_, i) => ({ id: `S-${i}`, text: "" })), test: Array.from({ length: n }, (_, i) => ({ id: `T-${i}`, text: "" })) },
      links: Array.from({ length: n }, (_, i) => ({ req: `R-${i}`, kind: "story", item: `S-${i}` })),
    },
  };
  const t0 = Date.now();
  const p = S.pack(m);
  assert.ok(p);
  assert.ok(Date.now() - t0 < 5000, `took ${Date.now() - t0} ms`);
  assert.equal(T.summary(m.matrix), "2000 requirements, 2000 not covered");
});

// --- shared copies and damaged work ------------------------------------------

test("readShared takes a stored value from a link and refuses anything else", () => {
  const m = sample("order-checkout");
  assert.deepEqual(S.readShared(stored(m)), m);
  for (const bad of [null, undefined, "x", 7, [], {}, { version: 1 }, { version: 2, matrix: m }, { matrix: m }, { version: 1, matrix: { requirements: {}, items: {} } }]) {
    assert.equal(S.readShared(bad), null);
  }
  const dirty = S.readShared({ version: 1, matrix: { name: "  x  ", requirements: [{ id: " R-1 ", text: "<img src=x>" }, { id: "r-1" }], items: { story: "nope" }, links: [null, { req: "R-1", kind: "story", item: "nope" }] } });
  assert.deepEqual(dirty.requirements, [{ id: "R-1", text: "<img src=x>" }]);
  assert.deepEqual(dirty.items.story, []);
  assert.equal(dirty.name, "x");
});

test("saved work that can't be read opens the empty matrix, marked damaged", () => {
  for (const raw of ["{oops", "[]", "42", JSON.stringify({ version: 1, matrix: { requirements: "x" } }), JSON.stringify({ version: 9, matrix: sample("customer-account") }),
    JSON.stringify({ version: 1, matrix: { requirements: new Array(2001).fill({ id: "R" }), items: {} } })]) {
    const storage = memoryStorage({ [KEY]: raw });
    const start = S.startingPoint("", storage, SAMPLES, "customer-account");
    assert.equal(start.from, "damaged", raw.slice(0, 40));
    assert.deepEqual(start.matrix, T.normalize(T.blankMatrix()));
    assert.equal(start.sampleId, null);
  }
  const linked = S.startingPoint("#sample=order-checkout", memoryStorage({ [KEY]: "{oops" }), SAMPLES, "customer-account");
  assert.equal(linked.from, "link", "a sample link still wins");
  assert.equal(S.startingPoint("", memoryStorage(), SAMPLES, "customer-account").from, "example", "nothing saved is still a first visit");
});

test("the page opens a share link first, as a shared copy, and says when saved work is damaged", () => {
  const start = app.slice(app.indexOf("async function start()"));
  const share = start.indexOf("W.receiveShare(TOOL_ID)");
  const first = start.indexOf("T.startingPoint(location.hash");
  assert.ok(share > 0 && first > share, "the share link is looked at before the sample link and saved work");
  assert.match(start, /const m = T\.readShared\(shared\.data\);\s*if \(m\) \{\s*load\(m\);\s*showSample\("shared"\);\s*return;/);
  assert.match(start, /else if \(first\.from === "damaged"\) showNote\(NOTE\.damaged\);/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\."/);
  assert.match(app, /shared: "This shared copy is now your work\. Your earlier work is kept: Undo brings it back\."/);
  assert.ok(app.indexOf("W.register(TOOL_ID") < app.indexOf("start().finally"), "the bar is set up before the page starts");
});

// --- story ids in pasted rows -------------------------------------------------

test("story ids such as S-1 stay in the id, not the text", () => {
  const header = T.parseEntries("ID,Summary,Issue Type\r\nS-1,Reset a password,Story\r\nS-2,Close the account,Story\r\n", "story", []);
  assert.deepEqual(header.rows, [{ id: "S-1", text: "Reset a password", traces: [] }, { id: "S-2", text: "Close the account", traces: [] }]);
  const ado = T.parseEntries("ID,Work Item Type,Title\r\nS-1,User Story,Reset a password\r\n", "story", []);
  assert.deepEqual(ado.rows, [{ id: "S-1", text: "Reset a password", traces: [] }]);
  const lines = T.parseEntries("S-1: As a customer, I want to reset my password, so that I can sign in again\n\nS-2: As a customer, I want to close my account", "story", []);
  assert.deepEqual(lines.rows, [
    { id: "S-1", text: "As a customer, I want to reset my password, so that I can sign in again", traces: [] },
    { id: "S-2", text: "As a customer, I want to close my account", traces: [] },
  ]);
  const semis = T.parseEntries("S-3: As an agent; I want a queue", "story", []);
  assert.deepEqual(semis.rows, [{ id: "S-3", text: "As an agent; I want a queue", traces: [] }]);
  const r = T.importEntries(T.blankMatrix(), "story", lines);
  assert.deepEqual(r.matrix.items.story.map((x) => x.id), ["S-1", "S-2"]);
});

test("plain id and text columns read as before", () => {
  assert.deepEqual(T.parseEntries("REQ-1-A,Text one\nREQ-2,Text two", "requirement", []).rows, [
    { id: "REQ-1-A", text: "Text one", traces: [] },
    { id: "REQ-2", text: "Text two", traces: [] },
  ]);
  assert.deepEqual(T.parseEntries("US-1\tSign up: with email\tREQ-1", "story", []).rows, [{ id: "US-1", text: "Sign up: with email", traces: ["REQ-1"] }]);
  assert.equal(T.delimiterOf("a\tb,c"), "\t");
  assert.equal(T.delimiterOf("a;b;c,d"), ";");
  assert.equal(T.delimiterOf("one column"), null);
});

// --- the limits -----------------------------------------------------------------

test("a full list or matrix takes no more, and says how many didn't fit", () => {
  const full = T.normalize({ requirements: Array.from({ length: T.MAX_ENTRIES }, (_, i) => ({ id: `R-${i}`, text: "" })), items: {} });
  assert.equal(T.addEntry(full, "requirement", "one more").requirements.length, T.MAX_ENTRIES);
  const r = T.importEntries(full, "requirement", T.parseEntries("R-0,Changed\nNEW-1,Extra\nNEW-2,Extra", "requirement", full.requirements));
  assert.equal(r.matrix.requirements.length, T.MAX_ENTRIES);
  assert.equal(r.matrix.requirements[0].text, "Changed", "entries already there are still updated");
  assert.equal(r.added, 0);
  assert.ok(r.notes.includes("2 rows didn't fit: a list holds up to 2,000 entries."));
  assert.equal(T.tooBig(full), false);
  assert.equal(T.tooBig(T.addEntry(full, "story", "x")), false);
  assert.equal(T.tooBig({ requirements: new Array(T.MAX_ENTRIES + 1) }), true);
  assert.equal(T.tooBig({ items: { test: new Array(T.MAX_ENTRIES + 1) } }), true);
  assert.equal(T.tooBig({ links: new Array(T.MAX_LINKS + 1) }), true);
  assert.equal(T.tooBig(null), false);

  const table = "Requirement ID,Requirement,User stories\nR-0,,US-1\nR-NEW,Extra,US-2\n";
  const t = T.importMatrixTable(full, table);
  assert.equal(t.matrix.requirements.length, T.MAX_ENTRIES);
  assert.equal(t.full, 1, "the new requirement didn't fit");
  assert.deepEqual(t.matrix.items.story.map((x) => x.id), ["US-1", "US-2"], "its items still came in");
  assert.deepEqual(t.matrix.links, [{ req: "R-0", kind: "story", item: "US-1" }]);

  const links = T.normalize({ requirements: [{ id: "R-1" }], items: { story: [{ id: "S-1" }, { id: "S-2" }] }, links: [{ req: "R-1", kind: "story", item: "S-1" }] });
  links.links = new Array(T.MAX_LINKS).fill(links.links[0]);
  assert.equal(T.setLink(links, "R-1", "story", "S-2", true).links.length, T.MAX_LINKS);
});

test("normalize keeps its answers on a long list, and the first of each id", () => {
  const m = T.normalize({
    requirements: [{ id: "R-1", text: "first" }, { id: "r-1", text: "repeat" }, { id: " R-2 ", text: "two" }],
    items: { story: [{ id: "S-1" }, { id: "s-1" }] },
    links: [{ req: "r-1", kind: "story", item: "S-1" }, { req: "R-1", kind: "story", item: "s-1" }, { req: "R-2", kind: "story", item: "none" }, { req: "R-2", kind: "other", item: "S-1" }],
  });
  assert.deepEqual(m.requirements, [{ id: "R-1", text: "first" }, { id: "R-2", text: "two" }]);
  assert.deepEqual(m.items.story, [{ id: "S-1", text: "" }]);
  assert.deepEqual(m.links, [{ req: "R-1", kind: "story", item: "S-1" }]);
});
