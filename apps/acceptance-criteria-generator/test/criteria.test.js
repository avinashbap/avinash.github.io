// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const C = require("../src/criteria.js");
const { SAMPLES } = require("../src/samples.js");

const story = { asA: "customer", iWant: "to place an order", soThat: "I get my items delivered" };
const gen = (rules) => C.generate(story, rules);
const titles = (list) => list.map((s) => s.title);
const find = (list, re) => list.find((s) => re.test(s.title));
const work = { story, rules: "", scenarios: [{ title: "Happy", kind: "happy", steps: "Given a\nAnd b\nWhen c\nThen d" }, { title: "", kind: "edge", steps: "Given x\nWhen y\nThen z" }] };

// ---------------------------------------------------------------------------
// Basics

test("blankWork is empty and normalize keeps it the same", () => {
  assert.deepEqual(C.normalize(C.blankWork()), C.blankWork());
});

test("normalize copes with junk", () => {
  for (const junk of [null, undefined, 3, "x", [], { story: "x", scenarios: "y" }]) {
    assert.deepEqual(C.normalize(junk), C.blankWork());
  }
  const w = C.normalize({ story: { asA: "  a\n b " }, rules: "x\r\ny", scenarios: [null, { title: " T ", kind: "odd", steps: " Given a \r\n\r\n Then b " }] });
  assert.equal(w.story.asA, "a b");
  assert.equal(w.rules, "x\ny");
  assert.deepEqual(w.scenarios, [{ title: "T", kind: "rule", steps: "Given a\nThen b" }]);
});

test("parseRules takes one rule per line and drops bullets, numbers and full stops", () => {
  assert.deepEqual(C.parseRules("- one.\n\n  2) two;\n* three\n• four\n"), ["one", "two", "three", "four"]);
  assert.deepEqual(C.parseRules(""), []);
  assert.deepEqual(C.parseRules(null), []);
});

test("roleOf and actionOf strip the story words", () => {
  assert.equal(C.roleOf({ asA: "As a customer" }), "customer");
  assert.equal(C.roleOf({ asA: "an admin" }), "admin");
  assert.equal(C.roleOf({}), "user");
  assert.equal(C.actionOf({ iWant: "I want to place an order." }), "place an order");
  assert.equal(C.actionOf({ iWant: "be able to book a slot" }), "book a slot");
  assert.equal(C.actionOf({}), "complete the task");
  assert.equal(C.actionOf({ iWant: "to reset my password" }), "reset their password");
});

test("featureName comes from I want", () => {
  assert.equal(C.featureName(story), "Place an order");
  assert.equal(C.featureName({}), "New feature");
});

// ---------------------------------------------------------------------------
// Numbers in rules

test("readNumberRule: over with money uses a one-cent step and keeps the outcome", () => {
  const l = C.readNumberRule("Orders over $500 need approval");
  assert.equal(l.op, "gt");
  assert.equal(l.value, 500);
  assert.equal(l.step, 0.01);
  assert.equal(l.currency, "$");
  assert.equal(l.subject, "Orders");
  assert.equal(l.outcome, "need approval");
});

test("readNumberRule: at least with a unit, and the modal words are dropped", () => {
  const l = C.readNumberRule("The new password must be at least 8 characters");
  assert.equal(l.op, "gte");
  assert.equal(l.unit, "characters");
  assert.equal(l.subject, "The new password");
  assert.equal(l.outcome, "");
});

test("readNumberRule understands each comparison word", () => {
  const cases = { "more than 3": "gt", "above 3": "gt", "greater than 3": "gt", "under 3": "lt", "below 3": "lt", "less than 3": "lt", "fewer than 3": "lt", "at most 3": "lte", "up to 3": "lte", "no more than 3": "lte", "maximum 3": "lte", "within 3 days": "lte", "minimum 3": "gte", "no less than 3": "gte", "> 3": "gt", ">= 3": "gte", "< 3": "lt", "<= 3": "lte", "3 or more": "gte", "3 or fewer": "lte", "3 or less": "lte" };
  for (const [text, op] of Object.entries(cases)) assert.equal((C.readNumberRule(`items ${text}`) || {}).op, op, text);
});

test("readNumberRule ignores numbers without a comparison, and words that only contain one", () => {
  assert.equal(C.readNumberRule("show 3 items"), null);
  assert.equal(C.readNumberRule("the cover 5 rule"), null);
  assert.equal(C.readNumberRule("no numbers here"), null);
});

