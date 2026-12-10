// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { parse, stringify } = require("../src/csv.js");
const X = require("../src/compare.js");
const { SAMPLES } = require("../src/samples.js");

// Parses two CSV texts and compares them with the suggested key, the way the
// page does by default.
function run(beforeText, afterText, options = {}, keyNames) {
  const before = parse(beforeText);
  const after = parse(afterText);
  const { pairs } = X.matchColumns(before.headers, after.headers);
  const suggestion = X.suggestKeys(before, after, pairs, options);
  const keys = keyNames ? pairs.filter((p) => keyNames.includes(p.name)) : suggestion.keys.map((i) => pairs[i]);
  const result = keys.length ? X.compare(before, after, { pairs, keys, options }) : null;
  return { before, after, pairs, suggestion, result };
}

function kinds(result) {
  return result.diffs.map((d) => d.kind);
}

// Every row ends up in exactly one bucket.
function assertBalanced(c) {
  const problemRows = c.duplicateRows + c.blankKeys;
  assert.equal(c.matched, c.changed + c.unchanged);
  assert.equal(c.before + c.after, 2 * c.matched + c.onlyBefore + c.onlyAfter + problemRows);
}

// ---------------------------------------------------------------------------
// Columns

test("normalizeHeader ignores case, spaces, punctuation and accents", () => {
  for (const h of ["Customer ID", "customer_id", "CUSTOMER-ID", "CustomerId", " customer.id "]) assert.equal(X.normalizeHeader(h), "customerid");
  assert.equal(X.normalizeHeader("Número"), "numero");
  assert.equal(X.normalizeHeader(""), "");
  assert.equal(X.normalizeHeader(undefined), "");
});

test("matchColumns pairs exact names first, then normalized names, each After column once", () => {
  const m = X.matchColumns(["ID", "Name", "name", "Phone", "Notes"], ["name", "id", "NAME", "Email", "Phone"]);
  assert.deepEqual(m.pairs.map((p) => [p.before, p.after]), [[0, 1], [1, 2], [2, 0], [3, 4]]);
  assert.deepEqual(m.onlyBefore, [4]);
  assert.deepEqual(m.onlyAfter, [3]);
  assert.equal(m.pairs[0].name, "ID");
});

test("matchColumns with nothing in common", () => {
  const m = X.matchColumns(["a", "b"], ["c"]);
  assert.deepEqual(m.pairs, []);
  assert.deepEqual(m.onlyBefore, [0, 1]);
  assert.deepEqual(m.onlyAfter, [0]);
});

// ---------------------------------------------------------------------------
// Values

test("canonicalNumber treats the same number written differently as equal", () => {
  const same = (a, b, thousands) => assert.equal(X.canonicalNumber(a, thousands), X.canonicalNumber(b, thousands), `${a} vs ${b}`);
  same("1.0", "1");
  same("007", "7");
  same("+5", "5");
  same("0.50", ".5");
  same("1e3", "1000");
  same("1.2345E+3", "1234.5");
  same("0.0012", "1.2e-3");
  same("-0.00", "0");
  same("1.", "1");
  same("1,234.50", "1234.5", true);
  same("-1,234,567.891", "-1234567.891", true);
  // Long numbers aren't rounded the way JavaScript numbers would be.
  assert.notEqual(X.canonicalNumber("12345678901234567890"), X.canonicalNumber("12345678901234567891"));
  assert.notEqual(X.canonicalNumber("5"), X.canonicalNumber("-5"));
  assert.notEqual(X.canonicalNumber("1.5"), X.canonicalNumber("15"));
});

test("canonicalNumber rejects text that isn't a plain number", () => {
  for (const s of ["", "-", ".", "e5", "1,234", "12,34", "1 234", "$5", "5%", "1.2.3", "abc", "1e", "0x1F", " 5"]) {
    assert.equal(X.canonicalNumber(s, false), null, s);
  }
  assert.equal(X.canonicalNumber("12,34", true), null);
  assert.equal(X.canonicalNumber("1,2345", true), null);
});

test("canonicalDate reads common formats in the chosen order", () => {
  const iso = X.canonicalDate("2026-03-04", "mdy");
  for (const s of ["2026-3-4", "2026/03/04", "03/04/2026", "3-4-2026", "4 Mar 2026", "04-Mar-2026", "Mar 4, 2026", "March 4 2026", "2026-03-04 00:00:00", "2026-03-04T00:00:00.000", "Mar. 4, 2026"]) {
    assert.equal(X.canonicalDate(s, "mdy"), iso, s);
  }
  assert.equal(X.canonicalDate("04/03/2026", "dmy"), iso);
  assert.equal(X.canonicalDate("4.3.2026", "dmy"), iso);
  assert.notEqual(X.canonicalDate("03/04/2026", "dmy"), iso);
});

