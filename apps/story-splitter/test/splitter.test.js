// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../src/splitter.js");
const { SAMPLES } = require("../src/samples.js");

const input = (story, criteria = "", notes = "", title = "") => ({ title, story, criteria, notes });
const ctx = (story, criteria, notes, title) => S.context(input(story, criteria, notes, title));
const patterns = (r) => r.proposals.map((p) => p.pattern);

// ---------------------------------------------------------------------------
// Reading the story

test("parseStory reads As a / I want / so that", () => {
  const p = S.parseStory("As a shopper, I want to pay online, so that I save time.");
  assert.deepEqual(p, { ok: true, role: "shopper", want: "to pay online", soThat: "I save time" });
});

test("parseStory handles an, no comma, and no so that", () => {
  const p = S.parseStory("As an admin I want to see reports");
  assert.equal(p.ok, true);
  assert.equal(p.role, "admin");
  assert.equal(p.want, "to see reports");
  assert.equal(p.soThat, "");
});

test("parseStory handles 'I need' and line breaks", () => {
  const p = S.parseStory("As a nurse,\nI need to book a room\nso that patients are seen.");
  assert.equal(p.role, "nurse");
  assert.equal(p.want, "to book a room");
  assert.equal(p.soThat, "patients are seen");
});

test("parseStory falls back to user for free text", () => {
  const p = S.parseStory("Let people pay for orders.");
  assert.equal(p.ok, false);
  assert.equal(p.role, "user");
  assert.equal(p.want, "Let people pay for orders");
});

test("splitLines removes bullets, numbers and blanks", () => {
  assert.deepEqual(S.splitLines("- one\n* two\n\n3. three\n4) four\n[ ] five"), ["one", "two", "three", "four", "five"]);
});

test("isGherkin needs both Given and Then lines", () => {
  assert.equal(S.isGherkin(["Given a basket", "When I pay", "Then I get an email"]), true);
  assert.equal(S.isGherkin(["When I pay, I get an email"]), false);
});

test("article picks a or an", () => {
  assert.equal(S.article("admin"), "an");
  assert.equal(S.article("shopper"), "a");
  assert.equal(S.article("user"), "a");
});

test("story builds the sentence with and without so that", () => {
  assert.equal(S.story("admin", "to log in", "I can work"), "As an admin, I want to log in, so that I can work.");
  assert.equal(S.story("", "to log in", ""), "As a user, I want to log in.");
});

// ---------------------------------------------------------------------------
// Workflow

test("workflow splits on then", () => {
  const out = S.detectWorkflow(ctx("As a shopper, I want to choose a slot, then pay, then get a reminder, so that I don't forget."));
  assert.equal(out.length, 3);
  assert.equal(out[0].text, "As a shopper, I want to choose a slot, so that I don't forget.");
  assert.equal(out[1].text, "As a shopper, I want to pay, so that I don't forget.");
  assert.match(out[0].why, /Step 1 of 3/);
});

test("workflow splits on first, next and finally", () => {
  const out = S.detectWorkflow(ctx("As a manager, I want to first upload the file, next check it and finally publish it"));
  assert.deepEqual(out.map((x) => x.source), ["upload the file", "check it", "publish it"]);
});

test("workflow reads 'after X, Y' as two steps in order", () => {
  const out = S.detectWorkflow(ctx("As a guest, I want after I book, to get a confirmation"));
  assert.equal(out.length, 2);
  assert.equal(out[0].source, "I book");
});

test("workflow finds nothing in a single step", () => {
  assert.deepEqual(S.detectWorkflow(ctx("As a user, I want to log in")), []);
});

test("workflow keeps the want's shape when it doesn't start with to", () => {
  const out = S.detectWorkflow(ctx("As a user, I want a draft, then a final copy"));
  assert.equal(out[1].text, "As a user, I want a final copy.");
});

// ---------------------------------------------------------------------------
// Business rules

