// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../src/notes.js");
const { SAMPLES } = require("../src/samples.js");

const cat = (title, type) => N.classify(title, type).category;
const work = (items, extra) => N.normalize({ title: "Portal", version: "2.0", date: "2026-03-12", ...extra, items });
const item = (category, text, ref) => ({ category, text, ref: ref || "", edited: true });

// Ticket ids and prefixes

test("extractRef takes ticket ids off the front", () => {
  assert.deepEqual(N.extractRef("ABC-123 Fix login"), { ref: "ABC-123", rest: "Fix login" });
  assert.deepEqual(N.extractRef("[ABC-123] Fix login"), { ref: "ABC-123", rest: "Fix login" });
  assert.deepEqual(N.extractRef("#45: Fix login"), { ref: "#45", rest: "Fix login" });
  assert.deepEqual(N.extractRef("[12345] Fix login"), { ref: "12345", rest: "Fix login" });
});

test("extractRef keeps a bare number that is part of the sentence", () => {
  assert.deepEqual(N.extractRef("2024 tax forms are now available"), { ref: "", rest: "2024 tax forms are now available" });
  assert.deepEqual(N.extractRef("100 most recent orders shown"), { ref: "", rest: "100 most recent orders shown" });
  assert.equal(N.rewrite("2024 tax forms are now available", "new"), "2024 tax forms are now available.");
  assert.equal(N.rewrite("100 most recent orders shown", "new"), "100 most recent orders shown.");
  assert.equal(N.parseInput("2024 tax forms are now available").items[0].ref, "");
});

test("a bare number from an id column is still the ref", () => {
  assert.equal(N.parseInput("ID\tTitle\n2024\tTax forms").items[0].ref, "2024");
  assert.equal(N.parseInput("12345\tFix login\n12346\tAdd tracking").items[1].ref, "12346");
});

test("extractRef takes ticket ids off the end", () => {
  assert.deepEqual(N.extractRef("Fix login (#45)"), { ref: "#45", rest: "Fix login" });
  assert.deepEqual(N.extractRef("Fix login - ABC-9"), { ref: "ABC-9", rest: "Fix login" });
});

test("extractRef leaves plain titles alone", () => {
  assert.deepEqual(N.extractRef("Fix login on the 2 step page"), { ref: "", rest: "Fix login on the 2 step page" });
});

test("stripPrefixes removes team and area tags", () => {
  assert.equal(N.stripPrefixes("FE: Show totals").rest, "Show totals");
  assert.equal(N.stripPrefixes("[API] Show totals").rest, "Show totals");
  assert.equal(N.stripPrefixes("(UI) Show totals").rest, "Show totals");
  assert.equal(N.stripPrefixes("Backend: Show totals").rest, "Show totals");
  assert.equal(N.stripPrefixes("BE - Show totals").rest, "Show totals");
  assert.equal(N.stripPrefixes("[Web] FE: Show totals").rest, "Show totals");
});

test("stripPrefixes reads conventional commit prefixes", () => {
  assert.deepEqual(N.stripPrefixes("feat(search): add filter"), { rest: "add filter", hint: "new" });
  assert.deepEqual(N.stripPrefixes("fix!: wrong total"), { rest: "wrong total", hint: "fixed" });
  assert.equal(N.stripPrefixes("chore: bump").hint, "internal");
});

test("stripPrefixes keeps a colon that is part of the sentence", () => {
  assert.equal(N.stripPrefixes("Reports now include: totals and dates").rest, "Reports now include: totals and dates");
});

// Sorting

test("type column decides first", () => {
  assert.equal(cat("Add a thing", "Bug"), "fixed");
  assert.equal(cat("Fix a thing", "Feature"), "new");
  assert.equal(cat("Anything", "Enhancement"), "improved");
  assert.equal(cat("Anything", "Tech Debt"), "internal");
  assert.equal(cat("Anything", "tech_debt"), "internal");
  assert.equal(cat("Anything", "Task"), "internal");
});

