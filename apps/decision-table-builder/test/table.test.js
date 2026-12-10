// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../src/table.js");
const { SAMPLES } = require("../src/samples.js");

const { ANY } = T;
const sample = (id) => T.normalize(SAMPLES.find((s) => s.id === id).table);
const kinds = (a) => a.findings.map((f) => f.kind);

// A small table builder for tests: conditions as { name: [values] }, rules as
// [when..., outcome, handledBy].
function make(conditions, rows, extra = {}) {
  const conds = Object.entries(conditions).map(([name, values]) => ({ name, values, phrase: "" }));
  return T.normalize({
    conditions: conds,
    outcome: "Outcome",
    useHandledBy: false,
    hitPolicy: "unique",
    rules: rows.map((r) => ({ when: r.slice(0, conds.length), outcome: r[conds.length] || "", handledBy: r[conds.length + 1] || "" })),
    ...extra,
  });
}

// Every decision the table makes, one entry per combination, for comparing
// a table before and after simplify.
function decisions(table) {
  const out = [];
  T.forEachCombination(table.conditions, (combo) => {
    const matched = table.rules.filter((r) => T.matches(r, combo)).map((r) => `${r.outcome.toLowerCase()}|${table.useHandledBy ? r.handledBy : ""}`);
    out.push(table.hitPolicy === "first" ? matched[0] || "none" : [...new Set(matched)].sort().join("+") || "none");
  });
  return out;
}

// Deterministic pseudo-random numbers, so a failure can be reproduced.
function random(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

// ---------------------------------------------------------------------------
// Samples

test("samples have unique ids, labels and clean shapes", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(SAMPLES.length >= 2 && SAMPLES.length <= 4);
  for (const s of SAMPLES) {
    assert.match(s.id, /^[\w-]+$/);
    assert.ok(s.label);
    const t = T.normalize(s.table);
    assert.deepEqual(t, T.normalize(t), `${s.id} is already normal`);
    for (const r of t.rules) {
      r.when.forEach((v, i) => assert.ok(v === ANY || t.conditions[i].values.includes(v), `${s.id}: ${v}`));
    }
  }
});

test("late-orders sample: one gap and one conflict, as in the template plus a new-customer rule", () => {
  const t = sample("late-orders");
  const a = T.analyze(t);
  assert.equal(a.total, 12);
  assert.equal(a.checked, true);
  assert.deepEqual(a.gaps, [["2 or more", "$500 or more", "New"]]);
  assert.deepEqual(kinds(a), ["gap", "conflict"]);
  const conflict = a.findings[1];
  assert.deepEqual(conflict.rules, [0, 3]);
  assert.deepEqual(conflict.cases, [["Less than 2", "Under $500", "Key account"], ["Less than 2", "$500 or more", "Key account"]]);
  assert.match(conflict.message, /rule 1 says "No action" and rule 4 says "Decide case by case"/);
  assert.deepEqual(a.flags[0], [{ level: "error", text: "Conflicts with rule 4" }]);
  assert.deepEqual(a.flags[3], [{ level: "error", text: "Conflicts with rule 1" }]);
  assert.equal(T.summaryLine(a, t), "Checked 12 combinations: 1 gap and 1 conflict.");
  assert.deepEqual(T.simplify(t).steps, [], "rules 2 and 5 don't cover Key account, so they can't merge");
});

test("late-orders sample under first match wins: rule 1 hides part of rule 4", () => {
  const t = { ...sample("late-orders"), hitPolicy: "first" };
  const a = T.analyze(t);
  assert.deepEqual(kinds(a), ["gap", "shadowed"]);
  assert.equal(a.findings[1].title, "Rule 1 hides part of rule 4");
  assert.deepEqual(a.flags[3], [{ level: "warning", text: "Partly hidden by rule 1" }]);
  assert.equal(T.summaryLine(a, t), "Checked 12 combinations: 1 gap and 1 partly hidden rule.");
});

test("free-shipping sample is clean and rules 1 and 2 merge", () => {
  const t = sample("free-shipping");
  const a = T.analyze(t);
  assert.deepEqual(a.findings, []);
  assert.equal(T.summaryLine(a, t), "Checked 8 combinations: no gaps and no hidden rules.");
  const s = T.simplify(t);
  assert.equal(s.steps.length, 1);
  assert.deepEqual(s.steps[0].rules, [1, 2]);
  assert.equal(s.steps[0].condition, "Order total");
  assert.deepEqual(s.table.rules[0].when, ["International", ANY, ANY]);
  assert.equal(s.table.rules.length, 4);
  assert.deepEqual(decisions(s.table), decisions(t));
});

test("leave-requests sample: two partly hidden rules and one rule with no outcome", () => {
  const t = sample("leave-requests");
  const a = T.analyze(t);
  assert.deepEqual(a.gaps, []);
  assert.deepEqual(kinds(a), ["outcome", "shadowed", "shadowed"]);
  assert.equal(a.findings[0].title, "Rule 5 has no outcome");
  assert.equal(a.findings[1].title, "Rule 1 hides part of rule 4");
  assert.match(a.findings[2].message, /rule 5 has no outcome/);
  assert.equal(T.summaryLine(a, t), "Checked 12 combinations: no gaps, 2 partly hidden rules and 1 rule with no outcome.");
});

test("every sample survives a CSV round trip and simplify keeps its decisions", () => {
  for (const s of SAMPLES) {
    const t = T.normalize(s.table);
    const back = T.importTable(T.toCSV(t), t);
    assert.ok(back.table, s.id);
    assert.deepEqual(back.table, t, s.id);
    assert.deepEqual(decisions(T.simplify(t).table), decisions(t), s.id);
    for (const style of ["gherkin", "sentences"]) assert.ok(T.toAcceptanceCriteria(t, style).includes("Rule 1"), s.id);
    assert.ok(T.toMarkdown(t).includes("| Rule |"), s.id);
  }
});

// ---------------------------------------------------------------------------
// Values, combinations and matching