test("rules: each if / when / unless line becomes a story", () => {
  const out = S.detectRules(ctx("As a clerk, I want to approve refunds", "If the refund is over 100, a manager approves it.\nRefunds are logged.\nUnless the item is damaged, it must be returned first."));
  assert.equal(out.length, 2);
  assert.match(out[0].text, /handle this case: if the refund is over 100/);
});

test("rules: customer types become the role when the role is a customer", () => {
  const out = S.detectRules(ctx("As a shopper, I want to check out", "Guest shoppers can check out.\nReturning customers see saved cards."));
  assert.deepEqual(out.map((x) => x.text), [
    "As a guest shopper, I want to check out.",
    "As a returning customer, I want to check out.",
  ]);
});

test("rules: customer types stay as 'work for' when the role is staff", () => {
  const out = S.detectRules(ctx("As a support agent, I want to manage accounts", "Business accounts need a company number.", "", "Accounts"));
  assert.equal(out.length, 1);
  assert.match(out[0].text, /^As a support agent, I want accounts to work for business accounts/);
});

test("rules: a type is listed only once", () => {
  const out = S.detectRules(ctx("As a shopper, I want to check out", "Guest shoppers pay.\nGuest shoppers get an email."));
  assert.equal(out.length, 1);
});

test("rules: Given/When/Then criteria are not read as rules", () => {
  const out = S.detectRules(ctx("As a user, I want to log in", "Given I have an account\nWhen I sign in\nThen I see my page"));
  assert.deepEqual(out, []);
});

test("rules: error lines are left to the simple case pattern", () => {
  const out = S.detectRules(ctx("As a user, I want to pay", "If the payment fails, I can retry."));
  assert.deepEqual(out, []);
});

// ---------------------------------------------------------------------------
// Data variations

test("data: a list of three becomes three stories, first one first", () => {
  const out = S.detectData(ctx("As a shopper, I want to pay by card, gift voucher or bank transfer", "", "", "Payment"));
  assert.deepEqual(out.map((x) => x.source !== "" && x.text), [
    "As a shopper, I want payment with card only, to start with.",
    "As a shopper, I want payment to also support gift voucher.",
    "As a shopper, I want payment to also support bank transfer.",
  ]);
  assert.match(out[0].why, /lists 3 options/);
});

test("data: two items joined by or", () => {
  const out = S.detectData(ctx("As an agent, I want to search", "I can search by name or postcode."));
  assert.equal(out.length, 2);
  assert.match(out[1].text, /also support postcode/);
});

test("data: two items joined by and are not a list", () => {
  assert.deepEqual(S.detectData(ctx("As a user, I want to sign in and see my page")), []);
});

test("data: lists of channels are left to the interface pattern", () => {
  assert.deepEqual(S.detectData(ctx("As a user, I want alerts by email, SMS or text message")), []);
});

test("data: the same list is not repeated", () => {
  const out = S.detectData(ctx("As a user, I want to export to PDF, Word or CSV", "Export to PDF, Word or CSV works."));
  assert.equal(out.length, 3);
});

// ---------------------------------------------------------------------------
// CRUD

test("crud: manage becomes add, view, change and remove", () => {
  const out = S.detectCrud(ctx("As an admin, I want to manage user accounts, so that access is right."));
  assert.deepEqual(out.map((x) => x.id), ["crud:create", "crud:view", "crud:update", "crud:delete"]);
  assert.equal(out[0].text, "As an admin, I want to add user accounts, so that access is right.");
  assert.match(out[0].why, /Manage/);
});

test("crud: quotes the line that names an operation", () => {
  const out = S.detectCrud(ctx("As an admin, I want to manage products", "I can delete a product."));
  assert.match(out[3].why, /I can delete a product/);
});

test("crud: two explicit operations are enough without manage", () => {
  const out = S.detectCrud(ctx("As a user, I want to add notes and edit them", "", "", "Notes"));
  assert.deepEqual(out.map((x) => x.id), ["crud:create", "crud:update"]);
});

test("crud: one operation alone is not a split", () => {
  assert.deepEqual(S.detectCrud(ctx("As a user, I want to view my orders")), []);
});

// ---------------------------------------------------------------------------
// Interface

