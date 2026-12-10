// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const N = require("../src/notes.js");
const { SAMPLES } = require("../src/samples.js");

const R = N.DEFAULT_ROLES;
const story = (line, roles = R) => N.makeItem("story", line, roles);

// splitLines
test("splitLines removes bullets, numbers and checkboxes", () => {
  assert.deepEqual(N.splitLines("- a\n* b\n• c\n1. d\n2) e\n[ ] f\n[x] g"), ["a", "b", "c", "d", "e", "f", "g"]);
});
test("splitLines drops blank lines and handles CRLF", () => {
  assert.deepEqual(N.splitLines("one\r\n\r\n   \r\ntwo"), ["one", "two"]);
});
test("splitLines copes with empty or missing input", () => {
  assert.deepEqual(N.splitLines(""), []);
  assert.deepEqual(N.splitLines(undefined), []);
});

// parseRoles
test("parseRoles splits on commas and lines, lowercases and dedupes", () => {
  assert.deepEqual(N.parseRoles("Customer, admin\nCustomer; Manager"), ["customer", "admin", "manager"]);
});
test("parseRoles returns an empty list for blank text", () => {
  assert.deepEqual(N.parseRoles("  ,  "), []);
});

// classifyLine
test("needs, wants, should and must are stories", () => {
  for (const l of ["Customers need to pay online", "Admins want a report", "Users should be able to log in", "It must work offline", "Managers would like a summary"]) {
    assert.equal(N.classifyLine(l), "story", l);
  }
});
test("decided and agreed are decisions", () => {
  assert.equal(N.classifyLine("We decided to keep the old form"), "decision");
  assert.equal(N.classifyLine("Agreed: weekly releases"), "decision");
});
test("name to, Action: and TODO are actions", () => {
  assert.equal(N.classifyLine("Sam to send the minutes"), "action");
  assert.equal(N.classifyLine("Action: book the room"), "action");
  assert.equal(N.classifyLine("TODO check the prices"), "action");
  assert.equal(N.classifyLine("Alex will draft the email"), "action");
});
test("question marks, TBD and not sure are questions", () => {
  assert.equal(N.classifyLine("Who approves refunds?"), "question");
  assert.equal(N.classifyLine("Launch date TBD"), "question");
  assert.equal(N.classifyLine("Not sure about the fee"), "question");
});
test("a question beats a need", () => {
  assert.equal(N.classifyLine("Should admins approve refunds?"), "question");
});
test("an action beats a decision", () => {
  assert.equal(N.classifyLine("Sam to write up what we agreed"), "action");
});
test("a decision beats a need", () => {
  assert.equal(N.classifyLine("Agreed that customers need a receipt"), "decision");
});
test("plain lines are not classified", () => {
  assert.equal(N.classifyLine("Coffee machine is fixed"), null);
  assert.equal(N.classifyLine(""), null);
});
test("lower-case words before 'to' are not owners", () => {
  assert.equal(N.classifyLine("Remember to smile"), null);
});

// detectRole
test("detectRole finds a role and its plural", () => {
  assert.equal(N.detectRole("Customers need it", R), "customer");
  assert.equal(N.detectRole("the admin wants it", R), "admin");
});
test("detectRole picks the role mentioned first", () => {
  assert.equal(N.detectRole("Managers want admins to approve", R), "manager");
});
test("detectRole handles multi-word roles and -y plurals", () => {
  assert.equal(N.detectRole("Support agents need it", ["support agent"]), "support agent");
  assert.equal(N.detectRole("Agencies need it", ["agency"]), "agency");
});
test("detectRole returns empty when no role is named", () => {
  assert.equal(N.detectRole("We need a label", R), "");
});
test("detectRole does not match inside other words", () => {
  assert.equal(N.detectRole("administration needs it", ["admin"]), "");
});

// parseStory
test("parseStory splits role, goal and benefit", () => {
  const s = N.parseStory("Customers need to see the refund status so that they stop calling", R);
  assert.equal(s.role, "customer");
  assert.equal(s.goal, "to see the refund status");
  assert.equal(s.benefit, "I stop calling");
});
test("parseStory keeps a noun goal without 'to'", () => {
  assert.equal(N.parseStory("Managers want a weekly report", R).goal, "a weekly report");
});
test("parseStory turns should and must into 'to' goals", () => {
  assert.equal(N.parseStory("Admins should approve refunds", R).goal, "to approve refunds");
  assert.equal(N.parseStory("Admins must be able to edit prices", R).goal, "to edit prices");
});
test("parseStory reads 'so they can' as the benefit", () => {
  assert.equal(N.parseStory("Managers need a list so they can plan staff", R).benefit, "I can plan staff");
});
test("parseStory reads 'because' as the benefit", () => {
  assert.equal(N.parseStory("Customers want email receipts because paper gets lost", R).benefit, "paper gets lost");
});
test("parseStory leaves benefit empty when there is none", () => {
  assert.equal(N.parseStory("Admins want a report", R).benefit, "");
});
test("parseStory switches they and their to I and my", () => {
  assert.equal(N.parseStory("Staff need to see their shifts", ["staff"]).goal, "to see my shifts");
});