test("parseValues splits on commas but keeps thousands together", () => {
  assert.deepEqual(T.parseValues("Less than 2, 2 or more"), ["Less than 2", "2 or more"]);
  assert.deepEqual(T.parseValues("Under $1,000, $1,000 or more"), ["Under $1,000", "$1,000 or more"]);
  assert.deepEqual(T.parseValues("Yes;No"), ["Yes", "No"]);
  assert.deepEqual(T.parseValues("Gold\nSilver"), ["Gold", "Silver"]);
  assert.deepEqual(T.parseValues(" a ,, A, b , any, -, * "), ["a", "b"], "trims, drops blanks, duplicates and Any");
  assert.deepEqual(T.parseValues(""), []);
  assert.deepEqual(T.parseValues(null), []);
  assert.equal(T.formatValues(["Less than 2", "2 or more"]), "Less than 2, 2 or more");
});

test("renamedValues spots values edited in place, not reorders or additions", () => {
  assert.deepEqual([...T.renamedValues(["Std", "Key"], ["Standard", "Key"])], [["Std", "Standard"]]);
  assert.deepEqual([...T.renamedValues(["A", "B"], ["B", "A"])], []);
  assert.deepEqual([...T.renamedValues(["A", "B"], ["A", "B", "C"])], []);
  assert.deepEqual([...T.renamedValues(["A", "B", "C"], ["A", "C"])], [], "B removed, not renamed to C");
  assert.deepEqual([...T.renamedValues(["standard"], ["Standard"])], [["standard", "Standard"]]);
});

test("combinations come in truth-table order and can stop early", () => {
  const conds = [{ values: ["a", "b"] }, { values: ["x", "y", "z"] }];
  assert.equal(T.countCombinations(conds), 6);
  const seen = [];
  T.forEachCombination(conds, (c) => seen.push(c.join("")));
  assert.deepEqual(seen, ["ax", "ay", "az", "bx", "by", "bz"]);
  const two = [];
  T.forEachCombination(conds, (c) => (two.push(c), two.length < 2));
  assert.equal(two.length, 2);
  assert.equal(T.countCombinations([]), 0);
  assert.equal(T.countCombinations([{ values: ["a"] }, { values: [] }]), 0);
});

test("matches treats Any as a wildcard", () => {
  assert.ok(T.matches({ when: [ANY, "x"] }, ["a", "x"]));
  assert.ok(!T.matches({ when: [ANY, "x"] }, ["a", "y"]));
  assert.ok(T.matches({ when: [ANY, ANY] }, ["b", "z"]));
});

test("generateRules makes one blank rule per combination and caps at 256", () => {
  const small = T.generateRules([{ values: ["Yes", "No"] }, { values: ["Yes", "No"] }]);
  assert.equal(small.rules.length, 4);
  assert.equal(small.capped, false);
  assert.deepEqual(small.rules[1], { when: ["Yes", "No"], outcome: "", handledBy: "", notes: "" });
  const nine = Array.from({ length: 9 }, () => ({ values: ["Yes", "No"] }));
  const big = T.generateRules(nine);
  assert.equal(big.total, 512);
  assert.equal(big.rules.length, T.MAX_GENERATE);
  assert.equal(big.capped, true);
});

// ---------------------------------------------------------------------------
// Checks

test("a blank table explains that there are no rules yet", () => {
  const t = T.blankTable();
  const a = T.analyze(t);
  assert.equal(a.gaps.length, 4);
  assert.deepEqual(a.findings.map((f) => [f.level, f.title]), [["info", "No rules yet"]]);
  assert.equal(T.summaryLine(a, t), "Checked 4 combinations: no rules yet.");
});

test("unique: overlaps with the same result are redundant, different results conflict", () => {
  const same = T.analyze(make({ A: ["y", "n"] }, [["y", "Go"], [ANY, "go"]]));
  assert.deepEqual(same.findings.map((f) => [f.level, f.kind]), [["warning", "redundant"]]);
  assert.equal(same.findings[0].cases.length, 1);
  const diff = T.analyze(make({ A: ["y", "n"] }, [["y", "Go"], [ANY, "Stop"]]));
  assert.deepEqual(diff.findings.map((f) => [f.level, f.kind]), [["error", "conflict"]]);
});

test("unique: three rules matching one combination give three pairs", () => {
  const a = T.analyze(make({ A: ["y"] }, [["y", "1"], [ANY, "2"], ["y", "3"]]));
  assert.deepEqual(a.findings.filter((f) => f.kind === "conflict").map((f) => f.rules), [[0, 1], [0, 2], [1, 2]]);
});

test("same outcome but different Handled by is a conflict that says so", () => {
  const t = make({ A: ["y", "n"] }, [["y", "Refund", "Rule"], [ANY, "Refund", "Person decides"]], { useHandledBy: true });
  const a = T.analyze(t);
  assert.equal(a.findings[0].kind, "conflict");
  assert.match(a.findings[0].message, /both say "Refund", but rule 1 is handled by "Rule" and rule 2 by "Person decides"/);
});

test("first match wins: exceptions, agreeing overlaps and rules that never apply", () => {
  // Rule 1 is narrower than rule 2: an exception, which is fine.
  const exceptionTable = make({ A: ["y", "n"], B: ["y", "n"] }, [["y", "y", "Special"], [ANY, ANY, "Normal"]], { hitPolicy: "first" });
  const exception = T.analyze(exceptionTable);
  assert.deepEqual(exception.findings.map((f) => [f.level, f.kind]), [["info", "exception"]]);
  assert.equal(exception.counts.error + exception.counts.warning, 0);
  assert.equal(T.summaryLine(exception, exceptionTable), "Checked 4 combinations: no gaps and no hidden rules.");

  const agree = T.analyze(make({ A: ["y", "n"] }, [[ANY, "Go"], ["y", "Go"]], { hitPolicy: "first" }));
  // Rule 2 is entirely inside rule 1, so it never applies.
  assert.deepEqual(agree.findings.map((f) => f.kind), ["never"]);
  assert.match(agree.findings[0].message, /caught first by rule 1/);
  assert.deepEqual(agree.flags[1], [{ level: "error", text: "Never applies" }]);

  const partlyAgree = T.analyze(make({ A: ["y", "n"], B: ["y", "n"] }, [["y", ANY, "Go"], [ANY, "y", "Go"]], { hitPolicy: "first" }));
  assert.deepEqual(partlyAgree.findings.map((f) => [f.level, f.kind]), [["error", "gap"], ["info", "redundant"]]);
});