test("interface: two or more channels become one story each", () => {
  const out = S.detectInterface(ctx("As a patient, I want reminders", "", "It works on the website and in the Android app, with a text message too.", "Reminders"));
  assert.deepEqual(out.map((x) => x.id), ["interface:web", "interface:mobile", "interface:text"]);
  assert.match(out[0].text, /reminders on the website/);
});

test("interface: one channel is not a split", () => {
  assert.deepEqual(S.detectInterface(ctx("As a user, I want an email receipt")), []);
});

test("interface: channels that say how a confirmation is sent are not interfaces", () => {
  const out = S.detectInterface(ctx("As a shopper, I want online checkout", "I get a confirmation by email and by text message.", "", "Online checkout"));
  assert.deepEqual(out, []);
  assert.ok(!out.some((x) => /online checkout by email/.test(x.text)));
});

test("interface: notice channels are ignored but real channels still count", () => {
  const out = S.detectInterface(ctx("As a shopper, I want online checkout", "I get a confirmation by email and by text message.", "It must work on the website and on mobile.", "Online checkout"));
  assert.deepEqual(out.map((x) => x.id), ["interface:web", "interface:mobile"]);
});

test("withoutNoticeChannels drops channels after or just before a notice word only", () => {
  assert.equal(S.withoutNoticeChannels("I get a confirmation by email and by text message."), "I get a confirmation.");
  assert.equal(S.withoutNoticeChannels("Send a reminder by email, SMS or push."), "Send a reminder.");
  assert.equal(S.withoutNoticeChannels("A receipt is sent by email."), "A receipt.");
  assert.equal(S.withoutNoticeChannels("I get an email receipt"), "I get an receipt");
  assert.equal(S.withoutNoticeChannels("A text message reminder goes out"), "A reminder goes out");
  assert.equal(S.withoutNoticeChannels("An alert on the website, then a notification via SMS"), "An alert, then a notification");
  // A new clause after "and" is not part of the notice.
  assert.equal(S.withoutNoticeChannels("I get a confirmation by email and the website shows the order"), "I get a confirmation and the website shows the order");
  // "Text message" on its own is a channel, not a notice.
  assert.equal(S.withoutNoticeChannels("Send a text message to the customer"), "Send a text message to the customer");
  assert.equal(S.withoutNoticeChannels("It works on the website, with a text message too."), "It works on the website, with a text message too.");
});

// ---------------------------------------------------------------------------
// Simple case first

test("simple: error lines give a happy path plus one story each", () => {
  const out = S.detectSimple(ctx("As a user, I want to upload a file", "The file is saved.\nIf the file is invalid, I see why.\nDuplicate files are refused."));
  assert.equal(out.length, 3);
  assert.equal(out[0].id, "simple:happy-path");
  assert.match(out[1].text, /cope when something goes wrong: if the file is invalid/);
});

test("simple: many criteria suggest the happy path", () => {
  const out = S.detectSimple(ctx("As a user, I want a report", "a\nb\nc\nd\ne\nf"));
  assert.equal(out.length, 1);
  assert.match(out[0].why, /6 acceptance criteria/);
});

test("simple: a small clean story gives nothing", () => {
  assert.deepEqual(S.detectSimple(ctx("As a user, I want a report", "It shows totals.")), []);
});

// ---------------------------------------------------------------------------
// Performance

test("performance: speed words are deferred to one later story", () => {
  const out = S.detectPerformance(ctx("As a user, I want fast search", "Results show within 2 seconds."));
  assert.equal(out.length, 1);
  assert.match(out[0].text, /stay fast under real load/);
  assert.match(out[0].why, /later/);
});

test("performance: the so-that part is not scanned", () => {
  assert.deepEqual(S.detectPerformance(ctx("As a user, I want to log in, so that I get help quickly")), []);
});

test("performance: at scale and thousands count", () => {
  assert.equal(S.detectPerformance(ctx("As a user, I want imports", "It works at scale.")).length, 1);
  assert.equal(S.detectPerformance(ctx("As a user, I want imports", "Thousands of rows load.")).length, 1);
});