test("readNumberRule reads commas, decimals and percentages", () => {
  assert.equal(C.readNumberRule("orders over $1,000 are flagged").value, 1000);
  const d = C.readNumberRule("weight under 2.5 kg");
  assert.equal(d.value, 2.5);
  assert.equal(d.step, 0.1);
  assert.equal(C.readNumberRule("discount up to 20%").unit, "%");
});

test("readNumberRule spots something that happens after a time", () => {
  const l = C.readNumberRule("The reset link expires after 24 hours");
  assert.equal(l.happens, "expires");
  assert.equal(l.subject, "The reset link");
  assert.equal(l.unit, "hours");
});

test("an unknown word after the number is part of the rest, not a unit", () => {
  const l = C.readNumberRule("orders over 5 need approval");
  assert.equal(l.unit, "");
  assert.equal(l.outcome, "need approval");
});

test("boundaryValues gives just under, at and just over, and where the rule applies", () => {
  const at = (op) => C.boundaryValues({ op, value: 10, step: 1 }).map((b) => [b.value, b.applies]);
  assert.deepEqual(at("gt"), [[9, false], [10, false], [11, true]]);
  assert.deepEqual(at("gte"), [[9, false], [10, true], [11, true]]);
  assert.deepEqual(at("lt"), [[9, true], [10, false], [11, false]]);
  assert.deepEqual(at("lte"), [[9, true], [10, true], [11, false]]);
  assert.deepEqual(C.boundaryValues({ op: "gt", value: 500, step: 0.01 }).map((b) => b.value), [499.99, 500, 500.01]);
});

test("boundaryValues skips negative values under a zero limit", () => {
  assert.deepEqual(C.boundaryValues({ op: "gte", value: 0, step: 1 }).map((b) => b.value), [0, 1]);
});

test("formatValue shows money, units and percentages", () => {
  assert.equal(C.formatValue({ currency: "$", step: 0.01, unit: "" }, 1500), "$1,500.00");
  assert.equal(C.formatValue({ currency: "", step: 1, unit: "items" }, 1), "1 item");
  assert.equal(C.formatValue({ currency: "", step: 1, unit: "items" }, 2), "2 items");
  assert.equal(C.formatValue({ currency: "", step: 1, unit: "%" }, 20), "20%");
  assert.equal(C.formatValue({ currency: "", step: 1, unit: "" }, 7), "7");
});

// ---------------------------------------------------------------------------
// Understanding rules

test("readRule: required fields in several wordings", () => {
  const field = (t) => { const r = C.readRule(t); assert.equal(r.type, "required", t); return r.field; };
  assert.equal(field("The delivery address is required"), "delivery address");
  assert.equal(field("Email is mandatory"), "Email");
  assert.equal(field("The name cannot be empty"), "name");
  assert.equal(field("must enter a phone number"), "phone number");
  assert.equal(field("A start date must be entered"), "start date");
});

test("readRule: date rules, past and future, as errors", () => {
  const r = C.readRule("Show an error if the delivery date is in the past");
  assert.equal(r.type, "date");
  assert.equal(r.past, true);
  assert.equal(r.isError, true);
  assert.equal(r.field, "the delivery date");
  const f = C.readRule("Reject the booking if the appointment date is in the future");
  assert.equal(f.past, false);
});

test("readRule: if/then in both orders", () => {
  const a = C.readRule("If the customer is new, send a welcome email");
  assert.deepEqual([a.type, a.condition, a.outcome], ["condition", "the customer is new", "send a welcome email"]);
  const b = C.readRule("Send a reminder when the order is unpaid");
  assert.deepEqual([b.type, b.condition, b.outcome], ["condition", "the order is unpaid", "Send a reminder"]);
  const c = C.readRule("if the account is locked then show an error");
  assert.equal(c.isError, true);
});

test("readRule: a limit inside an if rule takes the outcome from the if", () => {
  const r = C.readRule("If the order is over $100, shipping is free");
  assert.equal(r.type, "limit");
  assert.equal(r.limit.outcome, "shipping is free");
});

test("readRule: anything else is kept as other", () => {
  const r = C.readRule("Checkout should be fast");
  assert.equal(r.type, "other");
  assert.equal(r.isError, false);
  assert.equal(C.readRule("Guests cannot see prices").isError, true);
});

// ---------------------------------------------------------------------------
// Generating scenarios

test("there is always a happy path first, using the story", () => {
  const out = gen("");
  assert.equal(out[0].kind, "happy");
  assert.equal(out[0].title, "Place an order with valid details");
  assert.match(out[0].steps, /^Given a customer\n/);
  assert.match(out[0].steps, /When the customer tries to place an order/);
  assert.match(out[0].steps, /Then the order is placed\nAnd a confirmation is shown\nAnd the goal is met: I get my items delivered$/);
});

