// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../src/queue.js");
const E = require("../src/explain.js");
const S = require("../src/state.js");
const { SAMPLES } = require("../src/samples.js");

const raw = (changes) => ({ ...S.DEFAULTS, ...changes });

test("parseNumber accepts plain numbers and thousands separators", () => {
  assert.deepEqual(S.parseNumber("30"), { value: 30 });
  assert.deepEqual(S.parseNumber(" 2.5 "), { value: 2.5 });
  assert.deepEqual(S.parseNumber(".5"), { value: 0.5 });
  assert.deepEqual(S.parseNumber("1,000"), { value: 1000 });
  assert.deepEqual(S.parseNumber("1,234,567"), { value: 1234567 });
  assert.deepEqual(S.parseNumber("1e3"), { value: 1000 });
  assert.deepEqual(S.parseNumber("-4"), { value: -4 });
  assert.deepEqual(S.parseNumber(""), { blank: true });
  assert.deepEqual(S.parseNumber("   "), { blank: true });
  assert.deepEqual(S.parseNumber(undefined), { blank: true });
});

test("parseNumber rejects things that only look like numbers", () => {
  for (const text of ["abc", "2,5", "1,00", "0x10", "Infinity", "1e999", "3 weeks", "1.2.3", "--1", "=1+1"]) {
    assert.deepEqual(S.parseNumber(text), { error: true }, text);
  }
});

test("the default values are the worked example and are valid", () => {
  const v = S.validate(S.DEFAULTS);
  assert.equal(v.ok, true);
  assert.deepEqual(v.queue, { waiting: 30, finished: 10, arrivals: null });
  assert.equal(v.period.id, "week");
  assert.equal(v.values.name, S.DEFAULT_NAME);
  assert.deepEqual(v.levers, { finishMore: 0, fewerIn: 0, remove: 0 });
});

test("blank required fields get friendly messages; an all-blank form is 'empty'", () => {
  const v = S.validate(raw({ waiting: "", finished: "" }));
  assert.equal(v.ok, false);
  assert.equal(v.empty, true);
  assert.equal(v.queue, null);
  assert.match(v.errors.waiting, /Enter how many items are waiting now/);
  assert.match(v.errors.finished, /finished in a typical week/);
  const one = S.validate(raw({ waiting: "" }));
  assert.equal(one.empty, false);
  assert.ok(one.errors.waiting);
  assert.ok(!one.errors.finished);
});

