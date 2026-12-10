// Run with: node --test
// Importing rows (the shared import panel's mapping and this tool's merge),
// reading this tool's own CSV back, and the hand-off to Story Checker.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../src/persona.js");
const { SAMPLES } = require("../src/samples.js");
const I = require("../../shared/import.js");
const H = require("../../shared/handoff.js");

function records(text) {
  const table = I.parseTable(text);
  const guess = I.guessColumns(table.rows[0], P.IMPORT_FIELDS);
  const out = I.toRecords(table, guess.map, guess.hasHeader, P.IMPORT_FIELDS);
  return { ...out, guess, table };
}

function columnsOf(text) {
  const { guess, table } = records(text);
  const named = {};
  for (const [key, col] of Object.entries(guess.map)) named[key] = col < 0 ? null : table.rows[0][col];
  return named;
}

const sample = (id) => SAMPLES.find((s) => s.id === id).set;

// ---------------------------------------------------------------------------
// Column mapping

test("the panel's fields are Persona, Section and Item, as in the CSV download", () => {
  assert.deepEqual(P.IMPORT_FIELDS.map((f) => f.label), ["Persona", "Section", "Item"]);
  assert.deepEqual(P.IMPORT_FIELDS.filter((f) => f.required).map((f) => f.key), ["section", "item"]);
  assert.deepEqual(columnsOf(P.toCSV(sample("clinic-receptionist"))), { persona: "Persona", section: "Section", item: "Item" });
});

test("a Jira-style export maps Summary to the item, Labels to the section and the epic to the persona", () => {
  const text = [
    "Issue key,Issue Type,Summary,Labels,Epic Link,Status",
    "RES-1,Task,Approvers ignore reminder emails,pain points,Accounts payable clerk,Done",
    "RES-2,Task,Close the month in three days,goals,Accounts payable clerk,Done",
  ].join("\n");
  assert.deepEqual(columnsOf(text), { persona: "Epic Link", section: "Labels", item: "Summary" });
  const r = P.importRows(P.blankSet(), records(text).records, "add");
  assert.equal(r.set.personas.length, 1);
  assert.equal(r.set.personas[0].label, "Accounts payable clerk");
  assert.deepEqual(r.set.personas[0].frustrations, ["Approvers ignore reminder emails"]);
  assert.deepEqual(r.set.personas[0].goals, ["Close the month in three days"]);
});

test("an Azure DevOps-style export maps Title, Tags and Parent", () => {
  const text = [
    "ID\tWork Item Type\tTitle\tTags\tParent\tState",
    "88\tTask\tWhat is this one for again?\tsays; research\tBudget holder\tNew",
    "89\tTask\tApproves in batches on a Friday\tbehaviours\tBudget holder\tNew",
  ].join("\n");
  assert.deepEqual(columnsOf(text), { persona: "Parent", section: "Tags", item: "Title" });
  const p = P.importRows(P.blankSet(), records(text).records, "add").set.personas[0];
  assert.equal(p.label, "Budget holder");
  assert.deepEqual(p.says, ["What is this one for again?"]);
  assert.deepEqual(p.behaviours, ["Approves in batches on a Friday"]);
});

test("rows with no section or no item are skipped and reported", () => {
  const r = records("Persona,Section,Item\nA,Goals,Win\nA,,Lose\nA,Goals,");
  assert.equal(r.records.length, 1);
  assert.deepEqual(r.skipped, [{ line: 3, reason: "no section" }, { line: 4, reason: "no item" }]);
});

// ---------------------------------------------------------------------------
// Section names

test("section names are matched loosely", () => {
  const cases = {
    "Pain points": "frustrations", "pain point": "frustrations", Frustrations: "frustrations", Problems: "frustrations",
    Quotes: "quote", Quote: "quote", Says: "says", "Thinks": "thinks", DOES: "does", "Feels": "feels",
    Pains: "pains", Fears: "pains", Gains: "gains", Goals: "goals", Needs: "goals", Tasks: "tasks", "Tools used": "tools", Systems: "tools",
    Behaviours: "behaviours", Behaviors: "behaviours", Habits: "behaviours", Context: "context", Environment: "context",
    "Context and environment": "context", "Based on": "basedOn", Research: "basedOn", Role: "role",
    "Empathy map: Says": "says", "Key frustrations": "frustrations", "goals; research": "goals", "Main pain points": "frustrations",
  };
  for (const [name, key] of Object.entries(cases)) assert.equal(P.sectionKey(name), key, name);
  for (const name of ["", "Hobbies", "Age", "Name"]) assert.equal(P.sectionKey(name), null, name);
});

test("every title the CSV download writes reads back as its own section", () => {
  for (const k of P.TEXT_FIELDS.concat(P.LISTS)) {
    if (k === "label") continue;
    assert.equal(P.sectionKey(P.TITLES[k]), k, P.TITLES[k]);
  }
});

// ---------------------------------------------------------------------------
// Rows to personas

