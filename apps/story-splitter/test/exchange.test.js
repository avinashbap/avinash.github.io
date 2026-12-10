// Run with: node --test
// Hand-offs to and from other tools, and the backlog CSV for Jira or Azure DevOps.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/splitter.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");
const Imp = require("../../shared/import.js");

const sample = (id) => S.normalize(SAMPLES.find((s) => s.id === id).work);
const RETURNS = sample("customer-returns");

// ---------------------------------------------------------------------------
// Receiving a story

test("a story from Story Checker becomes the story, its criteria and its title", () => {
  const w = S.workFromStory("As a customer, I want to start a return, so that I don't have to phone the shop.\n- I can start a return within 30 days of delivery.\n- Opened earrings can't be returned.", { title: "Start a return", notes: "Ask about gift returns." }, "azure-devops");
  assert.deepEqual(w.input, {
    title: "Start a return",
    id: "",
    story: "As a customer, I want to start a return, so that I don't have to phone the shop.",
    criteria: "I can start a return within 30 days of delivery.\nOpened earrings can't be returned.",
    notes: "Ask about gift returns.",
  });
  assert.deepEqual(w.edits, {});
  assert.deepEqual(w.custom, []);
  assert.equal(w.backlog, "azure-devops");
});

test("Story Checker's own payload for a card reads back as the same story", () => {
  const SC = require("../../story-checker/src/exchange.js");
  const { parseStories } = require("../../story-checker/src/parse.js");
  const text = "Weekly payment run\nAs a finance clerk, I want to schedule the weekly payment run and send remittance emails so that suppliers are paid on time.\n- Payments go out every Friday.\n\nNotes:\nCheck the cut-off with the bank.";
  const story = parseStories(text).stories[0];
  const p = SC.storyPayload(story, "story-splitter");
  const w = S.workFromStory(p.text, p.data);
  assert.equal(w.input.title, "Weekly payment run");
  assert.equal(w.input.story, "As a finance clerk, I want to schedule the weekly payment run and send remittance emails so that suppliers are paid on time.");
  assert.equal(w.input.criteria, "Payments go out every Friday.");
  assert.equal(w.input.notes, "Check the cut-off with the bank.");
  assert.equal(S.parseStory(w.input.story).ok, true);
});

test("Given/When/Then scenarios come in one line per step, and a title line above the sentence is the title", () => {
  const w = S.workFromStory("Refund approval\nAs a returns desk agent, I want to approve refunds over $500 so that large refunds are checked.\n\nScenario: Over the limit\nGiven a refund of $600\nWhen I open it\nThen I can approve or reject it\n\nAcceptance criteria:\n- **Given** x", {});
  assert.equal(w.input.title, "Refund approval");
  assert.equal(w.input.story, "As a returns desk agent, I want to approve refunds over $500 so that large refunds are checked.");
  assert.deepEqual(w.input.criteria.split("\n"), ["Scenario: Over the limit", "Given a refund of $600", "When I open it", "Then I can approve or reject it", "Given x"]);
  assert.equal(S.isGherkin(S.splitLines(w.input.criteria)), true);
});

test("a story sent with nothing in it brings nothing in", () => {
  assert.equal(S.workFromStory("  \n\n", {}), null);
  assert.equal(S.workFromStory(null, null), null);
  assert.equal(S.workFromStory("As a clerk, I want x.", null).backlog, "jira");
});

// ---------------------------------------------------------------------------
// Sending

test("Write criteria sends one kept story to Acceptance Criteria Generator", () => {
  const first = S.resolve(RETURNS).items[0];
  const p = S.criteriaPayload(RETURNS, first.id);
  assert.deepEqual(p, {
    from: "story-splitter",
    to: "acceptance-criteria-generator",
    label: "Start a return",
    format: "story",
    text: "As a customer, I want to start a return, so that I don't have to phone the shop.",
    data: { title: "Start a return" },
  });
  const made = H.make(p, 1000);
  assert.ok(H.accept(JSON.stringify(made), "acceptance-criteria-generator", 2000));
});

