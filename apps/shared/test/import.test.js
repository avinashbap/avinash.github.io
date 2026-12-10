// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const I = require("../import.js");

// parseTable

test("parseTable reads tab-separated rows and trims cells", () => {
  const t = I.parseTable("Item\tPoints\n  Login page \t 3\nExport\t5\n");
  assert.equal(t.delimiter, "\t");
  assert.deepEqual(t.rows, [["Item", "Points"], ["Login page", "3"], ["Export", "5"]]);
});

test("parseTable reads comma-separated rows with quoted commas and doubled quotes", () => {
  const t = I.parseTable('Title,Notes\n"Export, then email","Say ""hello"""\nPlain,text');
  assert.equal(t.delimiter, ",");
  assert.deepEqual(t.rows, [["Title", "Notes"], ["Export, then email", 'Say "hello"'], ["Plain", "text"]]);
});

test("parseTable prefers semicolons when they split every row (decimal commas stay whole)", () => {
  const t = I.parseTable("Item;Effort\nLogin;1,5\nExport;2,5");
  assert.equal(t.delimiter, ";");
  assert.deepEqual(t.rows[1], ["Login", "1,5"]);
});

test("parseTable picks commas when only the data rows have semicolons", () => {
  const t = I.parseTable("Summary,Description\nLogin,Do this; then that\nExport,a; b");
  assert.equal(t.delimiter, ",");
  assert.deepEqual(t.rows[1], ["Login", "Do this; then that"]);
});

test("parseTable picks tabs over commas inside cells", () => {
  const t = I.parseTable("Item\tNotes\nLogin, export\tA, B, C\n");
  assert.equal(t.delimiter, "\t");
  assert.deepEqual(t.rows[1], ["Login, export", "A, B, C"]);
});

test("parseTable keeps line breaks inside quoted cells and reports each row's first line", () => {
  const t = I.parseTable('Key,Description\r\nAB-1,"First line\r\nSecond line"\r\nAB-2,One line\r\n');
  assert.deepEqual(t.rows, [["Key", "Description"], ["AB-1", "First line\nSecond line"], ["AB-2", "One line"]]);
  assert.deepEqual(t.lines, [1, 2, 4]);
});

test("parseTable strips the byte-order mark", () => {
  const t = I.parseTable("﻿Title,Points\nA,1");
  assert.equal(t.rows[0][0], "Title");
});

test("parseTable drops blank rows at both ends but keeps blank rows in between", () => {
  const t = I.parseTable("\n\nTitle,Points\nA,1\n,\nB,2\n\n,\n");
  assert.deepEqual(t.rows, [["Title", "Points"], ["A", "1"], ["", ""], ["B", "2"]]);
  assert.deepEqual(t.lines, [3, 4, 5, 6]);
});

test("parseTable falls back to reading line by line when a quote is never closed", () => {
  const t = I.parseTable('Title,Notes\nA "quote,left open\nB,fine\n"Broken,cell');
  assert.equal(t.delimiter, ",");
  assert.equal(t.rows.length, 4);
  assert.deepEqual(t.rows[2], ["B", "fine"]);
  assert.deepEqual(t.rows[3], ['"Broken', "cell"]);
});

test("parseTable reads a plain list as one column, even with commas in it", () => {
  const t = I.parseTable("Fix the login page, then deploy\nExport the report\nImport users");
  assert.deepEqual(t.rows, [["Fix the login page, then deploy"], ["Export the report"], ["Import users"]]);
});

test("parseTable handles empty and missing input", () => {
  assert.deepEqual(I.parseTable("").rows, []);
  assert.deepEqual(I.parseTable(null).rows, []);
  assert.deepEqual(I.parseTable("   \n\n").rows, []);
});

test("parseTable handles a quoted empty cell and a quote in the middle of a cell", () => {
  const t = I.parseTable('Item,Size,Notes\n"",3,a 5" screen\nB,,x');
  assert.deepEqual(t.rows[1], ["", "3", 'a 5" screen']);
  assert.deepEqual(t.rows[2], ["B", "", "x"]);
});

test("parseTable allows a space before a quoted cell", () => {
  const t = I.parseTable('Item, Notes\nA, "one, two"');
  assert.deepEqual(t.rows[1], ["A", "one, two"]);
});

// Excel files