test("user stories, backlog items and requirements are New; sub-tasks are internal", () => {
  for (const t of ["User Story", "Story", "Product Backlog Item", "Requirement", "PBI", "user_story"]) assert.equal(N.typeCategory(t), "new", t);
  for (const t of ["Sub-task", "Subtask", "sub_task"]) assert.equal(N.typeCategory(t), "internal", t);
  assert.equal(cat("Improve the export", "User Story"), "new");
});

test("an unknown type falls back to the words", () => {
  assert.equal(cat("Fix the export", "Widget"), "fixed");
  assert.equal(cat("Improve the export", ""), "improved");
});

test("words sort items without a type", () => {
  assert.equal(cat("Add order tracking"), "new");
  assert.equal(cat("New appointment reminders"), "new");
  assert.equal(cat("Faster search"), "improved");
  assert.equal(cat("Update the booking calendar"), "improved");
  assert.equal(cat("Fix password reset"), "fixed");
  assert.equal(cat("Error when saving an account"), "fixed");
  assert.equal(cat("Refactor the order service"), "internal");
  assert.equal(cat("Upgrade the framework"), "internal");
  assert.equal(cat("Pay down tech debt in reports"), "internal");
});

test("internal words win over fixed words", () => {
  assert.equal(cat("Fix the build pipeline"), "internal");
});

test("words match whole words only", () => {
  assert.equal(cat("Suffix shown on prices"), "new");
  assert.equal(cat("Address book"), "new");
});

test("conventional prefix decides over words", () => {
  assert.equal(cat("perf: fix slow list"), "improved");
  assert.equal(cat("feat: fix-free checkout"), "new");
});

test("anything else is New", () => {
  assert.deepEqual(N.classify("Order history page", ""), { category: "new", why: "default" });
});

// Rewriting

test("sentenceCase capitalises the first letter and keeps known capitals", () => {
  assert.equal(N.sentenceCase("download as pdf"), "Download as PDF");
  assert.equal(N.sentenceCase("EXPORT ORDERS TO CSV"), "Export orders to CSV");
  assert.equal(N.sentenceCase(""), "");
});

test("rewrite strips ids and prefixes, adds a full stop", () => {
  assert.equal(N.rewrite("ABC-1 FE: order history page", "new"), "Order history page.");
});

test("rewrite puts the first verb in the past tense", () => {
  assert.equal(N.rewrite("Fix login loop", "fixed"), "Fixed login loop.");
  assert.equal(N.rewrite("add order tracking", "new"), "Added order tracking.");
  assert.equal(N.rewrite("Improve search", "improved"), "Improved search.");
  assert.equal(N.rewrite("Speed up the list", "improved"), "Sped up the list.");
});

test("Title Case titles are put in sentence case, keeping known capitals", () => {
  assert.equal(N.rewrite("Add Order Tracking Page", "new"), "Added order tracking page.");
  assert.equal(N.rewrite("Export Order History To Excel As PDF", "new"), "Export order history to Excel as PDF.");
  assert.equal(N.sentenceCase("Improved Search Results Ranking"), "Improved search results ranking");
  assert.equal(N.isTitleCase("Fix password reset email not arriving"), false);
  assert.equal(N.isTitleCase("Allow customers to download invoices as PDF"), false);
  assert.equal(N.isTitleCase("Add Order Tracking Page"), true);
});

test("show, hide, support, allow, let and display say what it does now", () => {
  assert.equal(N.rewrite("Show the next free slot", "improved"), "Now shows the next free slot.");
  assert.equal(N.rewrite("Hide archived orders", "improved"), "Now hides archived orders.");
  assert.equal(N.rewrite("Support Android tablets", "new"), "Now supports Android tablets.");
  assert.equal(N.rewrite("Allow customers to download invoices", "new"), "Now allows customers to download invoices.");
  assert.equal(N.rewrite("Shows totals on invoices", "improved"), "Now shows totals on invoices.");
  for (const t of ["Show totals", "Hide totals", "Support totals"]) assert.doesNotMatch(N.rewrite(t, "new"), /Showed|Hid|Supported/);
});