// ---------------------------------------------------------------------------
// suggest

test("suggest: empty story gives nothing", () => {
  assert.deepEqual(S.suggest(input("")).proposals, []);
});

test("suggest: a small story finds no patterns", () => {
  const r = S.suggest(input("As a user, I want to log in, so that I see my orders."));
  assert.deepEqual(r.found, []);
});

test("suggest: proposals come in pattern order with unique ids", () => {
  const r = S.suggest(SAMPLES[0].work.input);
  const order = patterns(r).map((p) => S.ORDER.indexOf(p));
  assert.deepEqual(order, order.slice().sort((a, b) => a - b));
  assert.equal(new Set(r.proposals.map((p) => p.id)).size, r.proposals.length);
});

test("suggest: ids are stable when unrelated text changes", () => {
  const a = S.suggest(input("As an admin, I want to manage users")).proposals.map((p) => p.id);
  const b = S.suggest(input("As an admin, I want to manage users", "", "Some notes.")).proposals.map((p) => p.id);
  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// Value warnings

test("valueWarning flags technical layers", () => {
  assert.match(S.valueWarning("Build the database table for account history"), /technical layer/);
  assert.match(S.valueWarning("Create the API endpoint for orders"), /technical layer/);
});

test("valueWarning flags activities and short or empty text", () => {
  assert.match(S.valueWarning("Design the checkout screens for the shop"), /activity/);
  assert.match(S.valueWarning("Payments"), /too short/);
  assert.match(S.valueWarning("  "), /empty/);
});

test("valueWarning flags text with no who and no why", () => {
  assert.match(S.valueWarning("Show the order total on the page"), /who it's for/);
});

test("valueWarning accepts a proper story", () => {
  assert.equal(S.valueWarning("As a shopper, I want to pay by card, so that I get my order."), null);
  assert.equal(S.valueWarning("As an admin, I want the database to keep history, so that I can audit changes."), null);
});

// ---------------------------------------------------------------------------
// Work: edits, keep, own stories

test("resolve applies edits and keeps them through other changes", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users") });
  w = S.editText(w, "crud:view", "As an admin, I want to search users, so that I find them.");
  w.input.notes = "More notes.";
  const x = S.resolve(w).items.find((i) => i.id === "crud:view");
  assert.equal(x.text, "As an admin, I want to search users, so that I find them.");
  assert.equal(x.edited, true);
});

test("resetEdit goes back to the suggestion", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users") });
  w = S.editText(w, "crud:view", "changed text here please");
  w = S.resetEdit(w, "crud:view");
  const x = S.resolve(w).items.find((i) => i.id === "crud:view");
  assert.equal(x.text, x.suggested);
  assert.equal(x.edited, false);
  assert.deepEqual(w.edits, {});
});

test("setKeep drops and keeps a proposal", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users") });
  w = S.setKeep(w, "crud:delete", false);
  assert.equal(S.resolve(w).items.find((i) => i.id === "crud:delete").keep, false);
  w = S.setKeep(w, "crud:delete", true);
  assert.equal(S.resolve(w).items.find((i) => i.id === "crud:delete").keep, true);
  assert.deepEqual(w.edits, {});
});

test("own stories: add, edit, drop and remove", () => {
  let w = S.blankWork();
  w = S.addCustom(w, "As a user, I want a thing");
  w = S.addCustom(w, "");
  assert.deepEqual(w.custom.map((c) => c.id), ["c1", "c2"]);
  w = S.editText(w, "c2", "Set up the server");
  w = S.setKeep(w, "c1", false);
  const items = S.resolve(w).items;
  assert.equal(items[0].keep, false);
  assert.match(items[1].warning, /technical layer/);
  w = S.removeCustom(w, "c1");
  assert.deepEqual(w.custom.map((c) => c.id), ["c2"]);
  assert.equal(S.addCustom(w).custom[1].id, "c3");
});

// Edits when the original story changes

