// Run with: node --test
// Importing rows (the shared import panel's mapping and this tool's merge),
// reading this tool's own CSV back, and the hand-offs to other tools.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const M = require("../src/map.js");
const { SAMPLES } = require("../src/samples.js");
const I = require("../../shared/import.js");
const H = require("../../shared/handoff.js");

// What the panel does with pasted text: read it, guess the columns, make records.
function records(text) {
  const table = I.parseTable(text);
  const guess = I.guessColumns(table.rows[0], M.IMPORT_FIELDS);
  const out = I.toRecords(table, guess.map, guess.hasHeader, M.IMPORT_FIELDS);
  return { ...out, guess, table };
}

function columnsOf(text) {
  const { guess, table } = records(text);
  const named = {};
  for (const [key, col] of Object.entries(guess.map)) named[key] = col < 0 ? null : table.rows[0][col];
  return named;
}

const sample = (id) => SAMPLES.find((s) => s.id === id).map;

// ---------------------------------------------------------------------------
// Column mapping

test("the panel's fields are the tool's own: name, role, influence, interest, attitude, notes", () => {
  assert.deepEqual(M.IMPORT_FIELDS.map((f) => f.key), ["name", "role", "influence", "interest", "attitude", "notes"]);
  assert.deepEqual(M.IMPORT_FIELDS.filter((f) => f.required).map((f) => f.key), ["name"]);
});

test("a plain spreadsheet header maps every field", () => {
  assert.deepEqual(columnsOf("Name\tRole\tInfluence\tInterest\tAttitude\tNotes\nPriya\tFinance lead\t4\t2\tChampion\tSigns off"), {
    name: "Name", role: "Role", influence: "Influence", interest: "Interest", attitude: "Attitude", notes: "Notes",
  });
});

test("a lone Role column is the name, because the tool asks for a name or a role", () => {
  assert.deepEqual(columnsOf("Role,Power,Interest,Stance\nFinance lead,H,L,Neutral"), {
    name: "Role", role: null, influence: "Power", interest: "Interest", attitude: "Stance", notes: null,
  });
});

test("a Jira-style export maps Summary, Description and custom score fields", () => {
  const text = [
    "Issue key,Summary,Issue Type,Status,Custom field (Influence),Custom field (Interest),Labels,Description",
    "STK-1,Head of sales,Task,To Do,High,Medium,blocker,Worried about big orders",
  ].join("\n");
  assert.deepEqual(columnsOf(text), {
    name: "Summary", role: null, influence: "Custom field (Influence)", interest: "Custom field (Interest)", attitude: null, notes: "Description",
  });
  const p = M.personFromRecord(records(text).records[0], I.readLevel);
  assert.deepEqual(p, { name: "Head of sales", influence: 4, interest: 3, attitude: "neutral", notes: "Worried about big orders" });
});

test("an Azure DevOps-style export maps Title, Description and the tool's own columns", () => {
  const text = [
    "ID,Work Item Type,Title,State,Assigned To,Influence,Interest,Attitude,Description",
    "301,Task,Internal audit,New,,80%,20%,Sceptical,Checks approvals",
  ].join("\n");
  assert.deepEqual(columnsOf(text), {
    name: "Title", role: null, influence: "Influence", interest: "Interest", attitude: "Attitude", notes: "Description",
  });
  const p = M.personFromRecord(records(text).records[0], I.readLevel);
  assert.deepEqual(p, { name: "Internal audit", influence: 4, interest: 1, attitude: "resistant", notes: "Checks approvals" });
});

test("rows with no name or role are skipped and reported", () => {
  const r = records("Name,Influence\nPriya,4\n,5\nSam,2");
  assert.equal(r.records.length, 2);
  assert.deepEqual(r.skipped, [{ line: 3, reason: "no name" }]);
});

// ---------------------------------------------------------------------------
// Rows to people

test("readAttitude maps everyday words to the tool's three attitudes", () => {
  for (const w of ["Supportive", "champion", "Supporter", "positive", "Advocate", "in favour", "+", "for", "Keen"]) assert.equal(M.readAttitude(w), "supportive", w);
  for (const w of ["resistant", "Against", "blocker", "Negative", "opposed", "sceptical", "-", "Blocker (budget)"]) assert.equal(M.readAttitude(w), "resistant", w);
  for (const w of ["", "neutral", "Unknown", "on the fence", "mixed", "Waiting for the budget", "something else"]) assert.equal(M.readAttitude(w), "neutral", w);
  assert.equal(M.readAttitude("Not supportive"), "resistant");
  assert.equal(M.readAttitude("not against it"), "neutral");
});

