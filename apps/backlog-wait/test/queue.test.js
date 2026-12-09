// Run with: node --test
const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../src/queue.js");

const week = Q.period("week");
const growing = { waiting: 30, finished: 10, arrivals: 12 };

test("the wait is items waiting divided by items finished", () => {
  assert.equal(Q.waitPeriods(30, 10), 3);
  assert.equal(Q.waitPeriods(5, 2), 2.5);
  assert.equal(Q.waitPeriods(0, 10), 0);
  assert.equal(Q.waitPeriods(30, 0), Infinity);
  assert.ok(Number.isNaN(Q.waitPeriods(NaN, 10)));
  assert.ok(Number.isNaN(Q.waitPeriods(30, NaN)));
});

test("periods have a length and the words for them", () => {
  assert.equal(Q.period("week").days, 7);
  assert.equal(Q.period("sprint").days, 14);
  assert.ok(Math.abs(Q.period("month").days - 30.4375) < 1e-9);
  assert.deepEqual(Q.period("custom", 1), { id: "custom", days: 1, one: "day", many: "days", every: "a day", each: "each day" });
  const ten = Q.period("custom", 10);
  assert.equal(ten.days, 10);
  assert.equal(ten.every, "every 10 days");
  assert.equal(ten.many, "periods of 10 days");
  assert.equal(Q.span(12, week), "12 weeks");
  assert.equal(Q.span(1, week), "1 week");
  assert.equal(Q.span(12, Q.period("sprint")), "12 sprints");
  assert.equal(Q.span(12, ten), "120 days");
  assert.equal(Q.span(12, Q.period("custom", 1)), "12 days");
});

test("trend: growing, shrinking, steady, empty and unknown", () => {
  assert.deepEqual(Q.trend(growing), { direction: "growing", change: 2 });
  assert.deepEqual(Q.trend({ waiting: 60, finished: 30, arrivals: 24 }), { direction: "shrinking", change: -6 });
  assert.deepEqual(Q.trend({ waiting: 24, finished: 8, arrivals: 8 }), { direction: "steady", change: 0 });
  assert.deepEqual(Q.trend({ waiting: 0, finished: 8, arrivals: 5 }), { direction: "empty", change: 0 });
  assert.deepEqual(Q.trend({ waiting: 0, finished: 8, arrivals: 8 }), { direction: "empty", change: 0 });
  assert.equal(Q.trend({ waiting: 0, finished: 8, arrivals: 9 }).direction, "growing");
  assert.deepEqual(Q.trend({ waiting: 30, finished: 10, arrivals: null }), { direction: "unknown", change: null });
  assert.equal(Q.trend({ waiting: 30, finished: 10 }).direction, "unknown");
});

test("arrivals equal to throughput count as steady, even after floating-point noise", () => {
  // 10 × 1.2 is 12.000000000000002 in JavaScript.
  assert.equal(Q.trend({ waiting: 30, finished: 10 * 1.2, arrivals: 12 }).direction, "steady");
  assert.equal(Q.clearPeriods({ waiting: 30, finished: 10, arrivals: 10 }), Infinity);
  const points = Q.project({ waiting: 30, finished: 10, arrivals: 10 });
  assert.ok(points.every((pt) => pt.waiting === 30 && pt.wait === 3));
});

test("zero arrivals: the queue drains at the finish rate", () => {
  const q = { waiting: 30, finished: 10, arrivals: 0 };
  assert.deepEqual(Q.trend(q), { direction: "shrinking", change: -10 });
  assert.equal(Q.clearPeriods(q), 3);
  const points = Q.project(q);
  assert.deepEqual(points.slice(0, 5).map((pt) => pt.waiting), [30, 20, 10, 0, 0]);
  assert.equal(points[12].wait, 0);
});

test("when the queue clears", () => {
  assert.equal(Q.clearPeriods(growing), Infinity);
  assert.equal(Q.clearPeriods({ waiting: 60, finished: 30, arrivals: 24 }), 10);
  assert.equal(Q.clearPeriods({ waiting: 0, finished: 30, arrivals: 40 }), 0);
  assert.equal(Q.clearPeriods({ waiting: 30, finished: 10, arrivals: null }), null);
});

