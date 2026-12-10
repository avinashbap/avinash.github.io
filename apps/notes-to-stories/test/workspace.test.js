// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// what the project list says, the project pack, what a comment can be about,
// story IDs and what the page opens with.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const N = require("../src/notes.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");
const Imp = require("../../shared/import.js");

const KEY = "avinashba.notes-to-stories.v1";
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

function memoryStorage(init) {
  const data = new Map(Object.entries(init || {}));
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => void data.set(k, String(v)),
    removeItem: (k) => void data.delete(k),
  };
}

// Only the Markdown the project pack reads: ### and #### headings,
// paragraphs, lists, tables, bold, italic and code. No HTML, no links.
function assertPackMarkdown(md, label) {
  assert.equal(typeof md, "string", label);
  for (const line of md.split("\n")) {
    assert.doesNotMatch(line, /^#{1,2}\s/, `${label}: no # or ## heading: ${line}`);
    assert.doesNotMatch(line, /^#{5,}/, `${label}: ${line}`);
    assert.doesNotMatch(line, /^\s*>/, `${label}: no quote: ${line}`);
    assert.doesNotMatch(line, /^\s*- \[[ x]\]/, `${label}: no checkbox: ${line}`);
  }
  assert.doesNotMatch(md, /(^|[^\\])\]\(/, `${label}: no links`);
  assert.doesNotMatch(md, /(^|[^\\])</, `${label}: no raw HTML`);
}

const sampleItems = (s) => N.parseNotes(s.notes, N.parseRoles(s.roles));
const returns = SAMPLES.find((s) => s.id === "returns-workshop");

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
    assert.equal(fresh.STORAGE_KEY, "avinashba.notes-to-stories.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.notes-to-stories.v1.p-abcd1234.backup");
    const st = memoryStorage();
    fresh.saveWork(st, fresh.workFromSample(returns));
    assert.ok(st.data.has("avinashba.notes-to-stories.v1.p-abcd1234"));
    assert.ok(!st.data.has(KEY));
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    if (cached) require.cache[file] = cached;
  }
});

// ---------------------------------------------------------------------------
// What saved() tells the project list

test("the summary names the meeting and counts each kind of item in plain words", () => {
  const work = S.workFromSample(returns);
  assert.deepEqual(S.summary(work), { title: "Customer returns workshop", summary: "7 stories, 2 decisions, 3 action items, 2 questions" });
  assert.deepEqual(S.summary(S.blankWork()), { title: "", summary: "" });
  assert.deepEqual(S.summary({ title: "  Kick   off ", notes: "Customers need x", items: [] }), { title: "Kick off", summary: "Notes, not sorted yet" });
  const one = S.normalizeWork({ items: [{ type: "story", goal: "x" }, { type: "question", text: "Who?" }] });
  assert.equal(S.summary(one).summary, "1 story, 1 question");
});

test("the summary stays within 60 characters", () => {
  const items = [];
  for (const type of ["story", "decision", "action", "question"]) for (let i = 0; i < 1234; i++) items.push({ type, text: "x" });
  const text = N.summaryText(items);
  assert.ok(text.length <= 60, text);
  assert.match(text, /^1234 stories, 1234 decisions/);
});

test("the page tells the workspace after every save, and registers the project bar once", () => {
  assert.match(app, /if \(N\.saveWork\(storage, work\) && W\) W\.saved\(TOOL, N\.summary\(work\)\);/);
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /isSample: \(\) => sampleShowing/);
  assert.match(app, /flush: flushSave/);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack() gives every sample's stories and notes in the pack's Markdown", () => {
  for (const s of SAMPLES) {
    const stored = JSON.parse(S.serializeWork(S.workFromSample(s)));
    const p = S.pack(stored);
    assert.ok(p, s.id);
    assert.equal(p.title, s.title);
    assertPackMarkdown(p.markdown, s.id);
    const stories = sampleItems(s).filter((i) => i.type === "story");
    assert.match(p.markdown, /^### User stories\n\n- \*\*S-1\*\*: As /, s.id);
    assert.equal((p.markdown.match(/^- \*\*S-\d+\*\*: /gm) || []).length, stories.length, s.id);
    // The stored text works too.
    assert.deepEqual(S.pack(S.serializeWork(S.workFromSample(s))), p);
  }
});

