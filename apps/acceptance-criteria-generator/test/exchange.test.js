// Run with: node --test
// Hand-offs to and from other tools, and the backlog CSV for Jira or Azure DevOps.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../src/criteria.js");
const St = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");
const Imp = require("../../shared/import.js");

const sample = (id) => St.sampleWork(SAMPLES.find((s) => s.id === id));
const RETURNS = sample("customer-returns");

// ---------------------------------------------------------------------------
// Sending to Story Checker

test("the story sentence is built from the three fields", () => {
  assert.equal(C.storySentence({ asA: "customer", iWant: "to return an item", soThat: "I get my money back" }), "As a customer, I want to return an item, so that I get my money back.");
  assert.equal(C.storySentence({ asA: "As an employee", iWant: "I want to submit a claim.", soThat: "so that I'm paid back." }), "As an employee, I want to submit a claim, so that I'm paid back.");
  assert.equal(C.storySentence({ asA: "", iWant: "to export", soThat: "" }), "As a [role], I want to export.");
  assert.equal(C.storySentence({ asA: "customer", iWant: "", soThat: "x" }), "");
});

test("Story Checker gets the title, the sentence and every scenario in the Markdown shape", () => {
  const p = C.storyCheckerPayload(RETURNS);
  assert.deepEqual(Object.keys(p), ["from", "to", "label", "format", "text", "data"]);
  assert.equal(p.from, "acceptance-criteria-generator");
  assert.equal(p.to, "story-checker");
  assert.equal(p.format, "stories");
  assert.equal(p.label, "Return an item");
  assert.deepEqual(p.data, { title: "Return an item" });
  const lines = p.text.split("\n");
  assert.deepEqual(lines.slice(0, 6), [
    "Return an item",
    "As a customer, I want to return an item, so that I get my money back within 5 working days after the item arrives back.",
    "",
    "Acceptance criteria:",
    "",
    "### AC-1: Return an item with valid details",
  ]);
  assert.equal(lines[6], "- **Given** a customer");
  assert.equal(lines.filter((l) => /^### AC-\d+: /.test(l)).length, RETURNS.scenarios.length);
  assert.ok(H.accept(JSON.stringify(H.make(p, 1000)), "story-checker", 2000));
});

test("Story Checker reads the hand-off as one story with every scenario named", () => {
  const SC = require("../../story-checker/src/exchange.js");
  const { parseStories } = require("../../story-checker/src/parse.js");
  const text = C.storyCheckerText(RETURNS);
  const stories = parseStories(text).stories;
  assert.equal(stories.length, 1);
  assert.equal(stories[0].title, "Return an item");
  assert.equal(stories[0].narrative.role.text, "customer");
  assert.deepEqual(stories[0].criteria.map((c) => c.name), RETURNS.scenarios.map((s) => s.title));
  assert.ok(stories[0].criteria.every((c) => c.style === "gwt" && c.gwt.given && c.gwt.when && c.gwt.then));
  // It's added after the stories already there.
  const merged = SC.mergeStories("As a clerk, I want x so that y.\n- It works\n", text);
  assert.equal(merged.added, 1);
  assert.equal(parseStories(merged.text).stories.length, 2);
});

test("with no I want there's nothing to send", () => {
  assert.equal(C.storyCheckerPayload(C.blankWork()), null);
  assert.equal(C.storyCheckerText({ story: { asA: "customer" }, scenarios: [{ title: "x", steps: "Given a\nWhen b\nThen c" }] }), "");
  // A story with no scenarios yet goes on its own.
  assert.equal(C.storyCheckerText({ story: { asA: "clerk", iWant: "to file" } }), "File\nAs a clerk, I want to file.");
});

// ---------------------------------------------------------------------------
// Receiving a story

test("a story with plain criteria comes in with the criteria as rules, and scenarios generated from them", () => {
  const r = C.workFromStory("As a customer, I want to return an item, so that I get my money back.\n- Refunds over $500 need approval from a returns desk agent\n- The return reason is required", "azure-devops");
  assert.deepEqual(r.work.story, { asA: "customer", iWant: "to return an item", soThat: "I get my money back" });
  assert.equal(r.work.rules, "Refunds over $500 need approval from a returns desk agent\nThe return reason is required");
  assert.equal(r.generated, true);
  assert.equal(r.scenarios, r.work.scenarios.length);
  assert.deepEqual(r.work.scenarios, C.normalize({ scenarios: C.generate(r.work.story, r.work.rules) }).scenarios);
  assert.ok(r.work.scenarios.some((s) => s.title === "Refund at $500.01 (just over)"));
  assert.equal(r.work.backlog, "azure-devops");
});

test("Given/When/Then scenarios from Story Checker come in as they are, named by their Scenario line", () => {
  const text = [
    "As a library member, I want to borrow an e-book so that I can read it at home.",
    "",
    "Scenario: Borrow a free copy",
    "Given the e-book has a free copy",
    "When I borrow it",
    "Then it is on my loans list",
    "",
    "Given no copy is free",
    "When I borrow it",
    "Then I can join the waiting list",
    "- Loans last three weeks",
  ].join("\n");
  const r = C.workFromStory(text);
  assert.equal(r.generated, false);
  assert.equal(r.scenarios, 2);
  assert.deepEqual(r.work.scenarios, [
    { title: "Borrow a free copy", kind: "rule", steps: "Given the e-book has a free copy\nWhen I borrow it\nThen it is on my loans list" },
    { title: "Scenario 2", kind: "rule", steps: "Given no copy is free\nWhen I borrow it\nThen I can join the waiting list" },
  ]);
  assert.equal(r.work.rules, "Loans last three weeks");
  assert.equal(r.work.backlog, "jira");
});

test("this tool's own Story Checker text reads back as the same story and scenarios", () => {
  const r = C.workFromStory(C.storyCheckerText(RETURNS));
  assert.deepEqual(r.work.story, RETURNS.story);
  assert.deepEqual(r.work.scenarios.map((s) => s.title), RETURNS.scenarios.map((s) => s.title));
  assert.deepEqual(r.work.scenarios.map((s) => s.steps), RETURNS.scenarios.map((s) => s.steps));
});

test("the payloads from Story Checker and Story Splitter both come in", () => {
  const SC = require("../../story-checker/src/exchange.js");
  const { parseStories } = require("../../story-checker/src/parse.js");
  const scStory = parseStories("Start a return\nAs a customer, I want to start a return online so that I don't have to phone the shop.\n- I pick a reason from a list\n- Opened earrings can't be returned").stories[0];
  const fromChecker = C.workFromStory(SC.storyPayload(scStory, "acceptance-criteria-generator").text);
  assert.equal(fromChecker.work.story.iWant, "to start a return online");
  assert.equal(fromChecker.work.rules, "I pick a reason from a list\nOpened earrings can't be returned");

  const Sp = require("../../story-splitter/src/splitter.js");
  const { SAMPLES: SPLITS } = require("../../story-splitter/src/samples.js");
  const work = Sp.normalize(SPLITS.find((s) => s.id === "customer-returns").work);
  const p = Sp.criteriaPayload(work, Sp.resolve(work).items[0].id);
  const fromSplitter = C.workFromStory(p.text);
  assert.deepEqual(fromSplitter.work.story, { asA: "customer", iWant: "to start a return", soThat: "I don't have to phone the shop" });
  assert.equal(fromSplitter.work.rules, "");
  assert.ok(fromSplitter.scenarios >= 3);
});

test("text that isn't a story still comes in, as the I want part", () => {
  const r = C.workFromStory("Export the returns report\n- One row per return");
  assert.deepEqual(r.work.story, { asA: "", iWant: "Export the returns report", soThat: "" });
  assert.equal(r.work.rules, "One row per return");
  assert.equal(C.workFromStory("  \n "), null);
  assert.equal(C.workFromStory(null), null);
  // A title line above the sentence is left out.
  assert.equal(C.workFromStory("Start a return\nAs a customer, I want to start a return.").work.story.asA, "customer");
});

// ---------------------------------------------------------------------------
// Backlog CSV

test("the Jira backlog CSV is one story with every scenario as a criterion on one line", () => {
  const { rows } = Imp.parseTable(C.toBacklogCSV(RETURNS, "jira"));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], ["Summary", "Issue Type", "Description", "Priority", "Labels", "Parent"]);
  assert.equal(rows[1][0], "Return an item");
  assert.equal(rows[1][1], "Story");
  const desc = rows[1][2].split("\n");
  assert.equal(desc[0], "As a customer, I want to return an item, so that I get my money back within 5 working days after the item arrives back.");
  assert.equal(desc[2], "Acceptance criteria:");
  assert.equal(desc[3], "- Return an item with valid details: Given a customer And every rule below is met When the customer tries to return an item Then the item is returned And a confirmation is shown And the goal is met: I get my money back within 5 working days after the item arrives back");
  assert.equal(desc.length, 3 + RETURNS.scenarios.length);
});

