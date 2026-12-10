// Run with: node --test
// Not rated yet, the import panel's fields and mapping, this tool's own CSV
// read back in, the template and the finance sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/risk.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const I = require("../../shared/import.js");

const TODAY = "2026-12-10";
const reg = (...risks) => ({ name: "Test", risks: risks.map(R.normalizeRisk) });

// Reads text the way the import panel does: guess the columns, then records.
function readRows(text) {
  const table = I.parseTable(text);
  const guess = I.guessColumns(table.rows[0] || [], R.IMPORT_FIELDS);
  const out = I.toRecords(table, guess.map, guess.hasHeader, R.IMPORT_FIELDS);
  return { ...out, map: guess.map, hasHeader: guess.hasHeader, header: table.rows[0] };
}

const columnFor = (r, key) => (r.map[key] >= 0 ? r.header[r.map[key]] : null);

// --- Not rated yet ---------------------------------------------------------------

test("a blank likelihood or impact means not rated; junk still falls back to 3", () => {
  assert.equal(R.normalizeRisk({ likelihood: "" }).likelihood, null);
  assert.equal(R.normalizeRisk({ impact: null }).impact, null);
  assert.equal(R.normalizeRisk({}).likelihood, 3);
  assert.equal(R.normalizeRisk({ impact: "x" }).impact, 3);
  assert.equal(R.updateRisk(reg({ likelihood: 4 }), 0, "likelihood", "").risks[0].likelihood, null);
});

test("an unrated risk has no score, its own band, and stays off the heat map", () => {
  const r = R.normalizeRisk({ title: "u", likelihood: 4, impact: null });
  assert.equal(R.score(r), null);
  assert.equal(R.isRated(r), false);
  assert.equal(R.riskBand(r).id, "unrated");
  assert.equal(R.riskBand(r).label, "Not rated");
  assert.equal(R.isSerious(r), false);
  const list = [r, R.normalizeRisk({ likelihood: 5, impact: 5 })];
  assert.equal(R.heatCounts(list).flat().reduce((a, b) => a + b, 0), 1);
  assert.deepEqual(R.bandCounts(list), { low: 0, medium: 0, high: 0, critical: 1 });
  assert.equal(R.unratedCount(list), 1);
  assert.equal(R.bandSummary(list), "1 critical, 0 high, 0 medium, 0 low, 1 not rated");
});

test("unrated risks rank last", () => {
  const out = R.ranked([R.normalizeRisk({ title: "u", likelihood: null, impact: null }), R.normalizeRisk({ title: "low", likelihood: 1, impact: 1 })]);
  assert.deepEqual(out.map((x) => x.risk.title), ["low", "u"]);
});

test("an open unrated risk is a warning that goes to the rating", () => {
  const res = R.check(reg({ title: "u", likelihood: null, impact: 2, owner: "Sam", action: "x", response: "reduce", due: "2027-01-01" }), TODAY);
  assert.deepEqual(res.issues.map((x) => x.kind), ["not-rated"]);
  assert.equal(res.issues[0].level, "warning");
  assert.match(res.issues[0].text, /Choose its likelihood,/);
  assert.equal(R.fixField(res.issues[0], res.byRisk.length && R.normalizeRisk({ likelihood: null })), "likelihood");
  assert.equal(R.fixField(res.issues[0], R.normalizeRisk({ likelihood: 2, impact: null })), "impact");
  assert.deepEqual(R.check(reg({ title: "u", likelihood: null, status: "closed" }), TODAY).issues, []);
});