test("first match wins: a rule hidden by two earlier rules names both", () => {
  const a = T.analyze(make({ A: ["y", "n"] }, [["y", "1"], ["n", "2"], [ANY, "3"]], { hitPolicy: "first" }));
  assert.deepEqual(kinds(a), ["never"]);
  assert.equal(a.findings[0].title, "Rule 3 never applies");
  assert.match(a.findings[0].message, /rules 1 and 2/);
  assert.deepEqual(a.findings[0].rules, [2, 0, 1]);
});

test("unknown values, missing outcomes and condition problems are reported", () => {
  const t = make({ Tier: ["Gold", "Silver"] }, [["Bronze", "Deal"], ["Gold", ""], ["Silver", ""]]);
  const a = T.analyze(t);
  assert.deepEqual(kinds(a), ["value", "outcome"]);
  assert.match(a.findings[0].message, /"Bronze" isn't one of the values of Tier/);
  assert.equal(a.findings[1].title, "Rules 2 and 3 have no outcome");
  assert.deepEqual(a.flags[0], [{ level: "error", text: "Unknown value" }]);
  assert.equal(T.summaryLine(a, t), "Checked 2 combinations: no gaps, no overlaps, 2 rules with no outcome and 1 unknown value.");
});

test("conditions with no name, no values, one value or the same name", () => {
  const t = T.normalize({
    conditions: [{ name: "", values: ["a", "b"] }, { name: "X", values: ["a"] }, { name: "x", values: ["a", "b"] }, { name: "Z", values: [] }],
    rules: [],
  });
  const a = T.analyze(t);
  assert.deepEqual(a.findings.map((f) => f.title), [
    "Condition 1 has no name",
    "X has only one value",
    "Two conditions are called x",
    "Z has no values",
  ]);
  assert.equal(a.checked, false);
  assert.equal(T.summaryLine(a, t), "Not checked yet (every condition needs values): 4 problems with the conditions.");
  const none = T.analyze(T.normalize({ conditions: [], rules: [{ outcome: "x" }] }));
  assert.equal(none.findings[0].title, "There are no conditions");
  assert.match(T.summaryLine(none, T.normalize({ conditions: [] })), /add a condition/);
});

test("too many combinations are not checked", () => {
  const conds = {};
  for (let i = 0; i < 6; i++) conds[`C${i}`] = Array.from({ length: 7 }, (_, k) => `v${k}`);
  const t = make(conds, [Array(6).fill(ANY).concat("x")]);
  const a = T.analyze(t);
  assert.equal(a.total, 117649);
  assert.equal(a.checked, false);
  assert.deepEqual(kinds(a), ["limit"]);
  assert.match(T.summaryLine(a, t), /^Too many combinations to check/);
});

test("gapRules covers exactly the gaps, merging into Any where it can", () => {
  const t = make({ A: ["1", "2"], B: ["x", "y"], C: ["p", "q", "r"] }, [["1", ANY, ANY, "One"], ["2", "x", "p", "Two"]]);
  const a = T.analyze(t);
  assert.equal(a.gaps.length, 5);
  const added = T.gapRules(t, a);
  assert.deepEqual(added.map((r) => r.when), [["2", ANY, "q"], ["2", ANY, "r"], ["2", "y", "p"]]);
  const filled = { ...t, rules: [...t.rules, ...added.map((r) => ({ ...r, outcome: "New" }))] };
  const after = T.analyze(filled);
  assert.deepEqual(after.gaps, []);
  assert.deepEqual(after.findings, [], "the new rules overlap nothing");
  assert.ok(added.length < a.gaps.length, "merged with Any");
});

// ---------------------------------------------------------------------------
// Simplify

test("simplify collapses a full truth table with one outcome to a single Any row", () => {
  const conds = [{ name: "A", values: ["y", "n"] }, { name: "B", values: ["y", "n"] }, { name: "C", values: ["p", "q", "r"] }];
  const rules = T.generateRules(conds).rules.map((r) => ({ ...r, outcome: "Same", notes: r.when[2] === "q" ? "check q" : "" }));
  const t = T.normalize({ conditions: conds, rules });
  const s = T.simplify(t);
  assert.deepEqual(s.table.rules, [{ when: [ANY, ANY, ANY], outcome: "Same", handledBy: "", notes: "check q" }]);
  assert.ok(s.steps.length >= 3);
  assert.deepEqual(decisions(s.table), decisions(t));
});

test("simplify needs every value of the condition and the same result", () => {
  const partial = make({ A: ["1", "2", "3"] }, [["1", "X"], ["2", "X"]]);
  assert.deepEqual(T.simplify(partial).steps, []);
  const different = make({ A: ["1", "2"] }, [["1", "X"], ["2", "Y"]]);
  assert.deepEqual(T.simplify(different).steps, []);
  const hb = make({ A: ["1", "2"] }, [["1", "X", "Rule"], ["2", "X", "Person decides"]], { useHandledBy: true });
  assert.deepEqual(T.simplify(hb).steps, [], "Handled by differs");
  const unknown = make({ A: ["1", "2"] }, [["1", "X"], ["9", "X"]]);
  assert.deepEqual(T.simplify(unknown).steps, []);
});

test("simplify removes exact duplicates", () => {
  const t = make({ A: ["1", "2", "3"] }, [["1", "X"], ["2", "Y"], ["1", "x"]]);
  const s = T.simplify(t);
  assert.equal(s.steps[0].kind, "duplicate");
  assert.match(s.steps[0].message, /Rules 1 and 3 are identical/);
  assert.equal(s.table.rules.length, 2);
});

test("simplify skips a merge that would change a first-match decision", () => {
  // Merging rules 1 and 3 would move B=n ahead of rule 2, which decides it now.
  const t = make({ A: ["y"], B: ["y", "n"] }, [["y", "y", "Go"], [ANY, "n", "Stop"], ["y", "n", "Go"]], { hitPolicy: "first" });
  assert.deepEqual(T.simplify(t).steps, []);
  // With unique, the same rows overlap either way, so merging is safe.
  const u = { ...t, hitPolicy: "unique" };
  const s = T.simplify(u);
  assert.equal(s.steps.length, 1);
  assert.deepEqual(decisions(s.table), decisions(u));
});

test("simplify never changes a decision, on hundreds of random tables", () => {
  const rand = random(42);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  for (let n = 0; n < 400; n++) {
    const conditions = Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, i) => ({
      name: `C${i}`,
      values: Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, k) => `v${k}`),
      phrase: "",
    }));
    const rules = Array.from({ length: Math.floor(rand() * 9) }, () => ({
      when: conditions.map((c) => (rand() < 0.3 ? ANY : pick(c.values))),
      outcome: pick(["A", "B", "a"]),
      handledBy: pick(["", "Rule"]),
      notes: "",
    }));
    const t = T.normalize({ conditions, rules, hitPolicy: rand() < 0.5 ? "first" : "unique", useHandledBy: rand() < 0.5 });
    const s = T.simplify(t);
    assert.deepEqual(decisions(s.table), decisions(t), JSON.stringify(t));
    assert.ok(s.table.rules.length <= t.rules.length - s.steps.length);
  }
});

