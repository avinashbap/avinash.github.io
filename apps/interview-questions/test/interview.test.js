// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Q = require("../src/interview.js");
const { QUESTIONS } = require("../src/questions.js");
const { SAMPLES } = require("../src/samples.js");

const sample = (id) => Q.normalize(SAMPLES.find((s) => s.id === id).agenda);
const withItems = (...qids) => Q.addMany(Q.blankAgenda(), qids);

// ---------------------------------------------------------------------------
// The bank

test("the bank has about 150 questions", () => {
  assert.ok(QUESTIONS.length >= 140 && QUESTIONS.length <= 170, String(QUESTIONS.length));
  assert.equal(Q.QUESTIONS.length, QUESTIONS.length);
});

test("question ids are unique and follow topic-number", () => {
  const ids = QUESTIONS.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const q of QUESTIONS) assert.match(q.id, new RegExp(`^${q.topic}-\\d+$`));
});

test("question texts are unique", () => {
  const texts = QUESTIONS.map((q) => q.text.toLowerCase());
  assert.equal(new Set(texts).size, texts.length);
});

test("every question has a known topic and at least one known audience", () => {
  for (const q of QUESTIONS) {
    assert.ok(Q.TOPIC_IDS.includes(q.topic), q.id);
    assert.ok(q.audiences.length > 0, q.id);
    for (const a of q.audiences) assert.ok(["S", "U", "E", "T"].includes(a), `${q.id} ${a}`);
  }
});

test("every question is a tidy question", () => {
  for (const q of QUESTIONS) {
    assert.match(q.text, /^[A-Z]/, q.id);
    assert.match(q.text, /\?$/, q.id);
    assert.equal(q.text, q.text.trim(), q.id);
    assert.ok(q.text.length < 130, q.id);
  }
});

test("every topic has at least 10 questions", () => {
  for (const t of Q.TOPIC_IDS) assert.ok(QUESTIONS.filter((q) => q.topic === t).length >= 10, t);
});

test("every audience has plenty of questions", () => {
  for (const a of Q.AUDIENCES) assert.ok(QUESTIONS.filter((q) => q.audiences.includes(a.id)).length >= 30, a.id);
});

test("the 13 topics are in place", () => {
  assert.equal(Q.TOPICS.length, 13);
  assert.equal(Q.topicLabel("nonfunctional"), "Speed, security and availability");
  assert.equal(Q.topicLabel("nope"), "Other");
});

test("labels for audiences and meetings", () => {
  assert.equal(Q.audienceLabel("E"), "Subject matter expert");
  assert.equal(Q.audienceLabel(""), "Anyone");
  assert.equal(Q.meetingLabel("walkthrough"), "Process walkthrough");
  assert.equal(Q.meetingLabel("x"), "");
});

test("each meeting type lists only real topics", () => {
  assert.deepEqual(Q.MEETINGS.map((m) => m.id), ["kickoff", "walkthrough", "workshop", "review"]);
  for (const m of Q.MEETINGS) for (const t of m.topics) assert.ok(Q.TOPIC_IDS.includes(t), `${m.id} ${t}`);
});

test("meetingTopics returns a copy", () => {
  const list = Q.meetingTopics("kickoff");
  list.push("x");
  assert.ok(!Q.meetingTopics("kickoff").includes("x"));
  assert.deepEqual(Q.meetingTopics("nope"), []);
});

// ---------------------------------------------------------------------------
// Filtering

test("no filter returns the whole bank", () => {
  assert.equal(Q.filterQuestions({}).length, QUESTIONS.length);
  assert.equal(Q.filterQuestions().length, QUESTIONS.length);
});

test("filter by topic", () => {
  const list = Q.filterQuestions({ topics: ["rules", "data"] });
  assert.ok(list.length > 0);
  assert.ok(list.every((q) => q.topic === "rules" || q.topic === "data"));
});

test("filter by audience", () => {
  const list = Q.filterQuestions({ audience: "T" });
  assert.ok(list.length > 0);
  assert.ok(list.every((q) => q.audiences.includes("T")));
});

test("search matches every word, in any case", () => {
  const list = Q.filterQuestions({ search: "DEADLINE missed" });
  assert.ok(list.length >= 1);
  assert.ok(list.every((q) => /deadline/i.test(q.text) && /missed/i.test(q.text)));
});