test("isExcelFile spots Excel by name and by its first bytes", () => {
  assert.equal(I.isExcelFile("backlog.xlsx"), true);
  assert.equal(I.isExcelFile("old.XLS "), true);
  assert.equal(I.isExcelFile("backlog.csv"), false);
  assert.equal(I.isExcelFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2])), true);
  assert.equal(I.isExcelFile([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), true);
  assert.equal(I.isExcelFile(new Uint8Array([0x49, 0x74, 0x65, 0x6d]).buffer), false);
  assert.equal(I.isExcelFile({ name: "plan.xlsm" }), true);
  assert.equal(I.isExcelFile(null), false);
  assert.match(I.EXCEL_MESSAGE, /^This is an Excel file\. Save it as CSV/);
});

// Aliases and headers

test("FIELD_ALIASES has Jira and Azure DevOps names and can't be changed by accident", () => {
  assert.ok(I.FIELD_ALIASES.title.includes("summary"));
  assert.ok(I.FIELD_ALIASES.id.includes("issue key"));
  assert.ok(I.FIELD_ALIASES.type.includes("work item type"));
  assert.ok(I.FIELD_ALIASES.points.includes("story point estimate"));
  assert.ok(I.FIELD_ALIASES.release.includes("iteration path"));
  assert.ok(I.FIELD_ALIASES.theme.includes("area path"));
  assert.ok(Object.isFrozen(I.FIELD_ALIASES));
  assert.ok(Object.isFrozen(I.FIELD_ALIASES.title));
  for (const [k, list] of Object.entries(I.FIELD_ALIASES)) for (const a of list) assert.equal(a, a.toLowerCase(), `${k}: ${a}`);
});

test("headerKey reads Jira's custom field and /s names as plain names", () => {
  assert.equal(I.headerKey("Custom field (Story Points)"), "story points");
  assert.equal(I.headerKey("Fix Version/s"), "fix version");
  assert.equal(I.headerKey("  Effort (weeks) "), "effort");
  assert.equal(I.headerKey("﻿Issue  Key:"), "issue key");
});

const BACKLOG = [
  { key: "title", label: "Title", required: true },
  { key: "id", label: "Ref" },
  { key: "type", label: "Type" },
  { key: "points", label: "Points" },
  { key: "status", label: "Status" },
  { key: "description", label: "Description" },
  { key: "owner", label: "Owner" },
  { key: "release", label: "Release" },
  { key: "theme", label: "Theme" },
];

test("guessColumns maps a Jira export header", () => {
  const header = ["Issue key", "Summary", "Issue Type", "Story Points", "Status", "Description"];
  const g = I.guessColumns(header, BACKLOG);
  assert.equal(g.hasHeader, true);
  assert.deepEqual(g.map, { title: 1, id: 0, type: 2, points: 3, status: 4, description: 5, owner: -1, release: -1, theme: -1 });
});

test("guessColumns maps an Azure DevOps export header", () => {
  const header = ["ID", "Work Item Type", "Title", "State", "Assigned To", "Tags"];
  const g = I.guessColumns(header, BACKLOG);
  assert.equal(g.hasHeader, true);
  assert.equal(g.map.id, 0);
  assert.equal(g.map.type, 1);
  assert.equal(g.map.title, 2);
  assert.equal(g.map.status, 3);
  assert.equal(g.map.owner, 4);
  assert.equal(g.map.points, -1);
});

test("guessColumns reads Jira's long column names", () => {
  const header = ["Summary", "Issue key", "Issue id", "Custom field (Story point estimate)", "Fix Version/s", "Component/s", "Sprint"];
  const g = I.guessColumns(header, BACKLOG);
  assert.equal(g.map.id, 1, "Issue key wins over Issue id");
  assert.equal(g.map.points, 3);
  assert.equal(g.map.release, 4, "Fix Version wins over Sprint");
  assert.equal(g.map.theme, 5);
});

test("guessColumns maps fields to columns in order when there's no header", () => {
  const g = I.guessColumns(["Login page", "3", "Done"], BACKLOG);
  assert.equal(g.hasHeader, false);
  assert.equal(g.map.title, 0);
  assert.equal(g.map.id, 1);
  assert.equal(g.map.type, 2);
  assert.equal(g.map.points, -1);
});

test("guessColumns treats a row that's mostly numbers as data", () => {
  const g = I.guessColumns(["Points", "3", "5", "8"], BACKLOG);
  assert.equal(g.hasHeader, false);
});

test("guessColumns falls back to names that contain an alias, and uses each column once", () => {
  const fields = [{ key: "title", label: "Risk" }, { key: "owner", label: "Owner" }, { key: "due", label: "Due" }];
  const g = I.guessColumns(["Risk title", "Action owner", "Due date for action"], fields);
  assert.equal(g.hasHeader, true);
  assert.deepEqual(g.map, { title: 0, owner: 1, due: 2 });
});

