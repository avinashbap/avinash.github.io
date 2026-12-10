// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../src/queue.js");
const E = require("../src/explain.js");
const S = require("../src/state.js");

const week = Q.period("week");
const sprint = Q.period("sprint");
const day = Q.period("custom", 1);
const growing = { waiting: 30, finished: 10, arrivals: 12 };
const shrinking = { waiting: 60, finished: 30, arrivals: 24 };
const steady = { waiting: 24, finished: 8, arrivals: 8 };

test("the headline says how long a new item waits", () => {
  assert.equal(E.headline(growing, week), "A new item joining now will wait about 3 weeks (1.5 sprints) before it's picked up.");
  assert.equal(E.headline(steady, day), "A new item joining now will wait about 3 days before it's picked up.");
  assert.equal(E.headline({ waiting: 1, finished: 10, arrivals: null }, week), "A new item joining now will wait less than a day before it's picked up.");
  assert.equal(E.headline({ waiting: 0, finished: 10, arrivals: null }, week), "Nothing is waiting, so a new item joining now would be picked up straight away.");
  assert.equal(E.headline({ waiting: 1e9, finished: 1, arrivals: null }, week), "A new item joining now will wait more than 100 years before it's picked up.");
});

test("the formula shows the unrounded sum", () => {
  assert.equal(E.formula(growing, week), "30 waiting ÷ 10 finished a week = 3 weeks.");
  assert.equal(E.formula({ waiting: 30, finished: 11 }, week), "30 waiting ÷ 11 finished a week = 2.7 weeks.");
  assert.equal(E.formula({ waiting: 10, finished: 10 }, week), "10 waiting ÷ 10 finished a week = 1 week.");
  assert.equal(E.formula(shrinking, sprint), "60 waiting ÷ 30 finished a sprint = 2 sprints.");
  assert.equal(E.formula(steady, day), "24 waiting ÷ 8 finished a day = 3 days.");
  assert.equal(E.formula({ waiting: 27, finished: 10 }, Q.period("custom", 10)), "27 waiting ÷ 10 finished every 10 days = 2.7 periods of 10 days (27 days).");
  assert.equal(E.formula({ waiting: 1234567, finished: 2.5 }, week), "1,234,567 waiting ÷ 2.5 finished a week = 493,827 weeks.");
});

test("trend and clearing phrases for each kind of queue", () => {
  assert.equal(E.trendPhrase(growing, week), "Growing by 2 a week");
  assert.equal(E.trendDetail(growing, week), "12 arrive and 10 are finished a week.");
  assert.equal(E.clearPhrase(growing, week), "Not at this rate");
  assert.match(E.clearDetail(growing), /More arrive than are finished/);

  assert.equal(E.trendPhrase(shrinking, sprint), "Shrinking by 6 a sprint");
  assert.equal(E.clearPhrase(shrinking, sprint), "In about 4.5 months (10 sprints)");
  assert.equal(E.clearDetail(shrinking), "If today's rates hold.");

  assert.equal(E.trendPhrase(steady, day), "Steady");
  assert.equal(E.trendDetail(steady, day), "About as many arrive as are finished: 8 a day.");
  assert.equal(E.clearPhrase(steady, day), "Not at this rate");
  assert.match(E.clearDetail(steady), /stays the same size/);

  const empty = { waiting: 0, finished: 8, arrivals: 3 };
  assert.equal(E.trendPhrase(empty, week), "Empty");
  assert.equal(E.clearPhrase(empty, week), "Already empty");

  const unknown = { waiting: 30, finished: 10, arrivals: null };
  assert.equal(E.trendPhrase(unknown, week), "Unknown");
  assert.equal(E.clearPhrase(unknown, week), "Unknown");
  assert.match(E.trendDetail(unknown, week), /Add how many new items arrive/);
});

