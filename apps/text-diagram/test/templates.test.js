// Run with: node --test
// The business sample and the templates in Try a sample.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("../src/parse.js");
const { SAMPLES, TEMPLATES } = require("../src/samples.js");
const { addressHasState } = require("../src/storage.js");

const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the expense claim sample is a sequence with nested choices and two people", () => {
  const d = parse(SAMPLES.find((s) => s.id === "expense-claim").text);
  assert.deepEqual(d.errors, []);
  assert.equal(d.type, "sequence");
  assert.equal(d.title, "Expense claim approval");
  assert.deepEqual(d.participants.map((p) => p.label), ["Employee", "Expense app", "Line manager", "Finance team", "Payroll"]);
  assert.deepEqual(d.participants.filter((p) => p.kind === "actor").map((p) => p.label), ["Employee", "Line manager"]);
  const outer = d.items.find((i) => i.kind === "block" && i.type === "alt");
  assert.ok(outer, "a choice");
  assert.equal(outer.sections.length, 2);
  assert.ok(outer.sections[0].items.some((i) => i.kind === "block" && i.type === "alt"), "the manager's decision is a choice inside the first one");
});

test("there are three templates, a sequence, a state and a flowchart skeleton", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.label), ["Sequence diagram skeleton", "State diagram skeleton", "Flowchart skeleton"]);
  assert.deepEqual(TEMPLATES.map((t) => parse(t.text).type), ["sequence", "state", "flowchart"]);
  const ids = TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids.concat(SAMPLES.map((s) => s.id))).size, ids.length + SAMPLES.length, "ids don't clash with samples");
  for (const t of TEMPLATES) {
    const d = parse(t.text);
    assert.deepEqual(d.errors, [], t.id);
    assert.deepEqual(d.skipped, [], t.id);
    assert.ok(d.title, t.id);
    assert.match(t.text, /^(state diagram\n|flowchart\n)?# A skeleton to start from/, `${t.id} says what to change`);
  }
  const state = parse(TEMPLATES[1].text);
  assert.equal(state.transitions.length, 8);
  assert.ok(state.transitions.some((tr) => tr.from === "waiting" && tr.to === "in progress"), "one arrow goes back");
});

test("templates aren't samples: no #sample= link opens one", () => {
  for (const t of TEMPLATES) {
    assert.ok(!SAMPLES.some((s) => s.text === t.text));
    assert.equal(addressHasState(`#sample=${t.id}`, SAMPLES.map((s) => s.id)), false);
  }
});

test("the picker has a Start from a template group, and a template becomes your saved work", () => {
  assert.match(app, /h\("optgroup", \{ label: "Start from a template" \}\)/);
  assert.match(app, /value: `template:\$\{t\.id\}`/);
  const use = app.slice(app.indexOf("function useTemplate(t)"), app.indexOf("function backToWork()"));
  assert.ok(use.length > 100, "useTemplate is there");
  // An Undo step first, then it's shown as your own work and saved.
  assert.ok(use.indexOf("pushUndo(") > -1 && use.indexOf("record(label)") > -1);
  assert.ok(use.indexOf("record(label)") < use.indexOf("input.value = t.text"));
  assert.match(use, /showing = null;/);
  assert.match(use, /hideNote\(\);/);
  assert.match(use, /saveNow\(\);/);
  assert.match(use, /Undo brings back what you had/);
  // A sample, by contrast, isn't saved.
  const picker = app.slice(app.indexOf('$("sample").addEventListener'), app.indexOf("// The examples in the help"));
  assert.match(picker, /useTemplate\(template\)/);
  assert.doesNotMatch(picker, /saveNow|writeWork/);
});
