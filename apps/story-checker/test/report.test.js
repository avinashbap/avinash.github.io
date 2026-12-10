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

const { toHtml, toPlainText, escapeHtml } = require("../src/report.js");
const htmlFor = (text, options) => toHtml(checkText(text), options);

test("the formatted report escapes pasted text, so nothing in it becomes HTML", () => {
  const html = htmlFor([
    "<b>Sneaky</b> & co",
    "As a <script>alert(1)</script> shopper, I want to save \"items\" so that I can buy them later.",
    "- Then I see <img src=x onerror=alert(1)>",
  ].join("\n"));
  assert.ok(!/<script|<img|<b>Sneaky/i.test(html), html);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;Sneaky&lt;\/b&gt; &amp; co/);
  assert.match(html, /&quot;items&quot;/);
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
});

test("the formatted report has headings, bordered tables and bold Given/When/Then keywords", () => {
  const html = toHtml(checkText(SAMPLES.find((s) => s.id === "library-loan").text), { date: new Date(2026, 11, 9) });
  assert.match(html, /^<div>\n<h1>Story check<\/h1>\n<p>Checked on December 9, 2026 with Story Checker\./);
  assert.match(html, /<\/div>$/);
  assert.deepEqual(html.match(/<h2>[^<]*<\/h2>/g), ["<h2>Story 1: Borrow an e-book</h2>"]);
  // The overview table and one INVEST table, each with a header row and borders.
  assert.equal((html.match(/<table style="border-collapse:collapse">/g) || []).length, 2);
  assert.match(html, /<tr><th style="border:1px solid #999[^"]*">Story<\/th>/);
  assert.match(html, /<tr><th style="border:1px solid #999[^"]*">Quality<\/th>/);
  assert.equal((html.match(/<tr>/g) || []).length, 2 + 6 + 1);
  assert.match(html, /<li><strong>Scenario:<\/strong> Borrow an e-book that has a free copy<br><strong>Given<\/strong> I am signed in/);
  assert.match(html, /<h3>Problems<\/h3>\n<ul>\n<li><strong>No &quot;Then&quot; in criterion 3<\/strong> \(criterion 3\)\./);
  // Every tag that opens is closed.
  for (const tag of ["div", "table", "tr", "ol", "ul", "li", "h2", "h3", "p", "blockquote"]) {
    assert.equal((html.match(new RegExp(`<${tag}[ >]`, "g")) || []).length, (html.match(new RegExp(`</${tag}>`, "g")) || []).length, tag);
  }
});

test("the plain text copy reads cleanly, with no Markdown punctuation", () => {
  const text = toPlainText(checkText(SAMPLES[0].text));
  assert.match(text, /^Story check\n\nChecked with Story Checker\. 3 stories checked/);
  assert.ok(!/\*\*|^#|^\||^>/m.test(text), "no Markdown marks");
  assert.match(text, /^Story 1: Quick reorder\nNeeds a little work$/m);
  assert.match(text, /^- Testable: worth a look\. Vague or undecided words/m);
  assert.equal(toPlainText(checkText("")), "Story check\n\nNo stories to check.\n");
  assert.equal(toHtml(checkText("")), "<div>\n<h1>Story check</h1>\n<p>No stories to check.</p>\n</div>");
});