test("a second verb after and takes the same tense", () => {
  assert.equal(N.rewrite("Fix login and update the reset flow", "fixed"), "Fixed login and updated the reset flow.");
  assert.equal(N.rewrite("Show totals and add a print button", "improved"), "Now shows totals and adds a print button.");
  assert.equal(N.rewrite("Fix login and change requests", "fixed"), "Fixed login and change requests.");
  assert.equal(N.rewrite("Adds order tracking", "new"), "Added order tracking.");
});

test("rewrite keeps an existing end mark and drops trailing punctuation", () => {
  assert.equal(N.rewrite("Search is faster!", "improved"), "Search is faster!");
  assert.equal(N.rewrite("Faster search;", "improved"), "Faster search.");
});

test("rewrite with You can now for who-can-do-what items", () => {
  const o = { youCanNow: true };
  assert.equal(N.rewrite("Allow customers to download invoices as PDF", "new", o), "You can now download invoices as PDF.");
  assert.equal(N.rewrite("Users can now save an address", "new", o), "You can now save an address.");
  assert.equal(N.rewrite("As a customer, I want to cancel an order, so that I get a refund", "new", o), "You can now cancel an order.");
});

test("rewrite with You can now for add items", () => {
  const o = { youCanNow: true };
  assert.equal(N.rewrite("Add order tracking page", "new", o), "You can now use the order tracking page.");
  assert.equal(N.rewrite("Add a dark theme", "new", o), "You can now use a dark theme.");
});

test("You can now only applies to New", () => {
  assert.equal(N.rewrite("Fix login", "fixed", { youCanNow: true }), "Fixed login.");
});

test("rewrite of an empty title is empty", () => {
  assert.equal(N.rewrite("ABC-1", "new"), "ABC-1.");
  assert.equal(N.rewrite("", "new"), "");
});

// Technical words

test("jargonIn finds technical words", () => {
  assert.deepEqual(N.jargonIn("Cache API responses for the endpoint"), ["api", "cache", "endpoint"].sort((a, b) => N.JARGON.indexOf(a) - N.JARGON.indexOf(b)));
  assert.ok(N.jargonIn("Null pointer exception on save").includes("exception"));
  assert.ok(N.jargonIn("Fix getOrderTotal rounding").includes("camelCase name"));
  assert.ok(N.jargonIn("Rename order_total").includes("code_name"));
});

test("jargonIn ignores plain lines and partial words", () => {
  assert.deepEqual(N.jargonIn("Faster search on the orders list"), []);
  assert.deepEqual(N.jargonIn("Rapid booking"), []);
  assert.deepEqual(N.jargonIn("Works on iOS"), []);
});

test("jargonIn leaves everyday words alone and flags them only in technical phrases", () => {
  for (const line of ["Merge duplicate contacts", "Find your nearest branch", "Raise a query", "Show orders over 500", "See the index of topics",
    "Reply in the same thread", "Replace a broken component", "Use a gift token", "See the sales pipeline", "Show the last 404 visits"]) {
    assert.deepEqual(N.jargonIn(line), [], line);
  }
  assert.ok(N.jargonIn("Fixed a 500 error at checkout").includes("500 error"));
  assert.ok(N.jargonIn("Fixed HTTP 404 on old links").includes("404 error"));
  assert.ok(N.jargonIn("Fixed a merge conflict in the build").includes("merge conflict"));
  assert.ok(N.jargonIn("Rebuilt the search index").includes("search index"));
  assert.ok(N.jargonIn("Refresh the access token sooner").includes("access token"));
  assert.ok(N.jargonIn("Speed up the SQL query").includes("sql query"));
});

test("Not technical stops the flag for the words flagged now, not new ones", () => {
  let w = work([item("improved", "Faster cache for the dashboard.")]);
  assert.deepEqual(N.technicalFlags(w.items[0], "customers"), ["cache"]);
  w = N.markNotTechnical(w, 0);
  assert.deepEqual(w.items[0].notTechnical, ["cache"]);
  assert.deepEqual(N.technicalFlags(w.items[0], "customers"), []);
  assert.equal(N.counts(w).technical, 0);
  w = N.setText(w, 0, "Faster cache and API for the dashboard.");
  assert.deepEqual(N.technicalFlags(w.items[0], "customers"), ["api"]);
  assert.deepEqual(N.normalize(JSON.parse(JSON.stringify(w))).items[0].notTechnical, ["cache"]);
  assert.deepEqual(N.markNotTechnical(w, 9), w);
});

