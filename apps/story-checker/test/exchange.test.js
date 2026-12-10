// Run with: node --test
// Importing rows, stories handed in by other tools, and one story sent out.
const test = require("node:test");
const assert = require("node:assert/strict");
const X = require("../src/exchange.js");
const { parseStories } = require("../src/parse.js");
const { checkText } = require("../src/check.js");
const { SAMPLES } = require("../src/samples.js");
const Imp = require("../../shared/import.js");
const H = require("../../shared/handoff.js");

// What the import panel does with pasted text: read it, guess the columns,
// turn the rows into records.
function records(text) {
  const table = Imp.parseTable(text);
  const guess = Imp.guessColumns(table.rows[0], X.IMPORT_FIELDS);
  return { guess, ...Imp.toRecords(table, guess.map, guess.hasHeader, X.IMPORT_FIELDS) };
}

const JIRA = [
  "Summary,Issue key,Issue id,Issue Type,Status,Description,Custom field (Acceptance Criteria)",
  'Start a return,RET-12,10012,Story,To Do,"As a customer, I want to start a return online so that I don\'t have to phone the shop.","* I pick a reason from a list\n* Opened earrings can\'t be returned"',
  'Refund approval,RET-13,10013,Story,To Do,"h3. Story\nAs a returns desk agent, I want to approve refunds over $500\nso that large refunds are checked.\n\nh3. Acceptance criteria\n# Refunds over $500 wait for approval\n# I can reject a refund with a reason\n\nh3. Notes:\nAsk finance about the limit",',
  "Export the returns report,RET-14,10014,Task,To Do,,",
].join("\n");

const ADO = [
  "ID\tWork Item Type\tTitle\tState\tDescription\tAcceptance Criteria",
  "1234\tUser Story\tApprove invoices\tNew\t<div>As a finance manager, I want to approve invoices over $10,000 so that large payments get a second check.</div>\t<ul><li>Invoices over $10,000 wait for approval</li><li>A rejection needs a reason</li></ul>",
  "1235\tUser Story\tAs a clerk, I want to see invoices on hold so that I can chase them\tNew\t\tGiven an invoice is on hold<br>When I open the list<br>Then I see it with the reason",
].join("\n");

test("a Jira CSV export maps Summary, Issue key, Description and the Acceptance Criteria custom field", () => {
  const { guess, records: recs, skipped } = records(JIRA);
  assert.equal(guess.hasHeader, true);
  assert.deepEqual(guess.map, { id: 1, title: 0, description: 5, criteria: 6 });
  assert.equal(recs.length, 3);
  assert.deepEqual(skipped, []);
});

test("an Azure DevOps export maps ID, Title, Description and Acceptance Criteria", () => {
  const { guess, records: recs } = records(ADO);
  assert.deepEqual(guess.map, { id: 0, title: 2, description: 4, criteria: 5 });
  assert.equal(recs.length, 2);
});

test("Jira rows become stories with the key and summary as the title, the sentence and the criteria", () => {
  const out = X.importStories("", records(JIRA).records, "add");
  assert.equal(out.added, 3);
  assert.equal(out.text, [
    "RET-12 Start a return",
    "As a customer, I want to start a return online so that I don't have to phone the shop.",
    "- I pick a reason from a list",
    "- Opened earrings can't be returned",
    "",
    "RET-13 Refund approval",
    "As a returns desk agent, I want to approve refunds over $500 so that large refunds are checked.",
    "- Refunds over $500 wait for approval",
    "- I can reject a refund with a reason",
    "",
    "RET-14 Export the returns report.",
    "",
  ].join("\n"));
  const stories = parseStories(out.text).stories;
  assert.deepEqual(stories.map((s) => s.title), ["RET-12 Start a return", "RET-13 Refund approval", ""]);
  assert.deepEqual(stories.map((s) => s.criteria.length), [2, 2, 0]);
  assert.equal(stories[1].narrative.benefit.text, "large refunds are checked");
  assert.equal(stories[2].narrative.text, "Export the returns report.");
});

