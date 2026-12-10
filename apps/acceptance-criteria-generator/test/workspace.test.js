// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// what the project list says, the project pack, what a comment can be about,
// the story's ID and what the page opens with.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../src/criteria.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");
const Imp = require("../../shared/import.js");

const KEY = "avinashba.acceptance-criteria-generator.v1";
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

function memoryStorage(init) {
  const data = new Map(Object.entries(init || {}));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => void data.set(k, String(v)), removeItem: (k) => void data.delete(k) };
}

function assertPackMarkdown(md, label) {
  assert.equal(typeof md, "string", label);
  for (const line of md.split("\n")) {
    assert.doesNotMatch(line, /^#{1,2}\s/, `${label}: no # or ## heading: ${line}`);
    assert.doesNotMatch(line, /^#{5,}/, `${label}: ${line}`);
    assert.doesNotMatch(line, /^\s*>/, `${label}: no quote: ${line}`);
    assert.doesNotMatch(line, /^\s+[-*\d]/, `${label}: no nested list: ${line}`);
  }
  assert.doesNotMatch(md, /(^|[^\\])\]\(/, `${label}: no links`);
  assert.doesNotMatch(md, /(^|[^\\])</, `${label}: no raw HTML`);
}

const RETURN = "As a customer, I want to start a return within 30 days of delivery, so that I don't have to call us.";

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace the key is the one every earlier version used", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("with the workspace on the page the key is the page's project's, and the backup follows it", () => {
  const file = require.resolve("../src/storage.js");
  const cached = require.cache[file];
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    const fresh = require("../src/storage.js");
    assert.equal(fresh.STORAGE_KEY, "avinashba.acceptance-criteria-generator.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.acceptance-criteria-generator.v1.p-abcd1234.backup");
    const st = memoryStorage();
    fresh.saveWork(st, S.sampleWork(SAMPLES[0]));
    assert.deepEqual([...st.data.keys()], ["avinashba.acceptance-criteria-generator.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    if (cached) require.cache[file] = cached;
  }
});

// ---------------------------------------------------------------------------
// What saved() tells the project list

test("the summary names the story and counts scenarios and rules in plain words", () => {
  const w = S.sampleWork(SAMPLES.find((s) => s.id === "online-order"));
  assert.deepEqual(S.summary(w), { title: "Place an order", summary: "15 scenarios, 5 rules" });
  assert.deepEqual(S.summary({ ...w, id: "S-1" }), { title: "S-1 Place an order", summary: "15 scenarios, 5 rules" });
  assert.deepEqual(S.summary(C.blankWork()), { title: "", summary: "" });
  assert.deepEqual(S.summary({ story: { asA: "clerk", iWant: "to file" } }), { title: "File", summary: "A story, no scenarios yet" });
  assert.deepEqual(S.summary({ id: "S-4", rules: "One rule" }), { title: "S-4", summary: "1 rule" });
  for (const s of SAMPLES) assert.ok(S.summary(S.sampleWork(s)).summary.length <= 60, s.id);
});

test("the page tells the workspace after every save, and registers the project bar once", () => {
  assert.match(app, /if \(C\.saveWork\(storage, work\) && W\) W\.saved\(TOOL, C\.summary\(work\)\);/);
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /isSample: \(\) => sampleShowing, flush: flushSave/);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack() gives every sample's story, rules and scenarios in the pack's Markdown", () => {
  for (const s of SAMPLES) {
    const w = S.sampleWork(s);
    const p = S.pack(JSON.parse(S.serializeWork(w)));
    assert.ok(p, s.id);
    assert.equal(p.title, C.featureName(w.story));
    assertPackMarkdown(p.markdown, s.id);
    assert.match(p.markdown, /^### Story\n\nAs an? /, s.id);
    assert.match(p.markdown, /\n#### Rules\n\n- /, s.id);
    assert.equal((p.markdown.match(/^#### AC-\d+: /gm) || []).length, w.scenarios.length, s.id);
    assert.match(p.markdown, /^- \*\*Given\*\* /m, s.id);
    assert.deepEqual(S.pack(S.serializeWork(w)), p);
  }
});

test("pack() shows the story ID, and escapes typed text so it can't add markup or links", () => {
  const w = C.normalize({ id: "S-1", story: { asA: "customer", iWant: "to see <b>bold</b> [x](http://example.com)" }, rules: "# Not a heading\n- 1. Not a list", scenarios: [{ title: "**Big** _one_", steps: "Given a | b\nWhen c\nThen d" }, { title: "", steps: "" }] });
  const p = S.pack({ version: 1, work: w });
  assertPackMarkdown(p.markdown, "escaped");
  assert.equal(p.title, "S-1 See <b>bold</b> [x](http://example.com)");
  assert.match(p.markdown, /^### Story\n\nAs a customer, I want to see \\<b\\>bold\\<\/b\\> \\\[x\\\]\(http/);
  assert.match(p.markdown, /#### Rules\n\n- \\# Not a heading\n- \\1\. Not a list\n/);
  assert.match(p.markdown, /#### AC-1: \\\*\\\*Big\\\*\\\* \\_one\\_\n\n- \*\*Given\*\* a \\\| b\n/);
  assert.match(p.markdown, /#### AC-2: Untitled scenario\n\n_No steps yet\._\n$/);
});

test("pack() returns null for empty work and anything it can't read, and never throws", () => {
  const bad = [undefined, null, "", "{", "not json", 7, [], {}, { version: 2, work: {} }, { version: 1 }, { version: 1, work: [] },
    { version: 1, work: { story: {} } }, { version: 1, work: { scenarios: [] } }, { version: 1, work: C.blankWork() },
    JSON.stringify({ version: 1, work: { story: "x", scenarios: [] } })];
  for (const v of bad) assert.equal(S.pack(v), null, JSON.stringify(v));
  const tricky = { version: 1, work: { story: {}, scenarios: [] } };
  Object.defineProperty(tricky.work.story, "iWant", { get() { throw new Error("boom"); }, enumerable: true });
  assert.equal(S.pack(tricky), null);
  // Rules alone are work.
  assert.match(S.pack({ version: 1, work: { story: {}, rules: "Up to 5 files", scenarios: [] } }).markdown, /^### Story\n\n_No story yet\._\n\n#### Rules\n\n- Up to 5 files\n\n### Acceptance criteria\n\n_No scenarios yet\._\n$/);
});

test("pack() copes with a very large saved value", () => {
  const scenarios = Array.from({ length: 2000 }, (_, i) => ({ title: `Case ${i}`, steps: "Given a\nWhen b\nThen c" }));
  const p = S.pack({ version: 1, work: { story: { iWant: "x".repeat(100000) }, rules: "r\n".repeat(5000), scenarios } });
  assert.equal((p.markdown.match(/^#### AC-/gm) || []).length, 2000);
});

// ---------------------------------------------------------------------------
// What a comment can be about

test("comments can be about each rule and each scenario", () => {
  const w = S.sampleWork(SAMPLES.find((s) => s.id === "online-order"));
  const items = C.commentItems(w);
  assert.deepEqual(items.slice(0, 6).map((i) => i.id), ["rule-1", "rule-2", "rule-3", "rule-4", "rule-5", "AC-1"]);
  assert.equal(items[0].label, "Rule 1: Orders over $500 need approval");
  assert.equal(items[5].label, "AC-1: Place an order with valid details");
  assert.equal(items.length, 5 + w.scenarios.length);
  assert.deepEqual(C.itemTarget(w, "rule-2"), { rule: 1 });
  assert.deepEqual(C.itemTarget(w, "AC-3"), { scenario: 2 });
  assert.equal(C.itemTarget(w, "AC-99"), null);
  assert.equal(C.itemTarget(w, "rule-6"), null);
  assert.equal(C.itemTarget(w, "other"), null);
  // A blank line between rules doesn't count as a rule.
  assert.deepEqual(C.commentItems({ rules: "One\n\n- Two" }).map((i) => i.label), ["Rule 1: One", "Rule 2: Two"]);
  assert.deepEqual(C.commentItems(C.blankWork()), []);
  const long = C.commentItems({ scenarios: [{ title: "y".repeat(500), steps: "" }] })[0];
  assert.ok(long.label.length <= 200);
  assert.match(app, /const t = C\.itemTarget\(work, itemId\);/);
  assert.match(app, /select\(el, C\.ruleLineRanges\(el\.value\)\[t\.rule\]\);/);
  assert.match(app, /\$\(`sc-title-\$\{t\.scenario\}`\)/);
});

// ---------------------------------------------------------------------------
// The story's ID

test("a story from Story Checker keeps its ID in Story ID", () => {
  const SC = require("../../story-checker/src/exchange.js");
  const { parseStories } = require("../../story-checker/src/parse.js");
  const [story] = parseStories(`S-1: ${RETURN}\n- Opened earrings can't be returned`).stories;
  const p = SC.storyPayload(story, "acceptance-criteria-generator");
  const r = C.workFromStory(p.text, "jira", p.data);
  assert.equal(r.work.id, "S-1");
  assert.deepEqual(r.work.story, { asA: "customer", iWant: "to start a return within 30 days of delivery", soThat: "I don't have to call us" });
  assert.equal(r.work.rules, "Opened earrings can't be returned");
  // An ID in front of the pasted sentence, or of a title line.
  assert.equal(C.workFromStory(`S-2: ${RETURN}`).work.id, "S-2");
  assert.equal(C.workFromStory(`RET-12 Start a return\n${RETURN}`).work.id, "RET-12");
  assert.equal(C.workFromStory(`Start a return\n${RETURN}`).work.id, "");
  // data.id wins.
  assert.equal(C.workFromStory(`S-2: ${RETURN}`, "jira", { id: "PROJ-7" }).work.id, "PROJ-7");
  // A split from Story Splitter is a new story, with no ID.
  assert.equal(C.workFromStory(RETURN, "jira", { title: "Start a return" }).work.id, "");
  assert.equal(C.normalize({ id: "x".repeat(100) }).id.length, 40);
});

test("the ID goes back to Story Checker on the title line, where it's read as the key", () => {
  const { parseStories } = require("../../story-checker/src/parse.js");
  const SCX = require("../../story-checker/src/exchange.js");
  const w = C.workFromStory(`S-1: ${RETURN}`).work;
  const p = C.storyCheckerPayload(w);
  assert.equal(p.label, "S-1 Start a return within 30 days of delivery");
  assert.equal(p.text.split("\n")[0], "S-1 Start a return within 30 days of delivery");
  const [back] = parseStories(p.text).stories;
  assert.equal(back.key, "S-1");
  assert.equal(back.criteria.length, w.scenarios.length);
  // And Story Checker sends it on again as data.id.
  assert.equal(SCX.storyPayload(back, "story-splitter").data.id, "S-1");
  // No ID: the title line is the feature name, as before.
  assert.equal(C.storyCheckerText(C.normalize({ story: { asA: "clerk", iWant: "to file" } })), "File\nAs a clerk, I want to file.");
});

test("the exports show the ID: Markdown and copied headings, a Gherkin tag, a backlog label", () => {
  const w = C.workFromStory(`S-1: ${RETURN}`).work;
  assert.match(C.toMarkdown(w), /^# S-1 Start a return within 30 days of delivery\n/);
  assert.match(C.toGherkin(w), /^@S-1\nFeature: Start a return within 30 days of delivery\n/);
  assert.match(C.toHTML(w), /^<h2>S-1 Start a return within 30 days of delivery<\/h2>/);
  assert.match(C.toPlainText(w), /^S-1 Start a return within 30 days of delivery\n/);
  const jira = Imp.parseTable(C.toBacklogCSV(w, "jira")).rows;
  assert.deepEqual([jira[1][0], jira[1][4]], ["Start a return within 30 days of delivery", "S-1"]);
  const ado = Imp.parseTable(C.toBacklogCSV(w, "azure-devops")).rows;
  assert.equal(ado[1][5], "S-1");
  assert.match(html, /<label for="story-id">Story ID \(optional\)<\/label>/);
});

// ---------------------------------------------------------------------------
// What the page opens with

test("a share link holds the stored value: sharedWork reads it, and refuses anything else", () => {
  const stored = JSON.parse(S.serializeWork({ ...S.sampleWork(SAMPLES[0]), id: "S-3" }));
  assert.equal(S.sharedWork(stored).id, "S-3");
  for (const v of [null, "x", [], {}, { version: 2, work: { story: {}, scenarios: [] } }, { version: 1, work: { story: {} } }]) assert.equal(S.sharedWork(v), null);
});

test("saved work that can't be read opens an empty tool with a message, not the example", () => {
  for (const raw of ["{nope", JSON.stringify({ version: 2, work: {} }), JSON.stringify({ version: 1, work: { story: {} } }), "[]"]) {
    const p = S.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, "online-order");
    assert.equal(p.from, "unreadable", raw);
    assert.deepEqual(p.work, C.blankWork());
    assert.equal(p.sampleId, null);
  }
  assert.equal(S.startingPoint("", memoryStorage(), SAMPLES, "online-order").from, "example");
  assert.equal(S.startingPoint("#sample=password-reset", memoryStorage({ [KEY]: "{" }), SAMPLES, "online-order").from, "link");
  assert.match(app, /else if \(begin\.from === "unreadable"\) showNote\(NOTE\.unreadable\);/);
});

test("damaged saved work is noticed before anything reads it, since reading removes it", () => {
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: "{nope" })), true);
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: S.serializeWork(C.blankWork()) })), false);
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: " " })), false);
  assert.equal(S.isUnreadable(memoryStorage()), false);
  assert.equal(S.isUnreadable(null), false);
  const blocked = { getItem() { throw new Error("blocked"); } };
  assert.equal(S.isUnreadable(blocked), false);
  // The page asks first, and loads saved work only for a hand-off.
  const ask = app.indexOf("C.isUnreadable(storage)");
  assert.ok(ask > 0 && ask < app.indexOf("C.loadWork(storage)") && ask < app.indexOf("C.startingPoint("));
  assert.match(app, /const saved = story \? C\.loadWork\(storage\) \|\| C\.blankWork\(\) : null;/);
  assert.match(app, /if \(unreadable && begin\.from === "example"\) begin = \{ from: "unreadable"/);
});

test("a share link is read first, then a hand-off, then a sample link, saved work or the example", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const handoff = app.indexOf('H.receive("acceptance-criteria-generator")');
  const start = app.indexOf("C.startingPoint(");
  assert.ok(share > 0 && share < handoff && handoff < start);
  assert.match(app, /load\(sharedWork\);\s*showSample\(true\);\s*return;/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\."/);
  assert.match(app, /C\.workFromStory\(story\.text, saved\.backlog, story\.data\)/);
});