test("canonicalDate keeps times other than midnight and rejects impossible dates", () => {
  assert.equal(X.canonicalDate("2026-03-04 14:30", "mdy"), X.canonicalDate("03/04/2026 14:30:00", "mdy"));
  assert.notEqual(X.canonicalDate("2026-03-04 14:30", "mdy"), X.canonicalDate("2026-03-04", "mdy"));
  assert.equal(X.canonicalDate("2026-03-04 10:00:00.500", "mdy"), X.canonicalDate("2026-03-04T10:00:00.5", "mdy"));
  for (const s of ["02/30/2026", "13/01/2026", "2026-00-10", "2026-02-29", "2026-01-01 25:00", "Foo 4, 2026", "2026-03-04Z", "3/4/26", "2026", "", "3:30 PM"]) {
    assert.equal(X.canonicalDate(s, "mdy"), null, s);
  }
  assert.ok(X.canonicalDate("2024-02-29", "mdy"));
  assert.equal(X.canonicalDate("1900-02-29", "mdy"), null);
});

test("makeNormalizer applies only the rules that are on", () => {
  const strict = X.makeNormalizer({});
  assert.notEqual(strict(" a"), strict("a"));
  assert.notEqual(strict("A"), strict("a"));
  assert.notEqual(strict("1.0"), strict("1"));
  assert.notEqual(strict(""), strict(undefined));
  assert.notEqual(strict("NULL"), strict(""));

  const loose = X.makeNormalizer({ trim: true, ignoreCase: true, numbers: true, thousands: true, emptyEqualsMissing: true, dates: "dmy" });
  assert.equal(loose(" Ana "), loose("ana"));
  assert.equal(loose("1,234.50"), loose("1234.5"));
  assert.equal(loose(" 12 "), loose("12.00"));
  assert.equal(loose(""), loose(undefined));
  assert.equal(loose("NULL"), loose(""));
  assert.equal(loose("(null)"), loose("   "));
  assert.equal(loose("04/03/2026"), loose("2026-03-04"));
  assert.equal(loose("04-MAR-2026"), loose("2026-03-04"));
  // A canonical form never collides with ordinary text.
  assert.notEqual(loose("1"), "1");
});

test("thousands separators need the numbers rule", () => {
  const f = X.makeNormalizer({ thousands: true });
  assert.notEqual(f("1,234"), f("1234"));
  const g = X.makeNormalizer({ numbers: true });
  assert.notEqual(g("1,234"), g("1234"));
  const k = X.makeNormalizer({ numbers: true, thousands: true });
  assert.equal(k("1,234"), k("1234"));
});

test("explainDifference names the rules that would hide a difference", () => {
  assert.deepEqual(X.explainDifference("Ana ", "Ana", {}), ["spaces"]);
  assert.deepEqual(X.explainDifference("Yes", "yes", {}), ["letter case"]);
  assert.deepEqual(X.explainDifference("12000", "12,000.00", {}), ["number format"]);
  assert.deepEqual(X.explainDifference("12000", "12,000.00", { numbers: true }), ["thousands separators"]);
  assert.deepEqual(X.explainDifference(" 5 ", "5.0", {}), ["spaces", "number format"]);
  assert.deepEqual(X.explainDifference("", undefined, {}), ["empty or missing"]);
  assert.deepEqual(X.explainDifference("03/04/2026", "2026-03-04", {}), ["date format"]);
  assert.deepEqual(X.explainDifference("13/04/2026", "2026-04-13", {}), ["date format"]);
  assert.equal(X.explainDifference("03/04/2026", "2026-04-03", { dates: "mdy" }), null);
  assert.equal(X.explainDifference("6000", "600", {}), null);
  assert.equal(X.explainDifference("On hold", "Active", {}), null);
});

// ---------------------------------------------------------------------------
// Keys

test("looksLikeKey spots identifying column names", () => {
  for (const n of ["Customer ID", "customer_id", "CustomerId", "SKU", "Invoice No", "order number", "Email", "Ref"]) assert.ok(X.looksLikeKey(n), n);
  for (const n of ["Name", "Amount", "Notes", "Identity", "Status", "Province"]) assert.ok(!X.looksLikeKey(n), n);
});

test("suggestKeys prefers a key-like column that is unique in both files", () => {
  const { suggestion, pairs } = run("Name,Customer ID\nAna,1\nBen,2\n", "name,customer_id\nAna,1\nBen,2\n");
  assert.equal(suggestion.status, "unique");
  assert.equal(pairs[suggestion.keys[0]].name, "Customer ID");
  assert.deepEqual(suggestion.columns.map((c) => [c.uniqueBefore, c.uniqueAfter]), [[true, true], [true, true]]);
});

