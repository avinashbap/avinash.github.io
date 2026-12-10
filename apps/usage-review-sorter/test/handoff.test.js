// Run with: node --test
// The Next step: sending the items you're keeping to Prioritization
// Calculator, as "Item,Notes" CSV.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../src/sorter.js");
const { SAMPLES } = require("../src/samples.js");
const Handoff = require("../../shared/handoff.js");
const Import = require("../../shared/import.js");
const Prio = require("../../prioritization/src/prioritize.js");

const row = (fields) => Object.assign(S.blankRow(), fields);
const sample = (id) => SAMPLES.find((s) => s.id === id);

const KEEP = { type: "Screen", who: "Customer service", often: "Daily", decision: "Enter phone orders", impact: "We couldn't take orders", evidence: "Several sources" };

test("the payload is CSV for Prioritization Calculator, from this tool", () => {
  const { payload } = S.handoff(S.analyze([row({ item: "Order entry", ...KEEP })]));
  assert.deepEqual(Object.keys(payload).sort(), ["data", "format", "from", "label", "text", "to"]);
  assert.deepEqual(payload.data, { title: "Usage review: what to keep" }, "names the list when it starts a fresh one");
  assert.equal(payload.from, "usage-review-sorter");
  assert.equal(payload.to, "prioritization");
  assert.equal(payload.format, "csv");
  assert.equal(payload.label, "Items to keep");
  assert.ok(Handoff.TOOL_NAMES[payload.from] && Handoff.TOOL_NAMES[payload.to], "both ends are known tools");
  assert.match(payload.text, /^Item,Notes\n/);
});

test("only Migrate, Redesign and Automate items go, in the sheet's order", () => {
  const analyses = S.analyze([
    row({ item: "Fax screen", who: "Nobody", often: "Never", impact: "Nothing", uses90: "0" }), // Retire
    row({ item: "Order entry", ...KEEP }), // Migrate
    row({ item: "Region codes", type: "Screen" }), // Not decided
    row({ item: "Invoice matching", ...KEEP, notes: "Checks each invoice by hand, then re-keys it" }), // Automate
    row({ item: "Returns", ...KEEP, notes: "Slow and confusing" }), // Redesign
    row({ item: "Old report", ...KEEP, group: "Retire" }), // your Retire
    row({ item: "Promo screen", ...KEEP, group: "Migrate?" }), // a group the template doesn't list
    row({ item: "Weekly late-orders report", ...KEEP, notes: "Example row: replace with your own" }), // the template's example row
    row({ item: "", ...KEEP }), // no name
  ]);
  const out = S.handoff(analyses);
  const rows = Import.parseTable(out.payload.text).rows;
  assert.deepEqual(rows.slice(1).map((r) => r[0]), ["Order entry", "Invoice matching", "Returns"]);
  assert.deepEqual(rows.slice(1).map((r) => r[1].split(" ")[0]), ["Migrate", "Automate", "Redesign"]);
  assert.equal(out.sent, 3);
  assert.equal(out.retire, 2);
  assert.equal(out.undecided, 2, "Not decided and the unlisted group stay here");
});

test("Notes say the group and a short reason, or that it's your choice", () => {
  const analyses = S.analyze([
    row({ item: "Returns", ...KEEP, notes: "Slow, and a workaround for partial returns" }),
    row({ item: "Order entry", ...KEEP, group: "Migrate", confirmedBy: "Customer service lead" }),
    row({ item: "Pick list", ...KEEP, group: "migrate as is" }),
    row({ item: "Supplier invoices", ...KEEP, notes: "Re-keys every approval by hand" }),
  ]);
  const [, ...rows] = Import.parseTable(S.handoff(analyses).payload.text).rows;
  assert.deepEqual(rows[0], ["Returns", "Redesign (suggested): complaints or workarounds (“slow”, “workaround”)"]);
  assert.deepEqual(rows[1], ["Order entry", "Migrate (your choice, confirmed by Customer service lead)"]);
  assert.deepEqual(rows[2], ["Pick list", "Migrate (your choice)"]);
  assert.match(rows[3][1], /^Automate \(suggested\): people do it by hand \(“re-key”, “by hand”\), and it repeats: daily$/);
  for (const r of rows) assert.ok(r[1].length <= 160, r[1]);
});