// ---------------------------------------------------------------------------
// Summary and exports

test("handledBySummary counts rules like the template's Summary sheet", () => {
  const s = T.handledBySummary(sample("late-orders"));
  assert.deepEqual(s.rows.map((r) => [r.label, r.count]), [["Rule", 3], ["AI recommends, person decides", 1], ["Person decides", 1]]);
  assert.equal(s.total, 5);
  assert.equal(s.rows[0].share, 0.6);
  const unset = T.handledBySummary(make({ A: ["y"] }, [["y", "x", "Rule"], ["y", "x", ""]]));
  assert.deepEqual(unset.rows.map((r) => r.label), [...T.HANDLED_BY, "Not set"]);
  assert.equal(T.handledBySummary(T.blankTable()).rows[0].share, 0);
});

test("CSV uses the template's columns and lists the hit policy underneath", () => {
  const csv = T.toCSV(sample("late-orders"));
  const lines = csv.split("\r\n");
  assert.equal(lines[0], "Rule,Days late,Order value,Customer,What happens,Handled by,Notes");
  assert.equal(lines[1], "1,Less than 2,Any,Any,No action,Rule,");
  assert.equal(lines[3], '3,2 or more,$500 or more,Standard,Choose a carrier to expedite,"AI recommends, person decides",AI ranks carriers by cost and arrival date');
  assert.equal(lines[6], "");
  assert.equal(lines[7], "Hit policy: Unique (only one rule may match)");
  assert.ok(csv.endsWith("\r\n"));
  const noHb = T.toCSV({ ...sample("late-orders"), useHandledBy: false }).split("\r\n")[0];
  assert.equal(noHb, "Rule,Days late,Order value,Customer,What happens,Notes");
});

test("CSV guards against formula injection and quotes what it must", () => {
  const t = make({ "=Name": ["-1 or less", "@home"] }, [["-1 or less", '+SUM(A1) "x", y'], ["@home", "\tTab"]]);
  const lines = T.toCSV(t).split("\r\n");
  assert.equal(lines[0], "Rule,'=Name,Outcome,Notes");
  assert.equal(lines[1], `1,'-1 or less,"'+SUM(A1) ""x"", y",`);
  assert.equal(lines[2], "2,'@home,Tab,", "normalize trims the tab; a guarded cell would start with a quote");
  const back = T.importTable(T.toCSV(t)).table;
  assert.equal(back.conditions[0].name, "=Name");
  assert.deepEqual(back.conditions[0].values, ["-1 or less", "@home"]);
  assert.equal(back.rules[0].outcome, '+SUM(A1) "x", y');
});