test("suggestKeys keeps a key-like column with a repeat rather than guessing another", () => {
  const { suggestion, pairs } = run("Invoice No,Amount\nA,1\nB,2\nC,3\n", "Invoice No,Amount\nA,1\nB,2\nB,2\nC,3\n");
  assert.equal(suggestion.status, "duplicates");
  assert.equal(pairs[suggestion.keys[0]].name, "Invoice No");
  assert.equal(suggestion.columns[0].uniqueAfter, false);
});

test("suggestKeys uses any unique column when no name looks like a key", () => {
  const { suggestion, pairs } = run("Status,Name\nA,Ana\nA,Ben\n", "Status,Name\nA,Ana\nA,Ben\n");
  assert.equal(suggestion.status, "unique");
  assert.equal(pairs[suggestion.keys[0]].name, "Name");
});

test("suggestKeys combines two columns when one isn't enough", () => {
  const text = "Order,Line,Product\nA,1,Lamp\nA,2,Lamp\nB,1,Lamp\nB,2,Chair\nC,1,Chair\nC,2,Desk\nD,1,Desk\nD,2,Desk\n";
  const { suggestion, pairs, result } = run(text, text);
  assert.equal(suggestion.status, "combined");
  assert.deepEqual(suggestion.keys.map((k) => pairs[k].name), ["Order", "Line"]);
  assert.equal(result.counts.unchanged, 8);
});

test("suggestKeys gives up when nothing identifies the rows", () => {
  const text = "a,b\nx,y\nx,y\nx,y\nx,y\n";
  const { suggestion } = run(text, text);
  assert.equal(suggestion.status, "none");
  assert.deepEqual(suggestion.keys, []);
});

test("suggestKeys flags blank values", () => {
  const { suggestion } = run("ID,v\n1,a\n,b\n2,c\n", "ID,v\n1,a\n2,c\n");
  assert.equal(suggestion.columns[0].blank, true);
});

test("suggestKeys follows the rules: trimmed keys can become unique", () => {
  const b = "ID,v\nA,1\nA ,2\nB,3\nC,4\nD,5\nE,6\nF,7\nG,8\n";
  assert.equal(run(b, b).suggestion.columns[0].uniqueBefore, true);
  assert.equal(run(b, b, { trim: true }).suggestion.columns[0].uniqueBefore, false);
});

// ---------------------------------------------------------------------------
// Comparing

test("compare finds changed, removed, added and unchanged rows", () => {
  const { result } = run("id,name,city\n1,Ana,Riverton\n2,Ben,Lakeview\n3,Cy,Hillcrest\n", "id,name,city\n1,Ana,Riverton\n3,Cy,Brookside\n4,Di,Lakeview\n");
  const c = result.counts;
  assert.deepEqual([c.matched, c.unchanged, c.changed, c.onlyBefore, c.onlyAfter], [2, 1, 1, 1, 1]);
  assert.deepEqual(kinds(result), ["removed", "changed", "added"]);
  const changed = result.diffs[1];
  assert.deepEqual([changed.before, changed.after], [2, 1]);
  assert.deepEqual(changed.columns.map((i) => result.columns[i].name), ["city"]);
  assert.deepEqual(result.columns.map((col) => [col.name, col.changed]), [["name", 0], ["city", 1]]);
  assertBalanced(c);
});

test("identical files match completely", () => {
  const text = "id,a,b\n1,x,y\n2,\"p, q\",\n";
  const { result } = run(text, text);
  assert.equal(result.diffs.length, 0);
  assert.equal(result.counts.unchanged, 2);
});

test("rows are paired by key, not by position", () => {
  const { result } = run("id,v\n1,a\n2,b\n3,c\n", "id,v\n3,c\n1,a\n2,b\n");
  assert.equal(result.diffs.length, 0);
});

test("duplicate keys are reported, never paired", () => {
  const { result } = run("id,v\n1,a\n2,b\n2,c\n3,d\n", "id,v\n1,a\n2,b\n3,d\n3,e\n4,f\n", {}, ["id"]);
  const c = result.counts;
  assert.equal(c.duplicateKeys, 2);
  assert.equal(c.duplicateRows, 6);
  assert.equal(c.matched, 1);
  assert.equal(c.onlyAfter, 1);
  assert.deepEqual(result.duplicates, [{ before: [1, 2], after: [1] }, { before: [3], after: [2, 3] }]);
  const dups = result.diffs.filter((d) => d.kind === "duplicate");
  assert.deepEqual(dups.map((d) => [d.before, d.after, d.group]), [[1, -1, 0], [2, -1, 0], [-1, 1, 0], [3, -1, 1], [-1, 2, 1], [-1, 3, 1]]);
  assertBalanced(c);
});