test("names with commas, quotes and line breaks arrive whole, without a formula guard", () => {
  const analyses = S.analyze([
    row({ item: "Search, advanced", ...KEEP }),
    row({ item: 'The "big" report\nfor finance', ...KEEP }),
    row({ item: "=Totals screen", ...KEEP }),
  ]);
  const { text } = S.handoff(analyses).payload;
  const table = Import.parseTable(text);
  assert.equal(table.delimiter, ",");
  assert.deepEqual(table.rows.map((r) => r.length), [2, 2, 2, 2]);
  assert.deepEqual(table.rows.slice(1).map((r) => r[0]), ["Search, advanced", 'The "big" report for finance', "=Totals screen"]);
});

test("with nothing to keep, nothing is sent", () => {
  const out = S.handoff(S.analyze([row({ item: "Fax screen", who: "Nobody", often: "Never", impact: "Nothing" })]));
  assert.equal(out.sent, 0);
  assert.equal(out.payload.text, "Item,Notes\n");
  assert.equal(S.handoff([]).sent, 0);
});

test("the payload survives the shared hand-off untouched", () => {
  const { payload } = S.handoff(S.analyze(S.parseInventory(sample("reports-cleanup").text).rows));
  const now = Date.UTC(2026, 0, 5, 9, 0);
  const got = Handoff.accept(JSON.stringify(Handoff.make(payload, now)), "prioritization", now + 60000);
  assert.equal(got.from, "usage-review-sorter");
  assert.equal(got.format, "csv");
  assert.equal(got.text, payload.text);
  assert.equal(Handoff.accept(JSON.stringify(Handoff.make(payload, now)), "roadmap", now), null, "it's only for Prioritization Calculator");
});

test("Prioritization Calculator's own merge reads the payload: every kept item, in order, with its notes", () => {
  const analyses = S.analyze(S.parseInventory(sample("reports-cleanup").text).rows);
  const { payload, sent } = S.handoff(analyses);
  const got = Prio.mergeHandoff(null, Handoff.accept(JSON.stringify(Handoff.make(payload)), "prioritization"));
  assert.ok(got, "the receiver reads this format");
  assert.equal(got.added, sent);
  assert.equal(got.board.name, "Usage review: what to keep");
  const sentRows = Import.parseTable(payload.text).rows.slice(1);
  assert.deepEqual(got.board.items.map((i) => i.name), sentRows.map((r) => r[0]));
  if ("notes" in got.board.items[0]) assert.deepEqual(got.board.items.map((i) => i.notes), sentRows.map((r) => r[1]));
});

test("the reports clean-up sample sends the 31 reports being kept", () => {
  const analyses = S.analyze(S.parseInventory(sample("reports-cleanup").text).rows);
  const out = S.handoff(analyses);
  assert.equal(out.sent, 31);
  assert.equal(out.retire, 12);
  assert.equal(out.undecided, 7);
  const names = Import.parseTable(out.payload.text).rows.slice(1).map((r) => r[0]);
  assert.ok(names.includes("Weekly sales pack") && names.includes("Inventory ageing report") && names.includes("Daily cash position"));
  assert.ok(!names.includes("Branch league table"), "retired reports stay here");
  assert.ok(!names.includes("Supplier performance scorecard"), "your Retire wins over the rules' Migrate");
});

test("the page has a Next step box with one button, at the end of the export tools", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const box = html.match(/<section class="handoff-box" aria-labelledby="handoff-title">([\s\S]*?)<\/section>/);
  assert.ok(box, "the box is there");
  assert.match(box[1], /<h3 class="handoff-title" id="handoff-title">Next step<\/h3>/);
  assert.match(box[1], /<p class="handoff-text">[^<]+<\/p>/);
  assert.match(box[1], /<button type="button" class="handoff-go" id="handoff-prioritization"[^>]*>Rank what you're keeping in Prioritization Calculator →<\/button>/);
  assert.match(box[1], /<p class="handoff-hint" id="handoff-hint"><\/p>/);
  assert.ok(html.indexOf('id="copy-md"') < html.indexOf('class="handoff-box"'), "after the meeting summary buttons");
  assert.ok(html.indexOf('class="handoff-box"') < html.indexOf('class="tabs"'));
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.match(app, /H\.send\(next\.payload\)/);
  assert.match(app, /button\.disabled = !next\.sent/);
});
