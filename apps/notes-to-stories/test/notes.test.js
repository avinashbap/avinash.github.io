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
  assert.match(md, /## User stories\n\nS-1: As a customer, I want a receipt, so that I can claim costs\.\n/);
  assert.match(md, /## Notes\n\n### Decisions\n\n- Email only/);
  assert.match(md, /- \[ \] \*\*Sam\*\*: test it/);
  assert.match(md, /### Open questions\n\n- Who pays\?/);
  assert.doesNotMatch(md, /Lunch/);
});
test("toMarkdown puts each story in its own paragraph, not a numbered list", () => {
  const items = N.parseNotes("Customers need a receipt\nAdmins want a report\nWe need a label", R);
  const md = N.toMarkdown(items, "Kickoff");
  assert.match(md, /\n\nS-1: As a customer, I want a receipt, so that \[benefit\]\.\n\nS-2: As an admin, I want a report, so that \[benefit\]\.\n\nS-3: As a \[role\], I want a label, so that \[benefit\]\.\n$/);
  assert.doesNotMatch(md, /^\d+\. As/m);
});
test("toCSV has the backlog header and one row per story or task, notes left out", () => {
  const rows = N.toCSV(ITEMS).trim().split("\r\n");
  assert.equal(rows[0], "ID,Work Item Type,Title,Description,Role,Goal,Benefit,Owner,Notes");
  assert.equal(rows.length, 3);
  assert.match(rows[1], /^S-1,User Story,A receipt,"As a customer, I want a receipt, so that I can claim costs\.",customer,a receipt,I can claim costs,,"Decision: Email only\nOpen question: Who pays\?"$/);
  assert.match(rows[2], /^,Task,Test it,test it,,,,Sam,"Decision: Email only\nOpen question: Who pays\?"$/);
  assert.doesNotMatch(N.toCSV(ITEMS), /Lunch/);
});
test("toCSV uses work item types a backlog tool knows", () => {
  const types = N.csvRows(N.parseNotes("Customers need a receipt\nAgreed: email\nSam to test\nWho pays?\nLunch", R)).slice(1).map((r) => r[1]);
  assert.deepEqual(types, ["User Story", "Task"]);
});
test("toCSV puts decisions and open questions in the Notes column, not rows of their own", () => {
  const rows = N.csvRows(ITEMS);
  for (const r of rows.slice(1)) assert.equal(r[8], "Decision: Email only\nOpen question: Who pays?");
  assert.ok(!rows.some((r) => /Decision|Open question/.test(r[1])));
});
test("toCSV titles drop a leading 'to'", () => {
  const rows = N.csvRows(N.parseNotes("Customers need to start a return online\nAdmins should approve refunds", R));
  assert.equal(rows[1][2], "Start a return online");
  assert.equal(rows[2][2], "Approve refunds");
  assert.deepEqual(rows.slice(1).map((r) => r[0]), ["S-1", "S-2"]);
});
test("toCSV leaves out the so that clause when there's no benefit", () => {
  const rows = N.csvRows(N.parseNotes("Customers need to see the refund status", R));
  assert.equal(rows[1][3], "As a customer, I want to see the refund status.");
  assert.doesNotMatch(N.toCSV(N.parseNotes("Customers need to see the refund status", R)), /\[benefit\]|so that/);
});
test("toCSV quotes commas, quotes and line breaks", () => {
  const csv = N.toCSV([N.makeItem("story", "Customers need a receipt", R), N.makeItem("decision", 'Agreed: "A", then B', R)]);
  assert.match(csv, /"Decision: ""A"", then B"/);
});
test("toCSV guards against spreadsheet formulas", () => {
  const csv = N.toCSV([Object.assign(N.makeItem("action", "Sam to x", R), { text: "=SUM(A1)" })]);
  assert.match(csv, /'=SUM\(A1\)/);
});
test("storyText keeps the benefit placeholder unless told to leave it out", () => {
  const it = story("Admins want a report");
  assert.equal(N.storyText(it), "As an admin, I want a report, so that [benefit].");
  assert.equal(N.storyText(it, { omitEmptyBenefit: true }), "As an admin, I want a report.");
});

// The Markdown export read by Story Checker's own parser: each story must
// come out as a story of its own, with no decision or action as a criterion.
test("Story Checker reads each story in the Markdown export as its own story", () => {
  const { parseStories } = require("../../story-checker/src/parse.js");
  const { SAMPLES } = require("../src/samples.js");
  for (const s of SAMPLES) {
    const items = N.parseNotes(s.notes, N.parseRoles(s.roles));
    const stories = items.filter((i) => i.type === "story");
    const parsed = parseStories(N.toMarkdown(items, s.title)).stories;
    const read = parsed.filter((p) => p.narrative.role);
    assert.deepEqual(read.map((p) => p.narrative.text), stories.map((it) => N.storyText(it)), s.id);
    for (const p of read) assert.equal(p.criteria.length, 0, `no criteria in: ${p.narrative.text}`);
    // Story Checker leaves out the title and section headings, so there is
    // one block per story.
    assert.equal(parsed.length, stories.length, `${parsed.length} blocks for ${stories.length} stories`);
  }
});

// Speaker names
test("stripSpeaker drops a speaker's name at the start of a line", () => {
  assert.equal(N.stripSpeaker("Sarah: Customers need to pay online", R), "Customers need to pay online");
  assert.equal(N.stripSpeaker("John (PM): Agreed: email only", R), "Agreed: email only");
  assert.equal(N.stripSpeaker("Jo Smith: Sam to test the page", R), "Sam to test the page");
});
test("stripSpeaker keeps labels, roles and short topic lines", () => {
  for (const l of ["Action: book the room", "Decided: keep it simple", "Kickoff: online booking", "Customer: needs to track orders", "Shipping: TBD", "Q: who pays?", "Exchange instead of refund: TBD"]) {
    assert.equal(N.stripSpeaker(l, R), l, l);
  }
});
test("parseNotes leaves speaker names out of the items", () => {
  const items = N.parseNotes("Sarah: Customers need to pay online\nJohn (PM): Agreed: email only\nPriya (QA): Sam to test it\nSarah: Lunch\nSarah: TBD", R);
  assert.deepEqual(items.map((i) => [i.type, i.text]), [
    ["story", "Customers need to pay online"],
    ["decision", "Email only"],
    ["action", "test it"],
    ["note", "Lunch"],
    ["question", "TBD"],
  ]);
  assert.equal(items[2].owner, "Sam");
  assert.equal(items[0].role, "customer");
});

// What the export leaves out
test("leftOut counts Other notes, and CSV decisions with no row to carry them", () => {
  assert.deepEqual(N.leftOut(ITEMS, "md"), { notes: 1, orphans: 0, skipped: 0, total: 1 });
  assert.deepEqual(N.leftOut(ITEMS, "csv"), { notes: 1, orphans: 0, skipped: 0, total: 1 });
  const onlyNotes = N.parseNotes("Agreed: email\nWho pays?\nLunch", R);
  assert.deepEqual(N.leftOut(onlyNotes, "csv"), { notes: 1, orphans: 2, skipped: 0, total: 3 });
  assert.deepEqual(N.leftOut(onlyNotes, "txt"), { notes: 1, orphans: 0, skipped: 0, total: 1 });
});
test("leftOut counts the decisions and questions the backlog CSV leaves out", () => {
  assert.deepEqual(N.leftOut(ITEMS, "backlog"), { notes: 1, orphans: 0, skipped: 2, total: 3 });
});

// Copy formatted
test("toHTML has a heading, a list per section and bold keywords", () => {
  const html = N.toHTML(ITEMS, "Kickoff");
  assert.match(html, /^<h2>Kickoff<\/h2>/);
  assert.match(html, /<h3>User stories<\/h3>\n<ul><li><b>S-1<\/b>: <b>As<\/b> a customer, <b>I want<\/b> a receipt, <b>so that<\/b> I can claim costs\.<\/li><\/ul>/);
  assert.match(html, /<h3>Action items<\/h3>\n<ul><li><b>Sam<\/b>: test it<\/li><\/ul>/);
  assert.match(html, /<h3>Open questions<\/h3>\n<ul><li>Who pays\?<\/li><\/ul>/);
  assert.doesNotMatch(html, /Lunch/);
});
test("toHTML escapes pasted text", () => {
  const html = N.toHTML([N.makeItem("decision", `Agreed: <img src=x onerror="alert(1)"> & 'more'`, R)], "<b>Title</b>");
  assert.doesNotMatch(html, /<img|<b>Title/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; &amp; &#39;more&#39;/);
  assert.match(html, /<h2>&lt;b&gt;Title&lt;\/b&gt;<\/h2>/);
});
test("toHTMLTable is a bordered table with a header row and escaped cells", () => {
  const html = N.toHTMLTable([Object.assign(N.makeItem("action", "Sam to x", R), { text: "<script>" }), N.makeItem("question", "Who & why?", R)]);
  assert.match(html, /^<table style="border-collapse:collapse"><thead><tr><th style="border:1px solid #999[^"]*">ID<\/th><th[^>]*>Work Item Type<\/th>/);
  assert.equal((html.match(/<tr>/g) || []).length, 2);
  assert.match(html, /<td[^>]*>&lt;script&gt;<\/td>/);
  assert.match(html, /<td[^>]*>Open question: Who &amp; why\?<\/td>/);
  assert.doesNotMatch(html, /<script>/);
});
test("toTSV is tab-separated with no line breaks inside a cell", () => {
  const lines = N.toTSV(ITEMS).trim().split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[0].split("\t").length, 9);
  assert.equal(lines[0], "ID\tWork Item Type\tTitle\tDescription\tRole\tGoal\tBenefit\tOwner\tNotes");
  assert.match(lines[2], /^\tTask\tTest it\ttest it\t\t\t\tSam\tDecision: Email only; Open question: Who pays\?$/);
  assert.match(N.toTSV([Object.assign(N.makeItem("action", "Sam to x", R), { text: "=1+1\tx" })]), /\t'=1\+1; x\t/);
});
test("formatted gives a table for CSV and headed lists otherwise", () => {
  const csv = N.formatted(ITEMS, "Kickoff", "csv");
  assert.match(csv.html, /^<table/);
  assert.equal(csv.text, N.toTSV(ITEMS));
  const md = N.formatted(ITEMS, "Kickoff", "md");
  assert.match(md.html, /^<h2>Kickoff<\/h2>/);
  assert.equal(md.text, N.toPlainText(ITEMS, "Kickoff"));
});

// Downloads
test("a CSV download starts with a byte order mark and says it's UTF-8", () => {
  const f = N.downloadFile("a,b\r\n", "csv", "kickoff");
  assert.equal(f.name, "kickoff.csv");
  assert.equal(f.type, "text/csv;charset=utf-8");
  assert.equal(f.body, "﻿a,b\r\n");
});
test("Markdown and text downloads have no byte order mark", () => {
  assert.deepEqual(N.downloadFile("# x\n", "md", "k"), { name: "k.md", type: "text/markdown;charset=utf-8", body: "# x\n" });
  assert.equal(N.downloadFile("x", "txt", "k").body, "x");
});
test("the CSV text itself, as copied, has no byte order mark", () => {
  assert.ok(!N.toCSV(ITEMS).startsWith("﻿"));
});
test("shortTitle caps long titles at 80 characters", () => {
  const t = N.shortTitle("x".repeat(200));
  assert.equal(t.length, 80);
  assert.match(t, /\.\.\.$/);
});
test("toPlainText numbers each section, and stories by their ID", () => {
  const txt = N.toPlainText(ITEMS, "Kickoff");
  assert.match(txt, /^KICKOFF\n\nUSER STORIES\nS-1: As a customer/);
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
  assert.deepEqual(order, ["../shared/workspace.js", "../shared/handoff.js", "../shared/backlog.js", "src/notes.js", "src/samples.js", "src/storage.js", "src/app.js"]);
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
test("page has Back to my work, Copy formatted and the export note", () => {
  assert.match(html, /<button type="button" id="state-note-back" hidden>Back to my work<\/button>/);
  assert.match(html, /<button type="button" id="copy-formatted"[^>]*>Copy formatted<\/button>/);
  assert.match(html, /id="export-note" hidden/);
});
test("loading work never empties the undo stack, so Undo works after Start over or a sample", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  assert.doesNotMatch(app, /undoStack\.length\s*=\s*0/);
});
test("a button's aria-label starts with its visible text", () => {
  const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");
  const found = [...app.matchAll(/"aria-label": `(.+?)` \}, [`"](.+?)[`"]\)/g)];
  assert.ok(found.length >= 3, "found the labelled buttons");
  for (const [, label, text] of found) assert.ok(label.startsWith(text), `${label} / ${text}`);
});