test("rows with a blank key are reported", () => {
  const { result } = run("id,v\n1,a\n ,b\n", "id,v\n1,a\n,c\n2,d\n", {}, ["id"]);
  assert.equal(result.counts.blankKeys, 2);
  assert.deepEqual(result.diffs.filter((d) => d.kind === "blank").map((d) => [d.before, d.after]), [[1, -1], [-1, 1]]);
  assertBalanced(result.counts);
});

test("keys follow the rules too", () => {
  const b = "id,v\nC-1 ,a\nc-2,b\n";
  const a = "id,v\nC-1,a\nC-2,b\n";
  assert.equal(run(b, a, {}, ["id"]).result.counts.matched, 0);
  assert.equal(run(b, a, { trim: true, ignoreCase: true }, ["id"]).result.counts.matched, 2);
  assert.equal(run("id,v\n007,a\n", "id,v\n7,a\n", { numbers: true }, ["id"]).result.counts.unchanged, 1);
});

test("two key columns pair rows on both values", () => {
  const b = "order,line,qty\nA,1,5\nA,2,1\nB,1,3\n";
  const a = "order,line,qty\nA,1,5\nA,2,2\nB,2,3\n";
  const { result } = run(b, a, {}, ["order", "line"]);
  assert.deepEqual(kinds(result), ["changed", "removed", "added"]);
  assert.equal(X.keyText(parse(b).rows[1], result.keys, "before"), "A / 2");
});

test("the key column itself is not compared as a value", () => {
  const { result } = run("id,v\n1,a\n", "id,v\n1,a\n", {}, ["id"]);
  assert.deepEqual(result.columns.map((col) => col.name), ["v"]);
});

test("left-out and unpaired columns aren't compared", () => {
  const before = parse("id,a,b,old\n1,x,y,z\n");
  const after = parse("id,a,b,new\n1,x,CHANGED,w\n");
  const { pairs } = X.matchColumns(before.headers, after.headers);
  const keys = [pairs[0]];
  const all = X.compare(before, after, { pairs, keys, options: {} });
  assert.equal(all.counts.changed, 1);
  const withoutB = X.compare(before, after, { pairs: pairs.filter((p) => p.name !== "b"), keys, options: {} });
  assert.equal(withoutB.counts.unchanged, 1);
  assert.deepEqual(withoutB.columns.map((col) => col.name), ["a"]);
});

test("missing values (short rows) differ from empty values unless the rule is on", () => {
  const b = "id,a,b\n1,x,\n";
  const a = "id,a,b\n1,x\n";
  assert.equal(run(b, a).result.counts.changed, 1);
  assert.equal(run(b, a, { emptyEqualsMissing: true }).result.counts.unchanged, 1);
  const r = run(b, a).result;
  assert.deepEqual(r.diffs[0].formatOnly, [1]);
});

test("formatting-only changes are told apart from real ones", () => {
  const { result } = run("id,name,amount\n1,Ana ,100\n2,Ben,200\n3,Cy,300\n", "id,name,amount\n1,Ana,100.00\n2,Ben,250\n3,Cy,300\n");
  assert.equal(result.counts.changed, 2);
  assert.equal(result.counts.formatOnlyRows, 1);
  assert.deepEqual(result.diffs[0].formatOnly, [0, 1]);
  assert.deepEqual(result.diffs[1].formatOnly, []);
  assert.deepEqual(result.columns.map((col) => [col.changed, col.formatOnly]), [[1, 1], [2, 1]]);
});

test("turning on a rule makes formatting differences disappear", () => {
  const b = "id,name,amount\n1,Ana ,100\n";
  const a = "id,name,amount\n1,Ana,100.00\n";
  assert.equal(run(b, a, { trim: true }).result.counts.changed, 1);
  assert.equal(run(b, a, { trim: true, numbers: true }).result.counts.unchanged, 1);
});

test("compare needs a key", () => {
  const t = parse("a\n1\n");
  assert.throws(() => X.compare(t, t, { pairs: [], keys: [], options: {} }), /key/);
});

test("compare works with empty files", () => {
  const t = parse("id,v\n");
  const { pairs } = X.matchColumns(t.headers, t.headers);
  const r = X.compare(t, t, { pairs, keys: [pairs[0]], options: {} });
  assert.equal(r.diffs.length, 0);
  assert.equal(r.counts.matched, 0);
});