test("guessColumns doesn't match short aliases inside other words", () => {
  const fields = [{ key: "criteria", label: "Criteria" }, { key: "id", label: "ID" }];
  const g = I.guessColumns(["Action", "Valid", "Impact", "Criteria"], fields);
  assert.equal(g.map.criteria, 3);
  assert.equal(g.map.id, -1);
});

test("guessColumns uses the field label, the key and extra aliases from the tool", () => {
  const fields = [
    { key: "name", label: "Name", required: true },
    { key: "influence", label: "Influence", aliases: ["power"] },
    { key: "interest", label: "Interest" },
  ];
  const g = I.guessColumns(["Interest", "Power", "Name"], fields);
  assert.deepEqual(g.map, { name: 2, influence: 1, interest: 0 });
});

test("guessColumns can be told whether there's a header", () => {
  const g = I.guessColumns(["Issue key", "Summary"], BACKLOG, false);
  assert.equal(g.hasHeader, false);
  assert.equal(g.map.title, 0);
  const h = I.guessColumns(["Task name", "Effort"], BACKLOG, true);
  assert.equal(h.hasHeader, true);
  assert.equal(h.map.title, 0);
  assert.equal(h.map.points, 1);
});

test("guessColumns copes with no header and no fields", () => {
  assert.deepEqual(I.guessColumns([], []), { hasHeader: false, map: {} });
  assert.deepEqual(I.guessColumns(null, [{ key: "title", label: "Title" }]), { hasHeader: false, map: { title: -1 } });
});

// toRecords

test("toRecords builds a record per row with every field, blank when unmapped", () => {
  const rows = [["Summary", "Points"], ["Login", "3"], ["Export", ""]];
  const g = I.guessColumns(rows[0], BACKLOG);
  const r = I.toRecords(rows, g.map, g.hasHeader, BACKLOG);
  assert.equal(r.records.length, 2);
  assert.deepEqual(r.records[0], { title: "Login", id: "", type: "", points: "3", status: "", description: "", owner: "", release: "", theme: "" });
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(r.lines, [2, 3]);
});

test("toRecords skips blank rows quietly and lists rows missing a required field", () => {
  const fields = [{ key: "title", label: "Name", required: true }, { key: "notes", label: "Notes" }];
  const rows = [["Name", "Notes"], ["Ana", "x"], ["", ""], ["", "orphan note"], ["Ben", ""]];
  const r = I.toRecords(rows, { title: 0, notes: 1 }, true, fields);
  assert.deepEqual(r.records.map((x) => x.title), ["Ana", "Ben"]);
  assert.deepEqual(r.skipped, [{ line: 4, reason: "no name" }]);
});

test("toRecords reports text lines when given parseTable's result", () => {
  const t = I.parseTable('Name,Notes\nAna,"two\nlines"\n,missing name\n');
  const fields = [{ key: "title", label: "Name", required: true }, { key: "notes", label: "Notes" }];
  const r = I.toRecords(t, { title: 0, notes: 1 }, true, fields);
  assert.equal(r.records[0].notes, "two\nlines");
  assert.deepEqual(r.skipped, [{ line: 4, reason: "no name" }]);
});

test("toRecords without a header reads every row, and an unmapped required field skips them all", () => {
  const fields = [{ key: "title", label: "Title", required: true }];
  const rows = [["A"], ["B"]];
  assert.equal(I.toRecords(rows, { title: 0 }, false, fields).records.length, 2);
  const none = I.toRecords(rows, { title: -1 }, false, fields);
  assert.equal(none.records.length, 0);
  assert.deepEqual(none.skipped.map((s) => s.reason), ["no title", "no title"]);
});

test("toRecords keeps acronyms in the reason and works without fields", () => {
  const r = I.toRecords([["", "x"]], { id: 0, notes: 1 }, false, [{ key: "id", label: "ID", required: true }]);
  assert.equal(r.skipped[0].reason, "no ID");
  const plain = I.toRecords([["a", "b"]], { x: 1 }, false);
  assert.deepEqual(plain.records, [{ x: "b" }]);
  assert.deepEqual(I.toRecords(null, {}, false).records, []);
});