test("with no rules it adds the general edge cases", () => {
  assert.deepEqual(titles(gen("")), ["Place an order with valid details", "Required details are missing", "Details are not valid", "Sent twice by mistake"]);
});

test("an article fits the role", () => {
  assert.match(C.generate({ asA: "admin", iWant: "x" }, "")[0].steps, /^Given an admin/);
});

test("a money limit gets three boundary scenarios with the right results", () => {
  const out = gen("Orders over $500 need approval");
  const under = find(out, /\$499\.99/);
  const at = find(out, /\$500\.00/);
  const over = find(out, /\$500\.01/);
  assert.match(under.steps, /Given the order amount is \$499\.99/);
  assert.match(under.steps, /Then the order does not need approval/);
  assert.equal(at.kind, "boundary");
  assert.match(at.steps, /Then the order does not need approval/);
  assert.match(over.steps, /Then the order needs approval/);
});

test("a minimum length: under is an error, at and over are accepted", () => {
  const out = gen("The new password must be at least 8 characters");
  assert.match(find(out, /7 characters/).steps, /Given the new password is 7 characters long[\s\S]*Then an error message explains the limit/);
  assert.equal(find(out, /7 characters/).kind, "negative");
  assert.match(find(out, /8 characters/).steps, /Then the new password is accepted and no error message is shown/);
  assert.match(find(out, /9 characters/).steps, /Then the new password is accepted and no error message is shown/);
});

test("a maximum without a subject reads naturally", () => {
  const out = gen("Up to 10 items per order");
  assert.ok(titles(out).includes("11 items per order (just over)"));
  assert.match(find(out, /^11 items/).steps, /Given there are 11 items per order/);
  assert.equal(find(out, /^11 items/).kind, "negative");
});

test("something that expires: works at the limit, expires after", () => {
  const out = gen("The reset link expires after 24 hours");
  assert.match(find(out, /24 hours/).steps, /Given 24 hours have passed[\s\S]*Then the reset link can still be used/);
  assert.match(find(out, /25 hours/).steps, /Then the reset link expires/);
});

test("a date rule gets yesterday, tomorrow and a today question", () => {
  const out = gen("Show an error if the delivery date is in the past");
  const past = find(out, /in the past/);
  assert.equal(past.kind, "negative");
  assert.match(past.steps, /And the delivery date is yesterday[\s\S]*error message[\s\S]*nothing is saved/);
  assert.match(find(out, /is tomorrow/).steps, /Then the delivery date is accepted and no error message is shown/);
  assert.equal(find(out, /is today/).kind, "question");
});

test("a required field gets empty and spaces-only scenarios, and replaces the general one", () => {
  const out = gen("The email address is required");
  assert.match(find(out, /Email address is missing/).steps, /And the email address is left empty[\s\S]*Then an error message asks for the email address/);
  assert.ok(find(out, /only spaces/));
  assert.ok(!titles(out).includes("Required details are missing"));
});

test("an if rule gets both sides", () => {
  const out = gen("If the customer is new, send a welcome email");
  assert.match(find(out, /^If the customer/).steps, /And the customer is new[\s\S]*Then send a welcome email/);
  assert.match(find(out, /^Not:/).steps, /it is not true that the customer is new/);
});

test("an error outcome adds nothing is saved", () => {
  const out = gen("If the account is locked, show an error");
  const s = find(out, /^If the account/);
  assert.equal(s.kind, "negative");
  assert.match(s.steps, /Then show an error\nAnd nothing is saved/);
});

test("a rule it can't read gets a placeholder to rewrite", () => {
  const s = find(gen("Checkout should be fast"), /Checkout/);
  assert.match(s.steps, /the result follows the rule: checkout should be fast/);
});

test("every generated scenario has valid steps, for every sample", () => {
  for (const sample of SAMPLES) {
    const out = C.generate(sample.story, sample.rules);
    assert.ok(out.length >= 10, sample.id);
    for (const s of out) {
      assert.deepEqual(C.checkSteps(s.steps), [], `${sample.id}: ${s.title}`);
      assert.ok(C.KINDS.includes(s.kind));
      assert.ok(s.title);
    }
  }
});

test("generating is repeatable", () => {
  assert.deepEqual(gen(SAMPLES[0].rules), gen(SAMPLES[0].rules));
});

// ---------------------------------------------------------------------------
// Rule wordings that used to give broken lines

const refund = { asA: "customer", iWant: "to request a refund", soThat: "" };
const genFor = (rules) => C.generate(refund, rules);
const thenOf = (sc) => sc.steps.split("\n").filter((l, i, all) => all.slice(0, i + 1).some((x) => /^Then /.test(x)));

