// Run with: node --test
// Hand-offs to and from other tools, and the backlog CSV for Jira or Azure DevOps.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const N = require("../src/notes.js");
const S = require("../src/storage.js");
const { SAMPLES } = require("../src/samples.js");
const H = require("../../shared/handoff.js");
const Imp = require("../../shared/import.js");

const R = ["customer", "returns desk agent"];
const returns = SAMPLES.find((s) => s.id === "returns-workshop");
const ITEMS = N.parseNotes(returns.notes, N.parseRoles(returns.roles));
const stories = ITEMS.filter((i) => i.type === "story");

// ---------------------------------------------------------------------------
// Sending

test("the stories go to Story Checker one per paragraph, with no placeholder for a missing benefit", () => {
  const text = N.storiesText(ITEMS);
  const paragraphs = text.split("\n\n");
  assert.equal(paragraphs.length, stories.length);
  assert.equal(paragraphs[0], "S-1: As a customer, I want to start a return within 30 days of delivery, then send the item back, and then get my refund, so that I don't have to call us.");
  assert.equal(paragraphs[1], "S-2: As a customer, I want to pick a reason from a list: wrong size, damaged on arrival, not as described, changed my mind or other.");
  assert.deepEqual(paragraphs.map((p) => p.split(":")[0]), stories.map((_, i) => `S-${i + 1}`));
  assert.doesNotMatch(text, /\[benefit\]|Decision|Sam|\?/);
});

test("Story Checker reads each story sent and adds them after its own", () => {
  const SC = require("../../story-checker/src/exchange.js");
  const { parseStories } = require("../../story-checker/src/parse.js");
  const payload = N.handoffPayload("story-checker", ITEMS, "Customer returns workshop");
  const read = parseStories(payload.text).stories;
  assert.deepEqual(read.map((s) => s.narrative.text), stories.map((it) => N.storyText(it, { omitEmptyBenefit: true })));
  const merged = SC.mergeStories("As a clerk, I want x so that y.\n- It works\n", payload.text);
  assert.equal(merged.added, stories.length);
  assert.equal(parseStories(merged.text).stories.length, stories.length + 1);
});

test("each hand-off says what it is, who it's from and who it's for", () => {
  const checker = N.handoffPayload("story-checker", ITEMS, "Customer returns workshop");
  assert.deepEqual(Object.keys(checker), ["from", "to", "label", "format", "text", "data"]);
  assert.equal(checker.from, "notes-to-stories");
  assert.equal(checker.format, "stories");
  assert.equal(checker.label, "7 user stories from Customer returns workshop");
  assert.deepEqual(checker.data, { title: "Customer returns workshop" });
  assert.equal(N.handoffPayload("story-map", ITEMS, "").format, "csv");
  assert.equal(N.handoffPayload("prioritization", ITEMS, "").format, "csv");
  assert.equal(N.handoffPayload("prioritization", ITEMS, "").label, "7 user stories from Meeting notes");
  // Every receiver is a tool the hand-off module knows.
  for (const to of ["story-checker", "story-map", "prioritization"]) {
    const made = H.make(N.handoffPayload(to, ITEMS, "x"), 1000);
    assert.ok(H.accept(JSON.stringify(made), to, 2000), to);
  }
});

test("there's nothing to send without a story, or to an unknown tool", () => {
  const noStories = N.parseNotes("Agreed: email\nSam to test it\nWho pays?", R);
  assert.equal(N.handoffPayload("story-checker", noStories, "x"), null);
  assert.equal(N.handoffPayload("story-map", [], "x"), null);
  assert.equal(N.handoffPayload("roadmap", ITEMS, "x"), null);
});

test("User Story Map gets a row per story, with the I want part as the story and the rest blank", () => {
  const { rows } = Imp.parseTable(N.storyMapCSV(ITEMS));
  assert.deepEqual(rows[0], ["ID", "Activity", "Step", "Story", "Release"]);
  assert.equal(rows.length, stories.length + 1);
  assert.deepEqual(rows[1], ["S-1", "", "", "Start a return within 30 days of delivery, then send the item back, and then get my refund", ""]);
  assert.deepEqual(rows[7], ["S-7", "", "", "Approve refunds over $500", ""]);
  // A long goal is cut at a word, so cards stay readable.
  assert.equal(rows[2][3], "Pick a reason from a list: wrong size, damaged on arrival, not as described, changed my mind or…");
});

test("Prioritization gets Item and Notes, with the story sentence as the notes", () => {
  const { rows } = Imp.parseTable(N.prioritizationCSV(ITEMS));
  assert.deepEqual(rows[0], ["ID", "Item", "Notes"]);
  assert.equal(rows.length, stories.length + 1);
  assert.deepEqual(rows[7], ["S-7", "Approve refunds over $500", "As a returns desk agent, I want to approve refunds over $500, so that large refunds are checked."]);
});