// storyText and placeholders
test("storyText builds the standard sentence", () => {
  assert.equal(N.storyText(story("Customers need to pay online so that they save time")),
    "As a customer, I want to pay online, so that I save time.");
});
test("storyText uses 'an' before a vowel", () => {
  assert.match(N.storyText(story("Admins want a report")), /^As an admin,/);
});
test("storyText shows placeholders for a missing role and benefit", () => {
  assert.equal(N.storyText(story("We need a printable label")), "As a [role], I want a printable label, so that [benefit].");
});
test("storyText shows a goal placeholder when the goal is empty", () => {
  assert.match(N.storyText({ type: "story", role: "user", goal: "", benefit: "" }), /I want \[goal\]/);
});
test("missingParts lists story gaps", () => {
  assert.deepEqual(N.missingParts(story("We need a label")), ["role", "benefit"]);
  assert.deepEqual(N.missingParts(story("Customers need a label so that it ships")), []);
});
test("missingParts flags an action with no owner", () => {
  assert.deepEqual(N.missingParts(N.makeItem("action", "Action: book the room", R)), ["owner"]);
  assert.deepEqual(N.missingParts(N.makeItem("question", "Why?", R)), []);
});

// parseAction
test("parseAction takes the owner from 'Name to'", () => {
  assert.deepEqual(N.parseAction("Sam to send the minutes."), { owner: "Sam", task: "send the minutes" });
});
test("parseAction handles Action: prefix with an owner", () => {
  assert.deepEqual(N.parseAction("Action: Priya to check refunds"), { owner: "Priya", task: "check refunds" });
});
test("parseAction reads an (owner: Name) tag", () => {
  assert.deepEqual(N.parseAction("TODO: list services (owner: Sam)"), { owner: "Sam", task: "list services" });
});
test("parseAction reads an @mention", () => {
  assert.deepEqual(N.parseAction("TODO update the page @Alex"), { owner: "Alex", task: "update the page" });
});
test("parseAction accepts two-word names and initials", () => {
  assert.equal(N.parseAction("Jo Smith to call back").owner, "Jo Smith");
  assert.equal(N.parseAction("JS will call back").owner, "JS");
});
test("parseAction leaves the owner empty when nobody is named", () => {
  assert.deepEqual(N.parseAction("Action: book the room"), { owner: "", task: "book the room" });
});

// makeItem
test("makeItem strips Decision: and capitalizes", () => {
  assert.equal(N.makeItem("decision", "Decided: keep it simple", R).text, "Keep it simple");
});
test("makeItem strips Question: prefixes", () => {
  assert.equal(N.makeItem("question", "Q: who pays?", R).text, "who pays?");
});

// parseNotes
test("parseNotes sorts every line and gives ids", () => {
  const items = N.parseNotes("- Customers need a receipt\n- Agreed: email only\n- Sam to test\n- Fee?\n- Lunch", R);
  assert.deepEqual(items.map((i) => i.type), ["story", "decision", "action", "question", "note"]);
  assert.deepEqual(items.map((i) => i.id), ["i1", "i2", "i3", "i4", "i5"]);
});
test("parseNotes falls back to the default roles", () => {
  assert.equal(N.parseNotes("Customers need a receipt", [])[0].role, "customer");
});
test("parseNotes uses a custom role list", () => {
  assert.equal(N.parseNotes("Patients need reminders", ["patient"])[0].role, "patient");
});

// reclassify
test("reclassify a note into a story parses it", () => {
  const it = N.reclassify(N.makeItem("note", "customers a faster checkout", R), "story", R);
  assert.equal(it.type, "story");
  assert.equal(it.role, "customer");
});
test("reclassify a story into a question keeps the sentence", () => {
  const it = N.reclassify(story("Admins want a report"), "question", R);
  assert.equal(it.text, "As an admin, I want a report, so that [benefit].");
});
test("reclassify a note into an action finds the owner", () => {
  const it = N.reclassify(N.makeItem("note", "Sam checks prices", R), "action", R);
  assert.equal(it.type, "action");
  assert.equal(it.text, "Sam checks prices");
});
test("reclassify an action into a decision keeps the owner in the text", () => {
  assert.equal(N.reclassify(N.makeItem("action", "Sam to buy it", R), "decision", R).text, "Sam to buy it");
});
test("reclassify to the same or an unknown type returns a copy", () => {
  const a = story("Admins want a report");
  const b = N.reclassify(a, "story", R);
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
  assert.deepEqual(N.reclassify(a, "bogus", R), a);
});