test("technical flags only for customers and not for internal lines", () => {
  const it = { category: "fixed", text: "Fixed the API timeout." };
  assert.ok(N.technicalFlags(it, "customers").length >= 2);
  assert.deepEqual(N.technicalFlags(it, "team"), []);
  assert.deepEqual(N.technicalFlags({ ...it, category: "internal" }, "customers"), []);
});

// Importing

test("parseInput reads one item per line and strips bullets", () => {
  const out = N.parseInput("- Add tracking\n* Fix login\n3. Faster search\n[x] Refactor reports\n\n");
  assert.deepEqual(out.items.map((i) => i.category), ["new", "fixed", "improved", "internal"]);
  assert.equal(out.items[0].original, "Add tracking");
});

test("parseInput reads a tab separated export with a header", () => {
  const out = N.parseInput("ID\tTitle\tType\nCP-1\tAdd tracking\tFeature\nCP-2\tLogin loop\tBug");
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].ref, "CP-1");
  assert.equal(out.items[1].category, "fixed");
  assert.match(out.notes[0], /Read 2 rows/);
});

test("parseInput reads CSV with quotes and other header names", () => {
  const out = N.parseInput('Issue key,Summary,Issue Type\nAB-7,"Fix total, with discount",Bug\nAB-8,"Say ""hello""",Story');
  assert.equal(out.items[0].original, "Fix total, with discount");
  assert.equal(out.items[0].category, "fixed");
  assert.equal(out.items[1].original, 'Say "hello"');
});

test("parseInput keeps a multi-line quoted cell in its row (Jira CSV)", () => {
  const csv = [
    "Summary,Issue key,Issue id,Issue Type,Description",
    'Fix login loop,AB-1,10001,Bug,"Steps:',
    "1. Sign in",
    '2. Press ""Back"", then sign in again"',
    'Add order tracking,AB-2,10002,Story,"Show where an order is,',
    'with dates"',
    "Tidy logging,AB-3,10003,Sub-task,",
  ].join("\r\n");
  const out = N.parseInput(csv);
  assert.deepEqual(out.items.map((i) => [i.ref, i.original, i.category]), [["AB-1", "Fix login loop", "fixed"], ["AB-2", "Add order tracking", "new"], ["AB-3", "Tidy logging", "internal"]]);
  assert.match(out.notes[0], /Read 3 rows using the columns “Issue key”, “Summary” and “Issue Type”/);
});

test("a multi-line title cell becomes one line", () => {
  const out = N.parseInput('Key\tSummary\nAB-1\t"Fix login\non phones"\nAB-2\tAdd tracking');
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].original, "Fix login on phones");
});

test("rows keep the line they start on, and an unclosed quote falls back to lines", () => {
  const out = N.parseInput('ID,Title\n1,"Two\nlines"\n2,\n3,Add tracking');
  assert.ok(out.notes.some((n) => /Skipped line 4/.test(n)));
  const loose = N.parseInput('ID\tTitle\n1\t"Unclosed title\n2\tAdd tracking');
  assert.equal(loose.items.length, 2);
  assert.equal(loose.items[1].original, "Add tracking");
});

test("parseRows and findColumns", () => {
  assert.deepEqual(N.parseRows('a,"b\nc",d\n\ne', ",").map((r) => [r.cells, r.line]), [[["a", "b\nc", "d"], 1], [["e"], 4]]);
  assert.deepEqual(N.findColumns(["Description", "Summary", "Issue id", "Issue key"]), { ref: 3, title: 1, type: -1 });
  assert.equal(N.findColumns(["Owner", "Status"]), null);
});

test("parseInput reads semicolon exports and a byte order mark", () => {
  const out = N.parseInput("\uFEFFid;title;type\n9;Faster search;Improvement");
  assert.equal(out.items[0].ref, "9");
  assert.equal(out.items[0].category, "improved");
});

test("parseInput reads headerless id and title rows", () => {
  const out = N.parseInput("CP-1\tAdd tracking\nCP-2\tFix login");
  assert.equal(out.items[0].ref, "CP-1");
  assert.equal(out.items[1].original, "Fix login");
});