const CHECKOUT = "As a shopper, I want to review my basket, then enter my delivery address, then pay by card";
const MY_TEXT = "As a shopper, I want to type my address once, so that delivery is right.";

test("an edit follows its suggestion by pattern and position when the story text changes", () => {
  let w = S.normalize({ input: input(CHECKOUT) });
  w = S.editText(w, "workflow:1-enter-my-delivery-address", MY_TEXT);
  assert.equal(w.edits["workflow:1-enter-my-delivery-address"].pos, 1);
  w.input.story = CHECKOUT.replace("enter my delivery address", "enter my address");
  const items = S.resolve(w).items;
  assert.equal(items.length, 3);
  assert.equal(items[1].id, "workflow:1-enter-my-address");
  assert.equal(items[1].text, MY_TEXT);
  assert.equal(items[1].edited, true);
  assert.ok(!items.some((x) => x.keptEdit));
});

test("a drop follows its suggestion by position too", () => {
  let w = S.normalize({ input: input(CHECKOUT) });
  w = S.setKeep(w, "workflow:2-pay-by-card", false);
  w.input.story = CHECKOUT.replace("pay by card", "pay by card online");
  const x = S.resolve(w).items.find((i) => i.id === "workflow:2-pay-by-card-online");
  assert.equal(x.keep, false);
});

test("editing a suggestion found by position moves the edit to its new id", () => {
  let w = S.normalize({ input: input(CHECKOUT) });
  w = S.editText(w, "workflow:1-enter-my-delivery-address", MY_TEXT);
  w.input.story = CHECKOUT.replace("enter my delivery address", "enter my address");
  w = S.editText(w, "workflow:1-enter-my-address", `${MY_TEXT} Again.`);
  assert.deepEqual(Object.keys(w.edits), ["workflow:1-enter-my-address"]);
  const items = S.resolve(w).items;
  assert.equal(items.length, 3);
  assert.equal(items[1].text, `${MY_TEXT} Again.`);
  w = S.resetEdit(w, "workflow:1-enter-my-address");
  assert.deepEqual(w.edits, {});
});

test("an edit with no suggestion left is kept as your own story", () => {
  let w = S.normalize({ input: input(CHECKOUT) });
  w = S.editText(w, "workflow:1-enter-my-delivery-address", MY_TEXT);
  w.input.story = "As a shopper, I want to pay for my order";
  const items = S.resolve(w).items;
  const kept = items.find((x) => x.keptEdit);
  assert.ok(kept);
  assert.equal(kept.text, MY_TEXT);
  assert.equal(kept.custom, true);
  assert.equal(kept.pattern, "custom");
  assert.match(kept.why, /^Kept your edited version/i);
  assert.match(S.toMarkdown(w), /type my address once/);
  // It can be dropped, edited and removed like any of your own stories.
  w = S.setKeep(w, kept.id, false);
  assert.equal(S.resolve(w).items.find((x) => x.keptEdit).keep, false);
  w = S.editText(w, kept.id, "As a shopper, I want my address saved, so that I type it once.");
  assert.match(S.resolve(w).items.find((x) => x.keptEdit).text, /address saved/);
  w = S.removeCustom(w, kept.id);
  assert.deepEqual(w.edits, {});
  assert.ok(!S.resolve(w).items.some((x) => x.keptEdit));
});

test("a kept edit goes back to its suggestion when the story text comes back", () => {
  let w = S.normalize({ input: input(CHECKOUT) });
  w = S.editText(w, "workflow:1-enter-my-delivery-address", MY_TEXT);
  w.input.story = "As a shopper, I want to pay";
  assert.ok(S.resolve(w).items.some((x) => x.keptEdit));
  w.input.story = CHECKOUT;
  const items = S.resolve(w).items;
  assert.ok(!items.some((x) => x.keptEdit));
  assert.equal(items[1].text, MY_TEXT);
});

test("typing the suggestion back in leaves no edit behind", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users") });
  const view = S.resolve(w).items.find((i) => i.id === "crud:view");
  w = S.editText(w, "crud:view", "something else here");
  w = S.editText(w, "crud:view", view.suggested);
  assert.deepEqual(w.edits, {});
});

