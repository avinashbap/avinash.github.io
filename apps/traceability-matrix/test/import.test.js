// Run with: node --test
// Jira and Azure DevOps columns in pasted lists, the whole-matrix CSV round
// trip, and the expense claims sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../src/trace.js");
const { SAMPLES } = require("../src/samples.js");
const Imp = require("../../shared/import.js");

const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).matrix);
const ids = (list) => list.map((x) => x.id);

// ---------------------------------------------------------------------------
// Lists with a header row

test("listFields map Jira and Azure DevOps headers to id, text and traces", () => {
  const jira = Imp.guessColumns(["Summary", "Issue key", "Issue id", "Issue Type", "Custom field (Epic Link)"], T.listFields("story"));
  assert.deepEqual(jira.map, { id: 1, text: 0, traces: 4 });
  const ado = Imp.guessColumns(["ID", "Work Item Type", "Title", "State", "Parent"], T.listFields("test"));
  assert.deepEqual(ado.map, { id: 0, text: 2, traces: 4 });
  const reqs = Imp.guessColumns(["Requirement ID", "Requirement"], T.listFields("requirement"));
  assert.deepEqual(reqs.map, { id: 0, text: 1 });
  assert.equal(T.listFields("requirement").some((f) => f.key === "traces"), false);
});

