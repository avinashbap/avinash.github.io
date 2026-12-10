// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../src/metrics.js");
const { SAMPLES } = require("../src/samples.js");

const LATE = SAMPLES.find((s) => s.id === "late-orders");
const INVOICES = SAMPLES.find((s) => s.id === "invoice-review");
const TICKETS = SAMPLES.find((s) => s.id === "help-desk-routing");
const W = LATE.words;
const near = (a, b, tol = 1e-6, msg) => assert.ok(Math.abs(a - b) <= tol, msg || `${a} is not within ${tol} of ${b}`);

// ---------------------------------------------------------------------------
// Reading input

test("readCount accepts whole numbers and treats a blank box as 0", () => {
  assert.deepEqual(M.readCount("72"), { value: 72, error: null });
  assert.deepEqual(M.readCount("  0 "), { value: 0, error: null });
  assert.deepEqual(M.readCount(""), { value: 0, error: null });
  assert.deepEqual(M.readCount(undefined), { value: 0, error: null });
  assert.equal(M.readCount("1,200").value, 1200);
  assert.equal(M.readCount("12,345,678").value, 12345678);
});

test("readCount rejects decimals, negatives, words and huge numbers with a reason", () => {
  for (const bad of ["2.5", "1,5", "-3", "abc", "7 orders", "1e3", "5000000000"]) {
    const r = M.readCount(bad);
    assert.equal(r.value, null, bad);
    assert.ok(r.error, bad);
  }
  assert.match(M.readCount("-3").error, /0 or more/);
  assert.match(M.readCount("2.5").error, /whole number/);
});

test("readAmount allows decimals, currency signs and thousands commas; blank is null", () => {
  assert.deepEqual(M.readAmount(""), { value: null, error: null });
  assert.equal(M.readAmount("$200").value, 200);
  assert.equal(M.readAmount("10.5").value, 10.5);
  assert.equal(M.readAmount(".5").value, 0.5);
  assert.equal(M.readAmount("1,000.50").value, 1000.5);
  assert.equal(M.readAmount("0").value, 0);
  assert.match(M.readAmount("10 minutes").error, /just the number/);
  assert.match(M.readAmount("-1").error, /0 or more/);
});

test("countPairs counts actual/predicted rows in any common format", () => {
  const text = "actual\tpredicted\nyes\tyes\nYES\tno\nn\ty\nfalse\tfalse\n1\t1\n";
  const r = M.countPairs(text);
  assert.deepEqual(r.counts, { tp: 2, fp: 1, fn: 1, tn: 1 });
  assert.equal(r.rows, 5);
  assert.equal(r.header, true);
  assert.deepEqual(r.problems, []);

  const csv = M.countPairs("Was late,Flagged\r\ny,n\r\n\r\nno;yes\n\"yes\" , \"yes\"\nT F");
  assert.deepEqual(csv.counts, { tp: 1, fp: 1, fn: 2, tn: 0 });
  assert.equal(csv.header, true);
});