test("projection covers now and the next 12 periods", () => {
  const points = Q.project(growing);
  assert.equal(points.length, 13);
  assert.deepEqual(points[0], { period: 0, waiting: 30, wait: 3 });
  assert.deepEqual(points[4], { period: 4, waiting: 38, wait: 3.8 });
  assert.deepEqual(points[12], { period: 12, waiting: 54, wait: 5.4 });
  assert.equal(Q.project(growing, 4).length, 5);
});

test("a shrinking projection stops at exactly zero", () => {
  // 30 - 12 × 2.5 is 0, but floating point can leave a crumb.
  const points = Q.project({ waiting: 30, finished: 10, arrivals: 7.5 });
  assert.equal(points[12].waiting, 0);
  assert.equal(points[12].wait, 0);
  assert.ok(points.every((pt) => pt.waiting >= 0));
  const crumbs = Q.project({ waiting: 0.3, finished: 1, arrivals: 0.9 });
  assert.equal(crumbs[3].waiting, 0);
});

test("unknown arrivals project as a steady queue", () => {
  const points = Q.project({ waiting: 30, finished: 10, arrivals: null });
  assert.ok(points.every((pt) => pt.waiting === 30));
  assert.deepEqual(Q.assumeSteady({ waiting: 30, finished: 10, arrivals: null }), { waiting: 30, finished: 10, arrivals: 10 });
  assert.deepEqual(Q.assumeSteady(growing), growing);
});

test("what-if changes scale the rates and remove items", () => {
  const changed = Q.applyChanges(growing, { finishMore: 20, fewerIn: 10, remove: 5 });
  assert.equal(changed.waiting, 25);
  assert.ok(Math.abs(changed.finished - 12) < 1e-9);
  assert.ok(Math.abs(changed.arrivals - 10.8) < 1e-9);
  assert.deepEqual(Q.applyChanges(growing, {}), growing);
  // You can't remove more than is waiting, let in fewer than none, or finish less.
  assert.equal(Q.applyChanges(growing, { remove: 99 }).waiting, 0);
  assert.equal(Q.applyChanges(growing, { fewerIn: 150 }).arrivals, 0);
  assert.equal(Q.applyChanges(growing, { finishMore: -50 }).finished, 10);
  assert.ok(Math.abs(Q.applyChanges(growing, { moreIn: 20 }).arrivals - 14.4) < 1e-9);
  // Unknown arrivals are assumed steady before changing them.
  assert.equal(Q.applyChanges({ waiting: 30, finished: 10, arrivals: null }, { fewerIn: 50 }).arrivals, 5);
});

test("the growing sample: finishing faster helps most, removing stale items least", () => {
  const cmp = Q.compareLevers(growing, { finishMore: 20, fewerIn: 10, remove: 5 });
  assert.equal(cmp.assumed, false);
  assert.equal(cmp.changed, true);
  assert.equal(cmp.best, "finishMore");
  assert.equal(cmp.today.waitLater, 5.4);
  const byId = Object.fromEntries(cmp.single.map((s) => [s.id, s]));
  assert.ok(Math.abs(byId.finishMore.waitLater - 2.5) < 1e-9); // steady at 30, finishing 12 a week
  assert.ok(Math.abs(byId.fewerIn.waitLater - 3.96) < 1e-9); // 39.6 waiting after 12 weeks
  assert.ok(Math.abs(byId.remove.waitLater - 4.9) < 1e-9); // 49 waiting after 12 weeks
  assert.ok(byId.remove.waitNow < cmp.today.waitNow); // removing helps today...
  assert.ok(byId.remove.waitLater > byId.finishMore.waitLater); // ...but not for long
  assert.ok(cmp.together.waitLater < byId.finishMore.waitLater);
});

test("more people preparing work makes a decision queue longer, not shorter", () => {
  const today = Q.outlook(growing);
  const morePeople = Q.outlook(Q.applyChanges(growing, { moreIn: 20 }));
  const faster = Q.outlook(Q.applyChanges(growing, { finishMore: 20 }));
  assert.ok(morePeople.waitLater > today.waitLater);
  assert.ok(faster.waitLater < today.waitLater);
});