test("search also matches the topic name", () => {
  const list = Q.filterQuestions({ search: "compliance" });
  assert.ok(list.some((q) => q.topic === "compliance" && !/compliance/i.test(q.text)));
});

test("filters combine", () => {
  const list = Q.filterQuestions({ topics: ["reporting"], audience: "S", search: "report" });
  assert.ok(list.every((q) => q.topic === "reporting" && q.audiences.includes("S")));
  assert.deepEqual(Q.filterQuestions({ search: "zzzz-not-there" }), []);
});

test("groupByTopic keeps the topic order and skips empty topics", () => {
  const groups = Q.groupByTopic(Q.filterQuestions({ topics: ["acceptance", "goals"] }));
  assert.deepEqual(groups.map((g) => g.topic), ["goals", "acceptance"]);
  assert.equal(groups[0].label, "Goals and success");
});

// ---------------------------------------------------------------------------
// Suggested sets

test("suggested questions fit the meeting's topics and the audience", () => {
  for (const m of Q.MEETINGS) {
    for (const a of ["", "S", "U", "E", "T"]) {
      const ids = Q.suggested(m.id, a);
      assert.ok(ids.length > 0 && ids.length <= 15, `${m.id} ${a}`);
      for (const id of ids) {
        const q = QUESTIONS.find((x) => x.id === id);
        assert.ok(m.topics.includes(q.topic), id);
        if (a) assert.ok(q.audiences.includes(a), `${id} ${a}`);
      }
    }
  }
});

test("suggested takes at most 3 per topic, with no repeats", () => {
  const ids = Q.suggested("workshop", "E");
  assert.equal(new Set(ids).size, ids.length);
  const per = {};
  for (const id of ids) per[id.split("-")[0]] = (per[id.split("-")[0]] || 0) + 1;
  assert.ok(Object.values(per).every((n) => n <= 3));
});

test("a kickoff with a sponsor starts with the goals", () => {
  assert.deepEqual(Q.suggested("kickoff", "S").slice(0, 3), ["goals-1", "goals-2", "goals-3"]);
  assert.deepEqual(Q.suggested("nope", "S"), []);
});

// ---------------------------------------------------------------------------
// Editing

test("blankAgenda is empty and normal", () => {
  const a = Q.blankAgenda();
  assert.deepEqual(a.items, []);
  assert.deepEqual(Q.normalize(a), a);
});

test("addQuestion copies the bank text and topic", () => {
  const a = Q.addQuestion(Q.blankAgenda(), "rules-1");
  assert.equal(a.items.length, 1);
  assert.deepEqual(a.items[0], { qid: "rules-1", topic: "rules", text: QUESTIONS.find((q) => q.id === "rules-1").text, notes: "" });
});

test("addQuestion ignores unknown ids and duplicates", () => {
  let a = Q.addQuestion(Q.blankAgenda(), "nope-1");
  assert.equal(a.items.length, 0);
  a = Q.addQuestion(Q.addQuestion(a, "data-2"), "data-2");
  assert.equal(a.items.length, 1);
  assert.equal(Q.hasQuestion(a, "data-2"), true);
});

test("editing never changes the agenda it was given", () => {
  const a = withItems("goals-1", "goals-2");
  const before = JSON.stringify(a);
  Q.addQuestion(a, "goals-3");
  Q.removeItem(a, 0);
  Q.moveItem(a, 0, 1);
  Q.setNotes(a, 0, "x");
  Q.clearNotes(a);
  assert.equal(JSON.stringify(a), before);
});

test("addCustom adds your own question with a topic", () => {
  const a = Q.addCustom(Q.blankAgenda(), "  Who answers   the phone? ", "process");
  assert.deepEqual(a.items[0], { qid: "", topic: "process", text: "Who answers the phone?", notes: "" });
});

test("addCustom ignores blank text and drops an unknown topic", () => {
  assert.equal(Q.addCustom(Q.blankAgenda(), "   ").items.length, 0);
  assert.equal(Q.addCustom(Q.blankAgenda(), "Why?", "made-up").items[0].topic, "");
});

test("addMany adds in order and skips ones already there", () => {
  const a = Q.addMany(withItems("pain-2"), ["pain-1", "pain-2", "pain-3"]);
  assert.deepEqual(a.items.map((x) => x.qid), ["pain-2", "pain-1", "pain-3"]);
});

