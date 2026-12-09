/*
 * Backlog maths, based on Little's Law.
 *
 * Little's Law (John Little, 1961) says that in a stable queue, over the long
 * run:
 *
 *   average items waiting = average arrival rate × average time each waits
 *
 * Turned around for a backlog, it estimates how long a new item will wait:
 *
 *   average wait ≈ items waiting ÷ items finished per period
 *
 * A "queue" in this module is a plain object:
 *
 *   { waiting, finished, arrivals }
 *     waiting   items in the queue now
 *     finished  items that leave the queue per period (the throughput)
 *     arrivals  new items that join per period, or null when unknown
 *
 * A "period" describes the length of time the rates cover, in days, plus the
 * words for it. Waits are measured in periods; formatDuration turns days into
 * words.
 *
 * API
 *   HORIZON                               12: how many periods projections cover
 *   period(id, customDays)                { id, days, one, many, every, each } for
 *                                         "week", "sprint", "month" or "custom"
 *   span(n, p)                            "12 weeks", "120 days": n periods in words
 *   waitPeriods(waiting, finished)        average wait for a new item, in periods
 *   trend(queue)                          { direction, change }; direction is
 *                                         "growing", "shrinking", "steady", "empty"
 *                                         or "unknown"; change is items per period
 *   clearPeriods(queue)                   periods until the queue is empty:
 *                                         Infinity if never, null if arrivals unknown
 *   project(queue, horizon)               [{ period, waiting, wait }] for now (0)
 *                                         and each period after
 *   assumeSteady(queue)                   the queue with unknown arrivals set to
 *                                         the finish rate (a stable queue)
 *   applyChanges(queue, changes)          a new queue after { finishMore, fewerIn,
 *                                         moreIn } (percent) and { remove } (items)
 *   outlook(queue, horizon)               { queue, trend, waitNow, waitLater,
 *                                         waitingLater, clear, points }
 *   compareLevers(queue, levers, horizon) today, all levers together, each lever
 *                                         alone, and which one helps most
 *   formatNumber(n, decimals)             "1,234.5"
 *   formatRate(n)                         rates for sentences: "10.8", "less than 0.1"
 *   formatItems(n)                        whole items: "54", "less than 1"
 *   formatDuration(days, { about })       "about 3 weeks", "less than a day"
 *   describeWait(periods, periodDays)     "about 3 weeks (1.5 sprints)"
 *   niceTicks(max, count, wholeOnly)      clean axis ticks starting at 0
 *
 * Runs in the browser (window.BacklogWait) and in Node (require).
 * It makes no network requests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BacklogWait = Object.assign(root.BacklogWait || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const HORIZON = 12;
  // Average month and year lengths, so 12 months make a year and leap years
  // don't nudge the numbers.
  const DAYS_PER_YEAR = 365.25;
  const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;
  const SPRINT_DAYS = 14;

  const PERIODS = {
    week: { id: "week", days: 7, one: "week", many: "weeks", every: "a week", each: "each week" },
    sprint: { id: "sprint", days: SPRINT_DAYS, one: "sprint", many: "sprints", every: "a sprint", each: "each sprint" },
    month: { id: "month", days: DAYS_PER_MONTH, one: "month", many: "months", every: "a month", each: "each month" },
  };

  const LEVERS = ["finishMore", "fewerIn", "remove"];

  // ---------------------------------------------------------------------------
  // Periods

  function period(id, customDays) {
    if (PERIODS[id]) return PERIODS[id];
    const days = Number(customDays);
    if (days === 1) return { id: "custom", days: 1, one: "day", many: "days", every: "a day", each: "each day" };
    const n = formatNumber(days);
    return { id: "custom", days, one: `period of ${n} days`, many: `periods of ${n} days`, every: `every ${n} days`, each: `every ${n} days` };
  }

  // Custom periods are given as a total in days, because "12 periods of 10
  // days" is harder to picture than "120 days".
  function span(n, p) {
    if (p.id === "custom") return unit(n * p.days, "day", "days");
    return unit(n, p.one, p.many);
  }

  // ---------------------------------------------------------------------------
  // The maths

  // First in, first out: a new item joins behind everything already waiting,
  // so it waits as long as it takes to finish those.
  function waitPeriods(waiting, finished) {
    if (Number.isNaN(waiting) || Number.isNaN(finished)) return NaN;
    if (waiting <= 0) return 0;
    if (finished <= 0) return Infinity;
    return waiting / finished;
  }

  function trend(queue) {
    const { waiting, finished, arrivals } = queue;
    if (arrivals === null || arrivals === undefined) return { direction: "unknown", change: null };
    if (same(arrivals, finished)) return { direction: waiting > 0 ? "steady" : "empty", change: 0 };
    const change = arrivals - finished;
    // An empty queue can't shrink: it just stays empty.
    if (change < 0 && !(waiting > 0)) return { direction: "empty", change: 0 };
    return { direction: change > 0 ? "growing" : "shrinking", change };
  }

  function clearPeriods(queue) {
    if (!(queue.waiting > 0)) return 0;
    const t = trend(queue);
    if (t.direction === "unknown") return null;
    if (t.direction !== "shrinking") return Infinity;
    return queue.waiting / -t.change;
  }

  // A smooth-flow projection: the same number of items join and leave in
  // every period. Real weeks are lumpier, but the averages are what Little's
  // Law works with. Unknown arrivals are treated as steady, which is the
  // "stable system" the law assumes.
  function project(queue, horizon = HORIZON) {
    const change = trend(queue).change || 0;
    const points = [];
    for (let k = 0; k <= horizon; k++) {
      let waiting = Math.max(0, queue.waiting + k * change);
      // 30 - 12 × 2.5 can come out as 1e-15 instead of 0. Call that empty.
      if (waiting < 1e-9 * Math.max(1, queue.waiting)) waiting = 0;
      points.push({ period: k, waiting, wait: waitPeriods(waiting, queue.finished) });
    }
    return points;
  }

  function assumeSteady(queue) {
    if (queue.arrivals !== null && queue.arrivals !== undefined) return queue;
    return { ...queue, arrivals: queue.finished };
  }

  // Percentages scale the rates; `remove` takes items out of the queue today.
  // moreIn isn't a lever in the page: it models "add more people who prepare
  // work", which sends more items into the queue.
  function applyChanges(queue, changes = {}) {
    const base = assumeSteady(queue);
    const { finishMore = 0, fewerIn = 0, moreIn = 0, remove = 0 } = changes;
    return {
      waiting: base.waiting - clamp(remove, 0, base.waiting),
      finished: base.finished * (1 + Math.max(0, finishMore) / 100),
      arrivals: base.arrivals * (1 - clamp(fewerIn, 0, 100) / 100) * (1 + Math.max(0, moreIn) / 100),
    };
  }

  function outlook(queue, horizon = HORIZON) {
    const points = project(queue, horizon);
    const end = points[points.length - 1];
    return {
      queue,
      trend: trend(queue),
      waitNow: points[0].wait,
      waitLater: end.wait,
      waitingLater: end.waiting,
      clear: clearPeriods(queue),
      points,
    };
  }

  // Each lever is tried on its own at the chosen setting, so they can be
  // compared fairly, and then all together. Unknown arrivals are assumed
  // steady so that "let fewer in" still means something.
  function compareLevers(queue, levers = {}, horizon = HORIZON) {
    const base = assumeSteady(queue);
    const today = outlook(base, horizon);
    const together = outlook(applyChanges(base, levers), horizon);
    const single = LEVERS
      .filter((id) => levers[id] > 0)
      .map((id) => ({ id, amount: levers[id], ...outlook(applyChanges(base, { [id]: levers[id] }), horizon) }));
    let best = null;
    for (const option of single) {
      if (better(option, today) && (!best || better(option, best))) best = option;
    }
    return {
      assumed: queue.arrivals === null || queue.arrivals === undefined,
      changed: single.length > 0,
      today,
      together,
      single,
      best: best ? best.id : null,
    };
  }

  // The wait at the end of the horizon matters most, because a lever that
  // only helps today (removing stale items) can be overtaken by a growing
  // queue. Ties go to the shorter wait now, then to the sooner clear.
  function better(a, b) {
    if (!same(a.waitLater, b.waitLater)) return a.waitLater < b.waitLater;
    if (!same(a.waitNow, b.waitNow)) return a.waitNow < b.waitNow;
    return !same(a.clear, b.clear) && a.clear < b.clear;
  }

  // ---------------------------------------------------------------------------
  // Formatting

  function formatNumber(n, decimals = 1) {
    if (Number.isNaN(n)) return "unknown";
    if (!Number.isFinite(n)) return n > 0 ? "infinite" : "minus infinite";
    const f = 10 ** decimals;
    // Very large numbers have no decimals worth keeping, and n × f could overflow.
    let r = Math.abs(n) >= 1e15 ? Math.round(n) : Math.round(n * f) / f;
    if (r === 0) r = 0; // never show "-0"
    return r.toLocaleString("en-US", { maximumFractionDigits: decimals });
  }

  // Rates are averages, so one decimal is plenty; past 100 it is noise.
  function formatRate(n) {
    const abs = Math.abs(n);
    if (abs > 0 && abs < 0.05) return "less than 0.1";
    return formatNumber(n, abs < 100 ? 1 : 0);
  }

  // Items are whole things, even when a projection lands between them.
  function formatItems(n) {
    if (n > 0 && n < 0.5) return "less than 1";
    return formatNumber(n, 0);
  }

  // Picks the unit a person would use: days under 10 days, then weeks, months
  // and years. Below 10 it rounds to the nearest half (2.5 weeks), above to a
  // whole number (11 weeks). That is as precise as an average deserves.
  function formatDuration(days, { about = true } = {}) {
    if (Number.isNaN(days)) return "unknown";
    if (days === Infinity) return "forever, at this rate";
    if (days <= 0) return "no wait";
    if (days < 1) return "less than a day";
    const a = about ? "about " : "";
    if (days < 10) return a + unit(Math.round(days), "day", "days");
    const weeks = days / 7;
    if (weeks < 13) return a + unit(roundHalf(weeks), "week", "weeks");
    const months = days / DAYS_PER_MONTH;
    if (months < 18) return a + unit(roundHalf(months), "month", "months");
    const years = days / DAYS_PER_YEAR;
    if (years > 100) return "more than 100 years";
    return a + unit(roundHalf(years), "year", "years");
  }

  function describeWait(periods, periodDays) {
    const days = periods * periodDays;
    const main = formatDuration(days);
    const sprints = sprintCount(days);
    return sprints === null ? main : `${main} (${unit(sprints, "sprint", "sprints")})`;
  }

  // The same wait in two-week sprints, for teams who plan in sprints. Only
  // shown from 2 weeks to 18 months, where a sprint count is easy to picture.
  // In the weeks range it follows the rounded weeks, so "3 weeks" always
  // reads as "1.5 sprints" and the two numbers never disagree.
  function sprintCount(days) {
    const weeks = days / 7;
    if (days >= 10 && weeks < 13) {
      const shownWeeks = roundHalf(weeks);
      return shownWeeks < 2 ? null : Math.round((shownWeeks / 2) * 10) / 10;
    }
    if (weeks >= 13 && days / DAYS_PER_MONTH < 18) return roundHalf(days / SPRINT_DAYS);
    return null;
  }

  // Ticks at 1, 2, 2.5 or 5 times a power of ten, from 0 to just past max.
  // wholeOnly is for counts: there is no such thing as half an item.
  function niceTicks(max, count = 4, wholeOnly = false) {
    if (!(max > 0) || !Number.isFinite(max)) return [0, 1];
    const raw = max / count;
    let step;
    if (wholeOnly && raw <= 1) step = 1;
    else {
      const mag = 10 ** Math.floor(Math.log10(raw));
      step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw * (1 - 1e-9) && (!wholeOnly || Number.isInteger(s)));
    }
    const steps = Math.ceil(max / step - 1e-9);
    const ticks = [];
    for (let i = 0; i <= steps; i++) ticks.push(Number((i * step).toPrecision(12)));
    return ticks;
  }

  // ---------------------------------------------------------------------------
  // Helpers

  // Rates typed as percentages pick up floating-point noise
  // (10 × 1.2 = 12.000000000000002), so tiny differences count as equal.
  function same(a, b) {
    if (a === b) return true;
    return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  }

  function clamp(n, low, high) {
    return Math.min(high, Math.max(low, Number(n) || 0));
  }

  function roundHalf(x) {
    return x < 10 ? Math.round(x * 2) / 2 : Math.round(x);
  }

  function unit(n, one, many) {
    const text = formatNumber(n);
    return `${text} ${text === "1" ? one : many}`;
  }

  return {
    HORIZON,
    period,
    span,
    waitPeriods,
    trend,
    clearPeriods,
    project,
    assumeSteady,
    applyChanges,
    outlook,
    compareLevers,
    formatNumber,
    formatRate,
    formatItems,
    formatDuration,
    describeWait,
    niceTicks,
  };
});