test("readNumberRule strips joining words one at a time, not just the last one", () => {
  assert.equal(C.readNumberRule("Refunds are allowed within 30 days").subject, "Refunds");
  const leave = C.readNumberRule("Leave requests must be submitted at least 2 days in advance");
  assert.deepEqual([leave.subject, leave.verb, leave.tail, leave.unit], ["Leave requests", "submitted", "in advance", "days"]);
  assert.equal(C.readNumberRule("Items can be returned within 30 days of delivery").subject, "Items");
});

test("“Refunds are allowed within 30 days” reads naturally and isn't a validation error", () => {
  const out = genFor("Refunds are allowed within 30 days");
  const all = out.map((x) => x.steps).join("\n");
  assert.doesNotMatch(all, /are is|refunds are/i);
  assert.match(find(out, /29 days/).steps, /Given 29 days have passed[\s\S]*Then the refund is allowed/);
  const over = find(out, /31 days/);
  assert.match(over.steps, /Then the refund is not allowed/);
  assert.doesNotMatch(over.steps, /error message|nothing is saved/);
  assert.equal(over.kind, "negative");
});

test("“Leave requests must be submitted at least 2 days in advance” keeps the verb in the Given", () => {
  const out = genFor("Leave requests must be submitted at least 2 days in advance");
  const all = out.map((x) => x.steps).join("\n");
  assert.doesNotMatch(all, /must be submitted is/);
  const under = find(out, /1 day/);
  assert.match(under.steps, /Given the leave request is submitted 1 day in advance[\s\S]*Then an error message explains the limit\nAnd the leave request is not submitted/);
  assert.equal(under.kind, "negative");
  assert.match(find(out, /2 days/).steps, /Given the leave request is submitted 2 days in advance[\s\S]*Then the leave request is submitted and no error message is shown/);
});

test("“Attach up to 5 files” is an instruction, not a thing called “the attach”", () => {
  const out = genFor("Attach up to 5 files");
  const all = out.map((x) => x.steps).join("\n");
  assert.doesNotMatch(all, /the attach/i);
  assert.match(find(out, /4 files/).steps, /Given 4 files are attached/);
  assert.ok(titles(out).includes("Attach 6 files (just over)"));
  assert.match(find(out, /6 files/).steps, /Then an error message explains the limit/);
  assert.equal(find(out, /6 files/).kind, "negative");
});

test("“Managers approve requests over 5 days” is a condition with an outcome, not a limit on input", () => {
  const r = C.readRule("Managers approve requests over 5 days");
  assert.equal(r.type, "limit");
  assert.equal(r.isError, false);
  assert.equal(r.limit.subject, "requests");
  assert.equal(r.limit.outcome, "need a manager to approve it");
  const out = genFor("Managers approve requests over 5 days");
  const limitTests = out.filter((x) => /days/.test(x.title));
  assert.equal(limitTests.length, 3);
  for (const t of limitTests) assert.doesNotMatch(t.steps, /error message|nothing is saved/);
  assert.match(find(out, /6 days/).steps, /Given the request is 6 days long[\s\S]*Then the request needs a manager to approve it/);
  assert.match(find(out, /4 days/).steps, /Then the request does not need a manager to approve it/);
  assert.equal(find(out, /6 days/).kind, "rule");
});

test("“X over N need/require Y” stays a condition with an outcome", () => {
  const r = C.readRule("Leave requests over 5 days require manager approval");
  assert.equal(r.limit.outcome, "require manager approval");
  assert.match(find(genFor("Leave requests over 5 days require manager approval"), /6 days/).steps, /Then the leave request requires manager approval/);
});

test("can, cannot and are allowed become yes/no results", () => {
  const can = genFor("Items can be returned within 30 days of delivery");
  assert.match(find(can, /29 days/).steps, /Given 29 days have passed since delivery[\s\S]*Then the item can be returned/);
  assert.match(find(can, /31 days/).steps, /Then the item cannot be returned/);
  const cannot = genFor("Items cannot be returned after 30 days");
  assert.match(find(cannot, /31 days/).steps, /Then the item cannot be returned/);
  assert.equal(find(cannot, /31 days/).kind, "negative");
  assert.match(find(genFor("Up to 3 guests are allowed per room"), /4 guests/).steps, /Given there are 4 guests per room[\s\S]*Then the guests are not allowed/);
  assert.match(find(genFor("Up to 5 files can be attached"), /6 files/).steps, /Then the files cannot be attached/);
});

