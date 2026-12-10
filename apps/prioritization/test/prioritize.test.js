// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/prioritize.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => P.normalize(SAMPLES.find((s) => s.id === id).board);
const board = (method, items) => ({ name: "", method, items });
const byLabel = (res, label) => res.rows.find((r) => r.label === label);

// Model

test("blankBoard has three empty items and RICE by default", () => {
  const b = P.blankBoard();
  assert.equal(b.method, "rice");
  assert.equal(b.items.length, 3);
  assert.equal(P.isBlankWork(b), true);
  assert.equal(P.blankBoard("wsjf").method, "wsjf");
  assert.equal(P.blankBoard("nope").method, "rice");
});

test("normalize fills missing fields, trims text and rejects unknown methods", () => {
  const b = P.normalize({ method: "x", items: [{ name: "  Login   page ", reach: 5 }, null] });
  assert.equal(b.method, "rice");
  assert.equal(b.items[0].name, "Login page");
  assert.equal(b.items[0].reach, "5");
  assert.equal(b.items[0].size, "");
  assert.equal(b.items[1].name, "");
});

test("normalize reads MoSCoW words and drops unknown ones", () => {
  const b = P.normalize({ items: [{ moscow: "Must have" }, { moscow: "maybe" }] });
  assert.equal(b.items[0].moscow, "must");
  assert.equal(b.items[1].moscow, "");
});

test("normalize caps the number of items", () => {
  const b = P.normalize({ items: Array.from({ length: P.MAX_ITEMS + 5 }, () => ({ name: "x" })) });
  assert.equal(b.items.length, P.MAX_ITEMS);
});

test("addItem, removeItem and moveItem", () => {
  let b = board("rice", [{ name: "a" }, { name: "b" }]);
  b = P.addItem(b);
  assert.equal(b.items.length, 3);
  b = P.moveItem(b, 0, 1);
  assert.deepEqual(b.items.map((i) => i.name), ["b", "a", ""]);
  assert.deepEqual(P.moveItem(b, 0, -1).items.map((i) => i.name), ["b", "a", ""]);
  b = P.removeItem(b, 0);
  assert.deepEqual(b.items.map((i) => i.name), ["a", ""]);
});

test("setField updates one field and ignores unknown fields", () => {
  let b = board("rice", [{ name: "a" }]);
  b = P.setField(b, 0, "reach", " 100 ");
  assert.equal(b.items[0].reach, "100");
  b = P.setField(b, 0, "moscow", "S");
  assert.equal(b.items[0].moscow, "should");
  assert.deepEqual(P.setField(b, 0, "colour", "red"), b);
  assert.deepEqual(P.setField(b, 9, "reach", "1"), b);
});

test("itemLabel falls back to a number", () => {
  assert.equal(P.itemLabel({ name: "" }, 2), "Item 3");
  assert.equal(P.itemLabel({ name: "Search" }, 0), "Search");
});

// Reading values

test("readNumber reads plain numbers, commas and percentages", () => {
  assert.equal(P.readNumber("1,200"), 1200);
  assert.equal(P.readNumber(" 8 "), 8);
  assert.equal(P.readNumber("0.5"), 0.5);
  assert.equal(P.readNumber(".25"), 0.25);
  assert.equal(P.readNumber("80%"), 80);
  assert.equal(P.readNumber(""), null);
  assert.equal(P.readNumber(null), null);
  assert.ok(Number.isNaN(P.readNumber("lots")));
  assert.ok(Number.isNaN(P.readNumber("1.2.3")));
});

test("readConfidence accepts 80, 80% and 0.8", () => {
  assert.equal(P.readConfidence("80"), 0.8);
  assert.equal(P.readConfidence("80%"), 0.8);
  assert.equal(P.readConfidence("0.8"), 0.8);
  assert.equal(P.readConfidence("100"), 1);
  assert.equal(P.readConfidence(""), null);
});

test("readConfidence reads 1 as 100% on its own or as a share, and as 1% as a percentage", () => {
  assert.equal(P.readConfidence("1"), 1);
  assert.equal(P.readConfidence("1", "share"), 1);
  assert.equal(P.readConfidence("1", "percent"), 0.01);
  assert.equal(P.readConfidence("0.8", "percent"), 0.008);
  assert.equal(P.readConfidence("80", "share"), 0.8);
  assert.equal(P.readConfidence("1%", "share"), 0.01);
});

