// Run with: node --test
// Reading inventories exported from Jira or Azure DevOps, and the CSV
// download reading back as the same rows.
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/sorter.js");
const { SAMPLES } = require("../src/samples.js");

const row = (fields) => Object.assign(S.blankRow(), fields);
const tsv = (...lines) => lines.map((l) => (Array.isArray(l) ? l.join("\t") : l)).join("\n");
const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csv = (...lines) => lines.map((l) => l.map(cell).join(",")).join("\r\n");
const strip = (rows) => rows.map(({ id, ...rest }) => rest);

// What a usage review is about: the rows and the columns they came with.
function model(parsed) {
  return { rows: strip(parsed.rows), extraHeaders: parsed.format.extraHeaders, optional: parsed.format.optional };
}

// ---------------------------------------------------------------------------
// Jira and Azure DevOps headers

test("a Jira export's columns are matched: Summary, Issue Type, Description, Comment", () => {
  const text = csv(
    ["Issue key", "Summary", "Issue Type", "Status", "Description", "Comment", "Custom field (Story Points)"],
    ["OPS-12", "Order search screen", "Story", "To Do", "Find an order to answer a customer's question", "Slow, and people keep their own spreadsheet", "3"],
  );
  const { rows, format, issues } = S.parseInventory(text);
  assert.equal(format.hasHeader, true);
  assert.equal(rows[0].item, "Order search screen");
  assert.equal(rows[0].type, "Story");
  assert.equal(rows[0].decision, "Find an order to answer a customer's question");
  assert.equal(rows[0].notes, "Slow, and people keep their own spreadsheet");
  // Columns the sorter has no use for are kept, so nothing is lost.
  assert.deepEqual(format.extraHeaders, ["Issue key", "Status", "Custom field (Story Points)"]);
  assert.deepEqual(rows[0].extra, ["OPS-12", "To Do", "3"]);
  assert.ok(!issues.some((i) => i.level !== "info"));
});

test("an Azure DevOps export's columns are matched: Title, Work Item Type, Description", () => {
  const text = tsv(
    ["ID", "Work Item Type", "Title", "State", "Description", "Tags"],
    ["4021", "Feature", "Month-end sales report", "New", "Monthly sales figures for the board pack", "finance; reports"],
  );
  const { rows, format } = S.parseInventory(text);
  assert.equal(rows[0].item, "Month-end sales report");
  assert.equal(rows[0].type, "Feature");
  assert.equal(rows[0].decision, "Monthly sales figures for the board pack");
  assert.deepEqual(format.extraHeaders, ["ID", "State", "Tags"]);
});

test("Task still means the template's decision or task column, not the item", () => {
  const { rows } = S.parseInventory(tsv(["Item", "Task", "Details"], ["Pick list", "Which items to pick today", "x"]));
  assert.equal(rows[0].item, "Pick list");
  assert.equal(rows[0].decision, "Which items to pick today");
  assert.deepEqual(rows[0].extra, ["x"], "only the first column for a field is used; the second is kept as an extra");
});

// ---------------------------------------------------------------------------
// The CSV download reads back as the same rows

const AWKWARD = [
  row({ item: "Order entry", type: "screens", who: "Customer service, \"front desk\"", often: "every day", decision: "Enter phone orders", impact: "We couldn't take orders", evidence: "logs and interviews", notes: "Two\nlines, with a comma" }),
  row({ item: "=Totals screen", type: "Report", who: "-", often: "Never", impact: "Nothing", group: "keep", notes: "@mention" }),
  row({ item: "Fax screen", who: "Nobody", often: "Never", impact: "Nothing", group: "Migrate?", confirmedBy: "Ops lead" }),
  row({ item: "", type: "Screen", notes: "A row without a name" }),
  row({ item: "Pick list", often: "Daily", uses90: "1,250", users: "6", group: "Retire" }),
];

test("every sample's CSV download reads back as the same rows, groups and columns", () => {
  for (const s of SAMPLES) {
    const first = S.parseInventory(s.text);
    const analyses = S.analyze(first.rows);
    const back = S.parseInventory(S.csvExport(analyses, first.format));
    assert.deepEqual(model(back), model(first), s.id);
    assert.ok(!back.issues.some((i) => i.level !== "info"), s.id);
    // The same suggestions, and nothing became your choice on the way.
    const again = S.analyze(back.rows);
    assert.deepEqual(again.map((a) => [a.final.group, a.final.source, a.suggestion.confidence]), analyses.map((a) => [a.final.group, a.final.source, a.suggestion.confidence]), s.id);
  }
});

