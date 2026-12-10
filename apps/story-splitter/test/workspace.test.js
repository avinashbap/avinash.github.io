// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// what the project list says, the project pack, what a comment can be about,
// the original story's ID and what the page opens with.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/splitter.js");
const { SAMPLES } = require("../src/samples.js");
const Imp = require("../../shared/import.js");

const KEY = "avinashba.story-splitter.v1";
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

const RETURNS = "As a customer, I want to start a return within 30 days of delivery, then send the item back, and then get my refund, so that I don't have to call us.";

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace the key is the one every earlier version used", () => {
  assert.equal(S.STORAGE_KEY, KEY);
  assert.equal(S.BACKUP_KEY, `${KEY}.backup`);
});

test("with the workspace on the page the key is the page's project's, and the backup follows it", () => {
  const file = require.resolve("../src/splitter.js");
  const cached = require.cache[file];
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    const fresh = require("../src/splitter.js");
    assert.equal(fresh.STORAGE_KEY, "avinashba.story-splitter.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.story-splitter.v1.p-abcd1234.backup");
    const st = memoryStorage();
    fresh.saveWork(st, SAMPLES[0].work);
    assert.deepEqual([...st.data.keys()], ["avinashba.story-splitter.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    if (cached) require.cache[file] = cached;
  }
});

// ---------------------------------------------------------------------------
// What saved() tells the project list

test("the summary names the story and counts the smaller stories in plain words", () => {
  assert.deepEqual(S.summary(SAMPLES.find((s) => s.id === "customer-returns").work), { title: "Customer returns", summary: "10 smaller stories, 10 kept" });
  const w = S.workFromStory(RETURNS, { id: "S-1", title: "Start a return" });
  assert.deepEqual(S.summary(w), { title: "S-1 Start a return", summary: "3 smaller stories, 3 kept" });
  assert.deepEqual(S.summary(S.setKeep(w, S.resolve(w).items[0].id, false)).summary, "3 smaller stories, 2 kept");
  assert.deepEqual(S.summary(S.blankWork()), { title: "", summary: "" });
  assert.equal(S.summary({ input: { story: "As a clerk, I want a report." } }).summary, "1 story, no splits found yet");
  for (const s of SAMPLES) assert.ok(S.summary(s.work).summary.length <= 60, s.id);
});

test("the page tells the workspace after every save, and registers the project bar once", () => {
  assert.match(app, /if \(S\.saveWork\(storage, work\) && W\) W\.saved\(TOOL, S\.summary\(work\)\);/);
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /isSample: \(\) => sampleShowing, flush: flushSave/);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack() gives every sample's original story and smaller stories in the pack's Markdown", () => {
  for (const s of SAMPLES) {
    const stored = JSON.parse(S.serializeWork(s.work));
    const p = S.pack(stored);
    assert.ok(p, s.id);
    assert.equal(p.title, S.summary(s.work).title);
    assertPackMarkdown(p.markdown, s.id);
    assert.match(p.markdown, /^### Original story\n\n/, s.id);
    const kept = S.resolve(s.work).items.filter((x) => x.keep).length;
    assert.match(p.markdown, new RegExp(`\\n### Smaller stories \\(${kept}\\)\\n\\n1\\. `), s.id);
    assert.equal((p.markdown.match(/^\d+\. /gm) || []).length, kept, s.id);
    assert.deepEqual(S.pack(S.serializeWork(s.work)), p);
  }
});

test("pack() shows the criteria, notes and dropped stories, with pasted text escaped, and the ID in its title", () => {
  let w = S.workFromStory(`${RETURNS}\n- Refunds go back to the card used.`, { id: "S-1", notes: "# Not a heading <b>x</b> [link](http://example.com)" });
  w = S.setKeep(w, S.resolve(w).items[2].id, false);
  const p = S.pack({ version: 1, work: w });
  assertPackMarkdown(p.markdown, "escaped");
  assert.equal(p.title, "S-1");
  assert.doesNotMatch(p.markdown, /Story ID/);
  assert.match(p.markdown, /#### Acceptance criteria\n\n- Refunds go back to the card used\.\n/);
  assert.match(p.markdown, /#### Notes\n\n\\# Not a heading \\<b\\>x\\<\/b\\> \\\[link\\\]\(http/);
  assert.match(p.markdown, /### Smaller stories \(2\)/);
  assert.match(p.markdown, /#### Dropped \(1\)\n\n- As a customer, I want to get my refund, so that I don't have to call us\. _\(Workflow steps\)_\n$/);
});

test("pack() returns null for empty work and anything it can't read, and never throws", () => {
  const bad = [undefined, null, "", "{", "not json", 0, [], {}, { version: 2, work: { input: {} } }, { version: 1 }, { version: 1, work: [] },
    { version: 1, work: { input: "x" } }, { version: 1, work: { input: {} } }, JSON.stringify({ version: 1, work: { input: null } })];
  for (const v of bad) assert.equal(S.pack(v), null, JSON.stringify(v));
  const tricky = { version: 1, work: { input: {} } };
  Object.defineProperty(tricky.work.input, "story", { get() { throw new Error("boom"); }, enumerable: true });
  assert.equal(S.pack(tricky), null);
  // Wrong types inside are cleaned, not trusted.
  const odd = S.pack({ version: 1, work: { input: { title: 5, story: RETURNS, criteria: ["x"] }, edits: "x", custom: [null, 3] } });
  assert.equal(odd.title, "5");
});

test("pack() copes with a very large saved value", () => {
  const custom = Array.from({ length: 500 }, (_, i) => ({ id: `c${i + 1}`, text: `As a clerk, I want report ${i}.`.repeat(200) }));
  const p = S.pack({ version: 1, work: { input: { story: RETURNS.repeat(100) }, custom } });
  assert.ok(p);
  // Only the first 50 of the person's own stories are kept, as when saving.
  assert.equal((p.markdown.match(/_\(Your own\)_/g) || []).length, S.MAX_CUSTOM);
});

// ---------------------------------------------------------------------------
// What a comment can be about

test("comments can be about the original story and each smaller story", () => {
  let w = S.workFromStory(RETURNS, { id: "S-1" });
  w = S.addCustom(w, "As a customer, I want to print a label.");
  const items = S.commentItems(w);
  assert.deepEqual(items.map((i) => i.id), ["original", "workflow:0-start-a-return-within-30-days-of-delivery", "workflow:1-send-the-item-back", "workflow:2-get-my-refund", "c1"]);
  assert.equal(items[0].label, "Original story: S-1 Start a return within 30 days of delivery");
  assert.equal(items[2].label, "Story 2: As a customer, I want to send the item back, so that I don't have to call us.");
  assert.equal(items[4].label, "Story 4: As a customer, I want to print a label.");
  for (const it of items) assert.ok(it.id.length <= 200 && it.label.length <= 200);
  assert.equal(S.itemPosition(w, "original"), 0);
  assert.equal(S.itemPosition(w, "workflow:2-get-my-refund"), 3);
  assert.equal(S.itemPosition(w, "c1"), 4);
  assert.equal(S.itemPosition(w, "gone"), -1);
  // A dropped story says so.
  const dropped = S.setKeep(w, "workflow:2-get-my-refund", false);
  assert.match(S.commentItems(dropped)[3].label, / \(dropped\)$/);
  assert.deepEqual(S.commentItems(S.blankWork()), []);
  assert.match(app, /const at = S\.itemPosition\(work, itemId\);\s*if \(at === 0\) goTo\("story"\);\s*else if \(at > 0\) goTo\(`split-\$\{at\}`\);/);
});

// ---------------------------------------------------------------------------
// The original story's ID

test("a story from Story Checker keeps its ID (data.id), and so does one with the ID in front", () => {
  const SC = require("../../story-checker/src/exchange.js");
  const { parseStories } = require("../../story-checker/src/parse.js");
  const [story] = parseStories(`S-1: ${RETURNS}\n- Refunds go back to the card used.`).stories;
  const p = SC.storyPayload(story, "story-splitter");
  assert.equal(p.data.id, "S-1");
  const w = S.workFromStory(p.text, p.data, "jira");
  assert.equal(w.input.id, "S-1");
  assert.equal(w.input.story, RETURNS);
  assert.equal(w.input.title, "");
  // Pasted with the ID in front of the sentence, or of a title line.
  const lead = S.workFromStory(`S-2: ${RETURNS}`, {});
  assert.deepEqual([lead.input.id, lead.input.story], ["S-2", RETURNS]);
  const titled = S.workFromStory(`RET-12 Start a return\n${RETURNS}`, {});
  assert.deepEqual([titled.input.id, titled.input.title, titled.input.story], ["RET-12", "Start a return", RETURNS]);
  // data.id wins, and a sentence that only looks like a key is left alone.
  assert.equal(S.workFromStory(`S-2: ${RETURNS}`, { id: "PROJ-7" }).input.id, "PROJ-7");
  assert.equal(S.workFromStory("As a clerk, I want x.", {}).input.id, "");
  assert.equal(S.normalize({ input: { id: `  S-9 ${"x".repeat(80)}` } }).input.id.length, 40);
});

test("the backlog CSV names the parent by its ID, then its name", () => {
  const w = S.workFromStory(RETURNS, { id: "S-1" });
  assert.equal(S.parentName(w), "S-1 Start a return within 30 days of delivery");
  const jira = Imp.parseTable(S.toBacklogCSV(w, "jira")).rows;
  assert.equal(jira[0][5], "Parent");
  assert.deepEqual(jira.slice(1).map((r) => r[5]), Array(3).fill("S-1 Start a return within 30 days of delivery"));
  const ado = Imp.parseTable(S.toBacklogCSV(w, "azure-devops")).rows;
  assert.deepEqual(ado.slice(1).map((r) => r[6]), Array(3).fill("S-1 Start a return within 30 days of delivery"));
  // With a short name of its own.
  assert.equal(S.parentName(S.normalize({ input: { id: "S-1", title: "Start a return", story: RETURNS } })), "S-1 Start a return");
  // No ID: the name, as before. An ID and nothing else: the ID.
  assert.equal(S.parentName(S.normalize({ input: { story: RETURNS } })), "Start a return within 30 days of delivery");
  assert.equal(S.parentName(S.normalize({ input: { id: "S-1" } })), "S-1");
});

test("the hand-off to User Story Map names the parent ID as the activity", () => {
  const w = S.workFromStory(RETURNS, { id: "S-1", title: "Start a return" });
  const p = S.storyMapPayload(w);
  assert.equal(p.label, "3 smaller stories from S-1 Start a return");
  const rows = Imp.parseTable(p.text).rows;
  assert.deepEqual(rows[0], ["Activity", "Step", "Story", "Release"]);
  assert.deepEqual(rows.slice(1).map((r) => r[0]), Array(3).fill("S-1 Start a return"));
  assert.deepEqual(rows.slice(1).map((r) => r[2]), ["Start a return within 30 days of delivery", "Send the item back", "Get my refund"]);
});

test("the Markdown export and copied table show the story ID", () => {
  const w = S.workFromStory(RETURNS, { id: "S-1" });
  assert.match(S.toMarkdown(w), /## Original story\n\nStory ID: S-1\n\n> As a customer/);
  assert.match(S.toHTML(w), /<strong>Original story S-1:<\/strong>/);
  assert.match(html, /<label for="story-id">Story ID \(optional\)<\/label>/);
  assert.match(app, /id: "story-id"/);
});

// ---------------------------------------------------------------------------
// What the page opens with

test("a share link holds the saved value: sharedWork reads it, and refuses anything else", () => {
  const stored = JSON.parse(S.serializeWork(S.workFromStory(RETURNS, { id: "S-1" })));
  assert.equal(S.sharedWork(stored).input.id, "S-1");
  for (const v of [null, "x", [], {}, { version: 2, work: { input: {} } }, { version: 1, work: { input: "x" } }]) assert.equal(S.sharedWork(v), null);
});

test("saved work that can't be read opens an empty story with a message, not the example", () => {
  for (const raw of ["{nope", JSON.stringify({ version: 2, work: { input: {} } }), JSON.stringify({ version: 1, work: {} }), "[]"]) {
    const p = S.startingPoint("", memoryStorage({ [KEY]: raw }), SAMPLES, "online-checkout");
    assert.equal(p.from, "unreadable", raw);
    assert.ok(S.isBlankWork(p.work));
    assert.equal(p.sampleId, null);
  }
  assert.equal(S.startingPoint("", memoryStorage(), SAMPLES, "online-checkout").from, "example");
  assert.equal(S.startingPoint("#sample=expense-claims", memoryStorage({ [KEY]: "{" }), SAMPLES, "online-checkout").from, "link");
  assert.match(app, /else if \(begin\.from === "unreadable"\) showNote\(NOTE\.unreadable, false\);/);
});

test("damaged saved work is noticed before anything reads it, since reading removes it", () => {
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: "{nope" })), true);
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: S.serializeWork(S.blankWork()) })), false);
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: " " })), false);
  assert.equal(S.isUnreadable(memoryStorage()), false);
  assert.equal(S.isUnreadable(null), false);
  assert.equal(S.isUnreadable({ getItem() { throw new Error("blocked"); } }), false);
  const ask = app.indexOf("S.isUnreadable(storage)");
  assert.ok(ask > 0 && ask < app.indexOf("S.loadWork(storage)") && ask < app.indexOf("S.startingPoint("));
  assert.match(app, /const saved = story \? S\.loadWork\(storage\) \|\| S\.blankWork\(\) : null;/);
  assert.match(app, /if \(unreadable && begin\.from === "example"\) begin = \{ from: "unreadable"/);
});

test("a share link is read first, then a hand-off, then a sample link, saved work or the example", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const handoff = app.indexOf('H.receive("story-splitter")');
  const start = app.indexOf("S.startingPoint(");
  assert.ok(share > 0 && share < handoff && handoff < start);
  assert.match(app, /load\(sharedWork\);\s*showSample\(true\);\s*return;/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\."/);
});
