// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../backlog.js");
const I = require("../import.js");

const RETURN = {
  title: "Start a return",
  story: "As a customer, I want to start a return online so that I can send back an item I don't need.",
  description: "Returns are open for 30 days after delivery.",
  criteria: ["Given a delivered order, when I choose Return, then I can pick the items", "- I must pick a reason"],
  type: "story",
  parent: "Customer returns",
  priority: "Must",
  labels: ["Release 1", "returns desk"],
};
const LABEL_TASK = { title: "Set up the label printer", type: "task", priority: "Low", labels: ["ops"] };

// Read a CSV back with the shared importer, so quoting is checked for real.
const read = (csv) => I.parseTable(csv).rows;

test("TARGETS lists Jira and Azure DevOps", () => {
  assert.deepEqual(B.TARGETS, [{ id: "jira", label: "Jira" }, { id: "azure-devops", label: "Azure DevOps" }]);
});

test("Jira CSV has the agreed columns", () => {
  const rows = read(B.toCSV([RETURN], "jira"));
  assert.deepEqual(rows[0], ["Summary", "Issue Type", "Description", "Priority", "Labels", "Parent"]);
});

test("Jira CSV: description is the story, the description, then the criteria", () => {
  const [, row] = read(B.toCSV([RETURN], "jira"));
  assert.equal(row[0], "Start a return");
  assert.equal(row[1], "Story");
  assert.equal(row[2], [
    RETURN.story,
    "",
    "Returns are open for 30 days after delivery.",
    "",
    "Acceptance criteria:",
    "- Given a delivered order, when I choose Return, then I can pick the items",
    "- I must pick a reason",
  ].join("\n"));
  assert.equal(row[3], "Highest");
  assert.equal(row[4], "Release-1 returns-desk");
  assert.equal(row[5], "Customer returns");
});

test("Jira CSV: tasks, no criteria heading when there are none, and priorities by name", () => {
  const [, row] = read(B.toCSV([LABEL_TASK], "jira"));
  assert.deepEqual(row, ["Set up the label printer", "Task", "", "Low", "ops", ""]);
});

test("Azure DevOps CSV has the agreed columns", () => {
  const rows = read(B.toCSV([RETURN], "azure-devops"));
  assert.deepEqual(rows[0], ["Work Item Type", "Title", "Description", "Acceptance Criteria", "Priority", "Tags", "Parent"]);
});

test("Azure DevOps CSV: story and description, criteria one per line, priority 1 to 4, tags", () => {
  const [, row] = read(B.toCSV([RETURN], "azure-devops"));
  assert.equal(row[0], "User Story");
  assert.equal(row[1], "Start a return");
  assert.equal(row[2], `${RETURN.story}\n\nReturns are open for 30 days after delivery.`);
  assert.equal(row[3], "Given a delivered order, when I choose Return, then I can pick the items\nI must pick a reason");
  assert.equal(row[4], "1");
  assert.equal(row[5], "Release 1; returns desk");
  assert.equal(row[6], "Customer returns");
  const [, task] = read(B.toCSV([LABEL_TASK], "azure-devops"));
  assert.deepEqual(task, ["Task", "Set up the label printer", "", "", "4", "ops", ""]);
});

test("priorities map to Jira names and Azure DevOps numbers, unknown ones stay blank", () => {
  const cases = [
    ["Highest", "Highest", "1"], ["critical", "Highest", "1"], ["Should", "High", "2"], ["High", "High", "2"],
    ["Could", "Medium", "3"], ["medium", "Medium", "3"], ["low", "Low", "4"], ["Won’t", "Lowest", "4"],
    ["Lowest", "Lowest", "4"], ["2", "High", "2"], ["3 - Medium", "Medium", "3"], ["soon", "", ""], ["", "", ""],
  ];
  for (const [given, jira, ado] of cases) {
    const item = { title: "X", priority: given };
    assert.equal(B.toRows([item], "jira")[1][3], jira, `Jira ${given}`);
    assert.equal(B.toRows([item], "azure-devops")[1][4], ado, `ADO ${given}`);
  }
});