test("parseInput skips rows without a title", () => {
  const out = N.parseInput("ID,Title,Type\n1,,Bug\n2,Add tracking,Feature");
  assert.equal(out.items.length, 1);
  assert.ok(out.notes.some((n) => /Skipped line 2/.test(n)));
});

test("parseInput with nothing gives a note", () => {
  const out = N.parseInput("  \n ");
  assert.equal(out.items.length, 0);
  assert.equal(out.notes.length, 1);
});

test("parseInput caps the number of items", () => {
  const out = N.parseInput(Array.from({ length: N.MAX_ITEMS + 5 }, (_, i) => `Item ${i}`).join("\n"));
  assert.equal(out.items.length, N.MAX_ITEMS);
  assert.ok(out.notes.some((n) => /first/.test(n)));
});

test("a ticket id in the title becomes the ref", () => {
  const out = N.parseInput("ABC-12 Fix login");
  assert.equal(out.items[0].ref, "ABC-12");
  assert.equal(out.items[0].text, "Fixed login.");
});

test("splitRow handles quoted cells", () => {
  assert.deepEqual(N.splitRow('a,"b,c",d', ","), ["a", "b,c", "d"]);
});

// Editing

test("changing the group rewrites an untouched line", () => {
  let w = N.normalize({ items: N.parseInput("Add tracking").items });
  w = N.setCategory(w, 0, "fixed");
  assert.equal(w.items[0].category, "fixed");
  assert.equal(w.items[0].text, "Added tracking.");
  w = N.setYouCanNow(w, true);
  w = N.setCategory(w, 0, "new");
  assert.equal(w.items[0].text, "You can now use the tracking.");
});

test("an edited line keeps its text when the group changes", () => {
  let w = N.normalize({ items: N.parseInput("Add tracking").items });
  w = N.setText(w, 0, "Track your orders.");
  w = N.setCategory(w, 0, "improved");
  w = N.setYouCanNow(w, true);
  assert.equal(w.items[0].text, "Track your orders.");
  assert.equal(w.items[0].edited, true);
});

test("resetText brings back the rewritten original", () => {
  let w = N.normalize({ items: N.parseInput("Fix login").items });
  w = N.setText(w, 0, "Something else");
  w = N.resetText(w, 0);
  assert.equal(w.items[0].text, "Fixed login.");
  assert.equal(w.items[0].edited, false);
});

test("add, move and remove lines", () => {
  let w = N.addItem(N.blankWork(), "fixed");
  w = N.addItem(w, "fixed");
  w = N.addItem(w);
  assert.equal(w.items.length, 3);
  assert.equal(w.items[0].category, "fixed");
  assert.equal(w.items[2].category, "new");
  w.items[0].text = "First";
  w = N.moveItem(w, 0, 1);
  assert.equal(w.items[1].text, "First");
  assert.deepEqual(N.moveItem(w, 1, 1), w);
  w = N.removeItem(w, 1);
  assert.equal(w.items.length, 2);
});

test("lines move within their group, past lines of other groups, so the notes change", () => {
  const w = work([item("new", "A."), item("fixed", "B."), item("fixed", "C."), item("new", "D.")]);
  assert.equal(N.moveTarget(w, 0, 1), 3);
  assert.equal(N.moveTarget(w, 0, -1), -1);
  assert.equal(N.moveTarget(w, 1, -1), -1);
  const moved = N.moveItem(w, 0, 1);
  assert.deepEqual(moved.items.map((i) => i.text), ["D.", "B.", "C.", "A."]);
  assert.deepEqual(N.sections(moved)[0].lines, ["D.", "A."]);
  assert.notDeepEqual(N.sections(moved), N.sections(w));
  assert.deepEqual(N.moveItem(w, 1, -1), w);
});