test("answers are written as typed: synonyms, quotes, line breaks, formulas and odd groups survive", () => {
  const format = { delimiter: "\t", hasHeader: true, optional: { uses90: true, users: true }, extraHeaders: ["Owner team"] };
  const rows = AWKWARD.map((r, i) => Object.assign(r, { extra: [`Team ${i}`] }));
  const out = S.csvExport(S.analyze(rows), format);
  assert.match(out, /^Item,Type,Who uses it,How often,.*,Uses in last 90 days,Users,Owner team,Suggested group,Confidence,Why,Checks\r\n/);
  assert.match(out, /\r\n'=Totals screen,/, "formula-like cells are guarded for spreadsheets");
  const back = S.parseInventory(out);
  assert.deepEqual(model(back), { rows: strip(rows), extraHeaders: ["Owner team"], optional: { uses90: true, users: true } });
  assert.equal(back.rows[0].often, "every day", "not rewritten as Daily");
  assert.equal(back.rows[1].item, "=Totals screen");
  assert.equal(back.rows[1].who, "-");
  assert.equal(back.rows[2].group, "Migrate?");
});

test("Group holds only your own groups; the rules' suggestion is in Suggested group", () => {
  const rows = [row({ item: "Fax", who: "Nobody", often: "Never", impact: "Nothing" }), row({ item: "Orders", who: "Nobody", often: "Never", impact: "Nothing", group: "Migrate" })];
  const back = S.parseInventory(S.csvExport(S.analyze(rows), S.parseInventory("").format));
  assert.equal(back.rows[0].group, "", "a suggestion doesn't become your choice");
  assert.equal(back.rows[1].group, "Migrate");
  const header = S.csvExport(S.analyze(rows), null).split("\r\n")[0].split(",");
  const cells = S.csvExport(S.analyze(rows), null).split("\r\n")[1].split(",");
  assert.equal(cells[header.indexOf("Group")], "");
  assert.equal(cells[header.indexOf("Suggested group")], "Retire");
});

test("exporting, opening and exporting again gives the same file", () => {
  for (const s of SAMPLES) {
    const first = S.parseInventory(s.text);
    const csv1 = S.csvExport(S.analyze(first.rows), first.format);
    const back = S.parseInventory(csv1);
    assert.equal(S.csvExport(S.analyze(back.rows), back.format), csv1, s.id);
  }
});

test("the sorter's own four columns are worked out again, not kept as extra columns", () => {
  const text = csv(["Item", "How often", "Owner team", "Suggested group", "Confidence", "Why", "Checks"], ["Fax", "Never", "Sales", "Retire", "Low", "Used Never.", ""]);
  const { rows, format, issues } = S.parseInventory(text);
  assert.deepEqual(format.extraHeaders, ["Owner team"]);
  assert.deepEqual(rows[0].extra, ["Sales"]);
  assert.equal(rows[0].group, "", "Suggested group isn't read as your Group");
  assert.ok(issues.some((i) => i.level === "info" && /Suggested group, Confidence, Why, and Checks come from this sorter's CSV download/.test(i.message)));
});

test("a column of your own called Why or Confidence is kept and exported", () => {
  const { rows, format, issues } = S.parseInventory(tsv(["Item", "Why", "Confidence"], ["Orders", "Board asked for it", "High"]));
  assert.deepEqual(format.extraHeaders, ["Why", "Confidence"]);
  assert.deepEqual(rows[0].extra, ["Board asked for it", "High"]);
  assert.ok(!issues.some((i) => /worked out again/.test(i.message)));
  const out = S.csvExport(S.analyze(rows), format);
  assert.match(out.split("\r\n")[0], /,Why,Confidence,Suggested group,Confidence,Why,Checks$/);
  assert.deepEqual(model(S.parseInventory(out)), model({ rows, format }));
});

test("work saved before holding the four columns as extras writes them only once", () => {
  const format = { delimiter: ",", hasHeader: true, optional: { uses90: false, users: false }, extraHeaders: ["Owner team", "Suggested group", "Confidence", "Why", "Checks"] };
  const rows = [row({ item: "Fax", often: "Never", extra: ["Sales", "Retire", "Low", "x", ""] })];
  const header = S.csvExport(S.analyze(rows), format).split("\r\n")[0];
  assert.equal(header, "Item,Type,Who uses it,How often,Decision or task it supports,What happens if it disappears,Evidence,Group,Confirmed by,Notes,Owner team,Suggested group,Confidence,Why,Checks");
});