test("levels are read the way the import panel reads them: numbers, words and percentages", () => {
  const p = (influence, interest) => M.personFromRecord({ name: "A", influence, interest }, I.readLevel);
  assert.deepEqual([p("5", "1").influence, p("5", "1").interest], [5, 1]);
  assert.deepEqual([p("High", "Low").influence, p("High", "Low").interest], [4, 2]);
  assert.deepEqual([p("Very high", "very low").influence, p("Very high", "very low").interest], [5, 1]);
  assert.deepEqual([p("90%", "35%").influence, p("90%", "35%").interest], [5, 2]);
  assert.deepEqual([p("4 - High", "Medium").influence, p("4 - High", "Medium").interest], [4, 3]);
  assert.deepEqual([p("", "lots").influence, p("", "lots").interest], [null, null], "blank or unreadable stays not rated");
  assert.equal(p("7", "").influence, null, "off the 1 to 5 scale stays not rated");
});

test("without the shared reader, plain numbers still count", () => {
  assert.equal(M.personFromRecord({ name: "A", influence: "4", interest: "High" }).influence, 4);
  assert.equal(M.personFromRecord({ name: "A", influence: "4", interest: "High" }).interest, null);
});

test("a role next to a name goes into the notes; a role on its own is the name", () => {
  assert.deepEqual(M.personFromRecord({ name: "Priya", role: "Finance lead", notes: "Signs off the budget" }), {
    name: "Priya", influence: null, interest: null, attitude: "neutral", notes: "Finance lead. Signs off the budget",
  });
  assert.equal(M.personFromRecord({ name: "Priya", role: "Finance lead" }).notes, "Finance lead");
  assert.deepEqual(M.personFromRecord({ name: "", role: "Finance lead", notes: "x" }).name, "Finance lead");
  assert.equal(M.personFromRecord({ name: "", role: "Finance lead", notes: "x" }).notes, "x");
});

test("the apostrophe our exports put before formula-like text comes off again", () => {
  assert.equal(M.unguard("'=SUM(A1)"), "=SUM(A1)");
  assert.equal(M.unguard("'-5 days"), "-5 days");
  assert.equal(M.unguard("it's fine"), "it's fine");
  assert.equal(M.personFromRecord({ name: "'@ops team" }).name, "@ops team");
});

test("Add to my list puts the rows after the people already there and never removes anyone", () => {
  const before = sample("ordering-system");
  const r = M.importPeople(before, [{ name: "Legal counsel", influence: "4", interest: "2", attitude: "neutral" }, { name: "Trainers" }], "add", I.readLevel);
  assert.equal(r.added, 2);
  assert.equal(r.unrated, 1);
  assert.equal(r.map.name, before.name);
  assert.equal(r.map.people.length, before.people.length + 2);
  assert.deepEqual(r.map.people.slice(0, before.people.length), before.people);
  assert.deepEqual(r.map.people.at(-2), { name: "Legal counsel", influence: 4, interest: 2, attitude: "neutral", notes: "" });
  assert.equal(before.people.length, 8, "the map it was given is unchanged");
});

test("Replace my list keeps the project name and swaps the people", () => {
  const r = M.importPeople(sample("office-move"), [{ name: "Landlord", influence: "H", interest: "L", attitude: "against" }], "replace", I.readLevel);
  assert.deepEqual(r.map, { name: "Office move", people: [{ name: "Landlord", influence: 4, interest: 2, attitude: "resistant", notes: "" }] });
});

// ---------------------------------------------------------------------------
// This tool's own CSV reads back in

test("the CSV download imports back with the same people, scores, attitudes and notes", () => {
  for (const s of SAMPLES) {
    const csv = "﻿" + M.toCSV(s.map);
    const r = records(csv);
    assert.equal(r.guess.hasHeader, true, s.id);
    assert.deepEqual(r.skipped, [], s.id);
    const back = M.importPeople({ name: s.map.name, people: [] }, r.records, "replace", I.readLevel).map;
    assert.deepEqual(back, M.normalize(s.map), s.id);
  }
});