test("addNewItems keeps the lines and skips items already there", () => {
  let w = N.normalize({ items: N.parseInput("ID\tTitle\tType\nAB-1\tFix login\tBug\nAB-2\tAdd tracking\tFeature").items });
  w = N.setText(w, 1, "Track your orders.");
  const more = N.parseInput("ID\tTitle\tType\nab-1\tFix the login loop\tBug\nAB-3\tAdd tracking!\tFeature\nAB-4\tFaster search\tImprovement").items;
  const res = N.addNewItems(w, more);
  assert.equal(res.added, 1);
  assert.equal(res.duplicates, 2);
  assert.equal(res.work.items.length, 3);
  assert.equal(res.work.items[1].text, "Track your orders.");
  assert.equal(res.work.items[2].ref, "AB-4");
  const again = N.addNewItems(res.work, N.parseInput("Faster search\nFaster search").items);
  assert.equal(again.added, 0);
  assert.equal(again.duplicates, 2);
});

test("addNewItems stops at the limit", () => {
  const full = N.normalize({ items: Array.from({ length: N.MAX_ITEMS }, (_, i) => item("new", `Line ${i}.`)) });
  const res = N.addNewItems(full, [N.makeItem("Something new", "", "")]);
  assert.equal(res.added, 0);
  assert.equal(res.over, 1);
});

test("normalize fixes bad values", () => {
  const w = N.normalize({ audience: "everyone", date: "12/03/2026", items: [{ category: "other", text: 5 }], extra: 1 });
  assert.equal(w.audience, "customers");
  assert.equal(w.date, "");
  assert.equal(w.items[0].category, "new");
  assert.equal(w.items[0].text, "5");
  assert.equal("extra" in w, false);
  assert.deepEqual(N.normalize(null), N.blankWork());
});

// Building the notes

test("sections follow New, Improved, Fixed and hide internal for customers", () => {
  const w = work([item("fixed", "Fixed a."), item("internal", "Tidied b."), item("new", "C."), item("improved", "")]);
  assert.deepEqual(N.sections(w).map((s) => s.label), ["New", "Fixed"]);
  assert.equal(N.hiddenCount(w), 1);
});

test("internal shows for the team or when chosen", () => {
  const items = [item("internal", "Tidied b.", "X-1")];
  assert.deepEqual(N.sections(work(items, { showInternal: true }))[0].lines, ["Tidied b."]);
  const team = N.sections(work(items, { audience: "team" }));
  assert.equal(team[0].label, "Behind the scenes");
  assert.deepEqual(team[0].lines, ["Tidied b. (X-1)"]);
});

test("formatDate writes a readable date", () => {
  assert.equal(N.formatDate("2026-03-12"), "12 March 2026");
  assert.equal(N.formatDate("2026-13-01"), "");
  assert.equal(N.formatDate(""), "");
});

test("heading and intro", () => {
  assert.equal(N.heading(work([])), "What's new in Portal 2.0");
  assert.equal(N.heading(N.blankWork()), "What's new");
  assert.equal(N.intro(work([])), "Released 12 March 2026.");
  assert.equal(N.intro(work([], { intro: "Hi there." })), "Hi there.");
});