test("confidenceScale: shares only when every confidence typed without % is 1 or less", () => {
  assert.equal(P.confidenceScale([{ confidence: "0.8" }, { confidence: "1" }, { confidence: "" }]), "share");
  assert.equal(P.confidenceScale([{ confidence: "80" }, { confidence: "1" }]), "percent");
  assert.equal(P.confidenceScale([{ confidence: "0.8" }, { confidence: "90%" }]), "share");
  assert.equal(P.confidenceScale([{ confidence: "high" }, { confidence: "" }]), "percent");
  assert.equal(P.confidenceScale([]), "percent");
});

test("a confidence of 1 next to 0.8-style shares means 100%, not 1%", () => {
  const res = P.rank(board("rice", [
    { name: "a", reach: "10", impact: "1", confidence: "0.8", effort: "1" },
    { name: "b", reach: "10", impact: "1", confidence: "1", effort: "1" },
  ]));
  assert.equal(byLabel(res, "b").score, 10);
  assert.equal(byLabel(res, "a").score, 8);
  assert.equal(byLabel(res, "b").warnings.length, 0);
});

test("a confidence of 1 next to percentages is 1%, with a warning saying so", () => {
  const res = P.rank(board("rice", [
    { name: "a", reach: "10", impact: "1", confidence: "80", effort: "1" },
    { name: "b", reach: "100", impact: "1", confidence: "1", effort: "1" },
  ]));
  assert.equal(byLabel(res, "b").score, 1);
  const w = byLabel(res, "b").warnings.find((x) => x.field === "confidence");
  assert.match(w.text, /read as 1%, because other items use percentages\. Type 100 for 100%/);
  assert.equal(byLabel(res, "a").warnings.length, 0);
});

test("readMoscow reads letters, words and won't with any apostrophe", () => {
  assert.equal(P.readMoscow("M"), "must");
  assert.equal(P.readMoscow("should have"), "should");
  assert.equal(P.readMoscow("Could"), "could");
  assert.equal(P.readMoscow("Won't"), "wont");
  assert.equal(P.readMoscow("won’t have this time"), "wont");
  assert.equal(P.readMoscow(""), "");
  assert.equal(P.readMoscow("urgent"), null);
});

// RICE

test("RICE score is reach × impact × confidence ÷ effort", () => {
  const r = P.scoreItem({ reach: "4000", impact: "2", confidence: "80%", effort: "4" }, "rice");
  assert.equal(r.score, 1600);
  assert.match(r.explain, /4,000 reach × 2 impact × 80% confidence ÷ 4 effort = 1,600/);
  assert.equal(r.warnings.length, 0);
});

test("RICE flags missing values and can't score", () => {
  const r = P.scoreItem({ reach: "100", impact: "1", confidence: "", effort: "2" }, "rice");
  assert.equal(r.score, null);
  assert.deepEqual(r.problems.map((p) => [p.field, p.kind]), [["confidence", "missing"]]);
});

test("RICE rejects zero effort, text and confidence over 100%", () => {
  assert.equal(P.scoreItem({ reach: "1", impact: "1", confidence: "50", effort: "0" }, "rice").problems[0].field, "effort");
  assert.equal(P.scoreItem({ reach: "many", impact: "1", confidence: "50", effort: "1" }, "rice").problems[0].kind, "invalid");
  assert.equal(P.scoreItem({ reach: "1", impact: "1", confidence: "150", effort: "1" }, "rice").problems[0].field, "confidence");
  assert.equal(P.scoreItem({ reach: "-5", impact: "1", confidence: "50", effort: "1" }, "rice").problems[0].field, "reach");
});

test("RICE warns about an impact off the usual scale but still scores", () => {
  const r = P.scoreItem({ reach: "10", impact: "1.5", confidence: "100", effort: "1" }, "rice");
  assert.equal(r.score, 15);
  assert.equal(r.warnings[0].field, "impact");
});

// WSJF

test("WSJF score is cost of delay ÷ job size", () => {
  const r = P.scoreItem({ value: "8", time: "13", risk: "13", size: "8" }, "wsjf");
  assert.equal(r.score, 4.25);
  assert.match(r.explain, /34 cost of delay ÷ 8 job size = 4.25/);
});