test("the later phrase describes the end of the projection", () => {
  assert.deepEqual(E.laterPhrase(Q.outlook(growing), week), { label: "In 12 weeks", value: "54 waiting", detail: "Wait about 5.5 weeks" });
  assert.deepEqual(E.laterPhrase(Q.outlook(shrinking), sprint), { label: "In 12 sprints", value: "0 waiting", detail: "No wait" });
  assert.equal(E.laterPhrase(Q.outlook(steady), Q.period("custom", 10)).label, "In 120 days");
});

test("the projection summary is a text alternative for the chart", () => {
  const cmp = Q.compareLevers(growing, { finishMore: 20, fewerIn: 10, remove: 5 });
  assert.equal(E.projectionSummary(cmp.today, null, week),
    "Over the next 12 weeks at today's rates, the queue grows from 30 to 54 items, and the wait for a new item goes from about 3 weeks to about 5.5 weeks.");
  assert.match(E.projectionSummary(cmp.today, cmp.together, week), /With your what-if changes, it would end at 11 items, with a wait of about 6 days\.$/);
  assert.equal(E.projectionSummary(Q.outlook(shrinking), null, sprint),
    "Over the next 12 sprints at today's rates, the queue shrinks from 60 to 0 items, clearing in about 4.5 months (10 sprints), and the wait for a new item goes from about 4 weeks to nothing.");
  assert.equal(E.projectionSummary(Q.outlook(steady), Q.outlook({ waiting: 0, finished: 10, arrivals: 8 }), day),
    "Over the next 12 days at today's rates, the queue stays at 24 items, and the wait for a new item stays at about 3 days. With your what-if changes, it would end empty, with no wait.");
  assert.match(E.projectionSummary(Q.outlook({ waiting: 1, finished: 1, arrivals: 1 }), null, week), /stays at 1 item,/);
});

test("lever labels and their effects", () => {
  const cmp = Q.compareLevers(growing, { finishMore: 20, fewerIn: 10, remove: 5 });
  assert.equal(E.leverLabel("finishMore", 20, week), "Finish 20% more each week");
  assert.equal(E.leverLabel("fewerIn", 10, week), "Let 10% fewer new items in");
  assert.equal(E.leverLabel("remove", 5, week), "Remove 5 stale items now");
  assert.equal(E.leverLabel("remove", 1, week), "Remove 1 stale item now");
  assert.equal(E.leverLabel("finishMore", 20, Q.period("custom", 10)), "Finish 20% more every 10 days");
  assert.equal(E.leverEffect("finishMore", 20, cmp, week), "12 finished a week, up from 10.");
  assert.equal(E.leverEffect("fewerIn", 10, cmp, week), "10.8 arriving a week, down from 12.");
  assert.equal(E.leverEffect("remove", 5, cmp, week), "25 waiting, down from 30.");
  assert.equal(E.leverEffect("finishMore", 0, cmp, week), "No change: 10 finished a week.");
  assert.equal(E.leverEffect("remove", 0, cmp, week), "No change: 30 waiting.");
  const assumed = Q.compareLevers({ waiting: 30, finished: 10, arrivals: null }, { fewerIn: 20 });
  assert.equal(E.leverEffect("fewerIn", 20, assumed, week), "8 arriving a week, down from 10 (assumed).");
});

test("the best-lever sentence names the winner with numbers", () => {
  assert.equal(E.bestSentence(Q.compareLevers(growing, {}), week), "Move a slider to see what each change would do.");
  assert.equal(E.bestSentence(Q.compareLevers(growing, { finishMore: 20, fewerIn: 10, remove: 5 }), week),
    "At these settings, the biggest help is to finish 20% more each week. After 12 weeks, the wait for a new item would be about 2.5 weeks with this change, compared with about 5.5 weeks at today's rates.");
  assert.equal(E.bestSentence(Q.compareLevers(shrinking, { remove: 10 }), sprint),
    "At these settings, the biggest help is to remove 10 stale items now. Right now, the wait for a new item would be about 3.5 weeks with this change, compared with about 4 weeks at today's rates.");
  assert.match(E.bestSentence(Q.compareLevers(steady, { finishMore: 25 }), day), /would be zero with this change, compared with about 3 days/);
  assert.equal(E.bestSentence(Q.compareLevers({ waiting: 30, finished: 10, arrivals: 0 }, { fewerIn: 50 }), week),
    "None of these changes shortens the wait at these settings.");
});