test("a Jira CSV with a multi-line description goes through end to end", () => {
  const csv = [
    "Issue key,Summary,Issue Type,Story Points,Status,Description",
    'RET-1,Start a return,Story,5,To Do,"As a customer, I want to start a return',
    'so that I can send back an item I don\'t want."',
    "RET-2,Print the label,Task,2,In Progress,",
    ",,Story,,To Do,No summary on this one",
  ].join("\r\n");
  const t = I.parseTable(csv);
  const g = I.guessColumns(t.rows[0], BACKLOG);
  const r = I.toRecords(t, g.map, g.hasHeader, BACKLOG);
  assert.equal(r.records.length, 2);
  assert.equal(r.records[0].id, "RET-1");
  assert.equal(r.records[0].description, "As a customer, I want to start a return\nso that I can send back an item I don't want.");
  assert.equal(r.records[1].status, "In Progress");
  assert.deepEqual(r.skipped, [{ line: 5, reason: "no title" }]);
});

// readLevel

test("readLevel reads whole numbers in range and rounds decimals", () => {
  assert.equal(I.readLevel("3", 5), 3);
  assert.equal(I.readLevel(5, 5), 5);
  assert.equal(I.readLevel("2.6", 5), 3);
  assert.equal(I.readLevel("1,4", 5), 1);
  assert.equal(I.readLevel(" 4 ", 5), 4);
});

test("readLevel rejects numbers out of range, blanks and nonsense", () => {
  assert.equal(I.readLevel("0", 5), null);
  assert.equal(I.readLevel("6", 5), null);
  assert.equal(I.readLevel("-2", 5), null);
  assert.equal(I.readLevel("", 5), null);
  assert.equal(I.readLevel(null, 5), null);
  assert.equal(I.readLevel("maybe", 5), null);
  assert.equal(I.readLevel("3", 0), null);
});

test("readLevel reads H/M/L letters", () => {
  assert.equal(I.readLevel("H", 5), 4);
  assert.equal(I.readLevel("m", 5), 3);
  assert.equal(I.readLevel("L", 5), 2);
  assert.equal(I.readLevel("H", 3), 3);
  assert.equal(I.readLevel("M", 3), 2);
  assert.equal(I.readLevel("L", 3), 1);
});

test("readLevel reads high, medium and low, and very high and very low", () => {
  assert.equal(I.readLevel("High", 5), 4);
  assert.equal(I.readLevel("Medium", 5), 3);
  assert.equal(I.readLevel("low", 5), 2);
  assert.equal(I.readLevel("Very high", 5), 5);
  assert.equal(I.readLevel("very-low", 5), 1);
  assert.equal(I.readLevel("VERY  HIGH", 3), 3);
  assert.equal(I.readLevel("very low", 3), 1);
});

test("readLevel reads critical, major and minor, and likelihood words", () => {
  assert.equal(I.readLevel("Critical", 5), 5);
  assert.equal(I.readLevel("Major", 5), 4);
  assert.equal(I.readLevel("Minor", 5), 2);
  assert.equal(I.readLevel("Almost certain", 5), 5);
  assert.equal(I.readLevel("Rare", 5), 1);
  assert.equal(I.readLevel("Possible", 5), 3);
});

test("readLevel reads percentages in fifths for a 1 to 5 scale", () => {
  assert.equal(I.readLevel("0%", 5), 1);
  assert.equal(I.readLevel("20%", 5), 1);
  assert.equal(I.readLevel("21%", 5), 2);
  assert.equal(I.readLevel("40 %", 5), 2);
  assert.equal(I.readLevel("60%", 5), 3);
  assert.equal(I.readLevel("80%", 5), 4);
  assert.equal(I.readLevel("81%", 5), 5);
  assert.equal(I.readLevel("100%", 5), 5);
  assert.equal(I.readLevel("120%", 5), null);
  assert.equal(I.readLevel("0.7", 5), 4);
  assert.equal(I.readLevel(0.2, 5), 1);
});

test("readLevel reads a number and a word together, the word first", () => {
  assert.equal(I.readLevel("4 - High", 5), 4);
  assert.equal(I.readLevel("High (4)", 5), 4);
  assert.equal(I.readLevel("3. Medium", 5), 3);
  assert.equal(I.readLevel("2 - something", 5), 2);
});

test("readLevel spreads words over other scales", () => {
  assert.equal(I.readLevel("very high", 10), 10);
  assert.equal(I.readLevel("very low", 10), 1);
  assert.equal(I.readLevel("medium", 4), 3);
  assert.equal(I.readLevel("8", 10), 8);
});

// The panel is browser-only; it exists but needs a document.

test("panel is exported for the browser", () => {
  assert.equal(typeof I.panel, "function");
});