test("exports leave an unrated risk's numbers blank and say Not rated", () => {
  const r = reg({ title: "u", likelihood: null, impact: null });
  const line = R.toCSV(r).trim().split("\r\n")[1];
  assert.equal(line, "1,u,,,,,Not rated,,Not chosen,,,Open,1");
  assert.match(R.toMarkdown(r, "all", TODAY), /1 risk: 0 critical, 0 high, 0 medium, 0 low, 1 not rated\./);
  assert.match(R.toHTMLTable(r, "all"), /background:#EEF1F5;color:#596173">Not rated</);
  assert.doesNotMatch(R.toTSV(r, "all"), /null/);
});

// --- Fields and columns -------------------------------------------------------------

test("a Jira-style header row maps to the risk fields", () => {
  const r = readRows([
    "Issue key,Summary,Description,Priority,Assignee,Due date,Status,Custom field (Likelihood),Custom field (Mitigation)",
    'RISK-4,Vendor misses the deadline,"Contract has no dates, only ""soon""",High,Sam Lee,15/Jan/27 12:00 AM,To Do,Likely,Weekly check-ins',
    "RISK-5,Old data won't load,Free-text fields,Highest,,2027-02-01,Done,20%,",
  ].join("\n"));
  assert.equal(r.hasHeader, true);
  assert.equal(columnFor(r, "title"), "Summary");
  assert.equal(columnFor(r, "description"), "Description");
  assert.equal(columnFor(r, "impact"), "Priority");
  assert.equal(columnFor(r, "likelihood"), "Custom field (Likelihood)");
  assert.equal(columnFor(r, "owner"), "Assignee");
  assert.equal(columnFor(r, "action"), "Custom field (Mitigation)");
  assert.equal(columnFor(r, "due"), "Due date");
  assert.equal(columnFor(r, "status"), "Status");
  const out = R.importRisks(r.records, I.readLevel);
  assert.deepEqual(out.risks[0], {
    title: "Vendor misses the deadline", cause: 'Contract has no dates, only "soon"', likelihood: 4, impact: 4, owner: "Sam Lee",
    response: "", action: "Weekly check-ins", due: "2027-01-15", status: "open",
  });
  assert.equal(out.risks[1].impact, 5);
  assert.equal(out.risks[1].likelihood, 1);
  assert.equal(out.risks[1].status, "closed");
  assert.equal(out.unrated, 0);
});

test("an Azure DevOps-style header row maps to the risk fields", () => {
  const r = readRows([
    "ID\tWork Item Type\tTitle\tState\tAssigned To\tSeverity\tProbability\tMitigation Plan\tTarget Date",
    "812\tRisk\tLicences run out mid-project\tActive\tAlex Kim <alex@example.com>\t2 - High\t60\tBuy the licences in the first month\t1/15/2027 12:00:00 AM",
    "813\tRisk\tTraining room not booked\tClosed\t\t4 - Low\t\t\t",
  ].join("\n"));
  assert.equal(columnFor(r, "title"), "Title");
  assert.equal(columnFor(r, "status"), "State");
  assert.equal(columnFor(r, "owner"), "Assigned To");
  assert.equal(columnFor(r, "impact"), "Severity");
  assert.equal(columnFor(r, "likelihood"), "Probability");
  assert.equal(columnFor(r, "action"), "Mitigation Plan");
  assert.equal(columnFor(r, "due"), "Target Date");
  const out = R.importRisks(r.records, I.readLevel);
  assert.deepEqual(out.risks[0], {
    title: "Licences run out mid-project", cause: "", likelihood: 3, impact: 4, owner: "Alex Kim",
    response: "", action: "Buy the licences in the first month", due: "2027-01-15", status: "open",
  });
  assert.equal(out.risks[1].status, "closed");
  assert.equal(out.risks[1].impact, 2);
  assert.equal(out.risks[1].likelihood, null);
  assert.equal(out.unrated, 1);
});

test("a plain spreadsheet with its own words for the fields", () => {
  const r = readRows("Risk\tCause\tLikelihood\tImpact\tOwner\tStrategy\tAction\tDue\tStatus\nKey person leaves\tOne expert\tH\tvery high\tPat\tMitigate\tPair up\t31 Jan 2027\tOpen\nNo row title\t\t\t\t\t\t\t\t\n\tA cause with no risk\t3\t3\t\t\t\t\t");
  assert.equal(columnFor(r, "response"), "Strategy");
  assert.equal(r.records.length, 2);
  assert.deepEqual(r.skipped, [{ line: 4, reason: "no risk" }]);
  const out = R.importRisks(r.records, I.readLevel);
  assert.equal(out.risks[0].likelihood, 4);
  assert.equal(out.risks[0].impact, 5);
  assert.equal(out.risks[0].response, "reduce");
  assert.equal(out.risks[0].due, "2027-01-31");
  assert.equal(out.risks[1].likelihood, null);
});

test("readResponse, readStatus and readDate", () => {
  assert.deepEqual(["Avoid", "eliminate it", "Mitigate", "Reduction", "Share", "Insurance", "Tolerate", "Accepted", "Monitor", "Not chosen", "", "Exploit"].map(R.readResponse),
    ["avoid", "avoid", "reduce", "reduce", "transfer", "transfer", "accept", "accept", "accept", "", "", ""]);
  assert.deepEqual(["Open", "In Progress", "Closed", "Done", "Resolved", "Mitigated", "", "Active"].map(R.readStatus),
    ["open", "open", "closed", "closed", "closed", "closed", "open", "open"]);
  assert.equal(R.readDate("2027-01-05"), "2027-01-05");
  assert.equal(R.readDate("2027-01-05T00:00:00Z"), "2027-01-05");
  assert.equal(R.readDate("5 Jan 2027"), "2027-01-05");
  assert.equal(R.readDate("Jan 5, 2027"), "2027-01-05");
  assert.equal(R.readDate("05/Jan/27 3:15 PM"), "2027-01-05");
  assert.equal(R.readDate("1/5/2027 12:00:00 AM"), "2027-01-05");
  assert.equal(R.readDate("25/12/2026"), "2026-12-25");
  assert.equal(R.readDate("2027-02-30"), "");
  assert.equal(R.readDate("next week"), "");
});

test("readRating reads levels, and bare numbers over 5 as percentages", () => {
  assert.equal(R.readRating("5", I.readLevel), 5);
  assert.equal(R.readRating("Medium", I.readLevel), 3);
  assert.equal(R.readRating("85", I.readLevel), 5);
  assert.equal(R.readRating("80%", I.readLevel), 4);
  assert.equal(R.readRating("", I.readLevel), null);
  assert.equal(R.readRating("soon", I.readLevel), null);
  assert.equal(R.readRating("4"), 4);
});

test("importRisks counts dates it couldn't read and takes off formula guards", () => {
  const out = R.importRisks([{ title: "'=SUM(A1)", description: "'-5 days", due: "someday", order: "" }], I.readLevel);
  assert.equal(out.risks[0].title, "=SUM(A1)");
  assert.equal(out.risks[0].cause, "-5 days");
  assert.equal(out.risks[0].due, "");
  assert.equal(out.badDates, 1);
  assert.equal(out.unrated, 1);
});

// --- Add or replace ----------------------------------------------------------------

test("mergeImport adds after the risks there are, or replaces them; the name stays", () => {
  const mine = reg({ title: "A" });
  const more = [R.normalizeRisk({ title: "B" }), R.normalizeRisk({ title: "C" })];
  const added = R.mergeImport(mine, more, "add");
  assert.deepEqual(added.register.risks.map((r) => r.title), ["A", "B", "C"]);
  assert.equal(added.register.name, "Test");
  assert.equal(added.added, 2);
  const replaced = R.mergeImport(mine, more, "replace");
  assert.deepEqual(replaced.register.risks.map((r) => r.title), ["B", "C"]);
  assert.equal(replaced.register.name, "Test");
});

test("mergeImport puts rows in place of a register with nothing filled in, and stops at the limit", () => {
  const blank = R.mergeImport(R.blankRegister(), [R.normalizeRisk({ title: "B" })], "add");
  assert.deepEqual(blank.register.risks.map((r) => r.title), ["B"]);
  const full = { risks: Array.from({ length: R.MAX_RISKS - 1 }, (_, i) => ({ title: `R${i}` })) };
  const res = R.mergeImport(full, [{ title: "X" }, { title: "Y" }], "add");
  assert.equal(res.added, 1);
  assert.equal(res.over, 1);
  assert.equal(res.register.risks.length, R.MAX_RISKS);
});

test("importMessage says what happened and what still needs doing", () => {
  assert.equal(R.importMessage({ added: 12, over: 0, unrated: 0, badDates: 0 }, "add", 0), "Added 12 risks. Undo takes them out again.");
  assert.equal(R.importMessage({ added: 1, over: 0, unrated: 1, badDates: 2 }, "replace", 1),
    "Replaced your register with 1 risk. Undo brings back what you had. 1 isn't rated yet: choose a likelihood and an impact. 2 due dates couldn't be read and were left blank. 1 row without a risk was skipped.");
});

// --- This tool's own CSV reads back in ---------------------------------------------

test("the CSV download reads back in to the same register, in register order", () => {
  const before = R.normalize({
    name: "Round trip",
    risks: [
      { title: "Small, with a comma", cause: "Line one\nline two", likelihood: 1, impact: 2, owner: "Sam", response: "accept", action: "Watch it", due: "2027-03-01", status: "open" },
      { title: "=Looks like a formula", cause: "\"Quoted\" cause", likelihood: 5, impact: 5, owner: "", response: "", action: "", due: "", status: "open" },
      { title: "Not rated yet", cause: "", likelihood: null, impact: 4, owner: "Pat", response: "transfer", action: "-ish", due: "2026-11-30", status: "closed" },
      { title: "Médium risk", cause: "Accents and dashes – kept", likelihood: 3, impact: 3, owner: "Lee", response: "avoid", action: "Do it", due: "2027-01-10", status: "open" },
    ],
  });
  const file = R.exportFile(before, "csv", "all", TODAY);
  const r = readRows(file.text);
  assert.equal(columnFor(r, "order"), "Risk no.");
  assert.equal(columnFor(r, "title"), "Risk");
  assert.equal(columnFor(r, "description"), "Cause");
  const out = R.importRisks(r.records, I.readLevel);
  const after = R.mergeImport({ name: "Round trip", risks: [] }, out.risks, "replace").register;
  assert.deepEqual(after, before);
  // The rows are in ranked order in the file, but come back in register order.
  assert.deepEqual(r.records.map((x) => x.order), ["2", "4", "1", "3"]);
});

test("an untitled risk comes back under its label from the export", () => {
  const before = R.normalize({ name: "", risks: [{ title: "A", likelihood: 2, impact: 2 }, { title: "", cause: "Only a cause", likelihood: 4, impact: 4 }] });
  const out = R.importRisks(readRows(R.toCSV(before, "all")).records, I.readLevel);
  assert.deepEqual(out.risks.map((x) => x.title), ["A", "Risk 2"]);
  assert.equal(out.risks[1].cause, "Only a cause");
});

test("an open-only export keeps each risk's number in the whole register", () => {
  const r = reg({ title: "c", status: "closed" }, { title: "", likelihood: 5, impact: 5 });
  const line = R.toCSV(r, "open").trim().split("\r\n")[1];
  assert.match(line, /^1,Risk 2,/);
  assert.match(line, /,2$/);
});

// --- Template and finance sample ------------------------------------------------------

test("the Common project risks template: causes and responses, not rated, no owner", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ["common-project-risks"]);
  const r = R.templateRegister(TEMPLATES[0]);
  assert.equal(r.risks.length, 6);
  assert.deepEqual(r.risks.map((x) => x.title), ["A key person leaves", "A supplier delivers late", "The data isn't good enough", "The scope keeps growing", "People don't use the new system", "The budget runs out"]);
  for (const x of r.risks) {
    assert.ok(x.cause, x.title);
    assert.ok(R.RESPONSES.includes(x.response), x.title);
    assert.equal(x.likelihood, null, x.title);
    assert.equal(x.impact, null, x.title);
    assert.equal(x.owner, "", x.title);
    assert.equal(x.status, "open", x.title);
  }
  assert.equal(R.check(r, TODAY).issues.filter((x) => x.kind === "not-rated").length, 6);
  assert.ok(!SAMPLES.some((s) => s.id === TEMPLATES[0].id));
});

test("the finance upgrade sample finds a missing owner, an overdue action and an accepted high risk", () => {
  const s = SAMPLES.find((x) => x.id === "finance-upgrade");
  const r = R.sampleRegister(s, TODAY);
  const k = R.check(r, TODAY).issues.map((x) => x.kind);
  assert.ok(k.includes("no-owner-action"));
  assert.ok(k.includes("overdue"));
  assert.ok(k.includes("accepted-high"));
  assert.ok(r.risks.some((x) => x.status === "closed"));
  assert.equal(r.risks[1].due, "2026-12-04");
  assert.ok(s.register.risks.every((x) => !("due" in x)));
});