test("a subject that is still a sentence falls back to plain wording", () => {
  const out = genFor("Customers pay shipping on orders under $50");
  assert.match(find(out, /\$49\.99/).steps, /Given the amount is \$49\.99[\s\S]*Then customers pay shipping on orders/);
  assert.doesNotMatch(out.map((x) => x.steps).join("\n"), /the customers pay/i);
  assert.match(find(genFor("Customers who spend over $500 get free shipping"), /\$500\.01/).steps, /Given the customer spends \$500\.01[\s\S]*Then the customer gets free shipping/);
});

test("a blank role reads “a user”, and the article follows the sound of the word", () => {
  assert.match(C.generate({ asA: "", iWant: "to place an order" }, "")[0].steps, /^Given a user\n/);
  const cases = { user: "a", unit: "a", union: "a", "university student": "a", European: "a", "one-off buyer": "a", "usual buyer": "a",
    admin: "an", owner: "an", umbrella: "an", "unregistered visitor": "an", "unopened account": "an", hour: "an", "HR manager": "an", "IT admin": "an", "UX designer": "a", manager: "a" };
  for (const [word, a] of Object.entries(cases)) assert.equal(C.article(word), a, word);
  assert.match(C.toGherkin({ story: { asA: "user" }, scenarios: [] }), /As a user/);
});

test("the tool's own Then lines describe something anyone can check", () => {
  const vague = /^(Then|And) (it is accepted|it happens only once|the user can|.* still works)$/m;
  const rules = [...SAMPLES.map((x) => x.rules), "Refunds are allowed within 30 days\nAttach up to 5 files\nUp to 10 items per order\nIf the account is locked, show an error"].join("\n");
  for (const st of [story, refund, { asA: "", iWant: "", soThat: "" }]) {
    for (const sc of C.generate(st, rules)) assert.doesNotMatch(sc.steps, vague, sc.title);
  }
  const happy = gen("")[0];
  assert.deepEqual(thenOf(happy), ["Then the order is placed", "And a confirmation is shown", "And the goal is met: I get my items delivered"]);
  assert.match(find(gen(""), /twice/).steps, /Then it is saved only once and no duplicate is created/);
  // A verb with nothing to check keeps the old wording.
  assert.match(C.generate({ asA: "customer", iWant: "to see my order history" }, "")[0].steps, /Then the customer can see their order history/);
});

// ---------------------------------------------------------------------------
// A whole story pasted into one field

test("parseStoryText splits a pasted story into its three parts", () => {
  assert.deepEqual(C.parseStoryText("As a customer, I want to request a refund, so that I get my money back."),
    { id: "", asA: "customer", iWant: "to request a refund", soThat: "I get my money back", rest: "" });
  assert.deepEqual(C.parseStoryText("PROJ-12: As an admin I need to lock accounts"), { id: "PROJ-12", asA: "admin", iWant: "to lock accounts", soThat: "", rest: "" });
  // Notes to Stories numbers its stories S-1, S-2 …: a one-letter key.
  assert.deepEqual(C.parseStoryText("S-1: As a customer, I want to start a return."), { id: "S-1", asA: "customer", iWant: "to start a return", soThat: "", rest: "" });
  const multi = C.parseStoryText("As a customer\nI want to place an order\nso that I get my items\n\nAcceptance criteria:\n- Orders over $500 need approval\n- The address is required");
  assert.deepEqual([multi.asA, multi.iWant, multi.soThat], ["customer", "to place an order", "I get my items"]);
  assert.equal(multi.rest, "- Orders over $500 need approval\n- The address is required");
  for (const text of ["customer", "to place an order", "Orders over $500 need approval", "", null]) assert.equal(C.parseStoryText(text), null, String(text));
});

// ---------------------------------------------------------------------------
// Finding the field a check is about

test("vagueReport says which field to go to", () => {
  const r = C.vagueReport({ story: { asA: "user", iWant: "a quick search", soThat: "it is fast" }, rules: "ok\n\n- results are relevant", scenarios: [{ title: "Works properly", steps: "Given a\nWhen b\nThen it is quick" }] });
  assert.deepEqual(r.map((v) => [v.where, v.word, v.target]), [
    ["the story", "quick", { story: "iWant" }], ["the story", "fast", { story: "soThat" }],
    ["rule 2", "relevant", { rule: 1 }],
    ["scenario 1", "properly", { scenario: 0, part: "title" }], ["scenario 1", "quick", { scenario: 0, part: "steps" }],
  ]);
});