test("compareSteps yields progress and the same result as compare", () => {
  const rows = (n, shift) => ["id,v", ...Array.from({ length: n }, (_, i) => `${i + shift},${(i + shift) % 7}`)].join("\n");
  const before = parse(rows(20000, 0));
  const after = parse(rows(20000, 5));
  const { pairs } = X.matchColumns(before.headers, after.headers);
  const setup = { pairs, keys: [pairs[0]], options: {} };
  const steps = X.compareSteps(before, after, setup);
  const progress = [];
  let r = steps.next();
  while (!r.done) {
    progress.push(r.value);
    r = steps.next();
  }
  assert.ok(progress.length > 5);
  assert.ok(progress.every((p) => p > 0 && p <= 1));
  assert.deepEqual(r.value, X.compare(before, after, setup));
  assert.equal(r.value.counts.onlyBefore, 5);
  assert.equal(r.value.counts.onlyAfter, 5);
});

test("exportRows lists each difference with Before and After values side by side", () => {
  const { before, after, result } = run("id,name,amount\n1,Ana,=1+1\n2,Ben,5\n", "id,name,amount\n1,Ana,2\n3,Cy,7\n");
  const rows = X.exportRows(result, before, after);
  assert.deepEqual(rows[0], ["Kind", "Key", "Before row", "After row", "Changed columns", "Only formatting differs", "name (Before)", "name (After)", "amount (Before)", "amount (After)"]);
  assert.deepEqual(rows[1], ["Changed", "1", "2", "2", "amount", "No", "Ana", "Ana", "=1+1", "2"]);
  assert.deepEqual(rows[2], ["Only in Before", "2", "3", "", "", "", "Ben", "", "5", ""]);
  assert.deepEqual(rows[3], ["Only in After", "3", "", "3", "", "", "", "Cy", "", "7"]);
  // The written CSV is protected against formulas.
  assert.match(stringify(rows), /,'=1\+1,2\r\n/);
  // A chosen subset, such as a filtered view, exports only those rows.
  assert.equal(X.exportRows(result, before, after, [2]).length, 2);
});

test("the differences export reads back as the same rows", () => {
  const { before, after, result } = run('id,note\n1,"a, ""b"""\n', 'id,note\n1,"a\nb"\n');
  const rows = X.exportRows(result, before, after);
  const back = parse(stringify(rows, { bom: true }));
  assert.deepEqual([back.headers, ...back.rows], rows);
});

// ---------------------------------------------------------------------------
// Samples

test("every sample parses cleanly and compares on the expected key", () => {
  const expected = {
    customers: { key: "Customer ID", status: "unique", counts: { before: 12, after: 13, matched: 11, unchanged: 6, changed: 5, onlyBefore: 1, onlyAfter: 2, duplicateKeys: 0, duplicateRows: 0, blankKeys: 0, formatOnlyRows: 2 } },
    prices: { key: "SKU", status: "unique", counts: { before: 8, after: 8, matched: 7, unchanged: 2, changed: 5, onlyBefore: 1, onlyAfter: 1, duplicateKeys: 0, duplicateRows: 0, blankKeys: 0, formatOnlyRows: 3 } },
    "duplicate-key": { key: "Invoice No", status: "duplicates", counts: { before: 7, after: 8, matched: 6, unchanged: 0, changed: 6, onlyBefore: 0, onlyAfter: 0, duplicateKeys: 1, duplicateRows: 3, blankKeys: 0, formatOnlyRows: 5 } },
    "hr-migration": { key: "Employee ID", status: "unique", counts: { before: 12, after: 12, matched: 11, unchanged: 0, changed: 11, onlyBefore: 1, onlyAfter: 1, duplicateKeys: 0, duplicateRows: 0, blankKeys: 0, formatOnlyRows: 8 } },
  };
  assert.deepEqual(SAMPLES.map((s) => s.id), Object.keys(expected));
  for (const s of SAMPLES) {
    assert.ok(s.label && s.before.name && s.after.name, s.id);
    const { before, after, pairs, suggestion, result } = run(s.before.text, s.after.text);
    assert.deepEqual(before.issues, [], `${s.id} Before`);
    assert.deepEqual(after.issues, [], `${s.id} After`);
    assert.equal(pairs.length, before.headers.length, `${s.id}: every Before column is paired`);
    assert.equal(suggestion.status, expected[s.id].status, s.id);
    assert.deepEqual(suggestion.keys.map((k) => pairs[k].name), [expected[s.id].key], s.id);
    assert.deepEqual(result.counts, expected[s.id].counts, s.id);
    assertBalanced(result.counts);
  }
});

test("the customer sample shows each kind of change", () => {
  const s = SAMPLES.find((x) => x.id === "customers");
  const { before, after, result } = run(s.before.text, s.after.text);
  assert.equal(before.delimiter, ",");
  assert.equal(before.rows[2][1], "Chen, Wei");
  assert.equal(before.rows[6][1], 'Grace "Gigi" Kim');
  const changes = result.diffs.filter((d) => d.kind === "changed").map((d) => {
    const col = result.columns[d.columns[0]];
    const x = before.rows[d.before][col.before];
    const y = after.rows[d.after][col.after];
    return [col.name, x, y, X.explainDifference(x, y, {})];
  });
  assert.deepEqual(changes, [
    ["Status", "On hold", "Active", null],
    ["Credit Limit", "12000", "12,000.00", ["number format"]],
    ["Email", "farah.h@example.com", "farah.haddad@example.com", null],
    ["Name", "Hugo Silva ", "Hugo Silva", ["spaces"]],
    ["Credit Limit", "6000", "600", null],
  ]);
  const only = (kind, table, side) => result.diffs.filter((d) => d.kind === kind).map((d) => table.rows[d[side]][0]);
  assert.deepEqual(only("removed", before, "before"), ["C-1010"]);
  assert.deepEqual(only("added", after, "after"), ["C-1013", "C-1014"]);
  // With the matching rules on, only the real changes are left.
  const tidy = run(s.before.text, s.after.text, { trim: true, numbers: true, thousands: true }).result;
  assert.equal(tidy.counts.changed, 3);
  assert.equal(tidy.counts.formatOnlyRows, 0);
});

test("the price sample reads a CSV against tab-separated text", () => {
  const s = SAMPLES.find((x) => x.id === "prices");
  const { before, after } = run(s.before.text, s.after.text);
  assert.equal(before.delimiter, ",");
  assert.equal(after.delimiter, "\t");
  assert.equal(after.rows[0][1], "Desk lamp, brass");
  const tidy = run(s.before.text, s.after.text, { ignoreCase: true, numbers: true, thousands: true }).result;
  assert.equal(tidy.counts.changed, 2);
});

test("the duplicate sample reports the duplicate and its dates match under the date rule", () => {
  const s = SAMPLES.find((x) => x.id === "duplicate-key");
  const { before, after, result } = run(s.before.text, s.after.text);
  assert.equal(before.delimiter, "|");
  assert.deepEqual(result.duplicates, [{ before: [3], after: [3, 4] }]);
  assert.equal(X.keyText(before.rows[3], result.keys, "before"), "INV-2044");
  const dated = run(s.before.text, s.after.text, { dates: "mdy" }).result;
  assert.equal(dated.counts.changed, 1);
  assert.equal(dated.counts.unchanged, 5);
});

test("the HR migration sample has something for every matching rule to hide", () => {
  const s = SAMPLES.find((x) => x.id === "hr-migration");
  const { before, after, result } = run(s.before.text, s.after.text);
  assert.equal(before.delimiter, ",");
  assert.equal(after.delimiter, ";");
  const cell = (d, c) => [before.rows[d.before][c.before], after.rows[d.after][c.after]];
  const explained = (options) => {
    const seen = new Set();
    for (const d of result.diffs.filter((x) => x.kind === "changed")) {
      for (const i of d.columns) {
        const [x, y] = cell(d, result.columns[i]);
        for (const why of X.explainDifference(x, y, options) || ["real"]) seen.add(`${result.columns[i].name}: ${why}`);
      }
    }
    return [...seen].sort();
  };
  assert.deepEqual(explained({}), [
    "Annual salary: number format", "Annual salary: real", "Department: real", "Email: letter case", "FTE: number format",
    "Hire date: date format", "Job title: real", "Last name: spaces", "Manager ID: empty or missing",
  ]);
  // Thousands separators get a name of their own once numbers are compared as numbers.
  assert.ok(explained({ numbers: true }).includes("Annual salary: thousands separators"));
  const only = (kind, table, side) => result.diffs.filter((d) => d.kind === kind).map((d) => table.rows[d[side]][0]);
  assert.deepEqual(only("removed", before, "before"), ["E-1007"]);
  assert.deepEqual(only("added", after, "after"), ["E-1013"]);
  // With every rule on, only the three real changes are left.
  const tidy = run(s.before.text, s.after.text, { trim: true, ignoreCase: true, numbers: true, thousands: true, emptyEqualsMissing: true, dates: "mdy" }).result;
  assert.equal(tidy.counts.changed, 3);
  assert.equal(tidy.counts.unchanged, 8);
  assert.equal(tidy.counts.formatOnlyRows, 0);
});

test("the HR migration sample's dates are relative to today", () => {
  const s = SAMPLES.find((x) => x.id === "hr-migration");
  const after = parse(s.after.text);
  const d = new Date();
  d.setDate(d.getDate() - 2);
  const pad = (n) => String(n).padStart(2, "0");
  const newHire = after.rows.find((r) => r[0] === "E-1013");
  assert.equal(newHire[6], `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  const before = parse(s.before.text);
  assert.ok(before.rows.every((r) => /^\d{2}\/\d{2}\/\d{4}$/.test(r[6])), "the old system writes month/day/year");
  assert.ok(before.rows.some((r) => Number(r[6].slice(3, 5)) > 12), "some days are above 12, so the order is clear");
  for (const r of before.rows) assert.ok(new Date(r[6]) < new Date(), r[6]);
});

// ---------------------------------------------------------------------------
// Size and safety

test("parses and compares 100,000 rows of 20 columns in a few seconds", () => {
  const header = ["Customer ID", ...Array.from({ length: 19 }, (_, i) => `Field ${i + 1}`)].join(",");
  const line = (i, changed) => [`C-${i}`, ...Array.from({ length: 19 }, (_, c) => (changed && c === 3 ? "changed" : `v${(i * 7 + c) % 1000}`))].join(",");
  const beforeText = [header, ...Array.from({ length: 100000 }, (_, i) => line(i, false))].join("\n");
  // Every 100th row changes, the last 500 are new and the first 500 are gone.
  const afterText = [header, ...Array.from({ length: 100000 }, (_, i) => line(i + 500, (i + 500) % 100 === 0))].join("\n");
  const started = Date.now();
  const { result, suggestion, pairs } = run(beforeText, afterText);
  const ms = Date.now() - started;
  assert.equal(pairs[suggestion.keys[0]].name, "Customer ID");
  assert.equal(result.counts.onlyBefore, 500);
  assert.equal(result.counts.onlyAfter, 500);
  assert.equal(result.counts.changed, 995);
  assert.equal(result.counts.matched, 99500);
  assertBalanced(result.counts);
  assert.ok(ms < 8000, `took ${ms} ms`);
});

test("the logic makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => { throw new Error("network used"); };
  try {
    for (const s of SAMPLES) run(s.before.text, s.after.text, { trim: true, numbers: true, dates: "mdy" });
  } finally {
    global.fetch = original;
  }
});

// ---------------------------------------------------------------------------
// Summary for a sign-off or cutover report (Copy summary)

function sampleSummary(options = {}) {
  const s = SAMPLES.find((x) => x.id === "customers");
  const { result } = run(s.before.text, s.after.text, options);
  return X.buildSummary({ beforeName: s.before.name, afterName: s.after.name, result, options, date: "10 December 2026", notCompared: ["Segment (only in After)"] });
}

test("summaryTiles lists the tiles in order, with tones only where there is something", () => {
  const counts = { before: 3, after: 4, matched: 2, unchanged: 1, changed: 1, onlyBefore: 1, onlyAfter: 2, duplicateKeys: 0, duplicateRows: 0, blankKeys: 0, formatOnlyRows: 0 };
  const tiles = X.summaryTiles(counts);
  assert.deepEqual(tiles.map((t) => t.label), ["Rows in Before", "Rows in After", "Matched", "Unchanged", "Changed", "Only in Before", "Only in After", "Duplicate keys"]);
  assert.deepEqual(tiles.map((t) => t.tone), ["", "", "", "", "changed", "removed", "added", ""]);
  const withBlank = X.summaryTiles(Object.assign({}, counts, { blankKeys: 2 }));
  assert.deepEqual(withBlank[withBlank.length - 1], { label: "Blank keys", value: 2, tone: "problem" });
});

test("verdictText says the files match, or lists what was found", () => {
  const same = { before: 2, after: 2, matched: 2, unchanged: 2, changed: 0, onlyBefore: 0, onlyAfter: 0, duplicateKeys: 0, duplicateRows: 0, blankKeys: 0 };
  assert.match(X.verdictText(same), /^The files match\./);
  const diff = Object.assign({}, same, { changed: 1, onlyBefore: 2, onlyAfter: 1, duplicateRows: 2, blankKeys: 1 });
  assert.equal(X.verdictText(diff), "Found 1 changed row, 2 only in Before, 1 only in After and 3 rows with key problems.");
});

test("ruleNames names the rules switched on, and none by default", () => {
  assert.deepEqual(X.ruleNames({}), []);
  assert.deepEqual(X.ruleNames({ trim: true, ignoreCase: true, emptyEqualsMissing: true, numbers: true, thousands: true, dates: "dmy" }), [
    "Trim spaces at the start and end of values",
    "Ignore upper and lower case",
    "Treat empty and missing as equal",
    "Compare numbers as numbers, with thousands separators",
    "Same date in different formats, day first",
  ]);
  assert.deepEqual(X.ruleNames({ numbers: true, dates: "mdy" }), ["Compare numbers as numbers", "Same date in different formats, month first"]);
});

test("formatDate writes the day, the month in words and the year", () => {
  assert.equal(X.formatDate(new Date(2026, 11, 10)), "10 December 2026");
  assert.equal(X.formatDate(new Date(2027, 0, 3)), "3 January 2027");
});

test("buildSummary gathers the files, counts, key, rules and changes per column", () => {
  const s = sampleSummary({ trim: true });
  assert.equal(s.date, "10 December 2026");
  assert.deepEqual(s.files.map((f) => [f.side, f.name]), [["Before", "customers-old-system.csv"], ["After", "customers-new-system.csv"]]);
  assert.equal(s.files[0].rows, 12);
  assert.deepEqual(s.key, ["Customer ID"]);
  assert.deepEqual(s.rules, ["Trim spaces at the start and end of values"]);
  assert.ok(s.tiles.length >= 8);
  assert.ok(s.columns.length > 0);
  for (let i = 1; i < s.columns.length; i++) assert.ok(s.columns[i - 1].changed >= s.columns[i].changed);
  assert.deepEqual(s.notCompared, ["Segment (only in After)"]);
});

test("buildSummary calls pasted text by that name", () => {
  const { result } = run("id,v\n1,a\n", "id,v\n1,b\n");
  const s = X.buildSummary({ result, options: {}, date: "" });
  assert.deepEqual(s.files.map((f) => f.name), ["Pasted text", "Pasted text"]);
  assert.deepEqual(s.columns, [{ name: "v", changed: 1, formatOnly: 0, share: 100 }]);
});

test("summaryText is readable, with tab-separated tables for Excel", () => {
  const text = X.summaryText(sampleSummary());
  const lines = text.split("\n");
  assert.equal(lines[0], "Comparison of two exports");
  assert.ok(lines.includes("Date: 10 December 2026"));
  assert.ok(lines.includes("Before: customers-old-system.csv, 12 rows"));
  assert.ok(lines.includes("Key: Customer ID"));
  assert.ok(lines.includes("Rules switched on: None, so every character counts"));
  assert.ok(lines.some((l) => /^Result: Found /.test(l)));
  assert.ok(lines.includes("Rows in Before\t12"));
  assert.ok(lines.includes("Column\tRows changed\tShare of matched rows\tFormatting only"));
  assert.ok(lines.includes("Not compared: Segment (only in After)"));
  assert.ok(!text.startsWith("﻿"));
});

test("summaryText keeps tabs and line breaks inside names from splitting cells", () => {
  const { result } = run('id,"Te\tam"\n1,a\n', 'id,"Te\tam"\n1,b\n');
  const text = X.summaryText(X.buildSummary({ beforeName: "a\tb.csv", result, options: {} }));
  assert.ok(text.split("\n").includes("Te am\t1\t100%\t0"));
  assert.ok(text.includes("Before: a b.csv, 1 row"));
});

test("escapeHTML escapes the five special characters", () => {
  assert.equal(X.escapeHTML(`<a href="x">Tom & 'Jerry'</a>`), "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;");
  assert.equal(X.escapeHTML(undefined), "");
  assert.equal(X.escapeHTML(42), "42");
});

test("summaryHTML builds tables with borders and a header row", () => {
  const html = X.summaryHTML(sampleSummary());
  assert.match(html, /^<h3>Comparison of two exports<\/h3>/);
  assert.equal((html.match(/<table style="border-collapse:collapse">/g) || []).length, 3);
  assert.match(html, /<th style="[^"]*border:1px solid[^"]*font-weight:bold">Column<\/th>/);
  assert.match(html, /<th style="[^"]*">Before<\/th><td style="[^"]*">customers-old-system\.csv, 12 rows<\/td>/);
  assert.match(html, /<strong>Found /);
  // Changed rows keep their colour from the page.
  assert.match(html, /background:#FFF6DC">Changed<\/td>/);
  assert.doesNotMatch(html, /<script|on\w+=/i);
});

test("summaryHTML escapes everything that comes from the files", () => {
  const { result } = run('id,"<img src=x onerror=alert(1)>"\n1,a\n', 'id,"<img src=x onerror=alert(1)>"\n1,b\n');
  const html = X.summaryHTML(X.buildSummary({ beforeName: '<script>alert("x")</script>.csv', afterName: "Q&A's.csv", result, options: {}, notCompared: ["<b>x</b> (only in After)"] }));
  assert.doesNotMatch(html, /<script|<img|<b>/);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;\.csv/);
  assert.match(html, /Q&amp;A&#39;s\.csv/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /Not compared: &lt;b&gt;x&lt;\/b&gt;/);
});