test("Markdown escapes pipes and adds Notes only when there are notes", () => {
  const md = T.toMarkdown(sample("late-orders"));
  assert.match(md, /^## Which late orders to expedite\n\n\| Rule \| Days late \| Order value \| Customer \| What happens \| Handled by \| Notes \|\n\| --- \|/);
  assert.match(md, /\| 4 \| Any \| Any \| Key account \| Decide case by case \| Person decides \| AI shows the order history \|/);
  assert.match(md, /Hit policy: Unique \(only one rule may match\)\.\n$/);
  const piped = T.toMarkdown(make({ "A|B": ["x"] }, [["x", "Go | stop"]]));
  assert.match(piped, /\| Rule \| A\\\|B \| Outcome \|/);
  assert.match(piped, /Go \\\| stop/);
  assert.doesNotMatch(piped, /Notes/);
  assert.doesNotMatch(piped, /^##/);
});

test("acceptance criteria: the sentence style reads like the template's example", () => {
  const text = T.toAcceptanceCriteria(sample("late-orders"), "sentences");
  assert.ok(text.includes("Given an order that is 2 or more days late, and the order value is under $500, and the customer is Standard, then expedite with the default carrier."));
  assert.ok(text.includes("Rule 4. Given the customer is Key account, then decide case by case. Handled by: Person decides. Note: AI shows the order history."));
  assert.ok(text.startsWith("Which late orders to expedite\nHit policy: Unique (only one rule may match).\n"));
});

test("acceptance criteria: one Given/When/Then scenario per rule", () => {
  const text = T.toAcceptanceCriteria(sample("late-orders"));
  assert.equal((text.match(/Scenario:/g) || []).length, 5);
  assert.ok(text.startsWith("Feature: Which late orders to expedite\n"));
  assert.ok(text.includes([
    "  Scenario: Rule 3: Choose a carrier to expedite",
    "    # AI ranks carriers by cost and arrival date",
    "    Given an order that is 2 or more days late",
    "    And the order value is $500 or more",
    "    And the customer is Standard",
    "    When the decision is made",
    "    Then choose a carrier to expedite",
    "    And it is handled by: AI recommends, person decides",
  ].join("\n")));
});

test("acceptance criteria: Any rows, missing outcomes, Yes/No and custom wording", () => {
  const t = make({ Member: ["Yes", "No"], "VIP tier": ["Gold", "Silver"] }, [[ANY, ANY, ""], ["Yes", "Gold", "Free"]], { outcome: "Shipping" });
  const g = T.toAcceptanceCriteria(t);
  assert.match(g, /Scenario: Rule 1: No outcome yet\n {4}Given any case\n {4}When the decision is made\n {4}Then the outcome is still to be decided/);
  assert.match(g, /Given Member: Yes\n {4}And the VIP tier is Gold\n/, "Yes/No gets a label; acronyms keep their capitals");
  assert.match(g, /Feature: Decision table/);
  t.outcomePhrase = "shipping is {value}";
  t.conditions[0].phrase = "the shopper is a member";
  const s = T.toAcceptanceCriteria(t, "sentences");
  assert.match(s, /Rule 2\. Given the shopper is a member Yes, and the VIP tier is Gold, then shipping is free\./);
  assert.equal(T.defaultPhrase({ name: "Order value", values: ["a", "b"] }), "the order value is {value}");
  assert.equal(T.defaultPhrase({ name: "Approved", values: ["no", "YES"] }), "Approved: {value}");
});

test("acceptance criteria, first match wins: each scenario adds what earlier rules take away", () => {
  // Rule 1 rejects every request without enough leave left, so rule 4 (Sick,
  // Any, Any) only decides sick leave when there is enough left. Written from
  // rule 4 alone, the scenario would promise automatic approval for a case
  // rule 1 rejects.
  const t = sample("leave-requests");
  const g = T.toAcceptanceCriteria(t);
  assert.ok(g.includes([
    "  Scenario: Rule 4: Approve automatically",
    "    # Ask for a doctor's note after 5 days",
    "    Given the leave type is Sick",
    "    And the employee has enough leave left: Yes",
    "    When the decision is made",
    "    Then approve automatically",
  ].join("\n")), g);
  assert.ok(g.includes("    Given the leave type is Unpaid\n    And the employee has enough leave left: Yes\n"), "rule 5 too");
  assert.ok(g.includes("  Scenario: Rule 1: Reject and explain the balance\n    Given the employee has enough leave left: No\n"), "rule 1 decides all its cases");
  assert.ok(g.includes("Earlier rules win, so a scenario lists only the cases its rule decides."));
  const s = T.toAcceptanceCriteria(t, "sentences");
  assert.ok(s.includes("Rule 4. Given the leave type is Sick, and the employee has enough leave left: Yes, then approve automatically."));

  // Only one rule may match: the rules are taken as written, with no note.
  const unique = T.toAcceptanceCriteria({ ...t, hitPolicy: "unique" });
  assert.ok(unique.includes("    Given the leave type is Sick\n    When the decision is made\n"));
  assert.doesNotMatch(unique, /Earlier rules win/);
  assert.doesNotMatch(T.toAcceptanceCriteria(sample("free-shipping")), /Earlier rules win/, "no rule overlaps, so nothing changes");
});

test("acceptance criteria, first match wins: split cases, rules that never apply, unknown values", () => {
  // Rule 1 takes one corner of rule 2, which leaves two blocks.
  const t = make({ A: ["x", "y"], B: ["p", "q"] }, [["x", "p", "First"], [ANY, ANY, "Rest"], ["y", "q", "Late"], ["z", ANY, "Typo"]], { hitPolicy: "first" });
  const g = T.toAcceptanceCriteria(t);
  assert.match(g, /Scenario: Rule 2, case 1 of 2: Rest\n/);
  assert.match(g, /Scenario: Rule 2, case 2 of 2: Rest\n/);
  assert.match(g, /# Rule 3 never applies: earlier rules decide every case it matches\./);
  assert.match(g, /Scenario: Rule 4: Typo\n {4}Given the A is z\n/, "a rule with an unknown value keeps its own conditions");
  assert.match(T.toAcceptanceCriteria(t, "sentences"), /^Rule 3 never applies/m);
});

test("decidedCases lists exactly the cases each rule decides, on hundreds of random first-match tables", () => {
  const rnd = random(7);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  for (let n = 0; n < 300; n++) {
    const conditions = { A: ["a1", "a2", "a3"], B: ["b1", "b2"], C: ["c1", "c2"] };
    const rows = Array.from({ length: 1 + Math.floor(rnd() * 5) }, () =>
      [...Object.values(conditions).map((v) => (rnd() < 0.4 ? ANY : pick(v))), pick(["Yes", "No"])]);
    const t = make(conditions, rows, { hitPolicy: "first" });
    const cases = T.decidedCases(t);
    T.forEachCombination(t.conditions, (combo) => {
      const winner = t.rules.findIndex((r) => T.matches(r, combo));
      t.rules.forEach((_, i) => {
        const hits = cases[i].filter((when) => T.matches({ when }, combo)).length;
        assert.equal(hits, i === winner ? 1 : 0, `table ${n}, rule ${i + 1}, ${combo}`);
      });
    });
  }
});

test("TSV for pasting into Excel: the CSV's columns, separated by tabs, with no BOM", () => {
  const t = sample("late-orders");
  const lines = T.toTSV(t).split("\n");
  assert.equal(lines[0], "Rule\tDays late\tOrder value\tCustomer\tWhat happens\tHandled by\tNotes");
  assert.equal(lines[1], "1\tLess than 2\tAny\tAny\tNo action\tRule\t");
  assert.equal(lines[lines.length - 2], "Hit policy: Unique (only one rule may match)");
  assert.equal(lines.length, 1 + t.rules.length + 2 + 1);
  assert.doesNotMatch(T.toTSV(t), /\uFEFF|,(?=\t)/);
  const messy = make({ "Tab\there": ["Yes", "No"] }, [["Yes", "Ship"]]);
  assert.equal(T.toTSV(messy).split("\n")[0], "Rule\tTab here\tOutcome\tNotes", "a tab inside a cell can't start a new column");
});

test("HTML table for the clipboard: escaped text, a header row and one row per rule", () => {
  const t = make({ "<b>Tier</b>": ["Gold & Silver", "Bronze"] }, [["Gold & Silver", "<script>alert(1)</script>"], [ANY, 'Say "hi" \'now\'']]);
  t.name = "Fish & <chips>";
  const html = T.toHTML(t);
  assert.ok(html.startsWith("<h3>Fish &amp; &lt;chips&gt;</h3>\n<table"));
  assert.ok(html.includes("&lt;b&gt;Tier&lt;/b&gt;</th>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;</td>"));
  assert.ok(html.includes("Say &quot;hi&quot; &#39;now&#39;</td>"));
  assert.doesNotMatch(html, /<script|<b>|<chips>/);
  assert.equal((html.match(/<table/g) || []).length, 1);
  assert.equal((html.match(/<th[ >]/g) || []).length, 3, "Rule, the condition and the outcome; no empty Notes column");
  assert.equal((html.match(/<tr>/g) || []).length, 1 + t.rules.length);
  assert.match(html, /border-collapse:collapse/);
  assert.match(html, /<td style="[^"]*color:#666">Any<\/td>/, "Any is grey, as on the page");
  assert.match(html, /<p>Hit policy: Unique \(only one rule may match\)\.<\/p>$/);
  assert.equal(T.escapeHTML(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

test("acceptance criteria as HTML: bold keywords, escaped text, the same scenarios as the text", () => {
  const t = sample("leave-requests");
  t.rules[3].notes = "Note <b>this</b>";
  const html = T.toAcceptanceCriteriaHTML(t);
  assert.ok(html.startsWith("<h3>Feature: Approve a leave request</h3>"));
  assert.equal((html.match(/<strong>Scenario:<\/strong>/g) || []).length, (T.toAcceptanceCriteria(t).match(/Scenario:/g) || []).length);
  assert.ok(html.includes("<strong>Given</strong> the leave type is Sick<br><strong>And</strong> the employee has enough leave left: Yes<br><strong>When</strong> the decision is made<br><strong>Then</strong> approve automatically"));
  assert.ok(html.includes("<em>Note &lt;b&gt;this&lt;/b&gt;</em>"));
  assert.doesNotMatch(html, /<b>/);
  const sentences = T.toAcceptanceCriteriaHTML(t, "sentences");
  assert.ok(sentences.includes("<p><strong>Rule 4.</strong> <strong>Given</strong> the leave type is Sick, and the employee has enough leave left: Yes, <strong>then</strong> approve automatically."));
});

test("findings say which box is at fault, so the page can go straight to it", () => {
  const t = make({ "": ["Yes", "No"], Region: ["North"], Size: [] }, [["Maybe", "North", ANY, ""]]);
  const a = T.analyze(t);
  const find = (title) => a.findings.find((f) => f.title.startsWith(title));
  assert.deepEqual([find("Condition 1 has no name").conditions, find("Condition 1 has no name").field], [[0], "name"]);
  assert.deepEqual([find("Region has only one value").conditions, find("Region has only one value").field], [[1], "values"]);
  assert.deepEqual([find("Size has no values").conditions, find("Size has no values").field], [[2], "values"]);
  assert.deepEqual([find("Rule 1 uses a value").rules, find("Rule 1 uses a value").conditions, find("Rule 1 uses a value").field], [[0], [0], "when"]);
  assert.deepEqual([find("Rule 1 has no outcome").rules, find("Rule 1 has no outcome").field], [[0], "outcome"]);
  const dup = T.analyze(make({ Tier: ["a", "b"], tier: ["c", "d"] }, [])).findings.find((f) => f.title.startsWith("Two conditions"));
  assert.deepEqual([dup.conditions, dup.field], [[1], "name"]);
  for (const f of T.analyze(sample("late-orders")).findings) assert.ok(Array.isArray(f.conditions) && typeof f.field === "string");
});

// ---------------------------------------------------------------------------
// Import

test("parseDelimited handles quotes, line breaks, CRLF, tabs, semicolons and a BOM", () => {
  assert.deepEqual(T.parseDelimited('a,"b, c","say ""hi"""\r\n1,"two\nlines",3\n'), [["a", "b, c", 'say "hi"'], ["1", "two\nlines", "3"]]);
  assert.deepEqual(T.parseDelimited("a\tb\tc\n1\t\t3"), [["a", "b", "c"], ["1", "", "3"]]);
  assert.deepEqual(T.parseDelimited("a;b;c\n1;2,5;3"), [["a", "b", "c"], ["1", "2,5", "3"]]);
  assert.deepEqual(T.parseDelimited("﻿x,y"), [["x", "y"]]);
  assert.deepEqual(T.parseDelimited("x,y", "\t"), [["x,y"]]);
  assert.deepEqual(T.parseDelimited(""), []);
  assert.deepEqual(T.parseDelimited('a"b,c'), [['a"b', "c"]], "a quote inside a cell is kept");
  assert.deepEqual(T.parseDelimited('"open,end'), [["open,end"]], "an unclosed quote runs to the end");
});

test("import: rows pasted from the template's Example sheet", () => {
  const pasted = [
    "Rule\tDays late\tOrder value\tCustomer\tOutcome\tHandled by\tNotes",
    "\tLess than 2\tAny\tAny\tNo action\tRule\t",
    "\t2 or more\tUnder $500\tStandard\tExpedite with the default carrier\tRule\t",
    "\t2 or more\t$500 or more\tStandard\tChoose a carrier to expedite\tAI recommends, person decides\tAI ranks carriers by cost and arrival date",
    "\tAny\tAny\tKey account\tDecide case by case\tPerson decides\tAI shows the order history",
    "\t\t\t\t\t\t",
    "Hit policy: Unique (exactly one row matches any order). Example only: amounts and rules are illustrative.\t\t\t\t\t\t",
  ].join("\r\n");
  const { table, notes } = T.importTable(pasted);
  assert.deepEqual(table.conditions.map((c) => [c.name, c.values]), [
    ["Days late", ["Less than 2", "2 or more"]],
    ["Order value", ["Under $500", "$500 or more"]],
    ["Customer", ["Standard", "Key account"]],
  ]);
  assert.equal(table.outcome, "Outcome");
  assert.equal(table.useHandledBy, true);
  assert.equal(table.hitPolicy, "unique");
  assert.equal(table.rules.length, 4);
  assert.deepEqual(table.rules[3], { when: [ANY, ANY, "Key account"], outcome: "Decide case by case", handledBy: "Person decides", notes: "AI shows the order history" });
  assert.ok(notes.some((n) => /read from the rows/.test(n)));
  const a = T.analyze(table);
  assert.deepEqual(kinds(a), ["conflict"], "the template's own example has an overlap: rules 1 and 4");
});

test("import: the template's Template sheet, with its example row and an unused column", () => {
  const csv = [
    "Rule,Condition 1,Condition 2,Condition 3,Condition 4,Outcome,Handled by,Owner,Notes",
    "Example,2 or more,Under $500,Standard,Expedite with the default carrier,Rule,Logistics lead,Rename the condition headers first,",
    "1,Yes,Gold,,,Refund,Rule,Sam,",
    "2,No,,,,Escalate,ai,Sam,Check history",
    "3,,,,,,,",
  ].join("\n");
  const { table, notes } = T.importTable(csv);
  assert.deepEqual(table.conditions.map((c) => c.name), ["Condition 1", "Condition 2"]);
  assert.deepEqual(table.conditions[0].values, ["Yes", "No"]);
  assert.equal(table.rules.length, 2);
  assert.equal(table.rules[1].handledBy, "AI recommends, person decides");
  assert.ok(notes.includes("Skipped the example row from the template."));
  assert.ok(notes.some((n) => /Owner isn't part of a decision table here/.test(n)));
  assert.ok(notes.some((n) => /Condition 2 has only one value/.test(n)));
});

test("import: Yes/No is completed, unknown Handled by is reported, Excel quirks are tidied", () => {
  const { table, notes } = T.importTable("Urgent,What happens,Handled by,,\nyes,Call,Robot,,\n-,Wait,Person,,\n");
  assert.deepEqual(table.conditions[0].values, ["yes", "No"]);
  assert.deepEqual(table.rules.map((r) => r.when[0]), ["yes", ANY]);
  assert.equal(table.rules[0].handledBy, "");
  assert.equal(table.rules[1].handledBy, "Person decides");
  assert.ok(notes.some((n) => /"Robot" isn't one of the Handled by choices/.test(n)));
  assert.equal(table.outcome, "What happens");
});

test("import: rows without a header borrow the current table's columns", () => {
  const current = sample("late-orders");
  const { table, notes } = T.importTable("2 or more\t$500 or more\tNew\tChoose a carrier to expedite\tAI recommends, person decides\n", current);
  assert.deepEqual(table.conditions.map((c) => c.name), ["Days late", "Order value", "Customer"]);
  assert.deepEqual(table.conditions[2].values, ["Standard", "Key account", "New"], "values merged with the current table");
  assert.equal(table.conditions[0].phrase, "an order that is {value} days late");
  assert.equal(table.name, current.name);
  assert.equal(table.rules[0].handledBy, "AI recommends, person decides");
  assert.match(notes[0], /matched to your table's conditions/);

  const numbered = T.importTable("1,Less than 2,Any,Any,No action,Rule,\n2,2 or more,Any,Any,Expedite,,Note here\n", current).table;
  assert.equal(numbered.rules.length, 2);
  assert.equal(numbered.rules[1].notes, "Note here");
  assert.equal(numbered.rules[1].handledBy, "");

  const generic = T.importTable("Less than 2,Any,No action\n2 or more,Gold,Expedite\n");
  assert.deepEqual(generic.table.conditions.map((c) => c.name), ["Condition 1", "Condition 2"]);
  assert.equal(generic.table.outcome, "Outcome");
  assert.match(generic.notes[0], /Condition 1, Condition 2/);
});

test("import: a header made of the user's own names is still a header", () => {
  const { table } = T.importTable("Size;Colour;Price\nSmall;Red;$5\nLarge;Blue;$9\n");
  assert.deepEqual(table.conditions.map((c) => c.name), ["Size", "Colour"]);
  assert.equal(table.outcome, "Price");
  assert.equal(table.useHandledBy, false);
});

test("import: first match from the policy line, and errors for unusable input", () => {
  const { table } = T.importTable(T.toCSV(sample("leave-requests")));
  assert.equal(table.hitPolicy, "first");
  assert.match(T.importTable("").error, /nothing to import/);
  assert.match(T.importTable(" \n\t\n").error, /nothing to import/);
  assert.match(T.importTable("Handled by\nRule\n").error, /No outcome column|No condition columns/);
  assert.match(T.importTable("Outcome\nGo\n").error, /No condition columns/);
});

// ---------------------------------------------------------------------------
// Robustness and safety

test("normalize copes with junk", () => {
  for (const junk of [null, undefined, 42, "text", [], { conditions: "no" }, { rules: [null, 3, { when: "x" }] }]) {
    const t = T.normalize(junk);
    assert.ok(Array.isArray(t.conditions) && Array.isArray(t.rules));
    assert.equal(t.hitPolicy, "unique");
    T.analyze(t);
    T.toCSV(t);
    T.toMarkdown(t);
    T.toAcceptanceCriteria(t);
  }
  const t = T.normalize({ conditions: [{ name: " A ", values: ["x", "X", " y "] }], rules: [{ when: ["X"], outcome: "a\nb", handledBy: "person" }, { when: [] }] });
  assert.deepEqual(t.conditions[0], { name: "A", values: ["x", "y"], phrase: "" });
  assert.deepEqual(t.rules[0], { when: ["x"], outcome: "a b", handledBy: "Person decides", notes: "" });
  assert.deepEqual(t.rules[1].when, [ANY]);
});

test("the logic makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => { throw new Error("network used"); };
  try {
    for (const s of SAMPLES) {
      const t = T.normalize(s.table);
      T.analyze(t);
      T.simplify(t);
      T.importTable(T.toCSV(t), t);
    }
  } finally {
    global.fetch = original;
  }
});

test("the page code uses no unsafe HTML APIs or network calls", () => {
  const root = path.join(__dirname, "..");
  const files = ["index.html", "styles.css", ...fs.readdirSync(path.join(root, "src")).map((f) => `src/${f}`)];
  const banned = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|style="|\son[a-z]+="/;
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), "utf8");
    // Comments may name what the code avoids ("never innerHTML"), so only
    // the code itself is checked.
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, "");
    // The clipboard HTML in src/table.js needs inline styles to keep a pasted
    // table's borders. It never goes on the page, and only its one css()
    // helper may write a style attribute.
    const clipboardStyle = /function css\(rules\) \{\s*return ` style="\$\{rules\}"`;\s*\}/;
    if (f === "src/table.js") assert.match(code, clipboardStyle);
    assert.doesNotMatch(f === "src/table.js" ? code.replace(clipboardStyle, "") : code, banned, f);
    // Links may only go to this site, the code on GitHub, the author's other
    // tools on GitHub Pages (listed under More free tools) or the author's
    // LinkedIn page. The SVG namespace in the favicon is a name, not a link.
    // schema.org names the vocabulary of the JSON-LD data block, which the
    // browser never runs, so it's allowed only inside that block.
    const data = (text.match(JSON_LD) || []).join("\n");
    for (const url of urls(text.replace(JSON_LD, ""))) assert.match(url, SITE_URL, `${f}: ${url}`);
    for (const url of urls(data)) assert.ok(SITE_URL.test(url) || url === "https://schema.org", `${f}: ${url}`);
  }
});

const JSON_LD = /<script type="application\/ld\+json">[\s\S]*?<\/script>/g;
const SITE_URL = /^https:\/\/(avinashba\.com\/|github\.com\/avinashbap\/|avinashbap\.github\.io\/|www\.linkedin\.com\/in\/avinash-palakurthy\/$)/;

function urls(text) {
  return (text.match(/https?:\/\/[^\s"'<>)]+/g) || []).filter((u) => u !== "http://www.w3.org/2000/svg");
}

test("the only inline script is the JSON-LD data block, and it's valid JSON", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const tags = html.match(/<script\b[^>]*>/g) || [];
  for (const tag of tags) assert.ok(/\ssrc="(src|\.\.\/shared)\/[\w-]+\.js"/.test(tag) || tag === '<script type="application/ld+json">', tag);
  const blocks = html.match(JSON_LD) || [];
  assert.equal(blocks.length, 1);
  const data = JSON.parse(blocks[0].replace(/^<script[^>]*>|<\/script>$/g, ""));
  assert.equal(data["@context"], "https://schema.org");
  assert.deepEqual(urls(html).filter((u) => /linkedin/.test(u)), ["https://www.linkedin.com/in/avinash-palakurthy/"]);
});

test("the page has the three how-to steps, the note and one Start over in the toolbar", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const howTo = (html.match(/<ol class="how-to" aria-label="How to use it">([\s\S]*?)<\/ol>/) || [])[1];
  assert.ok(howTo, "how-to strip");
  const steps = howTo.match(/<li><strong>[^<]+\.<\/strong> [^<]+\.<\/li>/g) || [];
  assert.equal(steps.length, 3);
  assert.equal((howTo.match(/<li>/g) || []).length, 3);
  assert.ok(html.indexOf('class="how-to"') > html.indexOf('class="lede"') && html.indexOf('class="how-to"') < html.indexOf('class="privacy"'));
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.ok(main.indexOf('id="state-note"') < main.indexOf('class="block"'), "the note comes before the first section");
  assert.match(main, /<div class="state-note" id="state-note" role="status">\s*<p id="state-note-text">This is an example, so you can see how it works\. Start over to clear it and use your own\.<\/p>\s*<button type="button" id="state-note-reset">Start over<\/button>/);
  assert.match(main, /<button type="button" id="start-over">Start over<\/button>/);
  assert.doesNotMatch(html, /New table|Nothing is saved/);
  assert.match(html, /saved only in this browser's own storage, so a refresh doesn't lose it\. It never leaves your computer\.\s+On a shared computer, press Start over when you're done\./);
  assert.match(html, /<script src="src\/storage\.js"><\/script>\s*<script src="src\/app\.js"><\/script>/, "storage.js loads before the page code");
});

test("buttons with words on them have a spoken name that starts with those words", () => {
  // Voice control users say what they see ("click Add rule"), so the
  // aria-label must start with the visible text. Symbol buttons are exempt.
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const found = [...app.matchAll(/button\("([^"]+)", \{ "aria-label": `([^`]*)`/g)];
  assert.ok(found.length >= 8);
  for (const [, text, label] of found) {
    if (!/[A-Za-z]/.test(text)) continue;
    assert.ok(label.startsWith(text), `"${label}" should start with "${text}"`);
  }
});

test("the page has Copy formatted, Back to my work and a Duplicate button per rule", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.match(html, /<button type="button" id="copy">Copy<\/button>\s*<button type="button" id="copy-formatted">Copy formatted<\/button>/);
  assert.match(html, /<button type="button" id="state-note-reset">Start over<\/button>\s*<button type="button" id="state-note-back" hidden>Back to my work<\/button>/);
  assert.match(app, /button\("Duplicate", \{ "aria-label": `Duplicate rule \$\{n\}`/);
  assert.doesNotMatch(app, /button\("Copy"/, "the per-rule button duplicates, so it isn't called Copy");
  assert.match(app, /\\uFEFF\$\{\$\("export"\)\.value\}/, "the CSV download starts with a byte order mark");
});
