// Run with: node --test
// Jira and Azure DevOps column names in the import, the table's own CSV
// opened on a blank page, and the supplier invoice sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../src/table.js");
const { SAMPLES } = require("../src/samples.js");

const { ANY } = T;
const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).table);

test("an ID or Issue key column numbers the rules, and Comments or Remarks are notes", () => {
  const csv = [
    "ID,Matches the order,Supplier,What happens,Handled by,Comments",
    "1,Yes,Approved,Pay,Rule,Checked monthly",
    "2,No,Any,Hold,Person decides,",
  ].join("\n");
  const { table, notes } = T.importTable(csv);
  assert.deepEqual(table.conditions.map((c) => c.name), ["Matches the order", "Supplier"]);
  assert.equal(table.outcome, "What happens");
  assert.deepEqual(table.rules[0], { when: ["Yes", "Approved"], outcome: "Pay", handledBy: "Rule", notes: "Checked monthly" });
  assert.deepEqual(table.rules[1].when, ["No", ANY]);
  assert.ok(!notes.some((n) => /left out/.test(n)), notes.join("\n"));

  const jira = T.importTable("Issue key\tUrgent\tOutcome\tRemarks\nOPS-1\tYes\tCall\tWithin an hour\n");
  assert.deepEqual(jira.table.conditions.map((c) => c.name), ["Urgent"]);
  assert.equal(jira.table.rules[0].notes, "Within an hour");
});

test("Assignee or Assigned To is an owner column, left out with a note", () => {
  for (const name of ["Assignee", "Assigned To", "Owner"]) {
    const { table, notes } = T.importTable(`Rule;Size;Outcome;${name}\n1;Small;Ship;Sam\n2;Large;Hold;Lee\n`);
    assert.deepEqual(table.conditions.map((c) => c.name), ["Size"], name);
    assert.ok(notes.some((n) => n.startsWith(`${name} isn't part of a decision table here`)), `${name}: ${notes.join(" | ")}`);
  }
});

test("Outcomes is an outcome column even when it isn't just before Handled by", () => {
  const { table } = T.importTable("Size,Outcomes,Colour\nSmall,Ship,Red\n");
  assert.equal(table.outcome, "Outcomes");
  assert.deepEqual(table.conditions.map((c) => c.name), ["Size"]);
});

test("every sample's CSV opens on a blank page with the same rules", () => {
  for (const s of SAMPLES) {
    const t = sample(s.id);
    const { table, notes } = T.importTable(T.toCSV(t), T.blankTable());
    assert.ok(table, s.id);
    assert.deepEqual(table.rules, t.rules, s.id);
    assert.equal(table.outcome, t.outcome, s.id);
    assert.equal(table.useHandledBy, t.useHandledBy, s.id);
    assert.equal(table.hitPolicy, t.hitPolicy, s.id);
    assert.deepEqual(table.conditions.map((c) => c.name), t.conditions.map((c) => c.name), s.id);
    table.conditions.forEach((c, i) => assert.deepEqual([...c.values].sort(), [...t.conditions[i].values].sort(), `${s.id}: ${c.name}`));
    assert.deepEqual(T.analyze(table).gaps, T.analyze(t).gaps, s.id);
    assert.ok(notes.every((n) => !/left out|isn't one of the Handled by/.test(n)), s.id);
  }
});

test("the CSV round trip keeps commas, quotes and formula-like text", () => {
  const t = T.normalize({
    name: "Fees",
    conditions: [{ name: "Fee, if any", values: ["=Zero", "-5%"], phrase: "" }],
    outcome: "Say \"why\"",
    useHandledBy: true,
    hitPolicy: "first",
    rules: [
      { when: ["=Zero"], outcome: "@Mention finance", handledBy: "Rule", notes: "a, b" },
      { when: ["-5%"], outcome: "+1 day", handledBy: "Person decides", notes: "" },
    ],
  });
  const back = T.importTable(T.toCSV(t), t).table;
  assert.deepEqual(back, t);
});

test("supplier invoice approval: no gaps, and rules 3 and 4 disagree about a new supplier's mismatched invoice", () => {
  const t = sample("invoice-approval");
  const a = T.analyze(t);
  assert.equal(a.total, 8);
  assert.deepEqual(a.gaps, []);
  assert.deepEqual(a.findings.map((f) => f.kind), ["conflict"]);
  assert.deepEqual(a.findings[0].rules, [2, 3]);
  assert.deepEqual(a.findings[0].cases, [["No", "Under $5,000", "New"], ["No", "$5,000 or more", "New"]]);
  assert.equal(T.handledBySummary(t).rows.find((r) => r.label === "Person decides").count, 2);
});

test("samples use generic names only", () => {
  assert.doesNotMatch(JSON.stringify(SAMPLES), /Inc\.|Ltd|LLC|Corp|SAP|Oracle|Coupa|Ariba/);
});

test("the page loads the shared import script first and uses its Excel note", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/import.js", "src/table.js", "src/samples.js", "src/storage.js", "src/app.js"]);
  assert.match(app, /Imp\.isExcelFile\(file\.name\)\) return say\(Imp\.EXCEL_MESSAGE, "warn"\)/);
});
