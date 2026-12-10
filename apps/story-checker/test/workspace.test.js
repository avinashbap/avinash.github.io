// Run with: node --test
// Projects, sharing and comments (../shared/workspace.js): the storage key,
// what the project list says, the project pack, what a comment can be about,
// story keys from Notes to Stories and what the page opens with.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const State = require("../src/state.js");
const { parseStories } = require("../src/parse.js");
const { checkText, summaryText, keyedTitle, commentItems, storyForItem } = require("../src/check.js");
const X = require("../src/exchange.js");
const R = require("../src/report.js");
const { SAMPLES } = require("../src/samples.js");

const KEY = "avinashba.story-checker.v1";
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

function memoryStorage(items) {
  const map = new Map(Object.entries(items || {}));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

function assertPackMarkdown(md, label) {
  assert.equal(typeof md, "string", label);
  for (const line of md.split("\n")) {
    assert.doesNotMatch(line, /^#{1,2}\s/, `${label}: no # or ## heading: ${line}`);
    assert.doesNotMatch(line, /^#{5,}/, `${label}: ${line}`);
    assert.doesNotMatch(line, /^\s*>/, `${label}: no quote: ${line}`);
    assert.doesNotMatch(line, /^\s{2,}[-*\d]/, `${label}: no nested list: ${line}`);
  }
  assert.doesNotMatch(md, /(^|[^\\])\]\(/, `${label}: no links`);
  assert.doesNotMatch(md, /(^|[^\\])</, `${label}: no raw HTML`);
}

const NOTES_TEXT = [
  "S-1: As a customer, I want to start a return within 30 days of delivery, so that I don't have to call us.",
  "",
  "S-2: As a customer, I want to pick a reason from a list.",
  "",
  "S-3: As a returns desk agent, I want to approve refunds over $500, so that large refunds are checked.",
].join("\n");

// ---------------------------------------------------------------------------
// The storage key

test("without the workspace the key is the one every earlier version used", () => {
  assert.equal(State.STORAGE_KEY, KEY);
  assert.equal(State.BACKUP_KEY, `${KEY}.backup`);
});

test("with the workspace on the page the key is the page's project's, and the backup follows it", () => {
  const file = require.resolve("../src/state.js");
  const cached = require.cache[file];
  delete require.cache[file];
  global.AvinashWorkspace = { key: (tool) => `avinashba.${tool}.v1.p-abcd1234` };
  try {
    const fresh = require("../src/state.js");
    assert.equal(fresh.STORAGE_KEY, "avinashba.story-checker.v1.p-abcd1234");
    assert.equal(fresh.BACKUP_KEY, "avinashba.story-checker.v1.p-abcd1234.backup");
    const st = memoryStorage();
    fresh.saveWork(st, "As a clerk, I want x.");
    assert.deepEqual([...st.map.keys()], ["avinashba.story-checker.v1.p-abcd1234"]);
  } finally {
    delete global.AvinashWorkspace;
    delete require.cache[file];
    if (cached) require.cache[file] = cached;
  }
});

// ---------------------------------------------------------------------------
// What saved() tells the project list

test("the summary counts the stories and their verdicts in plain words", () => {
  assert.equal(summaryText(checkText(SAMPLES.find((s) => s.id === "customer-returns").text).summary), "4 stories: 3 need work, 1 needs rework");
  assert.equal(summaryText({ stories: 1, ready: 1, work: 0, rework: 0 }), "1 story: 1 ready");
  assert.equal(summaryText({ stories: 5, ready: 2, work: 1, rework: 2 }), "5 stories: 2 ready, 1 needs work, 2 need rework");
  assert.equal(summaryText(checkText("").summary), "");
  assert.equal(summaryText(null), "");
  const big = summaryText({ stories: 123456, ready: 12345, work: 12345, rework: 12345 });
  assert.ok(big.length <= 60, big);
});

test("the page tells the workspace after every save, with no title of its own, and registers the bar once", () => {
  assert.match(app, /if \(S\.saveWork\(store, input\.value\) && W\) \{/);
  assert.match(app, /W\.saved\(TOOL, \{ title: "", summary: S\.summaryText\(sum\) \}\);/);
  assert.equal((app.match(/W\.register\(/g) || []).length, 1);
  assert.match(app, /isSample: \(\) => sampleOn !== null/);
  assert.match(app, /flush: flushSave/);
});

// ---------------------------------------------------------------------------
// The project pack

test("pack() gives every sample's check in the pack's Markdown", () => {
  for (const s of SAMPLES) {
    const p = R.pack({ version: 1, text: s.text });
    assert.ok(p, s.id);
    assert.equal(p.title, "");
    assertPackMarkdown(p.markdown, s.id);
    const checked = checkText(s.text);
    assert.ok(p.markdown.startsWith(checked.summary.stories === 1 ? "1 story checked" : `${checked.summary.stories} stories checked`), s.id);
    assert.match(p.markdown, /\n\| Story \| Verdict \| Problems \| Worth a look \|\n\| --- \| --- \| --- \| --- \|\n/);
    assert.equal((p.markdown.match(/^#### Story \d+: /gm) || []).length, checked.stories.length, s.id);
    assert.deepEqual(R.pack(JSON.stringify({ version: 1, text: s.text })), p);
  }
});

test("pack() shows story keys, and escapes pasted text so it can't add markup or links", () => {
  const p = R.pack({ version: 1, text: `${NOTES_TEXT}\n\nPROJ-9 <b>Bold</b> | pipe [x](http://example.com)\nAs a clerk, I want *this* so that _that_.` });
  assertPackMarkdown(p.markdown, "escaped");
  assert.match(p.markdown, /\| 1\. S-1 Start a return within 30 days of delivery \|/);
  assert.match(p.markdown, /#### Story 1: S-1 Start a return within 30 days of delivery/);
  assert.match(p.markdown, /PROJ-9 \\<b\\>Bold\\<\/b\\> \\\| pipe \\\[x\\\]\(http:\/\/example\.com\)/);
  assert.match(p.markdown, /_As a clerk, I want \\\*this\\\* so that \\_that\\_\._/);
});

test("pack() returns null for no stories and anything it can't read, and never throws", () => {
  const bad = [undefined, null, "", "{", "not json", 42, [], {}, { version: 2, text: "As a x, I want y." }, { version: 1 }, { version: 1, text: 5 },
    { version: 1, text: "   \n " }, JSON.stringify({ version: 1, text: ["x"] })];
  for (const v of bad) assert.equal(R.pack(v), null, JSON.stringify(v));
  const tricky = { version: 1 };
  Object.defineProperty(tricky, "text", { get() { throw new Error("boom"); }, enumerable: true });
  assert.equal(R.pack(tricky), null);
});

test("pack() keeps a very large check readable: every story in the table, the first ones in full", () => {
  const text = Array.from({ length: 120 }, (_, i) => `S-${i + 1}: As a clerk, I want report ${i + 1} so that I can file it.`).join("\n\n");
  const p = R.pack({ version: 1, text });
  assert.equal((p.markdown.match(/^\| \d+\. /gm) || []).length, 120);
  assert.equal((p.markdown.match(/^#### Story /gm) || []).length, R.PACK_STORIES);
  assert.match(p.markdown, /_70 more stories are in the table above; Story Checker shows them all\._\n$/);
});

// ---------------------------------------------------------------------------
// Story keys and what a comment can be about

test("an S- ID from Notes to Stories is kept as the story's key, and shown with its title", () => {
  const stories = parseStories(NOTES_TEXT).stories;
  assert.deepEqual(stories.map((s) => s.key), ["S-1", "S-2", "S-3"]);
  assert.deepEqual(stories.map((s) => s.title), ["", "", ""]);
  assert.equal(stories[0].narrative.text, "As a customer, I want to start a return within 30 days of delivery, so that I don't have to call us.");
  assert.equal(keyedTitle(stories[0]), "S-1 Start a return within 30 days of delivery");
  // A key on the title line, as an import writes it, is the key too.
  const imported = parseStories("RET-12 Start a return\nAs a customer, I want x.").stories[0];
  assert.equal(imported.key, "RET-12");
  assert.equal(keyedTitle(imported), "RET-12 Start a return");
  assert.equal(parseStories("As a clerk, I want x.\n- AC-1: works").stories[0].key, "");
});

test("comments can be about each story, by its key when it has one", () => {
  const stories = parseStories(`${NOTES_TEXT}\n\nAs a clerk, I want a report.\n\nS-1: As a clerk, I want a copy.`).stories;
  const items = commentItems(stories);
  assert.deepEqual(items.map((i) => i.id), ["S-1", "S-2", "S-3", "story-4", "story-5"]);
  assert.deepEqual(items.map((i) => i.label), ["S-1 Start a return within 30 days of delivery", "S-2 Pick a reason from a list", "S-3 Approve refunds over $500", "A report", "S-1 A copy"]);
  assert.equal(storyForItem(stories, "S-3").number, 3);
  assert.equal(storyForItem(stories, "story-5").number, 5);
  assert.equal(storyForItem(stories, "S-9"), null);
  // A story added above keeps the comment with the right story.
  const moved = parseStories(`As a clerk, I want a new one.\n\n${NOTES_TEXT}`).stories;
  assert.equal(storyForItem(moved, "S-3").number, 4);
  assert.deepEqual(commentItems([]), []);
});

test("Split this story and Write criteria send the story's key as data.id, and the title without it", () => {
  const [s1] = parseStories(NOTES_TEXT).stories;
  const p = X.storyPayload(s1, "story-splitter");
  assert.deepEqual(Object.keys(p), ["from", "to", "label", "format", "text", "data"]);
  assert.equal(p.label, "S-1 Start a return within 30 days of delivery");
  assert.deepEqual(p.data, { title: "", notes: "", id: "S-1" });
  assert.equal(p.text, "As a customer, I want to start a return within 30 days of delivery, so that I don't have to call us.");
  const keyed = parseStories("RET-12 Start a return\nAs a customer, I want x.").stories[0];
  assert.deepEqual(X.storyPayload(keyed, "acceptance-criteria-generator").data, { title: "Start a return", notes: "", id: "RET-12" });
  const colon = parseStories("S-4: Start a return\nAs a customer, I want x.").stories[0];
  assert.deepEqual(X.storyPayload(colon, "story-splitter").data, { title: "Start a return", notes: "", id: "S-4" });
  // No key: no id.
  assert.deepEqual(X.storyPayload(parseStories("As a clerk, I want x.").stories[0], "story-splitter").data, { title: "", notes: "" });
});

test("the reports show the key with each story's title", () => {
  const checked = checkText(NOTES_TEXT);
  assert.match(R.toMarkdown(checked), /## Story 1: S-1 Start a return within 30 days of delivery/);
  assert.match(R.toPlainText(checked), /Story 3: S-3 Approve refunds over \$500/);
  assert.match(R.toHtml(checked), /<h2>Story 2: S-2 Pick a reason from a list<\/h2>/);
});

// ---------------------------------------------------------------------------
// What the page opens with

test("a share link holds the saved value: sharedText reads it, and refuses anything else", () => {
  assert.equal(State.sharedText({ version: 1, text: NOTES_TEXT }), NOTES_TEXT);
  assert.equal(State.sharedText({ version: 1, text: "" }), "");
  for (const v of [null, "x", [], {}, { version: 2, text: "x" }, { version: 1, text: 5 }]) assert.equal(State.sharedText(v), null);
});

test("saved stories that can't be read open an empty tool with a message, not the example", () => {
  for (const raw of ["{oops", JSON.stringify({ version: 2, text: "old" }), JSON.stringify({ version: 1 }), "[]"]) {
    const storage = memoryStorage({ [KEY]: raw });
    assert.deepEqual(State.startState({ hash: "", storage, samples: SAMPLES, defaultId: "online-shop" }), { from: "unreadable", text: "", note: "unreadable", sampleId: null }, raw);
  }
  assert.match(State.NOTES.unreadable, /couldn't be read/);
  assert.equal(State.startState({ hash: "", storage: memoryStorage({ [KEY]: " " }), samples: SAMPLES, defaultId: "online-shop" }).from, "example");
  assert.equal(State.startState({ hash: "#sample=library-loan", storage: memoryStorage({ [KEY]: "{" }), samples: SAMPLES }).from, "link");
});

test("damaged saved stories are noticed before anything reads them, since reading removes them", () => {
  assert.equal(State.isUnreadable(memoryStorage({ [KEY]: "{nope" })), true);
  assert.equal(State.isUnreadable(memoryStorage({ [KEY]: State.serialize("As a clerk, I want x.") })), false);
  assert.equal(State.isUnreadable(memoryStorage({ [KEY]: " " })), false);
  assert.equal(State.isUnreadable(memoryStorage()), false);
  assert.equal(State.isUnreadable(null), false);
  assert.equal(State.isUnreadable({ getItem() { throw new Error("blocked"); } }), false);
  const ask = app.indexOf("S.isUnreadable(store)");
  assert.ok(ask > 0 && ask < app.indexOf('H.receive("story-checker")') && ask < app.indexOf("S.startState("));
  assert.match(app, /if \(unreadable && begin\.from === "example"\) begin = \{ from: "unreadable"/);
});

test("a share link is read first, then a hand-off, then a sample link, saved work or the example", () => {
  const share = app.indexOf("W.receiveShare(TOOL)");
  const handoff = app.indexOf('H.receive("story-checker")');
  const start = app.indexOf("S.startState(");
  assert.ok(share > 0 && share < handoff && handoff < start);
  assert.match(app, /sampleOn = SHARED;\s*update\(\);\s*showNote\("shared"\);\s*return;/);
  assert.equal(State.NOTES.shared, "This is a shared copy. It isn't saved until you change it.");
});