test("the Azure DevOps backlog CSV puts the scenarios in Acceptance Criteria, one per line", () => {
  const { rows } = Imp.parseTable(C.toBacklogCSV(RETURNS, "azure-devops"));
  assert.deepEqual(rows[0], ["Work Item Type", "Title", "Description", "Acceptance Criteria", "Priority", "Tags", "Parent"]);
  assert.deepEqual(rows[1].slice(0, 2), ["User Story", "Return an item"]);
  const criteria = rows[1][3].split("\n");
  assert.equal(criteria.length, RETURNS.scenarios.length);
  assert.equal(criteria[14], "Refund at $500.01 (just over): Given the refund amount is $500.01 When the customer tries to return an item Then the refund needs approval from a returns desk agent");
});

test("an untitled scenario is named by its number in the backlog", () => {
  const item = C.backlogItem({ story: { asA: "clerk", iWant: "to file" }, scenarios: [{ title: "", steps: "Given a\nWhen b\nThen c" }] });
  assert.deepEqual(item.criteria, ["AC-1: Given a When b Then c"]);
});

test("the backlog target is kept with the work, but on its own isn't work", () => {
  assert.equal(C.blankWork().backlog, "jira");
  assert.equal(C.normalize({ backlog: "azure-devops" }).backlog, "azure-devops");
  assert.equal(C.normalize({ backlog: "trello" }).backlog, "jira");
  assert.equal(St.isBlankWork({ backlog: "azure-devops" }), true);
  assert.equal(St.parseWork(St.serializeWork({ story: { iWant: "x" }, scenarios: [], backlog: "azure-devops" })).backlog, "azure-devops");
});