test("an edited story is sent as edited, and a dropped or empty story isn't sent", () => {
  const id = S.resolve(RETURNS).items[1].id;
  const edited = S.editText(RETURNS, id, "As a customer, I want to drop the item at a drop-off point.");
  assert.equal(S.criteriaPayload(edited, id).text, "As a customer, I want to drop the item at a drop-off point.");
  assert.equal(S.criteriaPayload(edited, id).label, "Drop the item at a drop-off point");
  assert.equal(S.criteriaPayload(S.setKeep(RETURNS, id, false), id), null);
  assert.equal(S.criteriaPayload(S.editText(RETURNS, id, "  "), id), null);
  assert.equal(S.criteriaPayload(RETURNS, "nope"), null);
});

test("User Story Map gets the original story as the activity, the pattern as the step and each kept story as a card", () => {
  const dropped = S.setKeep(RETURNS, S.resolve(RETURNS).items[3].id, false);
  const { rows } = Imp.parseTable(S.storyMapCSV(dropped));
  assert.deepEqual(rows[0], ["Activity", "Step", "Story", "Release"]);
  assert.deepEqual(rows.slice(1, 4), [
    ["Customer returns", "Workflow steps", "Start a return", ""],
    ["Customer returns", "Workflow steps", "Send the item back", ""],
    ["Customer returns", "Workflow steps", "Get my refund", ""],
  ]);
  assert.equal(rows.length, S.resolve(RETURNS).items.length);
  assert.ok(rows.every((r) => r.length === 4));
  const p = S.storyMapPayload(dropped);
  assert.equal(p.from, "story-splitter");
  assert.equal(p.to, "story-map");
  assert.equal(p.format, "csv");
  assert.equal(p.label, `${rows.length - 1} smaller stories from Customer returns`);
  assert.deepEqual(p.data, { title: "Customer returns" });
  assert.ok(H.accept(JSON.stringify(H.make(p, 1000)), "story-map", 2000));
});

test("with no title, the activity is the start of the original story's I want part", () => {
  const w = { input: { story: "As a customer, I want to start a return within 30 days of delivery, then send the item back, and then get my refund." } };
  assert.equal(S.storyName(w), "Start a return within 30 days of delivery");
  assert.equal(Imp.parseTable(S.storyMapCSV(w)).rows[1][0], "Start a return within 30 days of delivery");
  assert.equal(S.storyName({ input: {} }), "Story split");
});

test("with nothing kept there's nothing to send to the story map", () => {
  assert.equal(S.storyMapPayload(S.blankWork()), null);
  let w = RETURNS;
  for (const x of S.resolve(w).items) w = S.setKeep(w, x.id, false);
  assert.equal(S.storyMapPayload(w), null);
});

// ---------------------------------------------------------------------------
// Backlog CSV

test("the Jira backlog CSV has a story per kept story, with the original story as the parent", () => {
  const { rows } = Imp.parseTable(S.toBacklogCSV(RETURNS, "jira"));
  assert.deepEqual(rows[0], ["Summary", "Issue Type", "Description", "Priority", "Labels", "Parent"]);
  assert.deepEqual(rows[1], ["Start a return", "Story", "As a customer, I want to start a return, so that I don't have to phone the shop.", "", "", "Customer returns"]);
  assert.equal(rows.length, S.resolve(RETURNS).items.filter((x) => x.keep).length + 1);
  assert.ok(rows.slice(1).every((r) => r[1] === "Story" && r[5] === "Customer returns"));
});