test("normalize keeps a valid position and drops a bad one", () => {
  const w = S.normalize({ input: input("x"), edits: { "a:b": { text: "t", pos: 2 }, "a:c": { text: "t", pos: -1 }, "a:d": { pos: 3 } } });
  assert.deepEqual(w.edits, { "a:b": { text: "t", pos: 2 }, "a:c": { text: "t" } });
});

test("own stories are capped", () => {
  let w = S.blankWork();
  for (let i = 0; i < S.MAX_CUSTOM + 5; i++) w = S.addCustom(w, "x");
  assert.equal(w.custom.length, S.MAX_CUSTOM);
});

test("normalize cleans bad input", () => {
  const w = S.normalize({ input: { title: 5, story: null }, edits: { a: { text: 3, keep: "no" }, b: "x", c: { keep: false } }, custom: [null, { id: "zz", text: "t" }] });
  assert.deepEqual(w.input, { title: "5", id: "", story: "", criteria: "", notes: "" });
  assert.deepEqual(w.edits, { c: { keep: false } });
  assert.deepEqual(w.custom, [{ id: "c1", text: "t", keep: true }]);
  assert.deepEqual(S.normalize(null), S.blankWork());
});

test("summaryLine counts stories, patterns and warnings", () => {
  const r = S.resolve(SAMPLES[1].work);
  assert.match(S.summaryLine(r), /^\d+ stories from 3 patterns\. Keeping \d+\. 1 kept story may not give value alone\.$/);
  assert.equal(S.summaryLine(S.resolve(S.blankWork())), "");
});

// ---------------------------------------------------------------------------
// Exports

