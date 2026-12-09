// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const { checkText } = require("../src/check.js");
const { toMarkdown } = require("../src/report.js");
const { SAMPLES } = require("../src/samples.js");

const reportFor = (id, options) => toMarkdown(checkText(SAMPLES.find((s) => s.id === id).text), options);

test("the report has a summary, one section per story and the INVEST table", () => {
  const md = reportFor("online-shop");
  assert.match(md, /^# Story check\n\nChecked with Story Checker\. 3 stories checked: 1 ready for refinement, 1 needs a little work and 1 needs rework\./);
  assert.match(md, /These checks are rules, not AI\./);
  assert.deepEqual(md.match(/^## .*$/gm), ["## Story 1: Quick reorder", "## Story 2: Save items for later", "## Story 3: Order changes"]);
  assert.deepEqual(md.match(/^\*\*(Ready|Needs)[^*]*\*\*$/gm), ["**Needs a little work**", "**Ready for refinement**", "**Needs rework**"]);
  assert.match(md, /^> As a returning shopper, I want to reorder a past order quickly/m);
  assert.match(md, /^4\. Prices are updated to today's prices as appropriate\.$/m);
  assert.match(md, /^- \*\*Vague about speed: "quickly" and "fast"\*\* \(the story, criterion 3\)\. These words don't say how fast\./m);
  assert.match(md, /Try this: Give a number/);
  assert.match(md, /^- Notes: depends on the courier tracking integration\.$/m);
  assert.equal((md.match(/^\| Quality \| Looks \| Why \|$/gm) || []).length, 3);
  assert.match(md, /^\| Testable \| Worth a look \| Vague or undecided words make some criteria hard to test\. \|$/m);
  assert.match(md, /https:\/\/avinashba\.com\/\n$/);
});

test("sections only appear when they have something in them", () => {
  const md = reportFor("online-shop");
  const story2 = md.slice(md.indexOf("## Story 2"), md.indexOf("## Story 3"));
  assert.ok(!story2.includes("### Problems"));
  assert.ok(!story2.includes("### Worth a look"));
  assert.ok(story2.includes("### Good"));
  const leave = reportFor("leave-request");
  assert.ok(!leave.includes("**Acceptance criteria**"));
  assert.match(leave, /### Problems\n\n- \*\*No acceptance criteria\*\*/);
});

test("Given/When/Then steps are listed under their scenario", () => {
  const md = reportFor("library-loan");
  assert.match(md, /^3\. Scenario: My card has expired\n {3}- Given my library card has expired\n {3}- When I choose Borrow$/m);
  assert.match(md, /- \*\*No "Then" in criterion 3\*\* \(criterion 3\)\./);
});

test("the date is printed only when given, so the report is otherwise repeatable", () => {
  assert.equal(reportFor("library-loan"), reportFor("library-loan"));
  assert.match(reportFor("leave-request", { date: new Date(2026, 11, 9) }), /^Checked on December 9, 2026 with Story Checker\./m);
});

test("table cells stay on one row", () => {
  for (const s of SAMPLES) {
    for (const row of toMarkdown(checkText(s.text)).split("\n").filter((l) => l.startsWith("| "))) {
      assert.equal((row.replace(/\\\|/g, "").match(/\|/g) || []).length, 4, row);
    }
  }
});

test("an empty check gives a short report", () => {
  assert.equal(toMarkdown(checkText("")), "# Story check\n\nNo stories to check.\n");
});