test("a Jira story export: columns in any order, with the epic as the requirement", () => {
  const csv = [
    "Summary,Issue key,Issue Type,Status,Custom field (Epic Link)",
    "Submit a claim with receipt photos,EXP-11,Story,Done,REQ-1",
    "Send large claims on to finance,EXP-12,Story,To Do,\"REQ-3, REQ-2\"",
  ].join("\n");
  const p = T.parseEntries(csv, "story", []);
  assert.deepEqual(p.rows, [
    { id: "EXP-11", text: "Submit a claim with receipt photos", traces: ["REQ-1"] },
    { id: "EXP-12", text: "Send large claims on to finance", traces: ["REQ-3", "REQ-2"] },
  ]);
  const m = T.importEntries(T.normalize({ requirements: [{ id: "REQ-1", text: "a" }, { id: "REQ-3", text: "c" }] }), "story", p);
  assert.ok(T.isLinked(m.matrix, "REQ-1", "story", "EXP-11"));
  assert.ok(T.isLinked(m.matrix, "REQ-3", "story", "EXP-12"));
  assert.match(m.notes[0], /EXP-12 traces to REQ-2, which isn't a requirement here/);
});

test("an Azure DevOps test export: ID, Title and Parent", () => {
  const tsv = "ID\tWork Item Type\tTitle\tState\tParent\n7001\tTest Case\tA $999 claim goes to the manager only\tDesign\tREQ-2\n";
  const p = T.parseEntries(tsv, "test", []);
  assert.deepEqual(p.rows, [{ id: "7001", text: "A $999 claim goes to the manager only", traces: ["REQ-2"] }]);
});

test("a requirement list with only a Title column gets new ids", () => {
  const p = T.parseEntries("Title\nClaims are paid with payroll\nOld spending can't be claimed", "requirement", sample("expense-claims").requirements);
  assert.deepEqual(p.rows.map((r) => [r.id, r.text]), [["REQ-7", "Claims are paid with payroll"], ["REQ-8", "Old spending can't be claimed"]]);
});

test("rows with neither an id nor text are passed over, and the formula guard comes off", () => {
  const p = T.parseEntries("ID,Title\n,\nREQ-9,'-5% fee for late claims", "requirement", []);
  assert.deepEqual(p.rows.map((r) => [r.id, r.text]), [["REQ-9", "-5% fee for late claims"]]);
  assert.equal(T.unguard("'=SUM(1)"), "=SUM(1)");
  assert.equal(T.unguard("'tis"), "'tis");
});

// ---------------------------------------------------------------------------
// The whole matrix

test("readLinkCell reads one item a line with its text, or ids split by semicolons", () => {
  assert.deepEqual(T.readLinkCell("US-1: Sign up with email\nUS-2"), [{ id: "US-1", text: "Sign up with email" }, { id: "US-2", text: "" }]);
  assert.deepEqual(T.readLinkCell("TC-1; TC-2, TC-3"), [{ id: "TC-1", text: "" }, { id: "TC-2", text: "" }, { id: "TC-3", text: "" }]);
  assert.deepEqual(T.readLinkCell("Sign up: Create an account, then sign in"), [{ id: "Sign up", text: "Create an account, then sign in" }]);
  assert.deepEqual(T.readLinkCell("US-4:"), [{ id: "US-4", text: "" }]);
  assert.deepEqual(T.readLinkCell(""), []);
});

test("isMatrixTable knows the tool's own CSV and a matrix laid out the same way", () => {
  const own = T.toCSV(sample("customer-account"));
  assert.equal(T.isMatrixTable(own, "requirement"), true);
  assert.equal(T.isMatrixTable(own, "story"), true, "its own Requirement ID header wins over the list chosen");
  assert.equal(T.isMatrixTable("Req ID\tRequirement\tTest cases\nR1\tSign up\tT1; T2", "requirement"), true);
  assert.equal(T.isMatrixTable("ID,Story,Requirement\nUS-1,Pay,REQ-1", "story"), false, "a story list naming its requirement is a list");
  assert.equal(T.isMatrixTable("Issue key,Summary,Status,Sprint\nEXP-1,Pay,Done,Sprint 2", "requirement"), false, "a Jira list is a list");
  assert.equal(T.isMatrixTable("REQ-1\tSign up\tUS-1", "requirement"), false, "no header, no matrix");
});

test("every sample's own CSV opens into an empty matrix as the same matrix", () => {
  for (const s of SAMPLES) {
    const m = sample(s.id);
    const r = T.importMatrixTable(T.blankMatrix(), T.toCSV(m));
    assert.ok(r, s.id);
    assert.deepEqual(r.matrix, { ...m, name: "" }, s.id);
    assert.equal(r.links, m.links.length, s.id);
    assert.equal(r.added.requirement, m.requirements.length, s.id);
  }
});

test("opening the CSV over the same matrix changes nothing and adds nothing", () => {
  const m = sample("order-checkout");
  const r = T.importMatrixTable(m, T.toCSV(m));
  assert.deepEqual(r.matrix, m);
  assert.equal(r.links, 0);
  assert.deepEqual(Object.values(r.added), [0, 0, 0, 0, 0]);
  assert.deepEqual(Object.values(r.updated), [0, 0, 0, 0, 0]);
});

test("the round trip keeps quotes, commas, formula-like text and items with no text", () => {
  const m = T.normalize({
    name: "",
    extras: { design: true, release: false },
    requirements: [{ id: "REQ-1", text: "-5% fee, \"late\" claims" }, { id: "REQ-2", text: "" }],
    items: { story: [{ id: "US-1", text: "=Total of the claim" }, { id: "US-2", text: "" }], test: [{ id: "TC-1", text: "Fee is taken: 5%" }], design: [], release: [] },
    links: [{ req: "REQ-1", kind: "story", item: "US-1" }, { req: "REQ-1", kind: "story", item: "US-2" }, { req: "REQ-2", kind: "test", item: "TC-1" }],
  });
  const r = T.importMatrixTable(T.blankMatrix(), T.toCSV(m));
  assert.deepEqual(r.matrix, m);
});

test("an older CSV with ids only still brings back every link", () => {
  const csv = [
    "Requirement ID,Requirement,User stories,Tests,Status",
    "REQ-1,One,US-1,TC-1; TC-2,Covered",
    "REQ-2,Two,,,No story or test",
    ",(traces to no requirement),,TC-3,Orphan",
  ].join("\r\n");
  const r = T.importMatrixTable(T.blankMatrix(), csv);
  assert.deepEqual(ids(r.matrix.requirements), ["REQ-1", "REQ-2"]);
  assert.deepEqual(ids(r.matrix.items.test), ["TC-1", "TC-2", "TC-3"]);
  assert.deepEqual(T.linkedItems(r.matrix, "REQ-1", "test"), ["TC-1", "TC-2"]);
  assert.deepEqual(T.analyze(r.matrix).orphans.test, ["TC-3"]);
});

test("a matrix added to other work keeps what's there and takes new text", () => {
  const before = sample("customer-account");
  const csv = "Requirement ID,Requirement,User stories,Tests\nREQ-1,A customer signs up with an email address.,US-1; US-9,\nREQ-6,A customer can export their data.,US-10: Export my data,TC-9\n";
  const r = T.importMatrixTable(before, csv);
  assert.equal(r.matrix.requirements.find((x) => x.id === "REQ-1").text, "A customer signs up with an email address.");
  assert.equal(r.updated.requirement, 1);
  assert.deepEqual(r.added, { requirement: 1, story: 2, test: 1, design: 0, release: 0 });
  assert.equal(r.links, 3, "US-9, US-10 and TC-9: REQ-1 and US-1 were linked already");
  assert.deepEqual(T.linkedItems(r.matrix, "REQ-1", "test"), ["TC-1", "TC-2"], "links already there stay");
  assert.equal(r.matrix.items.story.find((x) => x.id === "US-1").text, "Sign up with email", "an id with no text keeps its text");
});

test("a design or release column switches it on; a row with no id gets the next one", () => {
  const r = T.importMatrixTable(T.blankMatrix(), "Requirement,Tests,Releases\nPay claims with payroll,TC-1,REL-1: June payroll\n");
  assert.deepEqual(r.matrix.requirements, [{ id: "REQ-1", text: "Pay claims with payroll" }]);
  assert.deepEqual(r.matrix.extras, { design: false, release: true });
  assert.ok(T.isLinked(r.matrix, "REQ-1", "release", "REL-1"));
  assert.equal(T.importMatrixTable(T.blankMatrix(), "ID,Story\nUS-1,Pay", "story"), null);
});

// ---------------------------------------------------------------------------
// The expense claims sample

test("expense claims: two thirds covered, one requirement with no story, one with no test, two orphans", () => {
  const a = T.analyze(sample("expense-claims"));
  assert.equal(a.coverage, 66);
  assert.deepEqual(a.noStory, ["REQ-5"]);
  assert.deepEqual(a.noTest, ["REQ-6"]);
  assert.deepEqual(a.orphans.story, ["US-6"]);
  assert.deepEqual(a.orphans.test, ["TC-6"]);
});

test("samples use generic names only", () => {
  assert.doesNotMatch(JSON.stringify(SAMPLES), /Inc\.|Ltd|LLC|Corp|Jira|Azure|SAP|Workday|Concur/);
});

// ---------------------------------------------------------------------------
// The page

test("the paste panel can open a CSV file", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.match(html, /<button type="button" id="paste-open">Open a CSV file<\/button>\s*<input type="file" id="paste-file" accept="\.csv,\.tsv,\.txt" hidden tabindex="-1">/);
  assert.match(app, /AvinashImport/);
  assert.match(app, /T\.importMatrixTable\(matrix, text, kind\)/);
});