test("ruleLineRanges and wordRange find a rule's line and the word in it", () => {
  const text = "ok\n\n- results are relevant\n  \nfast one";
  const lines = C.ruleLineRanges(text);
  assert.equal(lines.length, 3);
  assert.equal(text.slice(lines[1].start, lines[1].end), "- results are relevant");
  const w = C.wordRange(text, "relevant", lines[1].start, lines[1].end);
  assert.equal(text.slice(w.start, w.end), "relevant");
  assert.equal(C.wordRange(text, "fast", lines[1].start, lines[1].end), null);
  assert.equal(C.wordRange("Breakfast is FAST", "fast").start, 13);
});

test("badStepRange selects the first line without a keyword", () => {
  const steps = "Given a\n  the user clicks  \nThen b";
  const r = C.badStepRange(steps);
  assert.equal(steps.slice(r.start, r.end), "the user clicks");
  assert.equal(C.badStepRange("Given a\nWhen b\nThen c"), null);
});

// ---------------------------------------------------------------------------
// Copy formatted

test("toHTML has headings, a list per scenario and bold keywords", () => {
  const html = C.toHTML(work);
  assert.match(html, /^<h2>Place an order<\/h2>\n<p>As a customer<br>I want to place an order<br>So that I get my items delivered<\/p>\n<h3>Acceptance criteria<\/h3>/);
  assert.match(html, /<h4>AC-1: Happy<\/h4>\n<ul>\n<li><strong>Given<\/strong> a<\/li>\n<li><strong>And<\/strong> b<\/li>\n<li><strong>When<\/strong> c<\/li>\n<li><strong>Then<\/strong> d<\/li>\n<\/ul>/);
  assert.match(html, /<h4>AC-2: Untitled scenario<\/h4>/);
});