test("this tool's own CSV imports back with the same personas, item for item", () => {
  for (const s of SAMPLES) {
    const r = records("﻿" + P.toCSV(s.set));
    assert.deepEqual(r.skipped, [], s.id);
    const back = P.importRows({ name: s.set.name, personas: [] }, r.records, "replace");
    assert.deepEqual(back.unknown, [], s.id);
    assert.deepEqual(back.set, P.normalize(s.set), s.id);
  }
});

test("quotes, commas, line starts that look like formulas and accents survive the round trip", () => {
  const set = P.normalize({ name: "x", personas: [{
    label: "Café owner, \"night\" shift", quote: "=It's \"fine\", honestly", goals: ["-5 minutes per order", "+ more regulars"], says: ["@team: où est-il?"],
  }] });
  const back = P.importRows({ name: "x", personas: [] }, records(P.toCSV(set)).records, "replace").set;
  assert.deepEqual(back, set);
});

test("Add to my list adds to the persona with the same name and makes new ones for new names", () => {
  const before = sample("shopper-and-manager");
  const r = P.importRows(before, [
    { persona: "busy store manager", section: "Goals", item: "Plan the week's shifts by Monday" },
    { persona: "Busy store manager", section: "Goals", item: "Keep staff on the floor, not at the desk" },
    { persona: "Warehouse picker", section: "Pain points", item: "Lists printed in the wrong order" },
    { persona: "", section: "Feels", item: "Tired by Friday" },
  ], "add", { current: 0 });
  assert.equal(r.added, 1);
  assert.equal(r.items, 3, "the goal already there isn't added twice");
  assert.equal(r.set.personas.length, 3);
  assert.deepEqual(r.set.personas[0], P.normalize(before).personas[0], "the other persona is untouched");
  assert.deepEqual(r.set.personas[1].goals.slice(-1), ["Plan the week's shifts by Monday"]);
  assert.equal(r.set.personas[2].label, "Warehouse picker");
  assert.deepEqual(r.set.personas[2].frustrations, ["Lists printed in the wrong order"]);
  assert.deepEqual(r.set.personas[2].feels, ["Tired by Friday"], "a row with no persona goes to the one above it");
  assert.equal(r.first, 1);
});

test("rows with no persona at all go to the persona being edited", () => {
  const before = sample("shopper-and-manager");
  const r = P.importRows(before, [{ persona: "", section: "Tools", item: "Handheld scanner" }], "add", { current: 1 });
  assert.equal(r.set.personas.length, 2);
  assert.deepEqual(r.set.personas[1].tools.slice(-1), ["Handheld scanner"]);
  assert.equal(r.first, 1);
});

test("on an empty set, the rows become the whole set; with no persona names they make Persona 1", () => {
  const r = P.importRows(P.blankSet(), [{ section: "Goals", item: "Win" }, { section: "Says", item: "Hello" }], "add");
  assert.equal(r.set.personas.length, 1);
  assert.equal(r.set.personas[0].label, "Persona 1");
  assert.deepEqual([r.set.personas[0].goals, r.set.personas[0].says], [["Win"], ["Hello"]]);
});

test("Replace my list keeps the set's name and makes the rows the whole set", () => {
  const r = P.importRows(sample("clinic-receptionist"), [{ persona: "Nurse", section: "Tasks", item: "Triage walk-ins" }], "replace");
  assert.equal(r.set.name, sample("clinic-receptionist").name);
  assert.deepEqual(r.set.personas.map((p) => p.label), ["Nurse"]);
});

test("a second quote goes under Says, and a second source is added after a semicolon", () => {
  const r = P.importRows(P.blankSet(), [
    { persona: "A", section: "Quote", item: "First" }, { persona: "A", section: "Quotes", item: "Second" },
    { persona: "A", section: "Research", item: "5 interviews" }, { persona: "A", section: "Based on", item: "a survey" },
  ], "add");
  const p = r.set.personas[0];
  assert.equal(p.quote, "First");
  assert.deepEqual(p.says, ["Second"]);
  assert.equal(p.basedOn, "5 interviews; a survey");
});

test("unknown sections are left out and named; nothing matched leaves the set as it was", () => {
  const before = sample("clinic-receptionist");
  const r = P.importRows(before, [{ persona: "X", section: "Hobbies", item: "Golf" }, { persona: "X", section: "Age", item: "40" }], "add");
  assert.deepEqual(r.unknown, ["Hobbies", "Age"]);
  assert.equal(r.items, 0);
  assert.deepEqual(r.set, P.normalize(before));
});

test("no more than 12 personas: the rest are counted, not added", () => {
  const recs = Array.from({ length: 14 }, (_, i) => ({ persona: `P${i + 1}`, section: "Goals", item: "Win" }));
  const r = P.importRows(P.blankSet(), recs, "add");
  assert.equal(r.set.personas.length, P.MAX_PERSONAS);
  assert.equal(r.full, 2);
});