test("the people sentence shows more arrivals lengthen the wait", () => {
  const text = E.peopleSentence(growing, week, 20);
  assert.equal(text,
    "For example, if extra people meant 20% more items arrived each week, while 10 were still finished a week, then after 12 weeks the wait for a new item would be about 8.5 weeks, compared with about 5.5 weeks at today's rates. Finishing 20% more instead would make it about 2.5 weeks.");
  assert.match(E.peopleSentence({ waiting: 30, finished: 10, arrivals: null }, week), /20% more items arrived/);
});

test("waitWord says zero instead of 'no wait' inside sentences", () => {
  assert.equal(E.waitWord(0, week), "zero");
  assert.equal(E.waitWord(3, week), "about 3 weeks");
});

test("the copied summary has the answer, the trend, the what-ifs and the link", () => {
  const cmp = Q.compareLevers(growing, { finishMore: 20, fewerIn: 10, remove: 5 });
  const text = E.summaryText({ name: "Stories waiting for sign-off", queue: growing, p: week, cmp, levers: {}, link: "index.html#q=30" });
  const lines = text.split("\n");
  assert.equal(lines[0], "Stories waiting for sign-off");
  assert.ok(text.includes("A new item joining now will wait about 3 weeks (1.5 sprints) before it's picked up."));
  assert.ok(text.includes("Trend: Growing by 2 a week"));
  assert.ok(text.includes("In 12 weeks: 54 waiting, wait about 5.5 weeks"));
  assert.ok(text.includes("- Finish 20% more each week"));
  assert.ok(text.includes("- Remove 5 stale items now"));
  assert.equal(lines[lines.length - 1], "index.html#q=30");

  const plain = E.summaryText({ name: "", queue: { waiting: 30, finished: 10, arrivals: null }, p: week, cmp: Q.compareLevers({ waiting: 30, finished: 10, arrivals: null }, {}), levers: {} });
  assert.equal(plain.split("\n")[0], "Your queue");
  assert.ok(!plain.includes("Trend:"));
  assert.ok(!plain.includes("What if"));
});

test("no sentence has an exclamation mark or leaks NaN, Infinity or undefined", () => {
  const queues = [growing, shrinking, steady, { waiting: 0, finished: 5, arrivals: 9 }, { waiting: 7, finished: 0.3, arrivals: null }, { waiting: 1e9, finished: 1, arrivals: 1e9 }];
  const periods = [week, sprint, Q.period("month"), day, Q.period("custom", 10)];
  for (const queue of queues) {
    for (const p of periods) {
      const cmp = Q.compareLevers(queue, { finishMore: 30, fewerIn: 40, remove: 3 });
      const all = [
        E.headline(queue, p), E.formula(queue, p), E.trendPhrase(queue, p), E.trendDetail(queue, p),
        E.clearPhrase(queue, p), E.clearDetail(queue), E.projectionSummary(cmp.today, cmp.together, p),
        E.bestSentence(cmp, p), E.peopleSentence(queue, p, 30),
        E.summaryText({ name: "x", queue, p, cmp, levers: {} }),
      ].join("\n");
      assert.doesNotMatch(all, /NaN|Infinity|infinite|undefined|null|!/, `${JSON.stringify(queue)} per ${p.one}`);
    }
  }
});

// Printing, the projection table, CSV and "Copy formatted"