test("a hand-off CSV guards cells a spreadsheet would run as a formula", () => {
  const items = [Object.assign(N.makeItem("story", "Customers need x", R), { goal: "=SUM(A1)" })];
  assert.match(N.storyMapCSV(items), /^S-1,,,'=SUM\(A1\),$/m);
});

// ---------------------------------------------------------------------------
// Receiving notes from Interview Question Builder

test("notes from another tool become the work when there's none, with the meeting name as the title", () => {
  const r = S.mergeNotes(S.blankWork(), "Customers need to print a label\n\nWho pays for postage?\n", { toString: () => "no" });
  assert.equal(r.added, 2);
  assert.equal(r.work.notes, "Customers need to print a label\nWho pays for postage?");
  assert.equal(r.work.title, "");
  assert.deepEqual(r.work.items.map((i) => i.type), ["story", "question"]);
  const titled = S.mergeNotes(S.blankWork(), "Customers need to print a label", "Returns interview");
  assert.equal(titled.work.title, "Returns interview");
});

test("notes from another tool go after yours, your items and title are kept, and the new lines are sorted", () => {
  const mine = S.normalizeWork({ title: "Mine", notes: "Customers need x", roles: "customer", items: [{ id: "i7", type: "story", role: "customer", goal: "edited by me" }], backlog: "azure-devops" });
  const r = S.mergeNotes(mine, "- Agreed: email only\n- Sam to test it", "Interview");
  assert.equal(r.added, 2);
  assert.equal(r.items, 2);
  assert.equal(r.work.title, "Mine");
  assert.equal(r.work.notes, "Customers need x\n\n- Agreed: email only\n- Sam to test it");
  assert.deepEqual(r.work.items.map((i) => [i.id, i.type]), [["i7", "story"], ["i8", "decision"], ["i9", "action"]]);
  assert.equal(r.work.items[0].goal, "edited by me");
  assert.equal(r.work.backlog, "azure-devops");
  // The work passed in is left as it was, for Undo.
  assert.equal(mine.items.length, 1);
});

test("notes with no items yet are all sorted, old and new", () => {
  const r = S.mergeNotes({ title: "", notes: "Customers need x", items: [] }, "Who pays?", "");
  assert.deepEqual(r.work.items.map((i) => i.type), ["story", "question"]);
});

test("empty notes from another tool change nothing", () => {
  const r = S.mergeNotes(S.blankWork(), " \n\n", "Title");
  assert.equal(r.added, 0);
  assert.ok(S.isBlankWork(r.work));
});

// ---------------------------------------------------------------------------
// Backlog CSV

test("the Jira backlog CSV has a Story per user story and a Task per action item", () => {
  const { rows } = Imp.parseTable(N.toBacklogCSV(ITEMS, "jira"));
  assert.deepEqual(rows[0], ["Summary", "Issue Type", "Description", "Priority", "Labels", "Parent"]);
  assert.equal(rows.length, 1 + stories.length + 3);
  assert.deepEqual(rows[1].slice(0, 3), ["Start a return within 30 days of delivery, then send the item back, and then get my refund", "Story",
    "As a customer, I want to start a return within 30 days of delivery, then send the item back, and then get my refund, so that I don't have to call us."]);
  assert.deepEqual(rows[8].slice(0, 3), ["Update the returns policy page with the $4.95 label fee", "Task", "Update the returns policy page with the $4.95 label fee\n\nOwner: Sam"]);
  assert.deepEqual(rows[10].slice(0, 3), ["Check how long we keep the damage photos", "Task", "Check how long we keep the damage photos"]);
  // Decisions, questions and other notes aren't work items.
  assert.doesNotMatch(N.toBacklogCSV(ITEMS, "jira"), /Agreed|TBD|Coffee/);
});

test("the Azure DevOps backlog CSV uses User Story and Task with a Title column", () => {
  const { rows } = Imp.parseTable(N.toBacklogCSV(ITEMS, "azure-devops"));
  assert.deepEqual(rows[0], ["Work Item Type", "Title", "Description", "Acceptance Criteria", "Priority", "Tags", "Parent"]);
  assert.deepEqual(rows.slice(1).map((r) => r[0]), [...stories.map(() => "User Story"), "Task", "Task", "Task"]);
  assert.equal(rows[7][1], "Approve refunds over $500");
});

test("the backlog CSV reads back with the shared importer's Jira and Azure DevOps names", () => {
  for (const target of ["jira", "azure-devops"]) {
    const table = Imp.parseTable(N.toBacklogCSV(ITEMS, target));
    const fields = [{ key: "title", label: "Title", required: true }, { key: "type", label: "Type" }, { key: "description", label: "Description" }];
    const g = Imp.guessColumns(table.rows[0], fields);
    const { records } = Imp.toRecords(table, g.map, g.hasHeader, fields);
    assert.equal(records.length, stories.length + 3, target);
    assert.equal(records[6].title, "Approve refunds over $500", target);
  }
});

test("Copy formatted with the backlog CSV picked copies a table, and the download is a .csv with a byte order mark", () => {
  const f = N.formatted(ITEMS, "x", "backlog", "jira");
  assert.match(f.html, /^<table style="border-collapse:collapse"><thead><tr><th[^>]*>Summary<\/th>/);
  assert.match(f.text, /^Summary\tIssue Type\tDescription\tPriority\tLabels\tParent\n/);
  assert.match(f.text, /Update the returns policy page with the \$4\.95 label fee\tTask\tUpdate the returns policy page with the \$4\.95 label fee; Owner: Sam/);
  const file = N.downloadFile("a,b\r\n", "backlog", "notes-jira");
  assert.equal(file.name, "notes-jira.csv");
  assert.equal(file.type, "text/csv;charset=utf-8");
  assert.equal(file.body, "﻿a,b\r\n");
});

test("the backlog target is kept with the work, but on its own isn't work", () => {
  assert.equal(S.blankWork().backlog, "jira");
  assert.equal(S.normalizeWork({ backlog: "azure-devops" }).backlog, "azure-devops");
  assert.equal(S.normalizeWork({ backlog: "trello" }).backlog, "jira");
  assert.equal(S.isBlankWork({ backlog: "azure-devops" }), true);
  const st = new Map();
  const storage = { getItem: (k) => (st.has(k) ? st.get(k) : null), setItem: (k, v) => st.set(k, v), removeItem: (k) => st.delete(k) };
  S.saveWork(storage, { title: "Mine", backlog: "azure-devops" });
  assert.equal(S.loadWork(storage).backlog, "azure-devops");
});

// ---------------------------------------------------------------------------
// Samples and the page

test("the customer returns sample uses the shared story line", () => {
  for (const fact of ["30 days of delivery", "wrong size, damaged on arrival, not as described, changed my mind or other", "add a photo", "damaged on arrival", "$4.95 label fee", "earrings and swimwear", "prepaid label or a QR code", "drop-off point", "original payment method within 5 working days after the item arrives back", "Returns desk agents", "refunds over $500", "email at each step"]) {
    assert.ok(returns.notes.includes(fact), fact);
  }
  assert.equal(returns.roles, "customer, returns desk agent");
  assert.deepEqual([...new Set(stories.map((s) => s.role))], ["customer", "returns desk agent"]);
});

test("the new-hire onboarding sample is internal work with a story for each of its roles", () => {
  const s = SAMPLES.find((x) => x.id === "new-hire-onboarding");
  const roles = new Set(N.parseNotes(s.notes, N.parseRoles(s.roles)).filter((i) => i.type === "story").map((i) => i.role));
  assert.deepEqual([...roles].sort(), N.parseRoles(s.roles).sort());
});

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the export offers a backlog CSV for Jira or Azure DevOps", () => {
  assert.match(html, /<option value="backlog">Backlog CSV for Jira or Azure DevOps<\/option>/);
  assert.match(html, /<span class="backlog-for" id="backlog-for" hidden>\s*<label for="backlog-target">For<\/label>\s*<select id="backlog-target">\s*<option value="jira">Jira<\/option>\s*<option value="azure-devops">Azure DevOps<\/option>/);
});

test("the Next step box ends the export section with a button for each tool", () => {
  const box = html.match(/<section class="handoff-box" id="next-step" aria-labelledby="next-step-title">[\s\S]*?<\/section>/)[0];
  assert.match(box, /<h3 class="handoff-title" id="next-step-title">Next step<\/h3>/);
  const buttons = [...box.matchAll(/<button type="button" class="handoff-go" id="send-([\w-]+)"[^>]*>(.*?) <span aria-hidden="true">→<\/span><\/button>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(buttons, [
    ["story-checker", "Check these stories in Story Checker"],
    ["story-map", "Lay them out in User Story Map"],
    ["prioritization", "Rank them in Prioritization"],
  ]);
  assert.ok(html.indexOf('id="export"') < html.indexOf('id="next-step"') && html.indexOf('id="next-step"') < html.indexOf('class="about"'));
});

test("the page looks for a hand-off before it picks a sample or saved work", () => {
  const at = app.indexOf('H.receive("notes-to-stories")');
  assert.ok(at > 0 && at < app.indexOf("N.startingPoint("));
  assert.match(app, /incoming\.format === "notes"/);
});
