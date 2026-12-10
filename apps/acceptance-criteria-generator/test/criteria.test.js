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
  assert.match(out[0].steps, /Then the customer can place an order\nAnd the goal is met: I get my items delivered$/);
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
  assert.match(under.steps, /does not apply/);
  assert.equal(at.kind, "boundary");
  assert.match(at.steps, /does not apply/);
  assert.match(over.steps, /Then the order needs approval/);
});

test("a minimum length: under is an error, at and over are accepted", () => {
  const out = gen("The new password must be at least 8 characters");
  assert.match(find(out, /7 characters/).steps, /Given the new password is 7 characters long[\s\S]*Then an error message explains the limit/);
  assert.equal(find(out, /7 characters/).kind, "negative");
  assert.match(find(out, /8 characters/).steps, /Then it is accepted/);
  assert.match(find(out, /9 characters/).steps, /Then it is accepted/);
});

test("a maximum without a subject reads naturally", () => {
  const out = gen("Up to 10 items per order");
  assert.ok(titles(out).includes("11 items per order (just over)"));
  assert.match(find(out, /^11 items/).steps, /Given there are 11 items per order/);
  assert.equal(find(out, /^11 items/).kind, "negative");
});

test("something that expires: works at the limit, expires after", () => {
  const out = gen("The reset link expires after 24 hours");
  assert.match(find(out, /24 hours/).steps, /Given 24 hours have passed[\s\S]*Then the reset link still works/);
  assert.match(find(out, /25 hours/).steps, /Then the reset link expires/);
});

test("a date rule gets yesterday, tomorrow and a today question", () => {
  const out = gen("Show an error if the delivery date is in the past");
  const past = find(out, /in the past/);
  assert.equal(past.kind, "negative");
  assert.match(past.steps, /And the delivery date is yesterday[\s\S]*error message[\s\S]*nothing is saved/);
  assert.match(find(out, /is tomorrow/).steps, /Then it is accepted/);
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

const work = { story, rules: "", scenarios: [{ title: "Happy", kind: "happy", steps: "Given a\nAnd b\nWhen c\nThen d" }, { title: "", kind: "edge", steps: "Given x\nWhen y\nThen z" }] };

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
  for (const tag of html.match(/<script\b[^>]*>/g)) assert.ok(/\ssrc="src\/[\w-]+\.js"/.test(tag) || tag === '<script type="application/ld+json">', tag);
  const blocks = html.match(JSON_LD);
  assert.equal(blocks.length, 1);
  assert.equal(JSON.parse(blocks[0].replace(/^<script[^>]*>|<\/script>$/g, "")).name, "Acceptance Criteria Generator");
  assert.match(html, /<script src="src\/criteria\.js"><\/script>\s*<script src="src\/samples\.js"><\/script>\s*<script src="src\/storage\.js"><\/script>\s*<script src="src\/app\.js"><\/script>/);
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