// ---------------------------------------------------------------------------
// Samples and the page

test("the customer returns sample uses the shared story line", () => {
  const s = SAMPLES.find((x) => x.id === "customer-returns");
  const all = [s.story.asA, s.story.iWant, s.story.soThat, s.rules].join("\n");
  for (const fact of ["within 30 days of delivery", "return reason is required", "damaged on arrival, the customer must add a photo", "damaged on arrival, the return is free", "$4.95 label fee, taken from the refund", "earrings and swimwear cannot be returned", "Refunds over $500 need approval from a returns desk agent", "original payment method", "within 5 working days after the item arrives back"]) {
    assert.ok(all.includes(fact), fact);
  }
  assert.equal(s.story.asA, "customer");
});

test("the expense claim sample is internal work with an approval limit", () => {
  const w = sample("expense-claim");
  assert.equal(w.story.asA, "employee");
  assert.deepEqual(w.scenarios.filter((x) => x.kind === "boundary").map((x) => x.title), ["Claim at $250.00 (the limit)"]);
});

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the export offers a backlog CSV for Jira or Azure DevOps, and a Next step box for Story Checker", () => {
  assert.match(html, /<option value="backlog">Backlog CSV for Jira or Azure DevOps<\/option>/);
  assert.match(html, /<select id="backlog-target">\s*<option value="jira">Jira<\/option>\s*<option value="azure-devops">Azure DevOps<\/option>/);
  const box = html.match(/<section class="handoff-box" id="next-step" aria-labelledby="next-step-title">[\s\S]*?<\/section>/)[0];
  assert.match(box, /<h3 class="handoff-title" id="next-step-title">Next step<\/h3>/);
  assert.match(box, /<button type="button" class="handoff-go" id="send-story-checker" aria-describedby="next-step-hint">Check it in Story Checker <span aria-hidden="true">→<\/span><\/button>/);
});

test("every id the page script uses exists, and hand-offs are read before a sample or saved work", () => {
  for (const [, id] of app.matchAll(/\$\("([\w-]+)"\)/g)) assert.match(html, new RegExp(`id="${id}"`), id);
  const at = app.indexOf('H.receive("acceptance-criteria-generator")');
  assert.ok(at > 0 && at < app.indexOf("C.startingPoint("));
});