test("zero or negative throughput is explained, not divided by", () => {
  const zero = S.validate(raw({ finished: "0" }));
  assert.equal(zero.queue, null);
  assert.match(zero.errors.finished, /If nothing is finished, the queue never moves/);
  assert.match(S.validate(raw({ finished: "0", period: "sprint" })).errors.finished, /typical sprint/);
  assert.match(S.validate(raw({ finished: "-3" })).errors.finished, /can't be negative/);
  assert.equal(S.validate(raw({ finished: "0.5" })).queue.finished, 0.5);
});

test("items waiting must be a whole number of zero or more", () => {
  assert.match(S.validate(raw({ waiting: "-1" })).errors.waiting, /can't be negative/);
  assert.match(S.validate(raw({ waiting: "2.5" })).errors.waiting, /whole number/);
  assert.match(S.validate(raw({ waiting: "lots" })).errors.waiting, /as a number/);
  assert.equal(S.validate(raw({ waiting: "0" })).queue.waiting, 0);
});

test("arrivals are optional; blank means unknown", () => {
  assert.equal(S.validate(raw({ arrivals: "" })).queue.arrivals, null);
  assert.equal(S.validate(raw({ arrivals: "0" })).queue.arrivals, 0);
  assert.equal(S.validate(raw({ arrivals: "12" })).queue.arrivals, 12);
  assert.match(S.validate(raw({ arrivals: "-2" })).errors.arrivals, /can't be negative. Leave it blank/);
  assert.match(S.validate(raw({ arrivals: "twelve" })).errors.arrivals, /or leave it blank/);
});

test("very large numbers are refused politely", () => {
  assert.match(S.validate(raw({ waiting: "2000000000" })).errors.waiting, /under 1 billion/);
  assert.match(S.validate(raw({ finished: "1e12" })).errors.finished, /under 1 billion/);
  assert.equal(S.validate(raw({ waiting: "1,000,000,000" })).ok, true);
});

test("custom periods need a whole number of days from 1 to 366", () => {
  const ten = S.validate(raw({ period: "custom", days: "10" }));
  assert.equal(ten.ok, true);
  assert.equal(ten.period.days, 10);
  assert.equal(ten.period.every, "every 10 days");
  assert.equal(S.validate(raw({ period: "custom", days: "1" })).period.one, "day");
  assert.match(S.validate(raw({ period: "custom", days: "" })).errors.days, /how many days/);
  assert.match(S.validate(raw({ period: "custom", days: "0" })).errors.days, /from 1 to 366/);
  assert.match(S.validate(raw({ period: "custom", days: "400" })).errors.days, /from 1 to 366/);
  assert.match(S.validate(raw({ period: "custom", days: "2.5" })).errors.days, /from 1 to 366/);
  // While the days are missing, messages still read naturally.
  assert.match(S.validate(raw({ period: "custom", days: "", finished: "" })).errors.finished, /typical period,/);
  // Days are ignored for the standard periods, and unknown periods fall back to a week.
  assert.equal(S.validate(raw({ period: "week", days: "abc" })).ok, true);
  assert.equal(S.validate(raw({ period: "fortnight" })).period.id, "week");
});

test("what-if levers: percentages, a trailing % sign, and removing no more than is waiting", () => {
  const v = S.validate(raw({ finishMore: "20%", fewerIn: "10", remove: "5" }));
  assert.deepEqual(v.levers, { finishMore: 20, fewerIn: 10, remove: 5 });
  assert.deepEqual(S.validate(raw({ finishMore: "", fewerIn: "", remove: "" })).levers, { finishMore: 0, fewerIn: 0, remove: 0 });
  assert.equal(S.validate(raw({ remove: "45" })).levers.remove, 30);
  assert.match(S.validate(raw({ fewerIn: "150" })).errors.fewerIn, /from 0 to 100/);
  assert.match(S.validate(raw({ finishMore: "-10" })).errors.finishMore, /from 0 to 500/);
  assert.match(S.validate(raw({ remove: "2.5" })).errors.remove, /whole number/);
});

test("a bad what-if value doesn't hide the main answer", () => {
  const v = S.validate(raw({ fewerIn: "lots", finishMore: "20" }));
  assert.equal(v.ok, false);
  assert.ok(v.queue, "the queue is still ready");
  assert.equal(v.levers.fewerIn, 0);
  assert.equal(v.values.fewerIn, null);
  assert.equal(v.levers.finishMore, 20);
});

test("names are tidied and kept short", () => {
  assert.equal(S.validate(raw({ name: "  bugs   to   triage  " })).values.name, "bugs to triage");
  assert.equal(S.validate(raw({ name: "x".repeat(200) })).values.name.length, 80);
  assert.equal(S.validate(raw({ name: "" })).values.name, "");
});

test("the hash keeps the numbers in the documented short form", () => {
  assert.equal(S.toHash(raw({ arrivals: "12" })), "#q=30&done=10&per=week&in=12");
  assert.equal(S.toHash(raw({})), "#q=30&done=10&per=week");
  assert.equal(S.toHash(raw({ period: "custom", days: "10" })), "#q=30&done=10&per=custom&days=10");
  assert.equal(S.toHash(raw({ days: "10" })), "#q=30&done=10&per=week", "days only for custom periods");
  assert.equal(S.toHash(raw({ finishMore: "20", fewerIn: "0", remove: "5" })), "#q=30&done=10&per=week&more=20&stale=5");
  assert.equal(S.toHash(raw({ name: "Bugs & fixes = fun?" })), "#q=30&done=10&per=week&name=Bugs+%26+fixes+%3D+fun%3F");
});

test("the documented example link reads back", () => {
  const state = S.fromHash("#q=30&done=10&per=week&in=12");
  assert.deepEqual(state.raw, { ...S.DEFAULTS, arrivals: "12" });
  const v = S.validate(state.raw);
  assert.deepEqual(v.queue, { waiting: 30, finished: 10, arrivals: 12 });
});

test("hash round trip for every kind of value", () => {
  const original = raw({ name: "Bugs & fixes = fun?", waiting: "45", finished: "2.5", period: "custom", days: "10", arrivals: "3", finishMore: "15", fewerIn: "25", remove: "4" });
  assert.deepEqual(S.fromHash(S.toHash(original)).raw, original);
});

test("hashes that aren't ours are ignored, and odd values are made safe", () => {
  assert.equal(S.fromHash(""), null);
  assert.equal(S.fromHash("#"), null);
  assert.equal(S.fromHash("#how-private"), null);
  assert.equal(S.fromHash("#answer"), null);
  assert.deepEqual(S.fromHash("#sample=sign-off"), { sample: "sign-off" });
  const odd = S.fromHash(`#q=${"9".repeat(100)}&per=fortnight&name=${"n".repeat(300)}&evil=1`).raw;
  assert.equal(odd.waiting.length, 30);
  assert.equal(odd.name.length, 80);
  assert.equal(odd.period, "week");
  assert.ok(!("evil" in odd));
  // A link with only some numbers leaves the rest blank, so the form asks for them.
  const partial = S.fromHash("#q=12").raw;
  assert.equal(partial.finished, "");
  assert.match(S.validate(partial).errors.finished, /Enter how many items are finished/);
  // Broken percent-encoding doesn't throw.
  assert.ok(S.fromHash("#q=%E0%A4%A&done=5"));
});

test("every sample loads, validates and has a stable, unique id", () => {
  const ids = SAMPLES.map((s) => s.id);
  assert.deepEqual(ids, ["sign-off", "triage", "access", "invoices"]);
  for (const s of SAMPLES) {
    assert.match(s.id, /^[\w-]+$/);
    assert.ok(s.label && s.raw.name, s.id);
    const v = S.validate(s.raw);
    assert.equal(v.ok, true, `${s.id}: ${JSON.stringify(v.errors)}`);
    assert.notEqual(v.queue.arrivals, null, `${s.id} has arrivals so it shows a chart`);
    assert.deepEqual(S.fromHash(`#sample=${s.id}`), { sample: s.id });
    assert.deepEqual(S.fromHash(S.toHash(s.raw)).raw, s.raw, `${s.id} survives a link`);
  }
});

test("the sign-off sample grows, as in the article, and finishing faster helps most", () => {
  const v = S.validate(SAMPLES[0].raw);
  assert.equal(E.headline(v.queue, v.period), "A new item joining now will wait about 3 weeks (1.5 sprints) before it's picked up.");
  assert.equal(Q.trend(v.queue).direction, "growing");
  assert.equal(E.trendPhrase(v.queue, v.period), "Growing by 2 a week");
  assert.equal(E.clearPhrase(v.queue, v.period), "Not at this rate");
  const cmp = Q.compareLevers(v.queue, v.levers);
  assert.equal(cmp.changed, true);
  assert.equal(cmp.best, "finishMore");
  // The article's table: after 4 weeks of 12 in and 10 out, 38 are waiting.
  assert.equal(Q.project(v.queue, 4)[4].waiting, 38);
});

test("the triage sample shrinks and clears", () => {
  const v = S.validate(SAMPLES[1].raw);
  assert.equal(Q.trend(v.queue).direction, "shrinking");
  assert.equal(E.trendPhrase(v.queue, v.period), "Shrinking by 6 a sprint");
  assert.equal(E.clearPhrase(v.queue, v.period), "In about 4.5 months (10 sprints)");
  assert.equal(Q.compareLevers(v.queue, v.levers).best, "remove");
});

test("the access sample is steady", () => {
  const v = S.validate(SAMPLES[2].raw);
  assert.equal(v.period.one, "day");
  assert.equal(Q.trend(v.queue).direction, "steady");
  assert.equal(E.headline(v.queue, v.period), "A new item joining now will wait about 3 days before it's picked up.");
  assert.equal(Q.compareLevers(v.queue, v.levers).best, "finishMore");
});

test("the supplier invoices sample is a monthly finance queue that grows", () => {
  const v = S.validate(SAMPLES[3].raw);
  assert.equal(v.period.one, "month");
  assert.equal(Q.trend(v.queue).direction, "growing");
  assert.equal(E.trendPhrase(v.queue, v.period), "Growing by 40 a month");
  assert.equal(E.headline(v.queue, v.period), "A new item joining now will wait about 2.5 weeks (1.3 sprints) before it's picked up.");
  assert.equal(Q.compareLevers(v.queue, v.levers).best, "finishMore");
});

// Changing the period converts the rates, so they keep their meaning.

test("week to sprint doubles the rates; the count waiting stays", () => {
  const change = S.convertPeriod({ ...S.EMPTY, waiting: "30", finished: "10", arrivals: "12", period: "week" }, "sprint");
  assert.equal(change.raw.period, "sprint");
  assert.equal(change.raw.waiting, "30");
  assert.equal(change.raw.finished, "20");
  assert.equal(change.raw.arrivals, "24");
  assert.deepEqual(change.changes.map((c) => [c.field, c.from, c.to]), [["finished", "10", "20"], ["arrivals", "12", "24"]]);
  assert.equal(E.periodChangeSentence(change), "The rates were converted to match: 10 finished a week is 20 a sprint, and 12 arriving a week is 24 a sprint.");
});

test("sprint to week halves the rates, and the wait in days doesn't change", () => {
  const before = { ...S.EMPTY, waiting: "60", finished: "30", arrivals: "24", period: "sprint" };
  const change = S.convertPeriod(before, "week");
  assert.equal(change.raw.finished, "15");
  assert.equal(change.raw.arrivals, "12");
  const days = (r) => {
    const v = S.validate(r);
    return Q.waitPeriods(v.queue.waiting, v.queue.finished) * v.period.days;
  };
  assert.equal(days(change.raw), days(before));
});

test("week to month and back returns the number that was typed", () => {
  const month = S.convertPeriod({ ...S.EMPTY, finished: "10", period: "week" }, "month");
  assert.equal(month.raw.finished, "43.48");
  assert.equal(S.convertPeriod(month.raw, "week").raw.finished, "10");
});

test("switching to custom days starts from the old period's length", () => {
  const custom = S.convertPeriod({ ...S.EMPTY, finished: "10", period: "week" }, "custom");
  assert.equal(custom.raw.days, "7");
  assert.equal(custom.raw.finished, "10");
  assert.equal(E.periodChangeSentence(custom), "");
  const set = S.convertPeriod({ ...S.EMPTY, finished: "10", period: "week", days: "10" }, "custom");
  assert.equal(set.raw.days, "10");
  assert.equal(set.raw.finished, "14.29");
  assert.match(E.periodChangeSentence(set), /10 finished a week is 14\.29 every 10 days/);
  assert.equal(S.convertPeriod({ ...S.EMPTY, finished: "8", period: "custom", days: "1" }, "week").raw.finished, "56");
});

test("blank, invalid and unknown rates aren't converted", () => {
  const blank = S.convertPeriod({ ...S.EMPTY, waiting: "30", finished: "", arrivals: "lots", period: "week" }, "sprint");
  assert.equal(blank.raw.finished, "");
  assert.equal(blank.raw.arrivals, "lots");
  assert.deepEqual(blank.changes, []);
  assert.equal(blank.unknown, false);
  const noDays = S.convertPeriod({ ...S.EMPTY, finished: "10", period: "custom", days: "" }, "week");
  assert.equal(noDays.raw.finished, "10");
  assert.equal(noDays.unknown, true);
  assert.match(E.periodChangeSentence(noDays), /weren't converted.*per week/);
});

test("a tiny rate never rounds to zero, and the same period changes nothing", () => {
  assert.equal(S.convertPeriod({ ...S.EMPTY, finished: "0.001", period: "sprint" }, "week").raw.finished, "0.0005");
  const same = S.convertPeriod({ ...S.EMPTY, finished: "10", period: "week" }, "week");
  assert.deepEqual(same.changes, []);
  assert.equal(same.raw.finished, "10");
});