test("moveItem swaps neighbours and ignores moves off the ends", () => {
  const a = withItems("goals-1", "goals-2", "goals-3");
  assert.deepEqual(Q.moveItem(a, 0, 1).items.map((x) => x.qid), ["goals-2", "goals-1", "goals-3"]);
  assert.deepEqual(Q.moveItem(a, 2, -1).items.map((x) => x.qid), ["goals-1", "goals-3", "goals-2"]);
  assert.deepEqual(Q.moveItem(a, 0, -1).items.map((x) => x.qid), ["goals-1", "goals-2", "goals-3"]);
  assert.deepEqual(Q.moveItem(a, 2, 1).items.map((x) => x.qid), ["goals-1", "goals-2", "goals-3"]);
});

test("removeItem removes one and ignores a bad index", () => {
  const a = withItems("goals-1", "goals-2");
  assert.deepEqual(Q.removeItem(a, 0).items.map((x) => x.qid), ["goals-2"]);
  assert.equal(Q.removeItem(a, 5).items.length, 2);
});

test("setNotes keeps line breaks and setText rewords your own questions", () => {
  let a = Q.addCustom(withItems("goals-1"), "Mine?");
  a = Q.setNotes(a, 0, "line one\r\nline two");
  assert.equal(a.items[0].notes, "line one\nline two");
  assert.equal(Q.setText(a, 1, "Changed?").items[1].text, "Changed?");
  assert.equal(Q.isEdited(Q.setText(a, 1, "Changed?").items[1]), false);
});

// Bug: questions from the bank could not be reworded.
test("setText rewords a bank question, keeps its id and topic, and marks it edited", () => {
  const a = Q.setText(withItems("goals-1", "rules-2"), 1, "  Which rules  matter most here? ");
  assert.deepEqual(a.items[1], { qid: "rules-2", topic: "rules", text: "Which rules matter most here?", notes: "", edited: true });
  assert.equal(Q.isEdited(a.items[1]), true);
  assert.equal(Q.isEdited(a.items[0]), false);
  assert.equal(Q.hasQuestion(a, "rules-2"), true, "the bank still shows it as added");
  assert.equal(Q.stats(a).topics.includes("rules"), true, "it still covers its topic");
});

test("clearing a reworded bank question, or typing its wording again, brings back the bank's wording", () => {
  const bankText = QUESTIONS.find((q) => q.id === "rules-2").text;
  const a = Q.setText(withItems("rules-2"), 0, "Reworded?");
  for (const back of [Q.setText(a, 0, "   "), Q.setText(a, 0, bankText)]) {
    assert.equal(back.items[0].text, bankText);
    assert.equal("edited" in back.items[0], false);
  }
  assert.equal(Q.setText(a, 5, "x").items.length, 1, "a bad index changes nothing");
});

test("a reworded bank question survives normalize and saving", () => {
  const a = Q.setText(withItems("data-2"), 0, "What data do you key in twice?");
  assert.deepEqual(Q.normalize(JSON.parse(JSON.stringify(a))), a);
  assert.equal(Q.normalize({ items: [{ qid: "data-2", text: "Mine?", edited: true }] }).items[0].text, "Mine?");
  // Without the flag, the text comes from the bank as before.
  assert.equal(Q.normalize({ items: [{ qid: "data-2", text: "Mine?" }] }).items[0].text, QUESTIONS.find((q) => q.id === "data-2").text);
});