test("people not rated yet, quotes, commas and formula-like notes survive the round trip", () => {
  const map = { name: "Round trip", people: [
    { name: "Head of \"sales\", north", influence: null, interest: 4, attitude: "resistant", notes: "-10% budget, maybe" },
    { name: "Ops", influence: 2, interest: null, attitude: "supportive", notes: "=not a formula" },
    { name: "Board", influence: 5, interest: 5, attitude: "neutral", notes: "Line one\nline two" },
  ] };
  const back = M.importPeople({ name: "Round trip", people: [] }, records(M.toCSV(map)).records, "replace", I.readLevel).map;
  assert.deepEqual(back.people.slice(0, 2), map.people.slice(0, 2));
  assert.equal(back.people[2].notes, "Line one line two", "a line break in a note becomes a space");
});

// ---------------------------------------------------------------------------
// Hand-offs

test("namedPeople lists people with a name, in table order, each once", () => {
  const map = { name: "", people: [
    { name: "Finance lead" }, { name: "  " }, { name: "", notes: "only notes" }, { name: "Order  desk team" }, { name: "finance LEAD" }, { name: "IT support" },
  ] };
  assert.deepEqual(M.namedPeople(map), ["Finance lead", "Order desk team", "IT support"]);
});

test("the RACI hand-off sends one name per line, as roles", () => {
  const p = M.handoffPayload(sample("ordering-system"), "raci-chart");
  assert.deepEqual(p, {
    from: "stakeholder-map", to: "raci-chart", label: "8 roles", format: "lines", data: null,
    text: "Project sponsor\nHead of sales\nFinance lead\nOrder desk team\nWarehouse supervisor\nCustomer service team\nIT support\nOutside auditor",
  });
});

test("the interview hand-off sends the same names as attendees", () => {
  const p = M.handoffPayload({ name: "x", people: [{ name: "Priya" }, { name: "" }] }, "interview-questions");
  assert.deepEqual(p, { from: "stakeholder-map", to: "interview-questions", label: "1 attendee", format: "lines", text: "Priya", data: null });
});

test("there is nothing to send without a name, or to a tool it doesn't hand off to", () => {
  assert.equal(M.handoffPayload({ name: "x", people: [{ name: "", notes: "n" }] }, "raci-chart"), null);
  assert.equal(M.handoffPayload(sample("office-move"), "roadmap"), null);
});

test("hand-off payloads go through the shared contract unchanged", () => {
  const p = M.handoffPayload(sample("expense-claims"), "interview-questions");
  const made = H.make(p, 1000);
  const back = H.accept(JSON.stringify(made), "interview-questions", 1000 + 60 * 1000);
  assert.equal(back.text, p.text);
  assert.equal(back.format, "lines");
  assert.equal(H.TOOL_NAMES[p.to], "Interview Question Builder");
  assert.equal(H.TOOL_NAMES[M.HANDOFF_FROM], "Stakeholder Map");
  for (const to of Object.keys(M.HANDOFF_TARGETS)) assert.ok(H.TOOL_NAMES[to], to);
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page loads the shared import and hand-off scripts before its own", () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/import.js", "../shared/handoff.js", "../shared/image.js", "src/map.js", "src/samples.js", "src/storage.js", "src/app.js"]);
});

test("the import panel sits in a Paste or open rows box under the stakeholders", () => {
  assert.match(html, /<details class="imp-details" id="import-details">\s*<summary>Paste or open rows<\/summary>\s*<div id="import-box"><\/div>\s*<\/details>\s*<\/section>/);
  assert.match(app, /idPrefix: "sm-imp"/);
});

test("the Next step box has a button for each hand-off, with the right words", () => {
  const box = html.match(/<section class="handoff-box"[\s\S]*?<\/section>/)[0];
  assert.match(box, /<h3 class="handoff-title" id="handoff-title">Next step<\/h3>/);
  for (const [to, t] of Object.entries(M.HANDOFF_TARGETS)) {
    assert.ok(box.includes(`data-to="${to}"`), to);
    assert.ok(box.includes(`>${t.button}</button>`), t.button);
  }
  assert.match(box, /<p class="handoff-hint" id="handoff-hint"><\/p>/);
});

// ---------------------------------------------------------------------------
// The receiving tools' own merge functions (read only; those tools are
// tested in their own folders)

test("RACI Chart Maker adds the names as roles", () => {
  const R = require("../../raci-chart/src/raci.js");
  const p = H.accept(JSON.stringify(H.make(M.handoffPayload(sample("expense-claims"), "raci-chart"), 1)), "raci-chart", 2);
  const got = R.receiveHandoff(p, null);
  assert.deepEqual(got.added, M.namedPeople(sample("expense-claims")));
  for (const name of got.added) assert.ok(got.chart.roles.includes(name), name);
});