// ---------------------------------------------------------------------------
// Hand-off to Story Checker

test("the role is lower-cased unless it's a name, with the right article", () => {
  const cases = {
    "Busy store manager": "As a busy store manager", "Accounts payable clerk": "As an accounts payable clerk",
    "Finance Lead": "As a finance lead", "HR Admin": "As an HR admin", "An IT manager": "As an IT manager",
    "The user": "As a user", Maria: "As Maria", "Maria Lopez": "As Maria Lopez", Shopper: "As a shopper", "Online shopper": "As an online shopper",
  };
  for (const [label, start] of Object.entries(cases)) assert.equal(P.storyLine(label, "x").split(",")[0], start, label);
});

test("goals become the I want part: verbs get to, things to have don't", () => {
  const cases = {
    "Know exactly when an order will arrive.": "to know exactly when an order will arrive",
    "Wants a dashboard of today's pickups": "a dashboard of today's pickups",
    "Needs to close the month in 3 days": "to close the month in 3 days",
    "Fewer missed appointments": "fewer missed appointments",
    "A delivery date that holds": "a delivery date that holds",
    "to see spend by department": "to see spend by department",
    "SAP access for the new starter": "SAP access for the new starter",
    "24-hour support": "24-hour support",
  };
  for (const [goal, phrase] of Object.entries(cases)) assert.equal(P.goalPhrase(goal), phrase, goal);
});

test("the payload is one story per goal of the persona being edited, a blank line between, no so that", () => {
  const set = sample("invoice-approval");
  const p = P.handoffPayload(set, 1);
  assert.deepEqual(p, {
    from: "persona", to: "story-checker", label: "2 stories for Budget holder", format: "stories",
    text: "As a budget holder, I want to approve an invoice in under a minute\n\nAs a budget holder, I want to know what's been spent against the budget this month",
    data: { persona: "Budget holder" },
  });
  assert.doesNotMatch(p.text, /so that/);
  assert.equal(P.handoffPayload(set, 0).text.split("\n\n").length, 3);
});

test("there's nothing to send for a persona with no goals", () => {
  assert.equal(P.handoffPayload(P.blankSet(), 0), null);
  assert.equal(P.handoffPayload(sample("clinic-receptionist"), 5), null);
});

test("the payload goes through the shared hand-off contract unchanged", () => {
  const p = P.handoffPayload(sample("shopper-and-manager"), 0);
  const back = H.accept(JSON.stringify(H.make(p, 5000)), "story-checker", 6000);
  assert.equal(back.text, p.text);
  assert.equal(back.format, "stories");
  assert.equal(H.TOOL_NAMES[P.HANDOFF_FROM], "Persona and Empathy Map");
  assert.equal(H.TOOL_NAMES[P.HANDOFF_TO], "Story Checker");
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page loads the shared import and hand-off scripts before its own, and they exist", () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/import.js", "../shared/handoff.js", "../shared/image.js", "src/persona.js", "src/samples.js", "src/app.js"]);
  for (const s of srcs) assert.ok(fs.existsSync(path.join(__dirname, "..", s)), s);
});

test("the import panel sits in a Paste or open rows box under the persona buttons", () => {
  assert.match(html, /id="del-persona"[\s\S]*?<\/div>\s*<details class="imp-details" id="import-details">\s*<summary>Paste or open rows<\/summary>\s*<div id="import-box"><\/div>\s*<\/details>/);
  assert.match(app, /idPrefix: "persona-imp"/);
});

test("the Next step box ends the export section with the Story Checker button", () => {
  assert.match(html, /<textarea id="export"[^>]*><\/textarea>\s*<section class="handoff-box" id="handoff" aria-labelledby="handoff-title">\s*<h3 class="handoff-title" id="handoff-title">Next step<\/h3>/);
  assert.ok(html.includes(`>${P.HANDOFF_BUTTON}</button>`));
});

// ---------------------------------------------------------------------------
// Story Checker's own merge and parser (read only; tested in its folder)

test("Story Checker reads each goal as its own story", () => {
  const E = require("../../story-checker/src/exchange.js");
  const S = require("../../story-checker/src/parse.js");
  const set = sample("invoice-approval");
  const p = H.accept(JSON.stringify(H.make(P.handoffPayload(set, 0), 1)), "story-checker", 2);
  const merged = E.mergeStories("", p.text);
  assert.equal(merged.added, set.personas[0].goals.length);
  const stories = S.parseStories(merged.text).stories;
  assert.equal(stories.length, 3);
  assert.match(stories[0].narrative.text, /^As an accounts payable clerk, I want to get every invoice approved/);
  // A name, not a role, still reads as a story.
  const named = P.normalize({ personas: [{ label: "Maria", goals: ["Close the month in three days"] }] });
  assert.equal(S.parseStories(E.mergeStories("", P.storiesFor(named, 0)).text).stories.length, 1);
});