test("exports mark a reworded bank question as edited", () => {
  const a = Q.setText(withItems("goals-1"), 0, "Reworded *goal*?");
  assert.match(Q.toMarkdown(a), /### 1\. Reworded \\\*goal\\\*\?\n\n_Goals and success \(edited\)_/);
  assert.match(Q.toCSV(a), /\r\n1,Goals and success,Reworded \*goal\*\?,Question bank \(edited\),Everyone,,\r\n$/);
  assert.equal(Q.itemTag(a.items[0]), "Goals and success (edited)");
  assert.equal(Q.itemSource(withItems("goals-1").items[0]), "Question bank");
});

test("clearNotes empties every note and keeps the questions", () => {
  const a = Q.clearNotes(sample("returns-workshop"));
  assert.equal(a.items.length, sample("returns-workshop").items.length);
  assert.ok(a.items.every((x) => x.notes === ""));
});

test("an agenda holds at most MAX_ITEMS questions", () => {
  let a = Q.blankAgenda();
  for (let i = 0; i < Q.MAX_ITEMS + 5; i++) a = Q.addCustom(a, `Question ${i}?`);
  assert.equal(a.items.length, Q.MAX_ITEMS);
  assert.equal(Q.addQuestion(a, "goals-1").items.length, Q.MAX_ITEMS);
});

// ---------------------------------------------------------------------------
// normalize

test("normalize fixes bad fields", () => {
  const a = Q.normalize({ title: "  A   b ", meeting: "party", audience: "X", minutes: "abc", topics: ["rules", "zzz", "goals"], items: "no" });
  assert.deepEqual(a, { title: "A b", meeting: "kickoff", audience: "S", minutes: 60, date: "", attendees: "", topics: ["goals", "rules"], items: [] });
  assert.deepEqual(Q.normalize(null), Q.blankAgenda());
});

test("normalize keeps Anyone as the audience and limits the length", () => {
  assert.equal(Q.normalize({ audience: "" }).audience, "");
  assert.equal(Q.normalize({ minutes: 2 }).minutes, 60);
  assert.equal(Q.normalize({ minutes: 90.4 }).minutes, 90);
});

test("normalize refreshes bank text from the id and drops junk items", () => {
  const a = Q.normalize({ items: [{ qid: "goals-1", text: "stale", topic: "pain" }, null, 5, { text: "Mine?" }] });
  assert.equal(a.items.length, 2);
  assert.equal(a.items[0].text, QUESTIONS[0].text);
  assert.equal(a.items[0].topic, "goals");
  assert.deepEqual(a.items[1], { qid: "", topic: "", text: "Mine?", notes: "" });
});

// ---------------------------------------------------------------------------
// Summary

test("stats counts questions, notes and your own", () => {
  const s = Q.stats(sample("returns-workshop"));
  assert.equal(s.count, 11);
  assert.equal(s.answered, 4);
  assert.equal(s.custom, 2);
  assert.equal(s.perQuestion, 7);
});

test("stats lists the meeting's topics with no question yet", () => {
  const s = Q.stats({ meeting: "workshop", items: [{ qid: "rules-1" }] });
  assert.ok(!s.missing.includes("rules"));
  assert.ok(s.missing.includes("integrations"));
  assert.equal(Q.stats(sample("returns-workshop")).missing.includes("rules"), false);
});

test("summaryLine reads well", () => {
  assert.equal(Q.summaryLine(Q.blankAgenda()), "No questions yet.");
  assert.equal(Q.summaryLine({ minutes: 30, items: [{ qid: "goals-1", notes: "x" }] }), "1 question, 1 with notes, about 20 minutes each.");
});

// ---------------------------------------------------------------------------
// Exports

test("Markdown has a heading, the meeting details and numbered questions", () => {
  const md = Q.toMarkdown(sample("returns-workshop"));
  assert.match(md, /^# Returns process workshop\n/);
  assert.match(md, /- \*\*Meeting:\*\* Requirements workshop/);
  assert.match(md, /- \*\*Audience:\*\* Subject matter expert/);
  assert.match(md, /### 1\. What starts the process\?/);
  assert.match(md, /### 11\. /);
  assert.match(md, /## Actions and follow-ups/);
});

test("Markdown quotes notes and leaves space for missing answers", () => {
  const md = Q.toMarkdown(Q.setNotes(withItems("goals-1", "goals-2"), 0, "First\nSecond"));
  assert.match(md, /\*\*Answer:\*\*\n\n> First\n> Second\n/);
  assert.match(md, /### 2\. [^\n]+\n\n_Goals and success_\n\n\*\*Answer:\*\*\n\n\n\n/);
});

test("Markdown marks your own questions and escapes Markdown characters", () => {
  const md = Q.toMarkdown(Q.addCustom(Q.blankAgenda(), "Is *this* a [link]?", "data"));
  assert.match(md, /Is \\\*this\\\* a \\\[link\\\]\?/);
  assert.match(md, /_Your own question, Data_/);
});

// Bug: the Markdown agenda's Date and People there lines were always empty.
test("Date and People there are kept and fill the Markdown agenda", () => {
  const a = Q.normalize({ title: "T", date: "2026-03-01", attendees: "  Returns lead,   two advisers ", items: [{ qid: "goals-1" }] });
  assert.equal(a.date, "2026-03-01");
  assert.equal(a.attendees, "Returns lead, two advisers");
  const md = Q.toMarkdown(a);
  assert.match(md, /- \*\*Date:\*\* 1 March 2026\n/);
  assert.match(md, /- \*\*People there:\*\* Returns lead, two advisers\n/);
  // Still blank lines to fill in when they're empty, and Markdown is escaped.
  assert.match(Q.toMarkdown({}), /- \*\*Date:\*\* \n- \*\*People there:\*\* \n/);
  assert.match(Q.toMarkdown({ attendees: "*Sam* <lead>" }), /People there:\*\* \\\*Sam\\\* \\<lead\\>/);
});

test("normalizeDate keeps real dates only and formatDate reads well", () => {
  assert.equal(Q.normalizeDate("2026-12-10"), "2026-12-10");
  for (const bad of ["2026-02-30", "10/12/2026", "2026-13-01", "", null, "tomorrow"]) assert.equal(Q.normalizeDate(bad), "", String(bad));
  assert.equal(Q.formatDate("2026-12-10"), "10 December 2026");
  assert.equal(Q.formatDate("nope"), "");
  assert.equal(Q.blankAgenda().date, "");
  assert.equal(Q.blankAgenda().attendees, "");
});

// Bug: the printed copy lagged behind the agenda. Its heading line now comes
// from the agenda each time it's drawn.
test("printMeta gives the printed heading line, with date and people when known", () => {
  assert.equal(Q.printMeta(Q.blankAgenda()), "Untitled meeting · Kickoff · Sponsor · 60 minutes");
  assert.equal(Q.printMeta({ title: "T", meeting: "review", audience: "", minutes: 30, date: "2026-03-01", attendees: "Sam, Lee" }),
    "T · Review · Anyone · 30 minutes · 1 March 2026 · People there: Sam, Lee");
});

test("Markdown for an empty agenda uses a default title", () => {
  const md = Q.toMarkdown({ meeting: "review" });
  assert.match(md, /^# Review questions/);
  assert.match(md, /_No questions yet\._/);
});

test("CSV has a header and one row per question", () => {
  const csv = Q.toCSV(sample("reporting-interview"));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "No,Topic,Question,Source,For,Status,Notes or answer");
  assert.equal(lines.length, 1 + sample("reporting-interview").items.length);
  assert.match(lines[lines.length - 1], /^8,Reporting,Which three numbers.*,Your own,Everyone,,$/);
});

test("CSV quotes commas, quotes and line breaks", () => {
  const csv = Q.toCSV(Q.setNotes(withItems("goals-1"), 0, 'He said "yes",\nthen no'));
  assert.match(csv, /"He said ""yes"",\nthen no"/);
});

test("CSV guards against spreadsheet formulas", () => {
  assert.equal(Q.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(Q.csvCell("-5"), "'-5");
  assert.equal(Q.csvCell("@x"), "'@x");
  assert.equal(Q.csvCell("plain"), "plain");
});

// ---------------------------------------------------------------------------
// Samples

test("samples have ids, labels and only real bank ids", () => {
  assert.deepEqual(SAMPLES.map((s) => s.id), ["returns-workshop", "reporting-interview", "invoice-walkthrough"]);
  for (const s of SAMPLES) {
    assert.ok(s.label);
    for (const item of s.agenda.items) if (item.qid) assert.ok(QUESTIONS.some((q) => q.id === item.qid), item.qid);
    assert.equal(Q.normalize(s.agenda).items.length, s.agenda.items.length);
  }
});

test("each sample exports without problems", () => {
  for (const s of SAMPLES) {
    assert.ok(Q.toMarkdown(s.agenda).length > 200);
    assert.ok(Q.toCSV(s.agenda).split("\r\n").length > 3);
  }
});

// ---------------------------------------------------------------------------
// Copy formatted

const nasty = `<script>alert("x")</script> & 'quotes'`;

test("escapeHTML escapes the five special characters", () => {
  assert.equal(Q.escapeHTML(`<a href="x">Tom & 'Jerry'</a>`), "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;");
  assert.equal(Q.escapeHTML(null), "");
  assert.equal(Q.escapeHTML(5), "5");
});

test("toHTML gives a heading, the meeting details and a numbered list with answers", () => {
  const a = sample("returns-workshop");
  const html = Q.toHTML(a);
  assert.match(html, /^<h2>Returns process workshop<\/h2>\n<p><strong>Meeting:<\/strong> Requirements workshop<br><strong>Audience:<\/strong> Subject matter expert, IT or support<br>/);
  assert.match(html, /<strong>Date:<\/strong> <br><strong>People there:<\/strong> /);
  assert.equal((html.match(/<li><strong>/g) || []).length, a.items.length);
  assert.match(html, /<ol>\n<li><strong>What starts the process\? What tells you it&#39;s time to begin\?<\/strong><br><em>Current process · For: Subject matter expert · Asked<\/em><br><strong>Answer:<\/strong> A customer asks/);
  assert.match(html, /<h3>Actions and follow-ups<\/h3>\n<ul><li>Follow up question 4: Who can override a rule/);
  assert.doesNotMatch(html, /\*\*|###|<script/);
});

test("toHTML escapes everything typed into the page", () => {
  let a = Q.addCustom({ title: nasty, attendees: nasty }, nasty, "data");
  a = Q.setNotes(a, 0, `${nasty}\nsecond line`);
  const html = Q.toHTML(a);
  assert.doesNotMatch(html, /<script|alert\("x"\)|'quotes'/);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &#39;quotes&#39;/);
  assert.match(html, /<br>second line<\/li>/);
  assert.match(Q.toHTML({}), /<p><em>No questions yet\.<\/em><\/p>$/);
});

test("toPlainText reads as plain text, with no Markdown or HTML", () => {
  const text = Q.toPlainText(sample("returns-workshop"));
  assert.match(text, /^Returns process workshop\nMeeting: Requirements workshop\nAudience: Subject matter expert, IT or support\nLength: 90 minutes\nDate:\n/);
  assert.match(text, /\n1\. What starts the process\? What tells you it's time to begin\?\n   Current process · For: Subject matter expert · Asked\n   Answer: A customer asks/);
  assert.doesNotMatch(text, /\*\*|#|<[a-z]/);
});

test("toTableHTML is a bordered table with a header row and one row per question", () => {
  const a = Q.setNotes(Q.addCustom(withItems("goals-1"), nasty), 1, "one\ntwo");
  const html = Q.toTableHTML(a);
  assert.match(html, /^<table style="border-collapse:collapse">\n<thead><tr>/);
  assert.equal((html.match(/<th /g) || []).length, 7);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
  assert.match(html, /border:1px solid/);
  assert.match(html, /<td [^>]*>one<br>two<\/td>/);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;script&gt;/);
});

test("toTSV gives tab-separated rows for Excel, with no BOM", () => {
  const a = Q.setNotes(Q.addCustom(withItems("goals-1"), "=SUM(A1)"), 0, "a\tb\nc");
  const lines = Q.toTSV(a).split("\r\n");
  assert.equal(lines[0], "No\tTopic\tQuestion\tSource\tFor\tStatus\tNotes or answer");
  assert.equal(lines[1].split("\t").length, 7);
  assert.equal(lines[1].split("\t")[6], "a b c");
  assert.equal(lines[2], "2\t\t'=SUM(A1)\tYour own\tEveryone\t\t");
  assert.notEqual(Q.toTSV(a).charCodeAt(0), 0xfeff);
});

// ---------------------------------------------------------------------------
// The page

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "..", "src", "app.js"), "utf8");

test("the page keeps the strict policy and has no inline scripts or styles", () => {
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /\sstyle="|<style/);
  assert.doesNotMatch(app, /\.innerHTML|insertAdjacentHTML|fetch\(|XMLHttpRequest/);
});

test("the page has Undo, Back to my work, Copy formatted and the date and people fields", () => {
  assert.match(html, /<button type="button" id="undo" disabled>Undo<\/button>/);
  assert.match(html, /<button type="button" id="state-note-back" hidden>Back to my work<\/button>/);
  assert.match(html, /<button type="button" id="copy-formatted">Copy formatted<\/button>/);
  assert.match(html, /<label for="date">/);
  assert.match(html, /<label for="attendees">/);
});

test("the CSV download starts with a byte-order mark for Excel", () => {
  assert.match(app, /"\\uFEFF" \+ \$\("export"\)\.value\], \{ type: "text\/csv;charset=utf-8" \}/);
});