test("toMarkdown builds headed sections and escapes markup", () => {
  const md = N.toMarkdown(work([item("new", "Use *bold* names.")]));
  assert.match(md, /^# What's new in Portal 2\.0\n\nReleased 12 March 2026\.\n\n## New\n\n- Use \\\*bold\\\* names\.\n$/);
  assert.match(N.toMarkdown(N.blankWork()), /Nothing to announce yet/);
});

test("toPlainText is an email with a subject", () => {
  const t = N.toPlainText(work([item("fixed", "Fixed login.")]));
  assert.match(t, /^Subject: What's new in Portal 2\.0\n/);
  assert.match(t, /FIXED\n\n {2}\* Fixed login\./);
});

test("toHTML escapes text", () => {
  const html = N.toHTML(work([item("new", "Use <b> & \"quotes\".")]));
  assert.match(html, /<h2>What&#39;s new in Portal 2\.0<\/h2>/);
  assert.match(html, /<li>Use &lt;b&gt; &amp; &quot;quotes&quot;\.<\/li>/);
  assert.doesNotMatch(html, /<b>/);
});

test("the HTML download is a whole web page", () => {
  const doc = N.toHTMLDocument(work([item("new", "Use <b> & co.")]));
  assert.match(doc, /^<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>What&#39;s new in Portal 2\.0<\/title>/);
  assert.match(doc, /<li>Use &lt;b&gt; &amp; co\.<\/li>\n<\/ul>\n<\/body>\n<\/html>\n$/);
  const f = N.exportFile(work([]), "html");
  assert.equal(f.name, "portal-2-0.html");
  assert.equal(f.type, "text/html;charset=utf-8");
  assert.match(f.text, /^<!doctype html>/);
});

test("the CSV download starts with a byte order mark for Excel; the box and copy don't", () => {
  const w = work([item("fixed", "Fixed café totals.")]);
  const f = N.exportFile(w, "csv");
  assert.equal(f.text, `\uFEFF${N.toCSV(w)}`);
  assert.equal(f.type, "text/csv;charset=utf-8");
  assert.equal(f.name, "portal-2-0.csv");
  assert.equal(N.toCSV(w).charCodeAt(0), "G".charCodeAt(0));
  assert.equal(N.exportFile(N.blankWork(), "md").name, "release-notes.md");
});

test("Copy formatted: HTML with headings and bullets, escaped; plain text that reads well", () => {
  const w = work([item("new", "Use <script> & more."), item("fixed", "Fixed login."), item("internal", "Tidied.")]);
  const html = N.toClipboardHTML(w);
  assert.match(html, /^<h2>What&#39;s new in Portal 2\.0<\/h2>\n<p>Released 12 March 2026\.<\/p>\n<h3>New<\/h3>\n<ul>\n {2}<li>Use &lt;script&gt; &amp; more\.<\/li>\n<\/ul>\n<h3>Fixed<\/h3>/);
  assert.doesNotMatch(html, /<script>|Tidied/);
  assert.equal(N.toClipboardText(w), "What's new in Portal 2.0\n\nReleased 12 March 2026.\n\nNew\n- Use <script> & more.\n\nFixed\n- Fixed login.\n");
  assert.match(N.toClipboardText(N.blankWork()), /Nothing to announce yet/);
});

test("toCSV lists every item, quotes cells and guards formulas", () => {
  const csv = N.toCSV(work([item("internal", "=SUM(A1), tidy", "X-1"), item("fixed", "Fixed the API.")]));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "Group,Line,Ticket,Original title,Type,Shown,Looks technical,Marked not technical");
  assert.equal(lines[1], `Behind the scenes,"'=SUM(A1), tidy",X-1,,,No,,`);
  assert.match(lines[2], /,Yes,api,$/);
});

test("summaryLine counts groups and technical lines", () => {
  assert.equal(N.summaryLine(N.blankWork()), "No items yet");
  const s = N.summaryLine(work([item("new", "A."), item("fixed", "The API."), item("internal", "B.")]));
  assert.equal(s, "1 new, 0 improved, 1 fixed, 1 internal (hidden), 1 line to make less technical");
});

// Samples

test("every sample reads cleanly and has something to flag", () => {
  for (const s of SAMPLES) {
    const w = N.fromSample(s);
    assert.ok(w.items.length >= 8, s.id);
    assert.ok(w.items.every((i) => i.text && !i.edited), s.id);
    for (const c of ["new", "improved", "fixed", "internal"]) assert.ok(w.items.some((i) => i.category === c), `${s.id} ${c}`);
  }
});

test("customer portal sample: ids stripped, You can now, technical lines flagged", () => {
  const w = N.fromSample(SAMPLES.find((s) => s.id === "customer-portal-2-4"));
  assert.equal(w.items[0].text, "You can now download invoices as PDF.");
  assert.equal(w.items[0].ref, "CP-1201");
  assert.ok(N.counts(w).technical >= 2);
  assert.doesNotMatch(N.toMarkdown(w), /CP-\d|Refactor/);
});

test("internal sprint sample shows everything with ticket ids", () => {
  const w = N.fromSample(SAMPLES.find((s) => s.id === "internal-sprint-12"));
  const md = N.toMarkdown(w);
  assert.match(md, /## Behind the scenes/);
  assert.match(md, /\(#412\)/);
  assert.equal(N.counts(w).technical, 0);
});
