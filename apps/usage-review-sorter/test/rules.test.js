// Run with: node --test
// Checks that the rule data hangs together, so an edit to src/rules.js that
// breaks something fails here rather than quietly in the page.
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../src/rules.js");
const S = require("../src/sorter.js");

test("columns match the template's Inventory sheet, in order", () => {
  assert.deepEqual(R.COLUMNS.map((c) => c.header), [
    "Item", "Type", "Who uses it", "How often", "Decision or task it supports",
    "What happens if it disappears", "Evidence", "Group", "Confirmed by", "Notes",
  ]);
  assert.deepEqual(R.OPTIONAL_COLUMNS.map((c) => c.header), ["Uses in last 90 days", "Users"]);
});

test("lists match the template's dropdowns exactly", () => {
  assert.deepEqual(R.LISTS.type.values, ["Screen", "Report", "Scheduled job", "Integration", "Other"]);
  assert.deepEqual(R.LISTS.often.values, ["Daily", "Weekly", "Monthly", "Quarterly", "Yearly", "Rarely", "Never", "Unknown"]);
  assert.deepEqual(R.LISTS.evidence.values, ["Usage logs", "Interview", "Walk-through", "Documentation", "Several sources"]);
  assert.deepEqual(R.LISTS.group.values, ["Migrate", "Redesign", "Automate", "Retire", "Not decided"]);
  assert.deepEqual(R.GROUPS.map((g) => g.name), R.LISTS.group.values);
});

test("no header name or list word means two different things", () => {
  const headers = new Map();
  for (const c of R.COLUMNS.concat(R.OPTIONAL_COLUMNS)) {
    for (const name of [c.header].concat(c.aliases)) {
      const key = name.toLowerCase();
      assert.ok(!headers.has(key) || headers.get(key) === c.key, `header "${name}" is used by ${headers.get(key)} and ${c.key}`);
      headers.set(key, c.key);
    }
  }
  for (const [name, list] of Object.entries(R.LISTS)) {
    const seen = new Map();
    for (const v of list.values) {
      for (const word of [v].concat(list.synonyms[v] || [])) {
        const key = word.toLowerCase();
        assert.ok(!seen.has(key) || seen.get(key) === v, `${name}: "${word}" means ${seen.get(key)} and ${v}`);
        seen.set(key, v);
        assert.equal(S.normalize(name, word).value, v, `${name}: "${word}"`);
      }
    }
  }
});

test("every signal has default points and every points entry has a signal", () => {
  const ids = R.SIGNALS.map((s) => s.id);
  assert.deepEqual(Object.keys(R.DEFAULT_RULES.points).sort(), ids.slice().sort());
  for (const s of R.SIGNALS) {
    assert.ok(["Retire", "Need", "Automate", "Redesign"].includes(s.toward), s.id);
    assert.ok(s.label, s.id);
    assert.ok(Number.isInteger(R.DEFAULT_RULES.points[s.id]) && R.DEFAULT_RULES.points[s.id] > 0, s.id);
  }
});

test("every phrase list is described, and every description has a list", () => {
  assert.deepEqual(Object.keys(R.DEFAULT_RULES.phrases).sort(), R.PHRASE_LISTS.map((p) => p.id).sort());
  for (const p of R.PHRASE_LISTS) {
    assert.ok(p.label && p.description, p.id);
    const phrases = R.DEFAULT_RULES.phrases[p.id];
    assert.ok(phrases.length > 0, p.id);
    assert.equal(new Set(phrases.map((x) => x.toLowerCase())).size, phrases.length, `${p.id} has a repeated phrase`);
    for (const phrase of phrases) assert.equal(phrase, phrase.trim(), `${p.id}: "${phrase}" has extra spaces`);
  }
});

test("the brief's example phrases are in the lists", () => {
  const P = R.DEFAULT_RULES.phrases;
  for (const p of ["by hand", "manually", "re-key", "copy into a spreadsheet", "export and email"]) assert.ok(P.manual.includes(p), p);
  for (const p of ["slow", "confusing", "workaround", "rebuild * in excel"]) assert.ok(P.complaint.includes(p), p);
  for (const p of ["nothing", "no one would notice"]) assert.ok(P.nothing.includes(p), p);
});

test("every default phrase finds itself", () => {
  for (const [id, phrases] of Object.entries(R.DEFAULT_RULES.phrases)) {
    for (const phrase of phrases) {
      const text = phrase.replace(/\s*\*\s*/g, " the ");
      assert.equal(S.findPhrases(text, [phrase]).length, 1, `${id}: "${phrase}"`);
    }
  }
});

test("thresholds are positive numbers", () => {
  for (const [k, v] of Object.entries(R.DEFAULT_RULES.thresholds)) assert.ok(Number.isFinite(v) && v >= 0, k);
  assert.equal(R.QUESTIONS.length, 4);
});

test("cloneRules gives an independent copy", () => {
  const copy = S.cloneRules();
  copy.phrases.manual.push("by carrier pigeon");
  copy.points.oftenNever = 9;
  assert.ok(!R.DEFAULT_RULES.phrases.manual.includes("by carrier pigeon"));
  assert.equal(R.DEFAULT_RULES.points.oftenNever, 3);
});