test("no levers, or levers that can't help, pick no winner", () => {
  assert.equal(Q.compareLevers(growing, {}).best, null);
  assert.equal(Q.compareLevers(growing, {}).changed, false);
  assert.equal(Q.compareLevers(growing, { finishMore: 0, fewerIn: 0, remove: 0 }).single.length, 0);
  // Nothing arrives, so letting fewer in changes nothing.
  const none = Q.compareLevers({ waiting: 30, finished: 10, arrivals: 0 }, { fewerIn: 50 });
  assert.equal(none.changed, true);
  assert.equal(none.best, null);
});

test("ties at the horizon are broken by today's wait", () => {
  // Both clear well before 12 sprints, so the lever that helps now wins.
  const cmp = Q.compareLevers({ waiting: 60, finished: 30, arrivals: 24 }, { remove: 10 });
  assert.equal(cmp.today.waitLater, 0);
  assert.equal(cmp.best, "remove");
});

test("unknown arrivals are assumed steady for what-ifs, and flagged", () => {
  const cmp = Q.compareLevers({ waiting: 30, finished: 10, arrivals: null }, { fewerIn: 20 });
  assert.equal(cmp.assumed, true);
  assert.equal(cmp.today.queue.arrivals, 10);
  assert.equal(cmp.best, "fewerIn");
});

test("formatNumber rounds and groups digits", () => {
  assert.equal(Q.formatNumber(1234.56), "1,234.6");
  assert.equal(Q.formatNumber(2), "2");
  assert.equal(Q.formatNumber(2.5), "2.5");
  assert.equal(Q.formatNumber(2.04), "2");
  assert.equal(Q.formatNumber(54.4, 0), "54");
  assert.equal(Q.formatNumber(-0.01), "0");
  assert.equal(Q.formatNumber(1e15), "1,000,000,000,000,000");
  assert.equal(Q.formatNumber(Infinity), "infinite");
  assert.equal(Q.formatNumber(NaN), "unknown");
});

test("formatRate and formatItems", () => {
  assert.equal(Q.formatRate(10.8), "10.8");
  assert.equal(Q.formatRate(2), "2");
  assert.equal(Q.formatRate(0.04), "less than 0.1");
  assert.equal(Q.formatRate(0), "0");
  assert.equal(Q.formatRate(123.4), "123");
  assert.equal(Q.formatItems(39.6), "40");
  assert.equal(Q.formatItems(0.3), "less than 1");
  assert.equal(Q.formatItems(0), "0");
  assert.equal(Q.formatItems(1234567), "1,234,567");
});

test("formatDuration picks a sensible unit and rounds to halves below 10", () => {
  const cases = [
    [0, "no wait"],
    [-3, "no wait"],
    [0.5, "less than a day"],
    [1, "about 1 day"],
    [6.4, "about 6 days"],
    [9.6, "about 10 days"],
    [10, "about 1.5 weeks"],
    [14, "about 2 weeks"],
    [17.5, "about 2.5 weeks"],
    [21, "about 3 weeks"],
    [37.8, "about 5.5 weeks"], // 5.4 weeks
    [36.4, "about 5 weeks"], // 5.2 weeks
    [84, "about 12 weeks"],
    [90, "about 13 weeks"],
    [91.3125, "about 3 months"],
    [140, "about 4.5 months"],
    [365.25, "about 12 months"],
    [600, "about 1.5 years"],
    [3652.5, "about 10 years"],
    [36525, "about 100 years"],
    [36526, "more than 100 years"],
    [Infinity, "forever, at this rate"],
    [NaN, "unknown"],
  ];
  for (const [days, text] of cases) assert.equal(Q.formatDuration(days), text, `${days} days`);
  assert.equal(Q.formatDuration(21, { about: false }), "3 weeks");
  assert.equal(Q.formatDuration(7, { about: false }), "7 days");
});