test("the Azure DevOps backlog CSV leaves dropped stories out", () => {
  const id = S.resolve(RETURNS).items[0].id;
  const { rows } = Imp.parseTable(S.toBacklogCSV(S.setKeep(RETURNS, id, false), "azure-devops"));
  assert.deepEqual(rows[0], ["Work Item Type", "Title", "Description", "Acceptance Criteria", "Priority", "Tags", "Parent"]);
  assert.deepEqual(rows[1].slice(0, 2), ["User Story", "Send the item back"]);
  assert.ok(!rows.some((r) => r[1] === "Start a return"));
});

test("a story of your own that isn't written as As a … keeps its words as the title", () => {
  const w = sample("manage-customer-accounts");
  const items = S.backlogItems(w);
  assert.equal(items[items.length - 1].title, "Build the database table for account history");
  assert.equal(items[0].parent, "Customer accounts");
});

test("the backlog target is kept with the work, but on its own isn't work", () => {
  assert.equal(S.blankWork().backlog, "jira");
  assert.equal(S.normalize({ backlog: "azure-devops" }).backlog, "azure-devops");
  assert.equal(S.normalize({ backlog: "trello" }).backlog, "jira");
  assert.equal(S.isBlankWork({ backlog: "azure-devops" }), true);
  assert.equal(S.parseWork(S.serializeWork({ input: { story: "x" }, backlog: "azure-devops" })).backlog, "azure-devops");
});

// ---------------------------------------------------------------------------
// Samples and the page

test("the customer returns sample uses the shared story line and splits into steps, rules, data and channels", () => {
  const all = [RETURNS.input.story, RETURNS.input.criteria, RETURNS.input.notes].join("\n");
  for (const fact of ["30 days of delivery", "damaged on arrival, I add a photo and the return is free", "$4.95 label fee, taken from the refund", "earrings and swimwear", "prepaid label or QR code to show at a drop-off point", "original payment method within 5 working days after the item arrives back", "over $500, a returns desk agent approves it", "email at each step"]) {
    assert.ok(all.includes(fact), fact);
  }
  assert.deepEqual(S.resolve(RETURNS).found, ["workflow", "rules", "data", "interface", "simple"]);
});

test("the expense claims sample is internal work with workflow steps and a receipt format to start with", () => {
  const r = S.resolve(sample("expense-claims"));
  assert.deepEqual(r.items.filter((x) => x.pattern === "workflow").map((x) => S.wantTitle(x.text)), ["Submit an expense claim", "Get it approved by my manager", "Be paid back in my monthly pay"]);
  assert.ok(r.found.includes("data") && r.found.includes("rules"));
});

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page loads the shared hand-off and backlog scripts first", () => {
  const order = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["../shared/workspace.js", "../shared/handoff.js", "../shared/backlog.js", "src/splitter.js", "src/samples.js", "src/app.js"]);
});

test("the export offers a backlog CSV for Jira or Azure DevOps, and a Next step box for the story map", () => {
  assert.match(html, /<option value="backlog">Backlog CSV for Jira or Azure DevOps<\/option>/);
  assert.match(html, /<select id="backlog-target">\s*<option value="jira">Jira<\/option>\s*<option value="azure-devops">Azure DevOps<\/option>/);
  const box = html.match(/<section class="handoff-box" id="next-step" aria-labelledby="next-step-title">[\s\S]*?<\/section>/)[0];
  assert.match(box, /<h3 class="handoff-title" id="next-step-title">Next step<\/h3>/);
  assert.match(box, /<button type="button" class="handoff-go" id="send-story-map" aria-describedby="next-step-hint">Lay them out in User Story Map <span aria-hidden="true">→<\/span><\/button>/);
});

test("every id the page script uses exists, and hand-offs are read before a sample or saved work", () => {
  for (const [, id] of app.matchAll(/\$\("([\w-]+)"\)/g)) assert.match(html, new RegExp(`id="${id}"`), id);
  const at = app.indexOf('H.receive("story-splitter")');
  assert.ok(at > 0 && at < app.indexOf("S.startingPoint("));
  assert.match(app, /"Write criteria "/);
});