test("countPairs reports rows it can't read, with line numbers, and keeps going", () => {
  const r = M.countPairs("yes,yes\nmaybe,no\nyes,no,extra\nno,no");
  assert.deepEqual(r.counts, { tp: 1, fp: 0, fn: 0, tn: 1 });
  assert.equal(r.header, false);
  assert.equal(r.problems.length, 2);
  assert.equal(r.problems[0].line, 2);
  assert.match(r.problems[0].message, /"maybe" isn't yes or no/);
  assert.equal(r.problems[1].line, 3);
  assert.match(r.problems[1].message, /3 values/);
});

test("countPairs only skips a header on the first line, and handles empty input", () => {
  const r = M.countPairs("yes,no\nactual,predicted");
  assert.equal(r.rows, 1);
  assert.equal(r.problems.length, 1);
  assert.deepEqual(M.countPairs("").counts, { tp: 0, fp: 0, fn: 0, tn: 0 });
  assert.equal(M.countPairs(null).rows, 0);
});

test("cleanCounts accepts whole numbers and rejects anything else", () => {
  assert.deepEqual(M.cleanCounts({ tp: "3", fp: 0, fn: 1, tn: 2 }), { tp: 3, fp: 0, fn: 1, tn: 2 });
  assert.throws(() => M.cleanCounts({ tp: -1, fp: 0, fn: 0, tn: 0 }), RangeError);
  assert.throws(() => M.cleanCounts({ tp: 1.5, fp: 0, fn: 0, tn: 0 }), RangeError);
  assert.throws(() => M.cleanCounts({ tp: 1, fp: 0, fn: 0 }), RangeError);
  assert.throws(() => M.cleanCounts(null), RangeError);
  assert.throws(() => M.metrics({ tp: NaN, fp: 0, fn: 0, tn: 0 }), RangeError);
});

test("cleanWords tidies spacing, drops a final full stop and fills blanks", () => {
  const w = M.cleanWords({ flags: "  orders   likely to ship late. ", action: "", one: "order", many: "orders", real: "late" });
  assert.equal(w.flags, "orders likely to ship late");
  assert.equal(w.action, "someone follows up");
  const blank = M.cleanWords({});
  assert.equal(blank.one, "item");
  assert.equal(blank.many, "items");
  assert.equal(blank.flags, "items that need attention");
  assert.equal(M.cleanWords({ one: "x".repeat(200) }).one.length, 80);
});

// ---------------------------------------------------------------------------
// Numbers

test("ratio returns null instead of dividing by zero", () => {
  assert.equal(M.ratio(1, 4), 0.25);
  assert.equal(M.ratio(0, 0), null);
  assert.equal(M.ratio(5, 0), null);
});

test("metrics for the late-orders sample", () => {
  const m = M.metrics(LATE.counts);
  assert.equal(m.total, 500);
  assert.equal(m.cases, 120);
  assert.equal(m.nonCases, 380);
  assert.equal(m.flagged, 90);
  assert.equal(m.notFlagged, 410);
  near(m.precision, 0.8);
  near(m.recall, 0.6);
  near(m.missRate, 0.4);
  near(m.falseAlarmRate, 18 / 380);
  near(m.specificity, 362 / 380);
  near(m.accuracy, 0.868);
  near(m.f1, 144 / 210);
  near(m.prevalence, 0.24);
  near(m.neverFlagAccuracy, 0.76);
});

test("metrics never divides by zero: missing rates are null, not 0", () => {
  const none = M.metrics({ tp: 0, fp: 0, fn: 0, tn: 0 });
  for (const k of ["precision", "recall", "falseAlarmRate", "accuracy", "f1", "prevalence"]) assert.equal(none[k], null, k);

  const noFlags = M.metrics({ tp: 0, fp: 0, fn: 5, tn: 20 });
  assert.equal(noFlags.precision, null);
  assert.equal(noFlags.recall, 0);
  assert.equal(noFlags.f1, 0);

  const noCases = M.metrics({ tp: 0, fp: 3, fn: 0, tn: 10 });
  assert.equal(noCases.recall, null);
  assert.equal(noCases.f1, 0);

  const allCases = M.metrics({ tp: 4, fp: 0, fn: 1, tn: 0 });
  assert.equal(allCases.falseAlarmRate, null);
  assert.equal(allCases.precision, 1);

  const onlyTn = M.metrics({ tp: 0, fp: 0, fn: 0, tn: 9 });
  assert.equal(onlyTn.f1, null);
  assert.equal(onlyTn.accuracy, 1);
});

test("likelyRange is a Wilson interval that stays inside 0 to 1", () => {
  assert.equal(M.likelyRange(0, 0), null);
  const r = M.likelyRange(72, 90);
  near(r.low, 0.706, 0.002);
  near(r.high, 0.869, 0.002);
  assert.equal(M.likelyRange(0, 10).low, 0);
  assert.ok(M.likelyRange(0, 10).high > 0.2);
  assert.equal(M.likelyRange(10, 10).high, 1);
  assert.ok(M.likelyRange(10, 10).low < 0.8);
  // A bigger test narrows the range.
  const small = M.likelyRange(8, 10);
  const big = M.likelyRange(800, 1000);
  assert.ok(big.high - big.low < small.high - small.low);
});

test("perHundred always gives exactly 100 dots, shared fairly", () => {
  assert.deepEqual(M.perHundred(LATE.counts, "all"), [
    { key: "tp", dots: 14 }, { key: "fn", dots: 10 }, { key: "fp", dots: 4 }, { key: "tn", dots: 72 },
  ]);
  assert.deepEqual(M.perHundred(LATE.counts, "cases"), [{ key: "tp", dots: 60 }, { key: "fn", dots: 40 }]);
  for (const s of SAMPLES) {
    for (const only of ["all", "cases"]) {
      const dots = M.perHundred(s.counts, only);
      assert.equal(dots.reduce((n, d) => n + d.dots, 0), 100, `${s.id} ${only}`);
    }
  }
  // Three equal groups can't split 100 evenly; the first gets the spare dot.
  assert.deepEqual(M.perHundred({ tp: 1, fn: 1, fp: 1, tn: 0 }, "all").map((d) => d.dots), [34, 33, 33, 0]);
  assert.deepEqual(M.perHundred({ tp: 0, fp: 0, fn: 0, tn: 0 }, "all").map((d) => d.dots), [0, 0, 0, 0]);
  assert.deepEqual(M.perHundred({ tp: 0, fp: 5, fn: 0, tn: 5 }, "cases").map((d) => d.dots), [0, 0]);
});

// ---------------------------------------------------------------------------
// Sentences

test("withArticle picks a or an by sound", () => {
  assert.equal(M.withArticle("order"), "an order");
  assert.equal(M.withArticle("invoice"), "an invoice");
  assert.equal(M.withArticle("ticket"), "a ticket");
  assert.equal(M.withArticle("user"), "a user");
  assert.equal(M.withArticle("unit"), "a unit");
  assert.equal(M.withArticle("umbrella"), "an umbrella");
  assert.equal(M.withArticle("hour"), "an hour");
  assert.equal(M.withArticle("one-off payment"), "a one-off payment");
  assert.equal(M.withArticle("the claim"), "the claim");
});

test("inTen rounds to the nearest tenth in the middle of the range", () => {
  assert.deepEqual(M.inTen(0.8), { n: 8, of: 10, kind: "about" });
  assert.deepEqual(M.inTen(0.6), { n: 6, of: 10, kind: "about" });
  assert.deepEqual(M.inTen(0.857), { n: 9, of: 10, kind: "about" });
  assert.deepEqual(M.inTen(0.14), { n: 1, of: 10, kind: "about" });
  assert.deepEqual(M.inTen(0.944), { n: 9, of: 10, kind: "about" });
  // Exact halves round up.
  assert.equal(M.inTen(0.25).n, 3);
  assert.equal(M.inTen(0.65).n, 7);
  assert.equal(M.inTen(0.15).n, 2);
});

test("inTen switches to per 100 near the ends, so 5% is not '1 in 10'", () => {
  assert.deepEqual(M.inTen(0.05), { n: 5, of: 100, kind: "about" });
  assert.deepEqual(M.inTen(18 / 380), { n: 5, of: 100, kind: "about" });
  assert.deepEqual(M.inTen(0.0949), { n: 9, of: 100, kind: "about" });
  assert.deepEqual(M.inTen(0.095), { n: 1, of: 10, kind: "about" });
  assert.deepEqual(M.inTen(0.95), { n: 95, of: 100, kind: "about" });
  assert.deepEqual(M.inTen(0.97), { n: 97, of: 100, kind: "about" });
  assert.deepEqual(M.inTen(0.004), { n: 1, of: 100, kind: "under" });
  assert.deepEqual(M.inTen(0.996), { n: 99, of: 100, kind: "over" });
});

test("inTen keeps 'never' and 'every time' for exact 0 and 1 only", () => {
  assert.deepEqual(M.inTen(0), { n: 0, of: 10, kind: "none" });
  assert.deepEqual(M.inTen(1), { n: 10, of: 10, kind: "all" });
  assert.equal(M.inTen(null), null);
  assert.equal(M.inTen(NaN), null);
  assert.notEqual(M.inTen(0.0001).kind, "none");
  assert.notEqual(M.inTen(0.9999).kind, "all");
});

test("percent never rounds a real result to 0% or 100%", () => {
  assert.equal(M.percent(0.8), "80%");
  assert.equal(M.percent(0.868), "87%");
  assert.equal(M.percent(0.996), "99.6%");
  assert.equal(M.percent(0.9996), "over 99.9%");
  assert.equal(M.percent(0.004), "0.4%");
  assert.equal(M.percent(0.0004), "under 0.1%");
  assert.equal(M.percent(0), "0%");
  assert.equal(M.percent(1), "100%");
  assert.equal(M.percent(null), "n/a");
});

test("outcomes label the four counts in plain words, with technical names", () => {
  const o = M.outcomes(W);
  assert.equal(o.tp.label, "Flagged, and it really was late");
  assert.equal(o.fp.label, "Flagged, but it wasn't late");
  assert.equal(o.fn.label, "Not flagged, but it was late");
  assert.equal(o.tn.label, "Not flagged, and it wasn't late");
  assert.equal(o.fp.technical, "False positive");
  assert.equal(o.fn.short, "Missed");
});

test("explain writes the headline sentences from the brief", () => {
  const e = M.explain(LATE.counts, W);
  assert.equal(e.headline[0], "When it flags an order, it's right 8 times in 10. The other 2 are false alarms.");
  assert.equal(e.headline[1], "It catches 6 of every 10 orders that were late; it misses 4.");
  assert.equal(e.facts, "The test covered 500 orders. 120 of them (24%) were late, and the AI flagged 90.");
  const byKey = Object.fromEntries(e.items.map((i) => [i.key, i]));
  assert.equal(byKey.falseAlarmRate.sentence, "Of every 100 orders that weren't late, it flags 5 by mistake.");
  assert.match(byKey.falseAlarmRate.detail, /a planner reviews the order, but it wasn't needed/);
  assert.equal(byKey.accuracy.shown, "87%");
  assert.match(byKey.accuracy.note, /never flagging anything would score 76%/);
  assert.equal(byKey.f1.shown, "0.69");
  assert.equal(byKey.f1.lessUseful, true);
  assert.match(byKey.precision.range, /between 71% and 87%/);
  assert.match(byKey.recall.detail, /it flagged 72 and missed 48/);
});

test("every sentence reuses the words that describe the feature", () => {
  const words = { flags: "claims likely to be duplicates", action: "an adjuster checks the claim", one: "claim", many: "claims", real: "a duplicate" };
  const e = M.explain({ tp: 30, fp: 10, fn: 20, tn: 140 }, words);
  assert.match(e.headline[0], /^When it flags a claim, it's right/);
  assert.match(e.headline[1], /claims that were a duplicate/);
  for (const i of e.items.filter((x) => !x.lessUseful)) assert.match(`${i.sentence} ${i.detail}`, /claim/, i.key);
  assert.match(e.items[2].detail, /an adjuster checks the claim/);
});

test("explain handles counts that leave rates undefined", () => {
  const noFlags = M.explain({ tp: 0, fp: 0, fn: 5, tn: 20 }, W);
  assert.match(noFlags.headline[0], /didn't flag any orders/);
  assert.equal(noFlags.items[0].shown, "n/a");
  assert.equal(noFlags.items[0].range, "");
  assert.match(noFlags.headline[1], /catches none of the orders that were late; it misses them all/);

  const noCases = M.explain({ tp: 0, fp: 2, fn: 0, tn: 30 }, W);
  assert.match(noCases.headline[1], /None of the orders in the test were late/);
  assert.match(noCases.headline[0], /never right/);

  const allCases = M.explain({ tp: 10, fp: 0, fn: 0, tn: 0 }, W);
  assert.match(allCases.headline[0], /right every time/);
  assert.match(allCases.headline[1], /catches every order that was late; it misses none/);
  assert.match(allCases.items[2].sentence, /no chance of a false alarm/);

  const nothing = M.explain({ tp: 0, fp: 0, fn: 0, tn: 0 }, W);
  assert.match(nothing.facts, /no orders in the test/);
  assert.equal(nothing.items[4].shown, "n/a");
});

test("explain picks the right wording at the ends of the scale", () => {
  assert.match(M.explain({ tp: 9, fp: 1, fn: 1, tn: 9 }, W).headline[0], /right 9 times in 10\. The other time, it's a false alarm\./);
  assert.match(M.explain({ tp: 1, fp: 9, fn: 1, tn: 9 }, W).headline[0], /right 1 time in 10\./);
  assert.match(M.explain({ tp: 97, fp: 3, fn: 3, tn: 97 }, W).headline[0], /right 97 times in 100/);
  assert.match(M.explain({ tp: 97, fp: 3, fn: 3, tn: 97 }, W).headline[1], /catches 97 of every 100 orders that were late; it misses 3/);
  assert.match(M.explain({ tp: 999, fp: 1, fn: 1, tn: 999 }, W).headline[0], /more than 99 times in 100/);
  assert.match(M.explain({ tp: 1, fp: 999, fn: 999, tn: 1 }, W).headline[1], /fewer than 1 in 100/);
  assert.match(M.explain({ tp: 1, fp: 0, fn: 0, tn: 999 }, W).items[2].sentence, /never flags an order that wasn't late/);
});

test("describeDots is a full text alternative for the picture", () => {
  const all = M.describeDots(M.perHundred(LATE.counts, "all"), W, "all");
  assert.equal(all, "Out of every 100 orders: 14 were late and flagged (caught), 10 were late but not flagged (missed), " +
    "4 were flagged but weren't late (false alarms), and 72 weren't late and weren't flagged (rightly left alone). Rounded to whole dots.");
  assert.match(M.describeDots(M.perHundred(INVOICES.counts, "all"), INVOICES.words, "all"), /1 was incorrect and flagged/);
  assert.match(M.describeDots(M.perHundred(LATE.counts, "cases"), W, "cases"), /flags 60 \(caught\) and doesn't flag 40 \(missed\)/);
});

test("describeTable puts the 2x2 totals into words", () => {
  assert.equal(M.describeTable(LATE.counts, W),
    "120 orders were late and 380 weren't. The AI flagged 90 and left 410 alone. Its mistakes are the 18 false alarms and the 48 misses.");
  assert.equal(M.describeTable({ tp: 1, fp: 1, fn: 0, tn: 0 }, W),
    "1 order was late and 1 wasn't. The AI flagged 2 and left 0 alone. Its mistakes are the 1 false alarm and the 0 misses.");
});

test("the accuracy trap shows when real cases are rare", () => {
  const t = M.accuracyTrap(INVOICES.counts, INVOICES.words);
  assert.equal(t.applies, true);
  assert.equal(t.rare, true);
  assert.equal(t.beaten, true);
  near(t.neverFlag, 0.98);
  const text = t.sentences.join(" ");
  assert.match(text, /never flagged anything would be right 98% of the time/);
  assert.match(text, /higher than this AI's accuracy of 95%/);
  assert.match(text, /accuracy alone says little/);
});

test("the accuracy trap stays calm when real cases are common", () => {
  const t = M.accuracyTrap(LATE.counts, W);
  assert.equal(t.applies, false);
  assert.match(t.sentences[0], /Not a big risk here/);
  // Rare but the AI still beats doing nothing: it applies, with the gap.
  const close = M.accuracyTrap({ tp: 9, fp: 1, fn: 1, tn: 89 }, W);
  assert.equal(close.applies, true);
  assert.equal(close.beaten, false);
  assert.match(close.sentences.join(" "), /only 8 percentage points better/);
  // Common, but the AI is worse than never flagging: it still applies.
  assert.equal(M.accuracyTrap({ tp: 10, fp: 60, fn: 20, tn: 10 }, W).applies, true);
  assert.equal(M.accuracyTrap({ tp: 0, fp: 0, fn: 0, tn: 0 }, W), null);
  assert.equal(M.accuracyTrap({ tp: 0, fp: 1, fn: 0, tn: 9 }, W).applies, false);
});

// ---------------------------------------------------------------------------
// Cost of mistakes

test("costs compares the AI with flagging everything and flagging nothing", () => {
  const r = M.costs(LATE.counts, 10, 60);
  const total = Object.fromEntries(r.rows.map((x) => [x.key, x.total]));
  assert.deepEqual(total, { ai: 3060, all: 3800, none: 7200 });
  assert.deepEqual(r.cheapest, ["ai"]);
  near(r.range.low, 0.25);
  near(r.range.high, 362 / 48);
  assert.throws(() => M.costs(LATE.counts, -1, 5), RangeError);
  assert.throws(() => M.costs(LATE.counts, "abc", 5), RangeError);
});

test("costs picks the right winner on either side of the break-even range", () => {
  assert.deepEqual(M.costs(LATE.counts, 10, 100).cheapest, ["all"]);
  assert.deepEqual(M.costs(LATE.counts, 10, 2).cheapest, ["none"]);
  // At exactly the upper break-even ratio the AI ties with flagging everything.
  assert.deepEqual(M.costs({ tp: 10, fp: 0, fn: 1, tn: 4 }, 1, 4).cheapest, ["ai", "all"]);
});

test("explainCosts says which is cheapest and when the AI pays off", () => {
  const ai = M.explainCosts(LATE.counts, W, 10, 60, "dollars");
  assert.equal(ai.sentences[0], "The AI is the cheapest of the three. Its mistakes cost 3,060 dollars, against 3,800 dollars for flagging every order and 7,200 dollars for flagging none.");
  assert.equal(ai.sentences[1], "The AI is the cheapest choice when a miss costs between 0.25 and 7.5 times as much as a false alarm.");
  assert.equal(ai.sentences[2], "With your numbers, a miss costs 6 times as much.");
  assert.equal(ai.rows[1].name, "Flag every order");
  assert.match(ai.rows[1].note, /reviewing everything: a planner reviews the order, every time/);
  assert.equal(ai.rows[0].cheapest, true);

  assert.match(M.explainCosts(LATE.counts, W, 10, 100, "dollars").sentences[0], /^Flagging every order is cheapest/);
  assert.match(M.explainCosts(LATE.counts, W, 10, 2, "").sentences[0], /^Flagging no orders is cheapest at these costs: 240 units/);
  assert.match(M.explainCosts({ tp: 10, fp: 0, fn: 1, tn: 4 }, W, 1, 4, "points").sentences[0], /tie as the cheapest, at 4 points each/);
});

test("explainCosts covers the edge cases of the break-even range", () => {
  assert.match(M.explainCosts({ tp: 0, fp: 5, fn: 5, tn: 5 }, W, 1, 1).sentences[1], /can never beat flagging none/);
  assert.match(M.explainCosts({ tp: 5, fp: 5, fn: 5, tn: 5 }, W, 1, 1).sentences[1], /no better than flagging at random/);
  assert.match(M.explainCosts({ tp: 5, fp: 1, fn: 0, tn: 5 }, W, 1, 1).sentences[1], /whenever a miss costs more than 0.2 times/);
  assert.match(M.explainCosts(LATE.counts, W, 0, 60).sentences.join(" "), /a false alarm costs nothing/);
  assert.match(M.explainCosts(LATE.counts, W, 0, 0).sentences[0], /both costs at zero/);
});

// ---------------------------------------------------------------------------
// Acceptance criterion

test("criterion drafts a Given/When/Then line and checks it", () => {
  const c = M.criterion(LATE.counts, W, { precision: 80, recall: 70 });
  assert.equal(c.text, "Given the evaluation set of 500 past orders, when the model flags orders likely to ship late, " +
    "then at least 80% of flags are correct and at least 70% of orders that were late are flagged.");
  assert.equal(c.checks[0].met, true, "72 / 90 meets 80% despite floating point");
  assert.equal(c.checks[0].sure, false, "with 90 flags, 80% could really be 71%");
  assert.equal(c.checks[1].met, false);
  assert.equal(c.checks[1].sure, false);
  assert.match(c.sentences[0], /Today 80% of flags are correct, against a target of 80%\. Met on this test, but not for certain: .* as low as 71%/);
  assert.match(c.sentences[1], /Today 60% of orders that were late are flagged, against a target of 70%\. Not met yet\./);
  const easy = M.criterion({ tp: 900, fp: 100, fn: 100, tn: 900 }, W, { precision: 80 });
  assert.match(easy.sentences[0], /Met\. Even the low end of the likely range/);
  assert.equal(easy.checks[0].sure, true);
});

test("criterion works with one target, no targets, or nothing to check", () => {
  const one = M.criterion(LATE.counts, W, { precision: null, recall: 50 });
  assert.match(one.text, /then at least 50% of orders that were late are flagged\.$/);
  assert.equal(one.checks.length, 1);
  const none = M.criterion(LATE.counts, W, {});
  assert.equal(none.text, "");
  assert.match(none.sentences[0], /Enter at least one target/);
  const noFlags = M.criterion({ tp: 0, fp: 0, fn: 3, tn: 7 }, W, { precision: 80 });
  assert.equal(noFlags.checks[0].met, false);
  assert.match(noFlags.sentences[0], /isn't enough in the test/);
  assert.match(M.criterion({ tp: 1, fp: 0, fn: 0, tn: 0 }, W, { recall: 90 }).text, /of 1 past order,/);
});

// ---------------------------------------------------------------------------
// Trade-off explorer

test("the normal distribution helpers agree with known values", () => {
  near(M.normalCdf(0), 0.5, 1e-7);
  near(M.normalCdf(1.959964), 0.975, 1e-6);
  near(M.normalCdf(-1), 0.158655, 1e-6);
  near(M.upperTail(3), 0.0013499, 1e-6);
  near(M.normalQuantile(0.975), 1.959964, 1e-4);
  near(M.normalQuantile(0.5), 0, 1e-6);
  for (const p of [0.01, 0.2, 0.6, 0.99]) near(M.normalCdf(M.normalQuantile(p)), p, 1e-6);
  assert.throws(() => M.normalQuantile(0), RangeError);
  assert.throws(() => M.normalQuantile(1), RangeError);
});

test("simulate: with no separation, precision is just how common cases are", () => {
  const s = M.simulate({ separation: 0, threshold: 40, prevalence: 0.24 });
  near(s.precision, 0.24, 1e-9);
  near(s.recall, s.falseAlarmRate, 1e-12);
  const mid = M.simulate({ separation: 2, threshold: M.means(2).cases, prevalence: 0.3 });
  near(mid.recall, 0.5, 1e-7);
});

test("simulate: raising the threshold trades recall for precision", () => {
  for (const d of [0.5, 1.9, 3.5]) {
    const points = M.sweep(d, 0.24, 1);
    assert.equal(points.length, 101);
    for (let i = 1; i < points.length; i++) {
      assert.ok(points[i].recall <= points[i - 1].recall, `recall rises at ${i}`);
      assert.ok(points[i].precision >= points[i - 1].precision - 1e-9, `precision falls at ${i} for d=${d}`);
    }
    assert.ok(points[0].recall > 0.99 && points[100].recall < 0.01);
  }
  for (const pt of M.sweep(2, 0.02, 5)) assert.ok(pt.precision !== null && pt.precision >= 0 && pt.precision <= 1);
});

test("matchResults starts the explorer near the test's own results", () => {
  for (const s of SAMPLES) {
    const m = M.metrics(s.counts);
    const start = M.matchResults(m.recall, m.falseAlarmRate);
    const sim = M.simulate({ ...start, prevalence: m.prevalence });
    near(sim.recall, m.recall, 0.04, `${s.id} recall ${sim.recall} vs ${m.recall}`);
    near(sim.falseAlarmRate, m.falseAlarmRate, 0.02, `${s.id} false alarms`);
    near(sim.precision, m.precision, 0.05, `${s.id} precision`);
  }
  assert.deepEqual(M.matchResults(0.6, 18 / 380), { separation: 1.9, threshold: 57 });
});

test("matchResults copes with missing and extreme results", () => {
  assert.equal(M.matchResults(null, 0.1), null);
  assert.equal(M.matchResults(0.5, null), null);
  const perfect = M.matchResults(1, 0);
  assert.equal(perfect.separation, 4);
  assert.ok(perfect.threshold >= 0 && perfect.threshold <= 100);
  // Worse than chance is shown as no separation at all.
  assert.equal(M.matchResults(0.2, 0.8).separation, 0);
});

test("separationLabel and explainSimulation describe the illustration", () => {
  assert.equal(M.separationLabel(0), "hardly at all");
  assert.equal(M.separationLabel(1.9), "fairly well");
  assert.equal(M.separationLabel(4), "very well");
  const start = M.simulate({ separation: 1.9, threshold: 57, prevalence: 0.24 });
  const higher = M.simulate({ separation: 1.9, threshold: 65, prevalence: 0.24 });
  const text = M.explainSimulation(higher, start, W);
  assert.match(text[0], /It would flag .* orders\./);
  assert.match(text[3], /precision is \d+ points higher and recall is \d+ points lower/);
  assert.equal(M.explainSimulation(start, start, W).length, 3);
  assert.match(M.explainSimulation(M.simulate({ separation: 4, threshold: 100, prevalence: 0.24 }), null, W)[0], /flag fewer than 1 in 100 orders/);
});

// ---------------------------------------------------------------------------
// Samples

test("every sample has a stable id and complete, valid data", () => {
  const ids = new Set();
  for (const s of SAMPLES) {
    assert.match(s.id, /^[\w-]+$/);
    assert.ok(!ids.has(s.id), `duplicate id ${s.id}`);
    ids.add(s.id);
    assert.ok(s.label);
    for (const k of ["flags", "action", "one", "many", "real"]) assert.ok(s.words[k], `${s.id} ${k}`);
    assert.deepEqual(M.cleanCounts(s.counts), s.counts);
    assert.ok(s.costs.unit && s.costs.falseAlarm > 0 && s.costs.miss > 0);
    assert.ok(s.targets.precision > 0 && s.targets.recall > 0);
  }
  assert.equal(SAMPLES[0].id, "late-orders", "the first sample is the one in screenshots");
  assert.ok(SAMPLES.length >= 2 && SAMPLES.length <= 5);
});

test("the duplicate invoices sample: precision met for certain, recall not met, and the accuracy trap", () => {
  const s = SAMPLES.find((x) => x.id === "duplicate-invoices");
  const crit = M.criterion(s.counts, s.words, s.targets);
  assert.deepEqual(crit.checks.map((k) => [k.name, k.met, k.sure]), [["precision", true, true], ["recall", false, false]]);
  assert.match(crit.text, /^Given the evaluation set of 6,000 past invoices, when the model flags invoices that are likely duplicates, then at least 75% of flags are correct and at least 95% of invoices that were duplicated are flagged\.$/);
  assert.match(crit.sentences[0], /Met\. Even the low end of the likely range/);
  assert.match(crit.sentences[1], /Not met yet\./);
  const trap = M.accuracyTrap(s.counts, s.words);
  assert.ok(trap.applies && trap.rare, "duplicates are rare, so accuracy misleads");
});

test("the 40-ticket pilot meets both targets, but not for certain", () => {
  const s = SAMPLES.find((x) => x.id === "it-ticket-pilot");
  const m = M.metrics(s.counts);
  assert.equal(m.total, 40);
  const crit = M.criterion(s.counts, s.words, s.targets);
  assert.deepEqual(crit.checks.map((k) => [k.name, k.met, k.sure]), [["precision", true, false], ["recall", true, false]]);
  for (const sentence of crit.sentences) {
    assert.match(sentence, /Met on this test, but not for certain: with a test this size the true figure could be as low as \d+%\. A bigger test set would make it safer to sign off\./);
  }
  assert.ok(crit.checks.every((k) => k.low * 100 < k.target - 10), "the likely range reaches well below each target");
});

test("every sample produces clean sentences everywhere", () => {
  for (const s of SAMPLES) {
    const all = [];
    const e = M.explain(s.counts, s.words);
    all.push(e.facts, ...e.headline);
    for (const i of e.items) all.push(i.sentence, i.detail, i.range, i.note || "", i.shown);
    all.push(...M.accuracyTrap(s.counts, s.words).sentences);
    const c = M.explainCosts(s.counts, s.words, s.costs.falseAlarm, s.costs.miss, s.costs.unit);
    all.push(...c.sentences, ...c.rows.map((r) => `${r.name} ${r.note} ${r.shown}`));
    const crit = M.criterion(s.counts, s.words, s.targets);
    all.push(crit.text, ...crit.sentences);
    all.push(M.describeDots(M.perHundred(s.counts, "all"), s.words, "all"), M.describeTable(s.counts, s.words));
    const m = M.metrics(s.counts);
    const start = M.matchResults(m.recall, m.falseAlarmRate);
    all.push(...M.explainSimulation(M.simulate({ ...start, prevalence: m.prevalence }), null, s.words));
    const text = all.filter(Boolean).join(" ");
    assert.doesNotMatch(text, /undefined|NaN|null|Infinity|\[object/, s.id);
    assert.doesNotMatch(text, /!/, `${s.id} uses an exclamation mark`);
    assert.doesNotMatch(text, /\s{2,}/, `${s.id} has doubled spaces`);
  }
});

test("the samples show what each one is for", () => {
  const late = M.explain(LATE.counts, LATE.words);
  assert.match(late.headline[0], /right 8 times in 10/);
  assert.match(late.headline[1], /catches 6 of every 10/);
  assert.equal(M.accuracyTrap(INVOICES.counts, INVOICES.words).applies, true);
  assert.equal(M.accuracyTrap(LATE.counts, LATE.words).applies, false);
  assert.match(M.explain(TICKETS.counts, TICKETS.words).headline[1], /catches 9 of every 10 tickets that were for billing; it misses 1/);
  for (const s of SAMPLES) assert.deepEqual(M.costs(s.counts, s.costs.falseAlarm, s.costs.miss).cheapest, ["ai"], s.id);
});

// ---------------------------------------------------------------------------
// Privacy

test("the maths makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => { throw new Error("network used"); };
  try {
    for (const s of SAMPLES) {
      M.explain(s.counts, s.words);
      M.explainCosts(s.counts, s.words, 1, 2, "x");
      M.sweep(2, 0.3, 1);
    }
  } finally {
    global.fetch = original;
  }
});

test("the page code never parses HTML strings or reaches the network", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.join(__dirname, "..");
  const files = [...fs.readdirSync(path.join(root, "src")).map((f) => path.join(root, "src", f)), path.join(root, "index.html")];
  const banned = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|\bstyle=|\son[a-z]+=|<script>|<style/;
  for (const f of files) {
    let text = fs.readFileSync(f, "utf8");
    // reportHtml builds the formatted copy for the clipboard. It is never put
    // on the page, and the apps it is pasted into need its inline styles, so
    // only that function is left out of the check. Its escaping is tested below.
    if (path.basename(f) === "metrics.js") text = text.replace(/\n  function reportHtml\(r\) \{[\s\S]*?\n  \}\n/, "\n");
    assert.doesNotMatch(text, banned, path.basename(f));
  }
  // The formatted copy only ever goes to the clipboard, as a Blob.
  const app = fs.readFileSync(path.join(root, "src", "app.js"), "utf8");
  assert.deepEqual(app.match(/A\.reportHtml\([^)]*\)/g), ["A.reportHtml(report)"]);
  assert.match(app, /copyRich\(A\.reportHtml\(report\)/);
});

// ---------------------------------------------------------------------------
// Copying the results

function sampleReport(words, counts, costs) {
  const w = M.cleanWords(words);
  return {
    counts,
    words: w,
    explained: M.explain(counts, w),
    trap: M.accuracyTrap(counts, w).sentences,
    costs: costs ? M.explainCosts(counts, w, costs[0], costs[1], "dollars") : null,
    criterion: M.criterion(counts, w, { precision: 80, recall: 70 }),
  };
}

test("reportText reads as plain text, section by section", () => {
  const r = sampleReport({ flags: "orders likely to ship late", one: "order", many: "orders", real: "late" }, { tp: 72, fp: 18, fn: 48, tn: 362 }, [10, 60]);
  const text = M.reportText(r);
  assert.match(text, /^AI Accuracy Explainer: orders likely to ship late\n/);
  for (const part of ["When it flags, is it right? 80%", "The accuracy trap", "The cost of mistakes", "Draft acceptance criterion"]) assert.ok(text.includes(part), part);
  assert.doesNotMatch(text, /<|\*\*|\|/);
  assert.doesNotMatch(M.reportText(sampleReport({}, { tp: 72, fp: 18, fn: 48, tn: 362 }, null)), /The cost of mistakes/);
});

test("reportHtml has headings, bordered tables with a header row, and tinted outcome cells", () => {
  const r = sampleReport({ flags: "orders likely to ship late", one: "order", many: "orders", real: "late" }, { tp: 72, fp: 18, fn: 48, tn: 362 }, [10, 60]);
  const html = M.reportHtml(r);
  assert.match(html, /^<h2>AI Accuracy Explainer: orders likely to ship late<\/h2>/);
  assert.equal((html.match(/<table /g) || []).length, 3, "metrics, the 2x2 table and the costs");
  assert.equal((html.match(/<thead><tr><th /g) || []).length, 3);
  assert.match(html, /border:1px solid/);
  assert.match(html, /<th [^>]*>Was late<\/th>/);
  assert.match(html, /background:#E3ECF8">72 caught<\/td>/);
  assert.match(html, /<h3>Draft acceptance criterion<\/h3>\n<p><strong>Given the evaluation set of 500 past orders/);
  assert.match(html, /<ul><li>Today 80% of flags are correct/);
  assert.doesNotMatch(html, /<script|style="[^"]*url\(/i);
});

test("reportHtml escapes everything typed, so typed text can't become HTML", () => {
  const evil = `<img src=x onerror="alert(1)"> & 'quotes'`;
  const r = sampleReport({ flags: evil, action: evil, one: "<b>case</b>", many: "<b>cases</b>", real: "<i>bad</i>" }, { tp: 5, fp: 1, fn: 2, tn: 20 }, [3, 9]);
  r.costs.rows[0].name = "<script>x</script>";
  const html = M.reportHtml(r);
  assert.doesNotMatch(html, /<img|<script|<b>|<i>/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; &#39;quotes&#39;/);
  assert.equal(M.escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(M.escapeHtml(null), "");
});
