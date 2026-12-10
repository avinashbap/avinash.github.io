// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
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

test("setNotes keeps line breaks and setText rewords only your own questions", () => {
  let a = Q.addCustom(withItems("goals-1"), "Mine?");
  a = Q.setNotes(a, 0, "line one\r\nline two");
  assert.equal(a.items[0].notes, "line one\nline two");
  assert.equal(Q.setText(a, 0, "Changed").items[0].text, QUESTIONS[0].text);
  assert.equal(Q.setText(a, 1, "Changed?").items[1].text, "Changed?");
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
  assert.deepEqual(a, { title: "A b", meeting: "kickoff", audience: "S", minutes: 60, topics: ["goals", "rules"], items: [] });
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

test("Markdown for an empty agenda uses a default title", () => {
  const md = Q.toMarkdown({ meeting: "review" });
  assert.match(md, /^# Review questions/);
  assert.match(md, /_No questions yet\._/);
});

test("CSV has a header and one row per question", () => {
  const csv = Q.toCSV(sample("reporting-interview"));
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], "No,Topic,Question,Source,Notes or answer");
  assert.equal(lines.length, 1 + sample("reporting-interview").items.length);
  assert.match(lines[lines.length - 1], /^8,Reporting,Which three numbers.*,Your own,$/);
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
  assert.deepEqual(SAMPLES.map((s) => s.id), ["returns-workshop", "reporting-interview"]);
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
