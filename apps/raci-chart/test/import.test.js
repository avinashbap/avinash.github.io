// Run with: node --test
// Jira and Azure DevOps columns in the import, the chart's own CSV round
// trip, names handed over by Stakeholder Map, the templates and the new
// sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const R = require("../src/raci.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const Handoff = require("../../shared/handoff.js");

const sample = (id) => R.normalize(SAMPLES.find((s) => s.id === id).chart);
const kinds = (res) => res.issues.map((x) => x.kind);

// ---------------------------------------------------------------------------
// Import

test("a Jira export: Summary names the tasks, and Issue key, Status and Sprint are left out", () => {
  const csv = [
    "Issue key,Summary,Status,Sprint,Product owner,Developer,Tester",
    "SHOP-1,Agree the scope,In Progress,Sprint 4,A,C,I",
    "SHOP-2,Build the feature,To Do,Sprint 4,I,\"A, R\",C",
  ].join("\n");
  const { chart, notes } = R.importChart(csv);
  assert.deepEqual(chart.roles, ["Product owner", "Developer", "Tester"]);
  assert.deepEqual(chart.tasks[0], { name: "Agree the scope", cells: ["A", "C", "I"] });
  assert.deepEqual(chart.tasks[1].cells, ["I", "A", "C"]);
  assert.ok(notes.some((n) => /Issue key, Status and Sprint describe the tasks rather than a role/.test(n)), notes.join("\n"));
  assert.ok(!notes.some((n) => /more cells than there are roles/.test(n)));
});

test("an Azure DevOps export: Title names the tasks, and ID, Work Item Type, State and Assigned To are left out", () => {
  const tsv = [
    "ID\tWork Item Type\tTitle\tState\tAssigned To\tBusiness analyst\tTeam lead",
    "301\tTask\tWrite the requirements\tActive\tSam Lee\tR\tA",
    "302\tTask\tApprove the design\tNew\t\tC\tA",
  ].join("\n");
  const { chart, notes } = R.importChart(tsv);
  assert.deepEqual(chart.roles, ["Business analyst", "Team lead"]);
  assert.deepEqual(chart.tasks.map((t) => t.name), ["Write the requirements", "Approve the design"]);
  assert.deepEqual(chart.tasks[0].cells, ["R", "A"]);
  assert.match(notes[0], /^ID, Work Item Type, State and Assigned To describe the tasks/);
});

test("a column with a task-like name stays a role when it holds letters", () => {
  const { chart } = R.importChart("Task,Status,Priority,Owner\nShip it,R,,A\nTell people,I,,");
  assert.deepEqual(chart.roles, ["Status", "Owner"], "Status holds letters; Priority is empty; Owner can be a role");
  assert.deepEqual(chart.tasks[0].cells, ["R", "A"]);
});

test("a header that starts with something else still finds the task column", () => {
  const { chart } = R.importChart("Ref\tDecision\tSponsor\tProject manager\n1\tApprove the budget\tA\tR\n");
  assert.deepEqual(chart.roles, ["Sponsor", "Project manager"]);
  assert.equal(chart.tasks[0].name, "Approve the budget");
  const plain = R.importChart("\tOwner\tDev\nBuild\tA\tR").chart;
  assert.deepEqual(plain.roles, ["Owner", "Dev"], "an empty corner cell is the task column");
});

test("the formula guard comes off on import", () => {
  assert.equal(R.cleanCell("'=SUM(1)"), "=SUM(1)");
  assert.equal(R.cleanCell("'-1"), "-1");
  assert.equal(R.cleanCell("'tis"), "'tis");
  assert.equal(R.cleanCell("  x "), "x");
});

test("every sample's and template's own CSV imports back as the same chart", () => {
  for (const s of [...SAMPLES, ...TEMPLATES]) {
    const c = R.normalize(s.chart);
    const out = R.importChart(R.toCSV(c));
    assert.deepEqual(out.chart.roles, c.roles, s.id);
    assert.deepEqual(out.chart.tasks, c.tasks, s.id);
    assert.deepEqual(out.notes, [], s.id);
  }
});

test("the own CSV round trip keeps commas, quotes, line-break-free names and formula-like text", () => {
  const c = R.normalize({
    name: "",
    roles: ["Lead, delivery", "Say \"yes\"", "=Boss", "Status"],
    tasks: [
      { name: "-Fix the build", cells: ["R", "A", "", "I"] },
      { name: "@Mention the team", cells: ["", "A", "R", "C"] },
    ],
  });
  const back = R.importChart(R.toCSV(c)).chart;
  assert.deepEqual(back.roles, c.roles);
  assert.deepEqual(back.tasks, c.tasks);
});

// ---------------------------------------------------------------------------
// Hand-off 9: Stakeholder Map sends named people, one per line

const NOW = Date.UTC(2026, 11, 10, 9, 0, 0);

function payload(text, format = "lines") {
  const json = JSON.stringify(Handoff.make({ from: "stakeholder-map", to: "raci-chart", label: "stakeholders", format, text }, NOW));
  return Handoff.accept(json, "raci-chart", NOW);
}

const people = () => payload("Finance lead\nReturns desk agent\nWarehouse supervisor\nProduct owner\n");