test("toHTML escapes everything typed, so nothing becomes markup", () => {
  const html = C.toHTML({ story: { asA: "<b>boss</b>", iWant: "to \"quote\" & 'cite'", soThat: "" }, scenarios: [{ title: "<img src=x onerror=alert(1)>", steps: "Given <script>x</script>\nnot a keyword <i>" }] });
  assert.doesNotMatch(html, /<script|<img|<b>|<i>/);
  assert.match(html, /&lt;b&gt;boss&lt;\/b&gt;/);
  assert.match(html, /to &quot;quote&quot; &amp; &#39;cite&#39;/);
  assert.match(html, /<li><strong>Given<\/strong> &lt;script&gt;x&lt;\/script&gt;<\/li>/);
  assert.match(html, /<li>not a keyword &lt;i&gt;<\/li>/);
  assert.equal(C.escapeHtml(null), "");
});

test("toPlainText is readable text with one scenario per block", () => {
  assert.equal(C.toPlainText(work), "Place an order\n\nAs a customer\nI want to place an order\nSo that I get my items delivered\n\nAcceptance criteria\n\nAC-1: Happy\nGiven a\nAnd b\nWhen c\nThen d\n\nAC-2: Untitled scenario\nGiven x\nWhen y\nThen z\n");
});

// ---------------------------------------------------------------------------
// Vague words

test("findVague finds whole words only, case-insensitively", () => {
  assert.deepEqual(C.findVague("It must be FAST and user-friendly").map((v) => v.word), ["fast", "user-friendly"]);
  assert.deepEqual(C.findVague("breakfast handles friendly"), []);
  assert.deepEqual(C.findVague("apples, pears etc."), [{ word: "etc", suggestion: "List every case instead of etc." }]);
  assert.deepEqual(C.findVague(""), []);
});

test("every vague word has a suggestion", () => {
  for (const [word, suggestion] of C.VAGUE) {
    assert.ok(word && suggestion.endsWith(".") || suggestion.endsWith("?"), word);
    assert.equal(C.findVague(`it is ${word} here`)[0].word, word);
  }
});

test("vagueReport says where each vague word is", () => {
  const r = C.vagueReport({ story: { asA: "user", iWant: "a quick search", soThat: "" }, rules: "ok\nresults are relevant", scenarios: [{ title: "x", steps: "Then it works properly" }] });
  assert.deepEqual(r.map((v) => [v.where, v.word]), [["the story", "quick"], ["rule 2", "relevant"], ["scenario 1", "properly"]]);
});

test("each sample has a vague word for the checks to find", () => {
  for (const s of SAMPLES) assert.ok(C.vagueReport({ story: s.story, rules: s.rules, scenarios: [] }).length > 0, s.id);
});

// ---------------------------------------------------------------------------
// Checking steps

test("checkSteps passes a good scenario", () => {
  assert.deepEqual(C.checkSteps("Given a\nAnd b\nWhen c\nThen d\nBut e"), []);
  assert.deepEqual(C.checkSteps("given a\nwhen c\nthen d"), []);
});

test("checkSteps reports missing parts, bad lines, order and two Whens", () => {
  assert.deepEqual(C.checkSteps(""), ["It has no steps yet."]);
  const p = C.checkSteps("Given a\nWhen b\nWhen c");
  assert.ok(p.some((x) => /Then line/.test(x)));
  assert.ok(p.some((x) => /more than one When/.test(x)));
  assert.ok(C.checkSteps("Given a\nthe user clicks\nThen b").some((x) => /“the user clicks”/.test(x)));
  assert.ok(C.checkSteps("Then a\nWhen b\nGiven c").some((x) => /order/.test(x)));
});

// ---------------------------------------------------------------------------
// Exports


test("toMarkdown has the title, story and numbered criteria with bold keywords", () => {
  const md = C.toMarkdown(work);
  assert.match(md, /^# Place an order\n\nAs a customer  \nI want to place an order  \nSo that I get my items delivered  \n\n## Acceptance criteria\n/);
  assert.match(md, /### AC-1: Happy\n\n- \*\*Given\*\* a\n- \*\*And\*\* b\n- \*\*When\*\* c\n- \*\*Then\*\* d/);
  assert.match(md, /### AC-2: Untitled scenario/);
  assert.ok(md.endsWith("\n") && !md.endsWith("\n\n"));
});

test("toGherkin is a valid-looking feature file", () => {
  const g = C.toGherkin(work);
  assert.equal(g, "Feature: Place an order\n  As a customer\n  I want to place an order\n  So that I get my items delivered\n\n  Scenario: AC-1 Happy\n    Given a\n    And b\n    When c\n    Then d\n\n  Scenario: AC-2 Untitled scenario\n    Given x\n    When y\n    Then z\n");
});

test("toGherkin adds an before a vowel role and skips empty story parts", () => {
  assert.match(C.toGherkin({ story: { asA: "admin" }, scenarios: [] }), /^Feature: New feature\n  As an admin\n$/);
});

test("toCSV splits steps into Given, When and Then columns", () => {
  const csv = C.toCSV(work);
  const lines = csv.split("\r\n");
  assert.equal(lines[0], "ID,Scenario,Type,Given,When,Then");
  assert.equal(lines[1], 'AC-1,Happy,Happy path,"a\nAnd b",c,d');
  assert.ok(csv.includes('And b",c,d'));
  assert.ok(csv.endsWith("\r\n"));
});

test("csvCell quotes and guards against spreadsheet formulas", () => {
  assert.equal(C.csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(C.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(C.csvCell("-1"), "'-1");
  assert.equal(C.csvCell(null), "");
});

// ---------------------------------------------------------------------------
// The page

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const JSON_LD = /<script type="application\/ld\+json">[\s\S]*?<\/script>/g;
const SITE_URL = /^https:\/\/(avinashba\.com\/|github\.com\/avinashbap\/|avinashbap\.github\.io\/|www\.linkedin\.com\/in\/avinash-palakurthy\/$)/;
const urls = (text) => (text.match(/https?:\/\/[^\s"'<>)]+/g) || []).filter((u) => u !== "http://www.w3.org/2000/svg");

test("the logic makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => { throw new Error("network used"); };
  try {
    for (const s of SAMPLES) {
      const w = { story: s.story, rules: s.rules, scenarios: C.generate(s.story, s.rules) };
      C.toMarkdown(w); C.toGherkin(w); C.toCSV(w); C.vagueReport(w);
    }
  } finally {
    global.fetch = original;
  }
});

test("the page code uses no unsafe HTML APIs or network calls, and links only to this site", () => {
  const files = ["index.html", "styles.css", ...fs.readdirSync(path.join(root, "src")).map((f) => `src/${f}`)];
  const banned = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|style="|\son[a-z]+="/;
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), "utf8");
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, banned, f);
    const data = (text.match(JSON_LD) || []).join("\n");
    for (const url of urls(text.replace(JSON_LD, ""))) assert.match(url, SITE_URL, `${f}: ${url}`);
    for (const url of urls(data)) assert.ok(SITE_URL.test(url) || url === "https://schema.org", `${f}: ${url}`);
  }
});

test("the page has the content security policy and only classic scripts", () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self';[^"]*connect-src 'none'; form-action 'none'/);
  for (const tag of html.match(/<script\b[^>]*>/g)) assert.ok(/\ssrc="(?:src|\.\.\/shared)\/[\w-]+\.js"/.test(tag) || tag === '<script type="application/ld+json">', tag);
  const blocks = html.match(JSON_LD);
  assert.equal(blocks.length, 1);
  assert.equal(JSON.parse(blocks[0].replace(/^<script[^>]*>|<\/script>$/g, "")).name, "Acceptance Criteria Generator");
  assert.match(html, /<script src="\.\.\/shared\/handoff\.js"><\/script>\s*<script src="\.\.\/shared\/backlog\.js"><\/script>\s*<script src="src\/criteria\.js"><\/script>\s*<script src="src\/samples\.js"><\/script>\s*<script src="src\/storage\.js"><\/script>\s*<script src="src\/app\.js"><\/script>/);
  for (const marker of ["share", "fonts", "site-bar", "more-tools"]) {
    assert.ok(html.includes(`<!-- ${marker}:start -->`) && html.includes(`<!-- ${marker}:end -->`), marker);
  }
  assert.doesNotMatch(html, /decision-table-builder\/LICENSE|og:url" content="https:\/\/avinashba\.com\/apps\/decision/);
});

test("the page has the three how-to steps, the note and one Start over in the toolbar", () => {
  const howTo = (html.match(/<ol class="how-to" aria-label="How to use it">([\s\S]*?)<\/ol>/) || [])[1];
  assert.equal((howTo.match(/<li><strong>[^<]+\.<\/strong> [^<]+\.<\/li>/g) || []).length, 3);
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.ok(main.indexOf('id="state-note"') < main.indexOf('class="block"'));
  assert.match(main, /<div class="state-note" id="state-note" role="status">\s*<p id="state-note-text">This is an example, so you can see how it works\. Start over to clear it and use your own\.<\/p>\s*<button type="button" id="state-note-reset">Start over<\/button>/);
  assert.equal((main.match(/id="start-over">Start over</g) || []).length, 1);
});

test("every form field has a label", () => {
  for (const id of [...html.matchAll(/<(?:input|textarea|select)[^>]*\sid="([\w-]+)"/g)].map((m) => m[1])) {
    assert.ok(html.includes(`for="${id}"`), id);
  }
});

test("buttons with words on them have a spoken name that starts with those words", () => {
  const app = fs.readFileSync(path.join(root, "src", "app.js"), "utf8");
  const found = [...app.matchAll(/button\("([^"]+)", \{ "aria-label": `([^`]*)`/g)];
  assert.ok(found.length >= 3);
  for (const [, text, label] of found) assert.ok(label.startsWith(text), `"${label}" should start with "${text}"`);
});

test("the page has Back to my work in the note and Copy formatted next to Copy", () => {
  const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  assert.match(main, /<button type="button" id="state-note-reset">Start over<\/button>\s*<button type="button" id="state-note-back" hidden>Back to my work<\/button>/);
  assert.match(main, /<button type="button" id="copy">Copy<\/button>\s*<button type="button" id="copy-formatted">Copy formatted<\/button>/);
});

test("the page code adds the Excel marker to CSV downloads only, and copies formatting with a plain-text fallback", () => {
  const app = fs.readFileSync(path.join(root, "src", "app.js"), "utf8");
  assert.match(app, /csv: \{ ext: "csv", type: "text\/csv", make: C\.toCSV, bom: "\\uFEFF" \}/);
  assert.match(app, /new Blob\(\[\(f\.bom \|\| ""\) \+ text\], \{ type: `\$\{f\.type\};charset=utf-8` \}\)/);
  assert.doesNotMatch(app.slice(app.indexOf('$("copy").addEventListener'), app.indexOf('$("copy-formatted")')), /bom|uFEFF/);
  assert.match(app, /new window\.ClipboardItem\(\{ "text\/html": [\s\S]+?"text\/plain": /);
  assert.match(app, /Copied as plain text; your browser can't copy formatting\./);
  assert.match(app, /"Copied"/);
  assert.match(app, /This example is now your work\. Your earlier work is kept: Undo brings it back\./);
});

test("the side where a rule doesn't apply says what doesn't happen", () => {
  const cond = genFor("If the customer is a member, they get free shipping");
  const not = cond.find((x) => /^Not:/.test(x.title));
  assert.match(not.steps, /Then they do not get free shipping/);
  const fee = genFor("If the order is late, a fee is charged");
  assert.match(fee.find((x) => /^Not:/.test(x.title)).steps, /Then a fee is not charged/);
  // An outcome we can't turn round keeps naming the rule.
  const odd = genFor("If the basket is empty, show a hint");
  assert.match(odd.find((x) => /^Not:/.test(x.title)).steps, /Then this rule does not apply \(no “show a hint”\)/);
});