// mergeItems
test("mergeItems joins two stories' goals", () => {
  const m = N.mergeItems(story("Customers want to cancel"), story("Customers want to reschedule so that plans can change"));
  assert.equal(m.goal, "to cancel and to reschedule");
  assert.equal(m.benefit, "plans can change");
  assert.equal(m.role, "customer");
});
test("mergeItems joins texts and owners", () => {
  const m = N.mergeItems(N.makeItem("action", "Sam to call", R), N.makeItem("action", "Alex to email", R));
  assert.equal(m.text, "call; email");
  assert.equal(m.owner, "Sam and Alex");
});
test("mergeItems does not repeat identical text", () => {
  const a = N.makeItem("decision", "Agreed: yes", R);
  assert.equal(N.mergeItems(a, a).text, "Yes");
});

// counts
test("counts tallies each type", () => {
  const c = N.counts(N.parseNotes("Customers need x\nWho?\nWhy?\nLunch", R));
  assert.deepEqual(c, { story: 1, decision: 0, action: 0, question: 2, note: 1 });
});

// exports
const ITEMS = N.parseNotes("- Customers need a receipt so that they can claim costs\n- Agreed: email only\n- Sam to test it\n- Who pays?\n- Lunch was good", R);

test("toMarkdown has a section per type and leaves out notes", () => {
  const md = N.toMarkdown(ITEMS, "Kickoff");
  assert.match(md, /^# Kickoff\n/);
  assert.match(md, /## User stories\n\n1\. As a customer, I want a receipt, so that I can claim costs\./);
  assert.match(md, /## Decisions\n\n- Email only/);
  assert.match(md, /- \[ \] \*\*Sam\*\*: test it/);
  assert.match(md, /## Open questions\n\n- Who pays\?/);
  assert.doesNotMatch(md, /Lunch/);
});
test("toMarkdown escapes markdown characters", () => {
  assert.match(N.toMarkdown([N.makeItem("decision", "Agreed: use *bold* | pipes", R)]), /Use \\\*bold\\\* \\\| pipes/);
});
test("toMarkdown skips empty sections and has a default title", () => {
  const md = N.toMarkdown([N.makeItem("question", "Why?", R)]);
  assert.match(md, /^# Meeting notes/);
  assert.doesNotMatch(md, /## User stories/);
});
test("toCSV has the backlog header and one row per item, notes left out", () => {
  const rows = N.toCSV(ITEMS).trim().split("\r\n");
  assert.equal(rows[0], "Work Item Type,Title,Description,Role,Goal,Benefit,Owner");
  assert.equal(rows.length, 5);
  assert.match(rows[1], /^User story,A receipt,"As a customer, I want a receipt, so that I can claim costs\.",customer,a receipt,I can claim costs,$/);
  assert.match(rows[3], /^Action item,Test it,test it,,,,Sam$/);
});
test("toCSV quotes commas, quotes and line breaks", () => {
  const csv = N.toCSV([N.makeItem("decision", 'Agreed: "A", then B', R)]);
  assert.match(csv, /"""A"", then B"/);
});
test("toCSV guards against spreadsheet formulas", () => {
  const csv = N.toCSV([N.makeItem("decision", "Agreed", R), Object.assign(N.makeItem("question", "x?", R), { text: "=SUM(A1)" })]);
  assert.match(csv, /'=SUM\(A1\)/);
});
test("shortTitle caps long titles at 80 characters", () => {
  const t = N.shortTitle("x".repeat(200));
  assert.equal(t.length, 80);
  assert.match(t, /\.\.\.$/);
});
test("toPlainText numbers each section", () => {
  const txt = N.toPlainText(ITEMS, "Kickoff");
  assert.match(txt, /^KICKOFF\n\nUSER STORIES\n1\. As a customer/);
  assert.match(txt, /ACTION ITEMS\n1\. Sam: test it/);
  assert.match(txt, /OPEN QUESTIONS\n1\. Who pays\?/);
});
test("itemText shows an owner placeholder", () => {
  assert.equal(N.itemText(N.makeItem("action", "TODO: tidy up", R)), "[owner]: tidy up");
});

// samples
for (const s of SAMPLES) {
  test(`sample ${s.id} finds every kind of item`, () => {
    const c = N.counts(N.parseNotes(s.notes, N.parseRoles(s.roles)));
    for (const t of ["story", "decision", "action", "question", "note"]) assert.ok(c[t] >= 1, `${t} in ${s.id}`);
    assert.ok(c.story >= 5);
  });
}
test("sample ids are unique and url-safe", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[\w-]+$/);
});

// page
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
test("page has the strict CSP and no inline scripts or styles", () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /<script>(?!\s*$)|<script(?![^>]*(src=|application\/ld\+json))[^>]*>/);
  assert.doesNotMatch(html, /style="/);
});
test("page loads its scripts in order", () => {
  const order = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["src/notes.js", "src/samples.js", "src/storage.js", "src/app.js"]);
});
test("every id the page script uses exists", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  for (const [, id] of app.matchAll(/\$\("([\w-]+)"\)/g)) assert.match(html, new RegExp(`id="${id}"`), id);
});
test("page has a three-step how-to and the state note", () => {
  const how = html.match(/<ol class="how-to"[\s\S]*?<\/ol>/)[0];
  assert.equal((how.match(/<li>/g) || []).length, 3);
  assert.match(html, /id="state-note"/);
});