test("WSJF warns about values off the Fibonacci scale", () => {
  const r = P.scoreItem({ value: "2", time: "1", risk: "1", size: "4" }, "wsjf");
  assert.equal(r.score, 1);
  assert.match(r.warnings[0].text, /Job size isn't on the scale/);
  const two = P.scoreItem({ value: "4", time: "6", risk: "1", size: "1" }, "wsjf");
  assert.match(two.warnings[0].text, /Value and Time criticality aren't/);
});

test("WSJF needs a job size above 0", () => {
  const r = P.scoreItem({ value: "1", time: "1", risk: "1", size: "0" }, "wsjf");
  assert.equal(r.score, null);
  assert.equal(r.problems[0].field, "size");
});

// MoSCoW

test("MoSCoW orders Must, Should, Could, Won't", () => {
  const res = P.rank(board("moscow", [
    { name: "c", moscow: "could", effort: "1" },
    { name: "w", moscow: "wont", effort: "1" },
    { name: "m", moscow: "must", effort: "1" },
    { name: "s", moscow: "should", effort: "1" },
  ]));
  assert.deepEqual(res.rows.map((r) => r.label), ["m", "s", "c", "w"]);
});

test("MoSCoW items in the same group share a rank but aren't flagged as ties", () => {
  const res = P.rank(board("moscow", [{ name: "a", moscow: "must", effort: "1" }, { name: "b", moscow: "must", effort: "2" }]));
  assert.equal(res.rows[0].rank, 1);
  assert.equal(res.rows[1].rank, 1);
});

test("MoSCoW without a group is not ranked; missing effort is a warning", () => {
  const r1 = P.scoreItem({ moscow: "", effort: "1" }, "moscow");
  assert.equal(r1.score, null);
  const r2 = P.scoreItem({ moscow: "must", effort: "" }, "moscow");
  assert.equal(r2.score, 4);
  assert.equal(r2.warnings[0].field, "effort");
});

test("moscowCheck works out the Must share of planned effort", () => {
  const c = P.moscowCheck(board("moscow", [
    { name: "a", moscow: "must", effort: "6" },
    { name: "b", moscow: "should", effort: "2" },
    { name: "c", moscow: "could", effort: "2" },
    { name: "d", moscow: "wont", effort: "50" },
    { name: "e", moscow: "must", effort: "" },
  ]));
  assert.equal(c.planned, 10);
  assert.equal(c.share, 0.6);
  assert.equal(c.over, false);
  assert.equal(c.unknown, 1);
  assert.equal(c.counts.must, 2);
});

test("moscowCheck flags Musts over 60%", () => {
  const c = P.moscowCheck(board("moscow", [{ name: "a", moscow: "must", effort: "7" }, { name: "b", moscow: "could", effort: "3" }]));
  assert.equal(c.over, true);
  assert.equal(P.moscowCheck(board("moscow", [])).share, null);
});

// Value vs Effort

test("Value vs Effort scores value ÷ effort", () => {
  const r = P.scoreItem({ value: "8", effort: "2" }, "value-effort");
  assert.equal(r.score, 4);
  assert.match(r.explain, /8 value ÷ 2 effort = 4/);
});

test("Value vs Effort warns about a value outside 1 to 10", () => {
  assert.equal(P.scoreItem({ value: "12", effort: "2" }, "value-effort").warnings[0].field, "value");
});

test("quadrantFor names the four quadrants", () => {
  assert.equal(P.quadrantFor(8, 1, 3), "quick-win");
  assert.equal(P.quadrantFor(8, 5, 3), "big-bet");
  assert.equal(P.quadrantFor(3, 1, 3), "fill-in");
  assert.equal(P.quadrantFor(3, 5, 3), "money-pit");
  assert.equal(P.quadrantFor(5, 3, 3), "fill-in");
});

test("quadrants splits effort at the median", () => {
  const q = P.quadrants(board("value-effort", [
    { name: "a", value: "9", effort: "1" },
    { name: "b", value: "9", effort: "10" },
    { name: "c", value: "2", effort: "2" },
    { name: "d", value: "2", effort: "8" },
    { name: "e", value: "", effort: "3" },
  ]));
  assert.equal(q.effortSplit, 5);
  assert.equal(q.points.length, 4);
  assert.deepEqual(q.points.map((p) => p.quadrant), ["quick-win", "big-bet", "fill-in", "money-pit"]);
});

test("rank adds the quadrant to each row for Value vs Effort", () => {
  const res = P.rank(board("value-effort", [{ name: "a", value: "9", effort: "1" }, { name: "b", value: "2", effort: "9" }]));
  assert.equal(byLabel(res, "a").quadrant, "quick-win");
  assert.equal(byLabel(res, "b").quadrant, "money-pit");
});

test("chartLayout keeps dots inside the plot and nudges overlaps", () => {
  const L = P.chartLayout(board("value-effort", [
    { name: "a", value: "9", effort: "1" },
    { name: "b", value: "9", effort: "1" },
    { name: "c", value: "1", effort: "10" },
  ]));
  assert.equal(L.dots.length, 3);
  for (const d of L.dots) {
    assert.ok(d.cx >= L.plot.x - 12 && d.cx <= L.plot.x + L.plot.w + 12);
    assert.ok(d.cy >= L.plot.y - 12 && d.cy <= L.plot.y + L.plot.h + 12);
  }
  assert.notDeepEqual([L.dots[0].cx, L.dots[0].cy], [L.dots[1].cx, L.dots[1].cy]);
  // a and b tie, so they share rank 1, as in the ranking.
  assert.deepEqual(L.dots.map((d) => d.n), [1, 1, 3]);
});

test("chartLayout numbers the dots by rank, not by the order typed", () => {
  const L = P.chartLayout(board("value-effort", [
    { name: "Slow", value: "2", effort: "8" },
    { name: "Quick", value: "9", effort: "1" },
    { name: "Middle", value: "6", effort: "3" },
  ]));
  assert.deepEqual(L.dots.map((d) => [d.n, d.label]), [[1, "Quick"], [2, "Middle"], [3, "Slow"]]);
  const res = P.rank(board("value-effort", [{ name: "Slow", value: "2", effort: "8" }, { name: "Quick", value: "9", effort: "1" }, { name: "Middle", value: "6", effort: "3" }]));
  for (const d of L.dots) assert.equal(d.n, byLabel(res, d.label).rank);
});

test("chartLayout gives each dot a title with the item, value and effort", () => {
  const L = P.chartLayout(board("value-effort", [{ name: "Search", value: "8", effort: "2.5" }]));
  assert.equal(L.dots[0].title, "1. Search: value 8, effort 2.5");
});

test("chartLayout labels the effort tick with the largest effort, at its place on the axis", () => {
  const L = P.chartLayout(board("value-effort", [{ name: "a", value: "2", effort: "5" }, { name: "b", value: "9", effort: "1" }]));
  assert.equal(L.effortTick.label, "5");
  assert.ok(Math.abs(L.maxEffort - 5.5) < 1e-9);
  assert.ok(L.effortTick.x < L.plot.x + L.plot.w);
  assert.ok(Math.abs(L.effortTick.x - (L.plot.x + (5 / 5.5) * L.plot.w)) < 0.1);
  assert.equal(P.chartLayout(board("value-effort", [{ name: "a" }])).effortTick, null);
});

test("chartLayout with no points has no effort split", () => {
  const L = P.chartLayout(board("value-effort", [{ name: "a" }]));
  assert.equal(L.dots.length, 0);
  assert.equal(L.splitX, null);
});

// Ranking

test("rank sorts highest first and keeps typed order for equal scores", () => {
  const res = P.rank(board("value-effort", [
    { name: "low", value: "2", effort: "2" },
    { name: "high", value: "9", effort: "1" },
    { name: "mid", value: "6", effort: "2" },
  ]));
  assert.deepEqual(res.rows.map((r) => r.label), ["high", "mid", "low"]);
  assert.deepEqual(res.rows.map((r) => r.rank), [1, 2, 3]);
});

test("rank flags ties and they share a rank", () => {
  const res = P.rank(board("value-effort", [
    { name: "a", value: "6", effort: "2" },
    { name: "b", value: "3", effort: "1" },
    { name: "c", value: "1", effort: "1" },
  ]));
  assert.deepEqual(res.rows.map((r) => r.rank), [1, 1, 3]);
  assert.deepEqual(byLabel(res, "a").tiedWith, ["b"]);
  assert.deepEqual(byLabel(res, "c").tiedWith, []);
});

test("scores equal to 2 decimal places count as a tie", () => {
  const res = P.rank(board("value-effort", [{ name: "a", value: "10", effort: "3" }, { name: "b", value: "3.333", effort: "1" }]));
  assert.equal(res.rows[0].rank, res.rows[1].rank);
});

test("rank puts unscored items last and skips empty rows", () => {
  const res = P.rank(board("rice", [
    { name: "gap", reach: "100" },
    { name: "ok", reach: "10", impact: "1", confidence: "100", effort: "1" },
    {},
  ]));
  assert.equal(res.rows.length, 2);
  assert.deepEqual(res.rows.map((r) => r.label), ["ok", "gap"]);
  assert.equal(res.rows[1].rank, null);
  assert.equal(res.unscored, 1);
  assert.equal(res.rows[1].problems.length, 3);
});

test("summaryLine counts ranked, missing and ties", () => {
  assert.equal(P.summaryLine(P.rank(board("rice", []))), "Add an item to rank it.");
  assert.equal(P.summaryLine(P.rank(sample("website-features"))), "7 items ranked, 1 not ranked yet, 1 tie.");
});

// Samples

test("website-features ranks with RICE and has a tie, a gap and an off-scale impact", () => {
  const res = P.rank(sample("website-features"));
  assert.equal(res.method, "rice");
  assert.equal(res.rows[0].score, 2000);
  assert.deepEqual(res.rows[0].tiedWith, ["Newsletter sign-up pop-up"]);
  assert.equal(byLabel(res, "Live chat with support").score, null);
  assert.equal(byLabel(res, "Product comparison table").warnings[0].field, "impact");
});

test("internal-tool-requests ranks with WSJF and has a tie and an off-scale size", () => {
  const res = P.rank(sample("internal-tool-requests"));
  assert.equal(res.method, "wsjf");
  assert.equal(res.rows[0].score, 5);
  assert.equal(res.rows[0].tiedWith.length, 1);
  assert.equal(byLabel(res, "Keyboard shortcuts").warnings[0].field, "size");
});

test("internal-tool-requests has too many Musts", () => {
  const b = sample("internal-tool-requests");
  b.method = "moscow";
  assert.equal(P.moscowCheck(b).over, true);
});

test("every sample scores under every method without throwing", () => {
  for (const s of SAMPLES) {
    for (const m of P.METHOD_IDS) {
      const b = P.normalize(s.board);
      b.method = m;
      const res = P.rank(b);
      assert.equal(res.rows.length, b.items.length, `${s.id} ${m}`);
      assert.ok(P.toCSV(b).length > 0);
      assert.ok(P.toMarkdown(b).length > 0);
    }
  }
});

test("sample ids are unique and the default sample exists", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("website-features"));
});