test("toMarkdown lists the original, kept and dropped stories", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users", "- Only admins can do it", "", "Users") });
  w = S.setKeep(w, "crud:delete", false);
  const md = S.toMarkdown(w);
  assert.match(md, /^# Users\n/);
  assert.match(md, /> As an admin, I want to manage users/);
  assert.match(md, /### Acceptance criteria\n\n- Only admins can do it/);
  assert.match(md, /## Smaller stories \(3\)/);
  assert.match(md, /1\. As an admin, I want to add users\.\n   - Pattern: Operations/);
  assert.match(md, /## Dropped \(1\)\n\n- As an admin, I want to remove or close users\./);
});

test("toMarkdown escapes Markdown characters and handles empty work", () => {
  const md = S.toMarkdown(S.addCustom(S.blankWork(), "As a user, I want *bold* | pipes"));
  assert.match(md, /\\\*bold\\\* \\\| pipes/);
  assert.match(md, /_No story yet\._/);
});

test("toCSV has a header, numbers kept rows and quotes text", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users, so that access is right") });
  w = S.setKeep(w, "crud:view", false);
  const rows = S.toCSV(w).trim().split("\r\n");
  assert.equal(rows[0], "Order,Story,Pattern,Why,Kept,Warning");
  assert.equal(rows.length, 5);
  assert.match(rows[1], /^1,"As an admin, I want to add users, so that access is right\.",/);
  assert.match(rows[2], /^,.*,No,$/);
  assert.match(rows[3], /^2,/);
});

test("csvCell guards against formulas", () => {
  assert.equal(S.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(S.csvCell('say "hi"'), '"say ""hi"""');
});

test("toHTML builds a table of the kept stories with a header row", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users, so that access is right", "", "", "Users") });
  w = S.setKeep(w, "crud:view", false);
  const html = S.toHTML(w);
  assert.match(html, /^<h2>Users<\/h2>\n<p><strong>Original story:<\/strong> As an admin, I want to manage users/);
  assert.equal((html.match(/<table /g) || []).length, 1);
  assert.equal((html.match(/<th /g) || []).length, 4);
  assert.equal((html.match(/<tr>/g) || []).length, 4);
  assert.match(html, /<td [^>]*>1<\/td><td [^>]*>As an admin, I want to add users, so that access is right\.<\/td>/);
  assert.match(html, /border:1px solid/);
  assert.match(html, /remove or close/);
  assert.ok(!/find and view/.test(html));
});

test("toHTML escapes every piece of text", () => {
  let w = S.addCustom(S.normalize({ input: { title: "<b>T</b> & co", story: "As a user, I want <script>alert(1)</script> \"quoted\" 'single'" } }), "As a user, I want <img src=x onerror=alert(1)>, so that it's safe");
  const html = S.toHTML(w);
  assert.ok(!/<script>|<img|<b>/.test(html));
  assert.match(html, /&lt;b&gt;T&lt;\/b&gt; &amp; co/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &quot;quoted&quot; &#39;single&#39;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.equal(S.htmlEscape(`<&>"'`), "&lt;&amp;&gt;&quot;&#39;");
});

test("toHTML says when nothing is kept, and adds a Warning column only when needed", () => {
  assert.match(S.toHTML(S.blankWork()), /<h2>Story split<\/h2>\n<p>No smaller stories kept\.<\/p>$/);
  const own = S.addCustom(S.blankWork(), "Build the database table for account history");
  assert.match(S.toHTML(own), /<th [^>]*>Warning<\/th>/);
  const fine = S.addCustom(S.blankWork(), "As a user, I want to see my orders, so that I can track them.");
  assert.ok(!/Warning/.test(S.toHTML(fine)));
});

test("toTSV gives tab-separated rows of the kept stories", () => {
  let w = S.normalize({ input: input("As an admin, I want to manage users, so that access is right") });
  w = S.setKeep(w, "crud:view", false);
  const rows = S.toTSV(w).trim().split("\r\n");
  assert.equal(rows[0], "#\tStory\tPattern\tWhy");
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[1].split("\t").slice(0, 3), ["1", "As an admin, I want to add users, so that access is right.", "Operations (create, view, change, remove)"]);
  assert.ok(rows.every((r) => r.split("\t").length === 4));
});

test("toTSV flattens tabs and line breaks and guards formulas", () => {
  const w = S.addCustom(S.blankWork(), "=SUM(A1)\twith a tab\nand a line break, so that it pastes");
  const rows = S.toTSV(w).trim().split("\r\n");
  assert.equal(rows.length, 2);
  const cells = rows[1].split("\t");
  assert.equal(cells.length, 4);
  assert.equal(cells[1], "'=SUM(A1) with a tab and a line break, so that it pastes");
});

// ---------------------------------------------------------------------------
// Samples

test("samples have unique ids and labels", () => {
  assert.equal(new Set(SAMPLES.map((s) => s.id)).size, SAMPLES.length);
  for (const s of SAMPLES) assert.ok(s.label && s.work && s.work.input.story);
});

test("online checkout sample finds six patterns", () => {
  const r = S.suggest(SAMPLES.find((s) => s.id === "online-checkout").work.input);
  assert.deepEqual(r.found, ["workflow", "rules", "data", "interface", "simple", "performance"]);
});

test("online checkout sample: the confirmation channels are not split out as interfaces", () => {
  const items = S.resolve(SAMPLES.find((s) => s.id === "online-checkout").work).items;
  assert.deepEqual(items.filter((x) => x.pattern === "interface").map((x) => x.id), ["interface:web", "interface:mobile"]);
  assert.ok(!items.some((x) => /by email|by text message/.test(x.text)));
});

test("manage customer accounts sample finds operations and warns about its own story", () => {
  const r = S.resolve(SAMPLES.find((s) => s.id === "manage-customer-accounts").work);
  assert.ok(r.found.includes("crud"));
  assert.ok(r.found.includes("rules"));
  const own = r.items.find((x) => x.custom);
  assert.match(own.warning, /technical layer/);
});

test("every sample proposal has a known pattern and a reason", () => {
  for (const s of SAMPLES) {
    for (const x of S.resolve(s.work).items) {
      assert.ok(S.PATTERNS[x.pattern]);
      assert.ok(x.why.length > 10);
      assert.match(x.text, /\S/);
    }
  }
});