test("Azure DevOps HTML becomes plain lines, a numeric ID is shown with #, and a story in the title is read", () => {
  const out = X.importStories("", records(ADO).records, "add");
  const stories = parseStories(out.text).stories;
  assert.equal(stories.length, 2);
  assert.equal(stories[0].title, "#1234 Approve invoices");
  assert.equal(stories[0].narrative.role.text, "finance manager");
  assert.deepEqual(stories[0].criteria.map((c) => c.text), ["Invoices over $10,000 wait for approval", "A rejection needs a reason"]);
  assert.equal(stories[1].title, "#1235");
  assert.equal(stories[1].narrative.role.text, "clerk");
  assert.equal(stories[1].criteria.length, 1);
  assert.equal(stories[1].criteria[0].style, "gwt");
  assert.deepEqual(stories[1].criteria[0].gwt, { given: true, when: true, then: true });
});

test("cellText tidies HTML and Jira markup", () => {
  assert.equal(X.cellText("<p>One &amp; two</p><p>Three&nbsp;four</p>"), "One & two\nThree four");
  assert.equal(X.cellText("h3. Story\n{noformat}As a user{noformat}"), "Story\nAs a user");
  assert.equal(X.cellText("a < b and c > d"), "a < b and c > d");
});

test("a row with no story sentence still stands as a story of its own", () => {
  const text = X.importStories("", [
    { id: "", title: "Weekly report", description: "Just a note", criteria: "" },
    { id: "", title: "Second", description: "", criteria: "A result is shown" },
  ], "add").text;
  assert.equal(text, "Story: Weekly report.\n\nStory: Second.\n- A result is shown\n");
  assert.equal(parseStories(text).stories.length, 2);
});

test("criteria written in the description under a heading are used when there's no criteria column", () => {
  const text = X.recordToText({ id: "P-1", title: "T", description: "As a clerk, I want x so that y.\n\nAcceptance criteria:\n- One is shown\n- Two is shown\n\nNotes:\nnot this", criteria: "" });
  assert.equal(text, "P-1 T\nAs a clerk, I want x so that y.\n- One is shown\n- Two is shown");
});

test("rows with nothing to call them are left out", () => {
  assert.equal(X.recordToText({ id: "P-1", title: "", description: "", criteria: "" }), "");
  assert.deepEqual(X.importStories("keep", [{}], "add"), { text: "keep", added: 0 });
});

test("Add puts the rows after your stories; Replace puts them in their place", () => {
  const mine = "As a clerk, I want x so that y.\n- It works\n";
  const rows = [{ id: "P-2", title: "New one", description: "As a manager, I want z so that w.", criteria: "" }];
  const added = X.importStories(mine, rows, "add");
  assert.equal(added.text, "As a clerk, I want x so that y.\n- It works\n\nP-2 New one\nAs a manager, I want z so that w.\n");
  assert.equal(parseStories(added.text).stories.length, 2);
  assert.equal(X.importStories(mine, rows, "replace").text, "P-2 New one\nAs a manager, I want z so that w.\n");
});

test("mergeStories adds after a blank line, or a dashed line when a blank one wouldn't keep the stories apart", () => {
  assert.deepEqual(X.mergeStories("", "As a a, I want b so that c."), { text: "As a a, I want b so that c.\n", added: 1 });
  assert.deepEqual(X.mergeStories("   \n", "\n\nAs a a, I want b so that c.\n\n"), { text: "As a a, I want b so that c.\n", added: 1 });
  assert.deepEqual(X.mergeStories("Mine", ""), { text: "Mine", added: 0 });
  const two = X.mergeStories("As a a, I want b so that c.\n", "As a d, I want e so that f.\n\nAs a g, I want h so that i.");
  assert.equal(two.added, 2);
  assert.equal(two.text, "As a a, I want b so that c.\n\nAs a d, I want e so that f.\n\nAs a g, I want h so that i.\n");
  // A lone short line would read as the title of the story after it.
  const lone = X.mergeStories("Quick note", "Title\nAs a d, I want e so that f.");
  assert.equal(lone.text, "Quick note\n\n---\n\nTitle\nAs a d, I want e so that f.\n");
  assert.equal(parseStories(lone.text).stories.length, 2);
});