test("pack() lists decisions, action items and questions, and counts the notes it leaves out", () => {
  const p = S.pack(JSON.parse(S.serializeWork(S.workFromSample(returns))));
  assert.match(p.markdown, /### Decisions\n\n- Damaged-on-arrival returns are free/);
  assert.match(p.markdown, /### Action items\n\n- \*\*Sam\*\*: update the returns policy page/);
  assert.match(p.markdown, /- \*\*\\\[owner\\\]\*\*: check how long we keep the damage photos/);
  assert.match(p.markdown, /### Open questions\n\n- Can a customer return part of an order\?/);
  assert.match(p.markdown, /_2 other notes left out\._\n$/);
  assert.doesNotMatch(p.markdown, /Coffee/);
});

test("pack() escapes pasted text, so it can't add markup or links", () => {
  const work = S.normalizeWork({ title: "<b>x</b>", items: [{ type: "decision", text: "Agreed: <img src=x> [here](http://example.com) **bold** | pipe" }] });
  const p = S.pack({ version: 1, work });
  assertPackMarkdown(p.markdown, "escaped");
  assert.match(p.markdown, /\\<img src=x\\>/);
  assert.match(p.markdown, /\\\*\\\*bold\\\*\\\* \\\| pipe/);
  assert.match(p.markdown, /\\\[here\\\]\(http/);
});

test("pack() returns null for empty work and anything it can't read, and never throws", () => {
  const bad = [undefined, null, "", "not json", "{", 42, true, [], [1, 2], {}, { version: 2, work: {} }, { version: 1 }, { version: 1, work: null },
    { version: 1, work: { items: "x" } }, { version: 1, work: { items: [null, 5, "x"] } }, JSON.stringify({ version: 1, work: { items: {} } })];
  for (const v of bad) assert.equal(S.pack(v), null, JSON.stringify(v));
  assert.equal(S.pack({ version: 1, work: S.blankWork() }), null);
  assert.equal(S.pack({ version: 1, work: { title: "Only a title", notes: " ", items: [] } }), null);
  const notesOnly = S.pack({ version: 1, work: { title: "", notes: "one\ntwo", items: [] } });
  assert.deepEqual(notesOnly, { title: "", markdown: "_2 lines of notes, not sorted into stories yet._\n" });
  const tricky = { version: 1, work: { items: [] } };
  Object.defineProperty(tricky.work, "title", { get() { throw new Error("boom"); }, enumerable: true });
  assert.equal(S.pack(tricky), null);
});

test("pack() copes with a very large saved value", () => {
  const items = [];
  for (let i = 0; i < 3000; i++) items.push({ type: "story", role: "customer", goal: `to do thing ${i}`, benefit: "" });
  const p = S.pack({ version: 1, work: { title: "Big", items } });
  assert.equal((p.markdown.match(/^- \*\*S-/gm) || []).length, 3000);
  assert.match(p.markdown, /\*\*S-3000\*\*/);
});

// ---------------------------------------------------------------------------
// What a comment can be about

test("comments can be about each story (by its ID), decision, action item and question", () => {
  const items = sampleItems(returns);
  const list = N.commentItems(items);
  assert.deepEqual(list.map((i) => i.id), ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7", "decision-1", "decision-2", "action-1", "action-2", "action-3", "question-1", "question-2"]);
  assert.equal(list[0].label, "S-1: As a customer, I want to start a return within 30 days of delivery, then send the item back, and then get my refund, so that I don't have to call us.");
  assert.equal(list.find((i) => i.id === "action-1").label, "Action item 1: Sam: update the returns policy page with the $4.95 label fee");
  assert.equal(list.find((i) => i.id === "question-2").label, "Open question 2: Exchange instead of refund: TBD");
  // Other notes aren't in any export, so there's nothing to comment on.
  assert.ok(!list.some((i) => /Coffee/.test(i.label)));
  for (const it of list) assert.equal(N.commentItems([N.itemFor(items, it.id)]).length, 1, it.id);
  assert.equal(N.itemFor(items, "S-3").goal, "to add a photo when an item is damaged on arrival");
  assert.equal(N.itemFor(items, "decision-2").type, "decision");
  assert.equal(N.itemFor(items, "S-99"), null);
  assert.equal(N.itemFor(items, "note-1"), null);
  assert.deepEqual(N.commentItems([]), []);
  assert.deepEqual(N.commentItems(null), []);
});

// ---------------------------------------------------------------------------
// Story IDs in every export and hand-off

test("stories are numbered S-1, S-2 … in the order they're listed", () => {
  const items = sampleItems(returns);
  const ids = N.storyIds(items);
  assert.deepEqual([...ids.values()], ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"]);
  assert.equal(N.storyId(12), "S-12");
  // Story Checker's issue-key pattern.
  for (const id of ids.values()) assert.match(id, /^[A-Z][A-Z0-9]*-\d+$/);
});

test("the backlog CSV carries each story's ID as its Jira label or Azure DevOps tag", () => {
  const items = sampleItems(returns);
  const jira = Imp.parseTable(N.toBacklogCSV(items, "jira")).rows;
  assert.deepEqual(jira.slice(1, 8).map((r) => r[4]), ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"]);
  assert.deepEqual(jira.slice(8).map((r) => r[4]), ["", "", ""]);
  const ado = Imp.parseTable(N.toBacklogCSV(items, "azure-devops")).rows;
  assert.deepEqual(ado.slice(1, 8).map((r) => r[5]), ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"]);
});

test("the hand-offs carry the IDs: S-1: lines for Story Checker, an ID column first for the map and prioritization", () => {
  const items = sampleItems(returns);
  const checker = N.handoffPayload("story-checker", items, "Returns");
  assert.match(checker.text, /^S-1: As a customer, I want to start a return/);
  assert.match(checker.text, /\n\nS-7: As a returns desk agent, I want to approve refunds over \$500, so that large refunds are checked\.$/);
  const map = Imp.parseTable(N.handoffPayload("story-map", items, "Returns").text).rows;
  assert.deepEqual(map[0], ["ID", "Activity", "Step", "Story", "Release"]);
  assert.deepEqual(map.slice(1).map((r) => r[0]), ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"]);
  const prio = Imp.parseTable(N.handoffPayload("prioritization", items, "Returns").text).rows;
  assert.deepEqual(prio[0], ["ID", "Item", "Notes"]);
  assert.deepEqual(prio[1].slice(0, 2), ["S-1", "Start a return within 30 days of delivery, then send the item back, and then get my refund"]);
});

test("Story Checker keeps each S- ID as the story's key", () => {
  const { parseStories } = require("../../story-checker/src/parse.js");
  const items = sampleItems(returns);
  const read = parseStories(N.storiesText(items)).stories;
  assert.deepEqual(read.map((s) => s.key), ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"]);
  const fromMarkdown = parseStories(N.toMarkdown(items, "Returns")).stories.filter((s) => s.narrative.role);
  assert.deepEqual(fromMarkdown.map((s) => s.key), ["S-1", "S-2", "S-3", "S-4", "S-5", "S-6", "S-7"]);
});

// ---------------------------------------------------------------------------
// What the page opens with

test("a share link holds the stored value: sharedWork reads it, and refuses anything else", () => {
  const stored = JSON.parse(S.serializeWork(S.workFromSample(returns)));
  const w = S.sharedWork(stored);
  assert.equal(w.title, "Customer returns workshop");
  assert.equal(w.items.length, sampleItems(returns).length);
  for (const v of [null, "x", [], {}, { version: 2, work: { items: [] } }, { version: 1, work: { items: "x" } }]) assert.equal(S.sharedWork(v), null);
});

test("saved work that can't be read opens an empty tool with a message, not the example", () => {
  for (const raw of ["{nope", JSON.stringify({ version: 2, work: {} }), JSON.stringify({ version: 1, work: { items: "x" } }), "[]"]) {
    const st = memoryStorage({ [KEY]: raw });
    const p = S.startingPoint("", st, SAMPLES, "returns-workshop");
    assert.equal(p.from, "unreadable", raw);
    assert.ok(S.isBlankWork(p.work), raw);
    assert.equal(p.sampleId, null);
  }
  // Nothing saved, or only blank text, is a first visit.
  assert.equal(S.startingPoint("", memoryStorage(), SAMPLES, "returns-workshop").from, "example");
  assert.equal(S.startingPoint("", memoryStorage({ [KEY]: "  " }), SAMPLES, "returns-workshop").from, "example");
  // A sample link still wins.
  assert.equal(S.startingPoint("#sample=booking-kickoff", memoryStorage({ [KEY]: "{nope" }), SAMPLES, "returns-workshop").from, "link");
  assert.match(app, /else if \(begin\.from === "unreadable"\) showNote\(NOTE\.unreadable\);/);
});

test("damaged saved work is noticed before anything reads it, since reading removes it", () => {
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: "{nope" })), true);
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: S.serializeWork(S.blankWork()) })), false);
  assert.equal(S.isUnreadable(memoryStorage({ [KEY]: " " })), false);
  assert.equal(S.isUnreadable(memoryStorage()), false);
  assert.equal(S.isUnreadable(null), false);
  assert.equal(S.isUnreadable({ getItem() { throw new Error("blocked"); } }), false);
  const ask = app.indexOf("N.isUnreadable(storage)");
  assert.ok(ask > 0 && ask < app.indexOf("N.savedWork(storage) || N.blankWork()") && ask < app.indexOf("N.startingPoint("));
  assert.match(app, /const base = notes \? N\.savedWork\(storage\) \|\| N\.blankWork\(\) : null;/);
  assert.match(app, /if \(unreadable && begin\.from === "example"\) begin = \{ from: "unreadable"/);
});

test("a share link is read first, then a hand-off, then a sample link, saved work or the example", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const handoff = app.indexOf('H.receive("notes-to-stories")');
  const start = app.indexOf("N.startingPoint(");
  assert.ok(share > 0 && share < handoff && handoff < start);
  assert.match(app, /if \(W && W\.hasShare\(\)\) \{\s*const shared = await W\.receiveShare\(TOOL\);/);
  // The shared copy is shown like a sample, with its own note.
  assert.match(app, /showSample\(true\);\s*return;/);
  assert.match(app, /shared: "This is a shared copy\. It isn't saved until you change it\."/);
});