test("namesFromLines keeps each name once, in order", () => {
  assert.deepEqual(R.namesFromLines("Ana\r\n\n- Ben\n2. ana\n  Chris  \n"), ["Ana", "Ben", "Chris"]);
  assert.deepEqual(R.namesFromLines(""), []);
});

test("the names become the roles of a new chart when nothing is saved", () => {
  const p = people();
  assert.ok(p);
  const out = R.receiveHandoff(p, null);
  assert.equal(out.merged, false);
  assert.deepEqual(out.added, ["Finance lead", "Returns desk agent", "Warehouse supervisor", "Product owner"]);
  assert.deepEqual(out.chart.roles, out.added);
  assert.deepEqual(out.chart.tasks, [{ name: "", cells: ["", "", "", ""] }]);
  assert.deepEqual(R.receiveHandoff(p, R.blankChart()).chart.roles, out.added, "a blank chart's Role 1, 2 and 3 don't stay");
});

test("names not already on the saved chart are added as role columns", () => {
  const saved = sample("feature-release");
  const before = JSON.stringify(saved);
  const out = R.receiveHandoff(people(), saved);
  assert.equal(JSON.stringify(saved), before, "the saved chart is left alone");
  assert.equal(out.merged, true);
  assert.deepEqual(out.added, ["Finance lead", "Returns desk agent", "Warehouse supervisor"]);
  assert.deepEqual(out.already, ["Product owner"]);
  assert.deepEqual(out.chart.roles, [...saved.roles, ...out.added]);
  assert.deepEqual(out.chart.tasks.map((t) => t.cells.length), saved.tasks.map(() => saved.roles.length + 3));
  assert.deepEqual(out.chart.tasks[0].cells.slice(0, saved.roles.length), saved.tasks[0].cells, "letters stay where they were");
});

test("when everyone is already a role, nothing is added", () => {
  const out = R.receiveHandoff(payload("product OWNER\nTester"), sample("feature-release"));
  assert.deepEqual(out.added, []);
  assert.deepEqual(out.already, ["Product owner", "Tester"], "as the chart spells them");
});

test("names past the role limit are counted, not added", () => {
  const roles = Array.from({ length: R.MAX_ROLES - 1 }, (_, i) => `R${i}`);
  const out = R.addRoles({ name: "", roles, tasks: [] }, ["New one", "Too many", "And another"]);
  assert.deepEqual(out.added, ["New one"]);
  assert.equal(out.full, 2);
  assert.equal(out.chart.roles.length, R.MAX_ROLES);
});

test("another format, no names or junk bring nothing in", () => {
  assert.equal(R.receiveHandoff(payload("Ana", "csv"), null), null);
  assert.equal(R.receiveHandoff(payload("\n \n"), null), null);
  assert.equal(R.receiveHandoff(null, null), null);
  assert.equal(Handoff.accept(JSON.stringify(Handoff.make({ from: "stakeholder-map", to: "interview-questions", format: "lines", text: "Ana" }, NOW)), "raci-chart", NOW), null);
});

// ---------------------------------------------------------------------------
// Templates and the new sample

test("the three templates have roles and 4 to 6 tasks with no letters", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.label), ["Scrum team", "Project team", "Vendor roll-out"]);
  for (const t of TEMPLATES) {
    const c = R.normalize(t.chart);
    assert.ok(c.roles.length >= 3 && c.roles.length <= 6, t.id);
    assert.ok(c.tasks.length >= 4 && c.tasks.length <= 6, t.id);
    assert.ok(c.tasks.every((x) => x.name && x.cells.every((v) => v === "")), t.id);
    assert.equal(c.name, "");
    assert.equal(R.isBlankWork(c), false);
    assert.ok(!SAMPLES.some((s) => s.id === t.id));
  }
  assert.deepEqual(R.normalize(TEMPLATES[0].chart).roles, ["Product owner", "Scrum master", "Developers", "Stakeholders"]);
});

test("new-hire onboarding: two A's, no R, and a busy hiring manager", () => {
  const res = R.check(sample("new-hire-onboarding"));
  assert.deepEqual(kinds(res), ["many-a", "no-r", "busy-role"]);
  assert.equal(res.issues[2].title, "Hiring manager is accountable for 6 tasks");
  for (const x of res.issues) assert.ok(R.issueTarget(sample("new-hire-onboarding"), x), x.kind);
});

test("samples and templates use generic names only", () => {
  assert.doesNotMatch(JSON.stringify({ SAMPLES, TEMPLATES }), /Inc\.|Ltd|LLC|Corp|Jira|Azure|SAP|Oracle|Salesforce|Workday/);
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page loads the shared scripts first, and has every id the app looks up", () => {
  const srcs = [...html.matchAll(/<script src="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(srcs, ["../shared/workspace.js", "../shared/import.js", "../shared/handoff.js", "../shared/image.js", "src/raci.js", "src/samples.js", "src/app.js"]);
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]));
  for (const [, id] of app.matchAll(/\$\("([^"]+)"\)/g)) assert.ok(ids.has(id), `missing #${id}`);
  assert.match(html, /<button type="button" id="paste-open">Open a CSV file<\/button>/);
  assert.match(app, /AvinashHandoff\.receive\("raci-chart"\)/);
  assert.match(app, /h\("optgroup", \{ label: "Start from a template" \}/);
});
