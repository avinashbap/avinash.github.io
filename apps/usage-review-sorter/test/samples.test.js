// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/sorter.js");
const R = require("../src/rules.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => SAMPLES.find((s) => s.id === id);

test("every sample has a unique, link-safe id, a label and text", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.ok(SAMPLES.length >= 2 && SAMPLES.length <= 4);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of SAMPLES) {
    assert.match(s.id, /^[\w-]+$/);
    assert.ok(s.label && s.text);
  }
});

test("every sample reads without problems and round-trips through every export", () => {
  for (const s of SAMPLES) {
    const { rows, format, issues } = S.parseInventory(s.text);
    assert.ok(rows.length > 0, s.id);
    assert.ok(!issues.some((i) => i.level !== "info"), `${s.id}: ${JSON.stringify(issues)}`);
    const analyses = S.analyze(rows);
    for (const a of analyses) {
      assert.ok(a.suggestion.sentence.length > 20, `${s.id} ${a.name}`);
      assert.ok(R.GROUPS.some((g) => g.name === a.suggestion.group));
    }
    const back = S.parseInventory(S.toTsv(S.inventoryTable(analyses, { header: true })));
    assert.equal(back.rows.length, rows.length, `${s.id} pastes back with the same number of rows`);
    assert.ok(S.csvExport(analyses, format).startsWith("Item,Type,"));
    assert.match(S.markdownSummary(analyses), /^# Usage review summary/);
    const box = S.parseInventory(S.serializeInventory(rows, format)).rows;
    assert.deepEqual(box.map((r) => r.item), rows.map((r) => r.item));
  }
});

test("the order system sample shows every group, with the expected items in each", () => {
  const analyses = S.analyze(S.parseInventory(sample("order-system").text).rows);
  assert.equal(analyses.length, 15);
  const groupOf = Object.fromEntries(analyses.map((a) => [a.name, a.final.group]));
  assert.deepEqual(groupOf, {
    "Order entry screen": "Migrate",
    "Order search screen": "Redesign",
    "Daily pick list": "Migrate",
    "Supplier invoice matching": "Automate",
    "Web order import": "Automate",
    "Month-end sales report": "Redesign",
    "Fax order screen": "Retire",
    "Price change audit report": "Migrate",
    "Carrier label interface": "Migrate",
    "Backorder report": "Automate",
    "Returns screen": "Redesign",
    "Promotion history report": "Retire",
    "Printed price list": "Retire",
    "Region code setup": "Not decided",
    "Customer list export": "Not decided",
  });
  const summary = S.summarize(analyses);
  assert.deepEqual(summary.byGroup.map((g) => g.count), [4, 3, 3, 3, 2]);
  assert.deepEqual(summary.byType.map((t) => t.count), [6, 5, 2, 2, 0]);
  assert.equal(summary.yours, 3);
  assert.equal(summary.confirmed, 2);
  assert.equal(summary.disagreements, 1);
  assert.equal(S.headline(summary), "Of 15 items, 4 can move as they are, 3 need a redesign, 3 can be automated, and 3 can be retired. 2 are not decided yet.");
});

test("the order system sample's choices, disagreement and evidence flags", () => {
  const analyses = S.analyze(S.parseInventory(sample("order-system").text).rows);
  const by = Object.fromEntries(analyses.map((a) => [a.name, a]));

  // The user's own groups stay, and the one the rules disagree with is noted.
  assert.equal(by["Order entry screen"].final.source, "yours");
  assert.equal(by["Order entry screen"].disagreement, null);
  assert.equal(by["Carrier label interface"].final.source, "yours");
  assert.equal(by["Carrier label interface"].disagreement.group, "Retire");
  assert.equal(by["Promotion history report"].disagreement, null);

  assert.equal(by["Fax order screen"].suggestion.confidence, "High");
  assert.match(by["Fax order screen"].suggestion.sentence, /^Suggested Retire: used Never; no uses in the last 90 days; nobody is named as a user; if it disappeared: “Nothing\. We stopped taking fax orders”\./);
  assert.match(by["Supplier invoice matching"].suggestion.because, /by hand/);
  assert.match(by["Order search screen"].suggestion.because, /“slow”/);

  // A single source on an important item, and a yearly report with no uses in 90 days.
  assert.ok(by["Daily pick list"].flags.some((f) => f.kind === "weak" && /Only one source \(Usage logs\)/.test(f.text)));
  assert.ok(by["Price change audit report"].flags.some((f) => /full business cycle/.test(f.text)));
  assert.equal(by["Price change audit report"].suggestion.group, "Migrate");

  // Not decided lists what's missing instead of guessing.
  assert.deepEqual(by["Region code setup"].suggestion.missing.length, 4);
  assert.deepEqual(by["Customer list export"].suggestion.missing, ["how often", "what would happen if it disappeared"]);
  assert.ok(by["Customer list export"].flags.some((f) => /How often is Unknown/.test(f.text)));
});

test("the reports clean-up sample: 50 business reports across every group", () => {
  const { rows, format, issues } = S.parseInventory(sample("reports-cleanup").text);
  assert.equal(rows.length, 50);
  assert.equal(format.hasHeader, true);
  assert.deepEqual(format.optional, { uses90: true, users: true });
  assert.deepEqual(issues, []);
  const analyses = S.analyze(rows);
  const summary = S.summarize(analyses);
  const g = Object.fromEntries(summary.byGroup.map((x) => [x.group, x.count]));
  assert.deepEqual(g, { Migrate: 13, Redesign: 9, Automate: 9, Retire: 12, "Not decided": 7 });
  assert.equal(summary.byType.find((t) => t.type === "Report").count, 42);
  assert.equal(summary.yours, 6);
  assert.equal(summary.confirmed, 4);
  assert.equal(summary.disagreements, 2);
  const by = Object.fromEntries(analyses.map((a) => [a.name, a]));
  assert.equal(by["Weekly sales pack"].final.group, "Automate");
  assert.equal(by["Project cost report"].final.group, "Redesign");
  assert.equal(by["Branch league table"].final.group, "Retire");
  assert.equal(by["Margin by product report"].suggestion.group, "Not decided", "the answers point both ways");
  assert.match(by["Margin by product report"].suggestion.because, /point both ways/);
  // Your Retire stays, and the rules' Migrate is there to discuss.
  assert.equal(by["Supplier performance scorecard"].final.group, "Retire");
  assert.equal(by["Supplier performance scorecard"].disagreement.group, "Migrate");
  // Quarterly work with no uses in 90 days is a check, not a reason to retire.
  assert.equal(by["VAT return workings"].final.group, "Migrate");
  assert.ok(by["VAT return workings"].flags.some((f) => /full business cycle/.test(f.text)));
  // Generic, made-up names only.
  assert.doesNotMatch(sample("reports-cleanup").text, /\b(Inc|Ltd|LLC|GmbH|SAP|Oracle|Salesforce|Power BI|Tableau)\b/);
});

test("the thin HR sample is mostly Not decided and skips the template's example row", () => {
  const { rows, format, issues } = S.parseInventory(sample("hr-thin").text);
  assert.equal(format.hasHeader, false);
  assert.ok(issues.some((i) => /example row/.test(i.message)));
  const analyses = S.analyze(rows);
  assert.equal(analyses[0].excluded, "example");
  const summary = S.summarize(analyses);
  assert.equal(summary.listed, 8);
  const g = Object.fromEntries(summary.byGroup.map((x) => [x.group, x.count]));
  assert.deepEqual(g, { Migrate: 2, Redesign: 0, Automate: 0, Retire: 1, "Not decided": 5 });
  assert.equal(summary.byType.find((t) => t.type === "Other").count, 1);
  for (const a of analyses.filter((x) => !x.excluded && x.final.group === "Not decided" && x.final.source === "suggested")) {
    assert.ok(a.suggestion.missing.length > 0, a.name);
    assert.match(a.suggestion.because, /Missing: /, a.name);
  }
  // The example row still goes back, untouched, so the pasted rows line up.
  assert.equal(S.inventoryTable(analyses)[0][9], "Example row: replace with your own");
});