// Export

test("toCSV has a header, one row per item and the checks", () => {
  const csv = P.toCSV(sample("website-features"));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Rank,Item,Reach,Impact,Confidence %,Effort,Score,Checks");
  assert.equal(lines.length, 9);
  assert.match(csv, /Tied with Order tracking page/);
  assert.match(csv, /Confidence % is missing/);
});

test("toCSV guards against spreadsheet formulas and quotes commas", () => {
  const csv = P.toCSV(board("value-effort", [{ name: "=SUM(A1)", value: "5", effort: "1" }, { name: "a, b", value: "1", effort: "1" }]));
  assert.match(csv, /'=SUM\(A1\)/);
  assert.match(csv, /"a, b"/);
});

test("toCSV adds the quadrant for Value vs Effort and the group for MoSCoW", () => {
  assert.match(P.toCSV(board("value-effort", [{ name: "a", value: "9", effort: "1" }])), /Quadrant[\s\S]*Quick win/);
  assert.match(P.toCSV(board("moscow", [{ name: "a", moscow: "must", effort: "1" }])), /Group[\s\S]*Must have/);
});

test("toMarkdown has the name, method, table and escapes pipes", () => {
  const md = P.toMarkdown({ name: "Q3 | plan", method: "wsjf", items: [{ name: "a|b", value: "1", time: "1", risk: "1", size: "1" }] });
  assert.match(md, /^## Q3 \\\| plan/);
  assert.match(md, /Method: WSJF/);
  assert.match(md, /\| 1 \| a\\\|b \|/);
});

test("toMarkdown reports the Must check for MoSCoW", () => {
  const b = sample("internal-tool-requests");
  b.method = "moscow";
  assert.match(P.toMarkdown(b), /Must haves are 70% of the planned effort, more than the 60% guide/);
});

// Import

test("parseDelimited reads tabs, commas, semicolons and quotes", () => {
  assert.deepEqual(P.parseDelimited("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(P.parseDelimited('a,"b, c"\r\n1,2'), [["a", "b, c"], ["1", "2"]]);
  assert.deepEqual(P.parseDelimited("a;b\n\n1;2"), [["a", "b"], ["1", "2"]]);
});

test("headerField matches common column names", () => {
  assert.equal(P.headerField("Feature"), "name");
  assert.equal(P.headerField("Confidence (%)"), "confidence");
  assert.equal(P.headerField("Business value"), "value");
  assert.equal(P.headerField("Job Size"), "size");
  assert.equal(P.headerField("Owner"), null);
});

test("importItems maps columns by header and notes unknown ones", () => {
  const out = P.importItems("Feature\tReach\tImpact\tConfidence\tEffort\tOwner\nSearch\t100\t2\t80%\t3\tSam", "rice");
  assert.equal(out.items.length, 1);
  assert.deepEqual([out.items[0].name, out.items[0].reach, out.items[0].confidence], ["Search", "100", "80%"]);
  assert.match(out.notes[0], /Owner/);
});

test("importItems without a header uses the current method's columns", () => {
  const out = P.importItems("Search,8,3\nExport,2,5", "value-effort");
  assert.equal(out.items.length, 2);
  assert.equal(out.items[1].effort, "5");
  assert.match(out.notes[0], /No header row/);
});

test("importItems reads MoSCoW and notes values it can't read", () => {
  const out = P.importItems("Item,MoSCoW,Effort\nA,Must,3\nB,urgent,2", "moscow");
  assert.equal(out.items[0].moscow, "must");
  assert.equal(out.items[1].moscow, "");
  assert.match(out.notes.join(" "), /“urgent” isn't Must/);
});

test("importItems reads a Jira export: Summary is the name, the issue key is the Ref", () => {
  const out = P.importItems("Issue key,Summary,Story Points,Priority\nCP-1,Faster search,5,High\nCP-2,Export to PDF,3,Medium", "wsjf");
  assert.deepEqual(out.items.map((i) => [i.ref, i.name, i.size, i.moscow]), [["CP-1", "Faster search", "5", ""], ["CP-2", "Export to PDF", "3", ""]]);
  assert.match(out.notes.join(" "), /“Priority” holds values such as “High”, not Must, Should, Could or Won't, so it was left out/);
  assert.doesNotMatch(out.notes.join(" "), /isn't Must, Should/);
  assert.doesNotMatch(out.notes.join(" "), /Summary/);
});

test("importItems reads an Azure DevOps export: ID is the Ref, Title the name, numbered Priority left out", () => {
  const out = P.importItems("ID\tWork Item Type\tTitle\tEffort\tPriority\n101\tUser Story\tSign in with SSO\t3\t1", "rice");
  assert.deepEqual([out.items[0].ref, out.items[0].name, out.items[0].effort, out.items[0].moscow], ["101", "Sign in with SSO", "3", ""]);
  assert.match(out.notes.join(" "), /“Work Item Type” wasn't recognised/);
  assert.match(out.notes.join(" "), /“Priority” holds values such as “1”/);
});

test("importItems maps a Priority column to MoSCoW when it holds MoSCoW values", () => {
  const out = P.importItems("Summary,Priority\nA,Must\nB,S\nC,won't\nD,", "moscow");
  assert.deepEqual(out.items.map((i) => i.moscow), ["must", "should", "wont", ""]);
  assert.equal(P.importItems("Summary,Priority\nA,M\nB,High", "moscow").items[0].moscow, "");
});

test("the Ref is shown in the exports and used as the label when there's no name", () => {
  const b = board("value-effort", [{ ref: "CP-1", name: "Search", value: "8", effort: "2" }, { ref: "CP-2", value: "2", effort: "2" }]);
  assert.equal(P.hasRefs(b), true);
  const csv = P.toCSV(b);
  assert.match(csv, /^Rank,Ref,Item,Value,Effort,Score,Quadrant,Checks\r\n1,CP-1,Search,/);
  assert.match(csv, /2,CP-2,CP-2,/);
  assert.match(P.toMarkdown(b), /\| Rank \| Ref \| Item \|/);
  assert.equal(P.hasRefs(board("rice", [{ name: "a" }])), false);
  assert.match(P.toCSV(board("rice", [{ name: "a" }])), /^Rank,Item,/);
});

test("appendItems adds pasted items after the list's own, dropping empty rows", () => {
  const b = P.blankBoard("rice");
  b.items[1].name = "Mine";
  const out = P.appendItems(b, [{ name: "New 1" }, { name: "New 2" }]);
  assert.deepEqual(out.board.items.map((i) => i.name), ["Mine", "New 1", "New 2"]);
  assert.equal(out.added, 2);
  assert.equal(out.dropped, 0);
  const full = board("rice", Array.from({ length: P.MAX_ITEMS - 1 }, (_, i) => ({ name: `x${i}` })));
  const capped = P.appendItems(full, [{ name: "a" }, { name: "b" }]);
  assert.equal(capped.board.items.length, P.MAX_ITEMS);
  assert.deepEqual([capped.added, capped.dropped], [1, 1]);
});

test("importItems with nothing usable says so", () => {
  assert.equal(P.importItems("", "rice").items, null);
  assert.equal(P.importItems("Item,Reach\n", "rice").items, null);
});

// Copy formatted

test("toTSV puts each value in its own column and guards formulas", () => {
  const tsv = P.toTSV(board("value-effort", [{ name: "=SUM(A1)", value: "5", effort: "1" }, { name: "a\tb", value: "1", effort: "1" }]));
  const lines = tsv.trim().split("\r\n");
  assert.equal(lines[0], "Rank\tItem\tValue\tEffort\tScore\tQuadrant\tChecks");
  assert.equal(lines.length, 3);
  assert.equal(lines[1].split("\t")[1], "'=SUM(A1)");
  assert.equal(lines[2].split("\t")[1], "a b");
  assert.equal(lines[1].split("\t").length, lines[0].split("\t").length);
  assert.doesNotMatch(tsv, /^\uFEFF/);
});

test("toHTML is a heading, the method and a bordered table, with every value escaped", () => {
  const html = P.toHTML({ name: "Q3 <plan> & \"more\"", method: "rice", items: [
    { name: "<script>alert('x')</script>", reach: "10", impact: "1", confidence: "80", effort: "1" },
    { name: "Search", reach: "20", impact: "1", confidence: "80", effort: "1" },
  ] });
  assert.match(html, /^<h2>Q3 &lt;plan&gt; &amp; &quot;more&quot;<\/h2>/);
  assert.match(html, /&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<table style="border-collapse:collapse">/);
  assert.equal((html.match(/<th /g) || []).length, 8);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
  assert.match(html, /<th style="[^"]*border:1px solid #999[^"]*background:#eef2f7">Rank<\/th>/);
  assert.match(html, /Method: <strong>RICE<\/strong>/);
  assert.match(html, /<p>2 items ranked\.<\/p>/);
  assert.doesNotMatch(P.toHTML(board("rice", [{ name: "a" }])), /<h2>/);
});

test("toHTML adds the Must check for MoSCoW", () => {
  const b = sample("internal-tool-requests");
  b.method = "moscow";
  assert.match(P.toHTML(b), /<p>Must haves are 70% of the planned effort, more than the 60% guide\.<\/p>/);
});

// Helpers

test("fmt rounds to 2 places with thousands commas", () => {
  assert.equal(P.fmt(1234.5678), "1,234.57");
  assert.equal(P.fmt(4), "4");
  assert.equal(P.fmt(0.25), "0.25");
  assert.equal(P.fmt(NaN), "");
});

test("median of odd, even and empty lists", () => {
  assert.equal(P.median([3, 1, 2]), 2);
  assert.equal(P.median([4, 1, 2, 3]), 2.5);
  assert.equal(P.median([]), null);
});