test("inputsSummary gives the numbers in one line", () => {
  const v = S.validate({ ...S.EMPTY, name: "bugs to triage", waiting: "30", finished: "10", arrivals: "", finishMore: "20", remove: "5" });
  assert.equal(E.inputsSummary(v), "Bugs to triage: 30 waiting, 10 finished a week, new items arriving not given. What-if changes: finish 20% more each week, remove 5 stale items now.");
  assert.equal(E.inputsSummary(S.validate(S.EMPTY)), "Your queue: items waiting not entered, items finished not entered, new items arriving not given.");
});

test("projectionRows has one row per period and two more columns with changes", () => {
  const plain = E.projectionRows(Q.compareLevers(growing, {}), week);
  assert.deepEqual(plain.head, ["Weeks from now", "Items waiting", "Wait for a new item"]);
  assert.equal(plain.rows.length, Q.HORIZON + 1);
  assert.deepEqual(plain.rows[0], ["Now", "30", "3 weeks"]);
  assert.match(plain.caption, /next 12 weeks/);
  const changed = E.projectionRows(Q.compareLevers(growing, { finishMore: 20 }), week);
  assert.equal(changed.head.length, 5);
  assert.ok(changed.rows.every((r) => r.length === 5));
  assert.equal(E.projectionRows(Q.compareLevers(growing, {}), Q.period("custom", 10)).rows[1][0], "10");
});

test("projectionCSV quotes commas and guards against formulas", () => {
  const csv = E.projectionCSV(Q.compareLevers({ waiting: 3000, finished: 10, arrivals: 12 }, { finishMore: 20 }), week);
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], 'Weeks from now,Items waiting,Wait for a new item,"Items waiting, with your changes","Wait, with your changes"');
  assert.equal(lines.length, Q.HORIZON + 2);
  assert.match(lines[1], /^Now,"3,000",/);
  assert.ok(!csv.startsWith("﻿"), "the download adds the byte-order mark, not the builder");
  assert.equal(E.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(E.csvCell("-5"), "'-5");
  assert.equal(E.csvCell('say "hi", then'), '"say ""hi"", then"');
});

test("projectionTSV is tab-separated with no stray tabs or line breaks", () => {
  const tsv = E.projectionTSV(Q.compareLevers(growing, { fewerIn: 10 }), sprint);
  const lines = tsv.trim().split("\r\n");
  assert.equal(lines.length, Q.HORIZON + 2);
  assert.ok(lines.every((l) => l.split("\t").length === 5));
  assert.equal(lines[0].split("\t")[0], "Sprints from now");
});

test("summaryHTML escapes everything typed and has the answer and the table", () => {
  const cmp = Q.compareLevers(growing, { finishMore: 20 });
  const html = E.summaryHTML({ name: `<script>alert("x")</script> & 'co'`, queue: growing, p: week, cmp, levers: {}, link: 'index.html#name="><img>' });
  assert.ok(!html.includes("<script>"));
  assert.match(html, /^<h2>&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &#39;co&#39;<\/h2>/);
  assert.match(html, /href="index\.html#name=&quot;&gt;&lt;img&gt;"/);
  assert.match(html, /<strong>A new item joining now will wait about 3 weeks/);
  assert.match(html, /<h3>What if we:<\/h3>/);
  assert.equal((html.match(/<table/g) || []).length, 1);
  assert.equal((html.match(/<tr>/g) || []).length, Q.HORIZON + 2);
  assert.equal((html.match(/<th /g) || []).length, 5 + Q.HORIZON + 1);
  assert.match(html, /border:1px solid #999/);
});

test("summaryHTML without an arrival rate has no table", () => {
  const queue = { waiting: 30, finished: 10, arrivals: null };
  const html = E.summaryHTML({ name: "", queue, p: week, cmp: Q.compareLevers(queue, {}), levers: {} });
  assert.match(html, /^<h2>Your queue<\/h2>/);
  assert.ok(!html.includes("<table"));
  assert.ok(!html.includes("Trend:"));
});