test("describeWait adds sprints where they help, matching the rounded weeks", () => {
  assert.equal(Q.describeWait(3, 7), "about 3 weeks (1.5 sprints)");
  assert.equal(Q.describeWait(2, 7), "about 2 weeks (1 sprint)");
  assert.equal(Q.describeWait(2.5, 7), "about 2.5 weeks (1.3 sprints)");
  assert.equal(Q.describeWait(5.4, 7), "about 5.5 weeks (2.8 sprints)");
  assert.equal(Q.describeWait(1.5, 7), "about 1.5 weeks");
  assert.equal(Q.describeWait(3, 1), "about 3 days");
  assert.equal(Q.describeWait(2, 14), "about 4 weeks (2 sprints)");
  assert.equal(Q.describeWait(10, 14), "about 4.5 months (10 sprints)");
  assert.equal(Q.describeWait(1.5, Q.period("month").days), "about 6.5 weeks (3.3 sprints)");
  assert.equal(Q.describeWait(38, 14), "about 17 months (38 sprints)");
  assert.equal(Q.describeWait(40, 14), "about 1.5 years");
  assert.equal(Q.describeWait(0, 7), "no wait");
});

test("very large numbers stay finite and readable", () => {
  const big = { waiting: 1e9, finished: 1, arrivals: 1e9 };
  assert.equal(Q.waitPeriods(1e9, 1), 1e9);
  assert.equal(Q.describeWait(Q.waitPeriods(1e9, 1), 7), "more than 100 years");
  assert.equal(Q.describeWait(Q.waitPeriods(1e12, 1e9), 7), "about 19 years"); // 1,000 weeks
  const points = Q.project(big);
  assert.ok(points.every((pt) => Number.isFinite(pt.waiting) && Number.isFinite(pt.wait)));
  assert.equal(Q.formatItems(points[12].waiting), "12,999,999,988");
  const cmp = Q.compareLevers(big, { finishMore: 500, fewerIn: 100, remove: 1e9 });
  assert.equal(cmp.together.waitNow, 0);
  // Removing everything helps today, but a billion arrive each week; shutting the door helps most.
  assert.equal(cmp.best, "fewerIn");
  assert.equal(Q.formatRate(1e9), "1,000,000,000");
  // Tiny rates too: one item every hundred weeks.
  assert.equal(Q.describeWait(Q.waitPeriods(3, 0.01), 7), "about 5.5 years");
});

test("niceTicks gives clean steps from zero past the maximum", () => {
  assert.deepEqual(Q.niceTicks(54, 4, true), [0, 20, 40, 60]);
  assert.deepEqual(Q.niceTicks(5.4, 4), [0, 2, 4, 6]);
  assert.deepEqual(Q.niceTicks(30, 4, true), [0, 10, 20, 30]);
  assert.deepEqual(Q.niceTicks(3, 4), [0, 1, 2, 3]);
  assert.deepEqual(Q.niceTicks(2, 4, true), [0, 1, 2]);
  assert.deepEqual(Q.niceTicks(0.3, 4), [0, 0.1, 0.2, 0.3]);
  assert.deepEqual(Q.niceTicks(1e12, 4, true), [0, 2.5e11, 5e11, 7.5e11, 1e12]);
  assert.deepEqual(Q.niceTicks(0), [0, 1]);
  assert.deepEqual(Q.niceTicks(NaN), [0, 1]);
  assert.deepEqual(Q.niceTicks(Infinity), [0, 1]);
  for (const max of [1, 7, 13, 99, 101, 2500, 12345]) {
    const ticks = Q.niceTicks(max, 4, true);
    assert.ok(ticks[ticks.length - 1] >= max, `${max} is covered`);
    assert.ok(ticks.every(Number.isInteger), `${max} has whole ticks`);
    assert.ok(ticks.length <= 6, `${max} has few ticks`);
  }
});

test("the maths makes no network requests", () => {
  const original = global.fetch;
  global.fetch = () => {
    throw new Error("network used");
  };
  try {
    Q.compareLevers(growing, { finishMore: 20, fewerIn: 10, remove: 5 });
    Q.describeWait(3, 7);
  } finally {
    global.fetch = original;
  }
});