test("a story with plain criteria goes out as the sentence and a - line per criterion", () => {
  const story = parseStories(SAMPLES.find((s) => s.id === "online-shop").text).stories[2];
  const p = X.storyPayload(story, "acceptance-criteria-generator");
  assert.deepEqual(Object.keys(p), ["from", "to", "label", "format", "text", "data"]);
  assert.equal(p.from, "story-checker");
  assert.equal(p.to, "acceptance-criteria-generator");
  assert.equal(p.format, "story");
  assert.equal(p.label, "Order changes");
  assert.deepEqual(p.data, { title: "Order changes", notes: "depends on the courier tracking integration." });
  assert.equal(p.text.split("\n")[0], "As a customer, I want to track my order and change the delivery address so that I know when it arrives and it goes to the right place.");
  assert.deepEqual(p.text.split("\n").slice(1), [
    "- The order page shows the current delivery status.",
    "- The status updates each time the courier scans the parcel.",
    "- I can change the delivery address until the order ships.",
    "- Address changes are blocked after the cut-off time (TBD).",
    "- I get an email when the address changes.",
  ]);
  // The hand-off module accepts it for the right tool only.
  const made = H.make(p, 1000);
  assert.ok(H.accept(JSON.stringify(made), "acceptance-criteria-generator", 2000));
  assert.equal(H.accept(JSON.stringify(made), "story-splitter", 2000), null);
});

test("Given/When/Then scenarios go out with their names and a blank line before each", () => {
  const story = parseStories(SAMPLES.find((s) => s.id === "library-loan").text).stories[0];
  const lines = X.storyText(story).split("\n");
  assert.equal(lines[0], "As a library member with an active card, I want to borrow an e-book from the catalog so that I can read it on my own device for three weeks.");
  assert.deepEqual(lines.slice(1, 5), ["", "Scenario: Borrow an e-book that has a free copy", "Given I am signed in with an active library card", "And the e-book has at least one free copy"]);
  assert.equal(lines.filter((l) => l.startsWith("Scenario: ")).length, 3);
  // Read back, it's the same story with the same three scenarios.
  const again = parseStories(X.storyText(story)).stories;
  assert.equal(again.length, 1);
  assert.deepEqual(again[0].criteria.map((c) => c.name), story.criteria.map((c) => c.name));
});

test("an AC-2 label above a Given goes out as a Scenario line", () => {
  const story = parseStories("As a clerk, I want x so that y.\n\n### AC-1: Over the limit\n- **Given** a big invoice\n- **When** I save it\n- **Then** it waits").stories[0];
  assert.equal(X.storyText(story), "As a clerk, I want x so that y.\n\nScenario: Over the limit\nGiven a big invoice\nWhen I save it\nThen it waits");
});

test("a story with no title of its own sends no title, so the receiver can make a better one", () => {
  const story = parseStories("As a customer, I want an email at each step so that I know where my return is.").stories[0];
  const p = X.storyPayload(story, "story-splitter");
  assert.equal(p.data.title, "");
  assert.equal(p.label, "An email at each step");
});

// The customer returns story line is shared by the story tools, so a demo
// flows from one to the next with the same roles and rules.
test("the customer returns sample uses the shared story line", () => {
  const text = SAMPLES.find((s) => s.id === "customer-returns").text;
  for (const fact of ["30 days of delivery", "wrong size, damaged on arrival, not as described, changed my mind or other", "add a photo", "$4.95 label fee", "earrings and swimwear", "prepaid label or a QR code", "drop-off point", "original payment method within 5 working days after the item arrives back", "returns desk agent", "refunds over $500", "email"]) {
    assert.ok(text.includes(fact), fact);
  }
  const roles = checkText(text).stories.map((r) => r.story.narrative.role.text);
  assert.deepEqual([...new Set(roles)], ["customer", "returns desk agent"]);
});

test("the supplier invoices sample is about internal work, with each verdict it was written for", () => {
  const r = checkText(SAMPLES.find((s) => s.id === "supplier-invoices").text);
  assert.deepEqual(r.stories.map((x) => x.verdict.key), ["ready", "ready", "rework"]);
  assert.ok(r.stories[2].findings.some((f) => f.id === "two-goals"));
  assert.ok(r.stories[2].findings.some((f) => f.id === "no-criteria"));
});