test("CSV quotes commas, quotes and line breaks, and ends every line with CRLF", () => {
  const csv = B.toCSV([{ title: 'Export "all", then email', description: "Line one\nLine two" }], "jira");
  assert.ok(csv.includes('"Export ""all"", then email"'));
  assert.ok(csv.includes('"Line one\nLine two"'));
  assert.ok(csv.endsWith("\r\n"));
  assert.equal(csv.charCodeAt(0), "S".charCodeAt(0), "no byte-order mark");
  assert.deepEqual(read(csv)[1].slice(0, 3), ['Export "all", then email', "Story", "Line one\nLine two"]);
});

test("CSV guards a leading =, +, - or @ against running as a formula", () => {
  const rows = B.toRows([{ title: "=SUM(A1)" }], "jira");
  assert.equal(rows[1][0], "=SUM(A1)");
  assert.ok(B.toCSV([{ title: "=SUM(A1)" }], "jira").includes("\r\n'=SUM(A1),"));
});

test("titles lose a leading 'to ' and a trailing period", () => {
  assert.equal(B.shortTitle("to export the report."), "Export the report");
  assert.equal(B.shortTitle("To print a label..."), "Print a label");
  assert.equal(B.shortTitle("  Check   stock levels  "), "Check stock levels");
  assert.equal(B.shortTitle("iPhone app login."), "iPhone app login");
  assert.equal(B.shortTitle("Totals by region"), "Totals by region");
});

test("long titles are cut to 120 characters at a word", () => {
  const long = "Approve supplier invoices " + "with every line checked against the order ".repeat(5);
  const t = B.shortTitle(long);
  assert.ok(t.length <= 120, `length ${t.length}`);
  assert.ok(t.endsWith("…"));
  assert.ok(!/\s…$/.test(t));
});

test("a missing title comes from the story's I want part, then the description", () => {
  assert.equal(B.titleFor({ story: "As a returns desk agent, I want to see every open return, so that none are missed." }), "See every open return");
  assert.equal(B.titleFor({ story: "As a customer I need a refund within 5 days" }), "A refund within 5 days");
  assert.equal(B.titleFor({ description: "\n\nCheck the label prints.\nMore text" }), "Check the label prints");
  assert.equal(B.titleFor({}), "");
});

test("items with nothing to call them are left out, and labels are cleaned", () => {
  const rows = B.toRows([{ story: "" }, null, { title: "Keep me", labels: ["A b", "a B", " ", "c"] }], "jira");
  assert.equal(rows.length, 2);
  assert.equal(rows[1][4], "A-b c");
  const ado = B.toRows([{ title: "Keep me", labels: ["A b", "a B", "c"] }], "azure-devops");
  assert.equal(ado[1][5], "A b; c");
});

test("criteria that span lines become one line each; blank ones are dropped", () => {
  const item = { title: "Refund", criteria: ["Refund is paid\n  within 5 days", "", "* Damaged items need a photo"] };
  const jira = B.toRows([item], "jira")[1][2];
  assert.equal(jira, "Acceptance criteria:\n- Refund is paid within 5 days\n- Damaged items need a photo");
  assert.equal(B.toRows([item], "azure-devops")[1][3], "Refund is paid within 5 days\nDamaged items need a photo");
});

test("an unknown target falls back to Jira, and no items give just the header", () => {
  assert.deepEqual(B.toRows([], "trello"), [B.COLUMNS.jira.slice()]);
  assert.equal(B.toCSV(null, "azure-devops"), "Work Item Type,Title,Description,Acceptance Criteria,Priority,Tags,Parent\r\n");
});

test("a Jira backlog CSV imports back through the shared importer", () => {
  const csv = B.toCSV([RETURN, LABEL_TASK], "jira");
  const t = I.parseTable(csv);
  const fields = [
    { key: "title", label: "Title", required: true },
    { key: "type", label: "Type" },
    { key: "description", label: "Description" },
    { key: "priority", label: "Priority" },
    { key: "parent", label: "Parent" },
  ];
  const g = I.guessColumns(t.rows[0], fields);
  const r = I.toRecords(t, g.map, g.hasHeader, fields);
  assert.deepEqual(r.records.map((x) => [x.title, x.type, x.priority, x.parent]), [
    ["Start a return", "Story", "Highest", "Customer returns"],
    ["Set up the label printer", "Task", "Low", ""],
  ]);
});
