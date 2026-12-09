/*
 * Plain-English sentences about a queue, built from the numbers in queue.js.
 * Kept apart from the page so the wording can be tested like the maths.
 *
 * `queue` and `p` (a period) are as described in queue.js. `cmp` is the
 * result of compareLevers.
 *
 * API
 *   headline(queue, p)                 "A new item joining now will wait about 3 weeks (1.5 sprints) before it's picked up."
 *   formula(queue, p)                  "30 waiting ÷ 10 finished a week = 3 weeks."
 *   trendPhrase(queue, p)              "Growing by 2 a week", "Shrinking by 6 a sprint", "Steady", "Empty", "Unknown"
 *   trendDetail(queue, p)              why: "12 arrive and 10 are finished a week"
 *   clearPhrase(queue, p)              "Not at this rate", "In about 4.5 months (10 sprints)", "Already empty"
 *   clearDetail(queue)                 why it clears or doesn't
 *   laterPhrase(outlook, p)            { label: "In 12 weeks", value: "54 waiting", detail: "Wait about 5.5 weeks" }
 *   waitWord(periods, p)               "about 3 weeks", or "zero" for an empty queue
 *   projectionSummary(today, changed, p)  text alternative for the projection chart
 *   leverLabel(id, amount, p)          "Finish 20% more each week"
 *   leverEffect(id, amount, cmp, p)    "12 finished a week, up from 10"
 *   bestSentence(cmp, p)               which lever helps most, with numbers
 *   peopleSentence(queue, p, percent)  what adding people who prepare work would do
 *   summaryText(details)               everything above as plain text, for copying
 *
 * Runs in the browser (window.BacklogWait) and in Node (require).
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports ? require("./queue.js") : root.BacklogWait;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BacklogWait = Object.assign(root.BacklogWait || {}, api);
})(typeof self !== "undefined" ? self : this, function (Q) {
  "use strict";

  function headline(queue, p) {
    if (!(queue.waiting > 0)) return "Nothing is waiting, so a new item joining now would be picked up straight away.";
    const wait = Q.describeWait(Q.waitPeriods(queue.waiting, queue.finished), p.days);
    return `A new item joining now will wait ${wait} before it's picked up.`;
  }

  // The sum behind the headline, before rounding, so people can check it.
  function formula(queue, p) {
    const w = Q.waitPeriods(queue.waiting, queue.finished);
    return `${Q.formatRate(queue.waiting)} waiting ÷ ${Q.formatRate(queue.finished)} finished ${p.every} = ${inPeriods(w, p)}.`;
  }

  function trendPhrase(queue, p) {
    const t = Q.trend(queue);
    switch (t.direction) {
      case "growing": return `Growing by ${Q.formatRate(t.change)} ${p.every}`;
      case "shrinking": return `Shrinking by ${Q.formatRate(-t.change)} ${p.every}`;
      case "steady": return "Steady";
      case "empty": return "Empty";
      default: return "Unknown";
    }
  }

  function trendDetail(queue, p) {
    const t = Q.trend(queue);
    if (t.direction === "unknown") return "Add how many new items arrive to see this.";
    if (t.direction === "empty") return "Items are finished at least as fast as they arrive.";
    if (t.direction === "steady") return `About as many arrive as are finished: ${Q.formatRate(queue.finished)} ${p.every}.`;
    return `${Q.formatRate(queue.arrivals)} arrive and ${Q.formatRate(queue.finished)} are finished ${p.every}.`;
  }

  function clearPhrase(queue, p) {
    const c = Q.clearPeriods(queue);
    if (c === null) return "Unknown";
    if (c === 0) return "Already empty";
    if (c === Infinity) return "Not at this rate";
    return `In ${Q.describeWait(c, p.days)}`;
  }

  function clearDetail(queue) {
    const c = Q.clearPeriods(queue);
    if (c === null) return "Add how many new items arrive to see this.";
    if (c === 0) return "There is nothing waiting.";
    if (c === Infinity) {
      return Q.trend(queue).direction === "steady"
        ? "As many arrive as are finished, so it stays the same size."
        : "More arrive than are finished, so it keeps growing.";
    }
    return "If today's rates hold.";
  }

  function laterPhrase(outlook, p) {
    const n = outlook.points.length - 1;
    return {
      label: `In ${Q.span(n, p)}`,
      value: `${Q.formatItems(outlook.waitingLater)} waiting`,
      detail: outlook.waitingLater > 0 ? `Wait ${Q.formatDuration(outlook.waitLater * p.days)}` : "No wait",
    };
  }

  // "no wait" doesn't fit every sentence ("the wait would be no wait"), so
  // sentences that compare waits say "zero".
  function waitWord(periods, p) {
    return periods > 0 ? Q.formatDuration(periods * p.days) : "zero";
  }

  function projectionSummary(today, changed, p) {
    const n = today.points.length - 1;
    const first = today.points[0];
    const last = today.points[n];
    let queueMove = movement(first.waiting, last.waiting);
    if (today.clear > 0 && today.clear <= n) queueMove += `, clearing in ${Q.describeWait(today.clear, p.days)}`;
    const from = Q.formatDuration(first.wait * p.days);
    const to = Q.formatDuration(last.wait * p.days);
    const waitMove = from === to ? `stays at ${from}` : `goes from ${from} to ${last.wait > 0 ? to : "nothing"}`;
    let text = `Over the next ${Q.span(n, p)} at today's rates, the queue ${queueMove}, and the wait for a new item ${waitMove}.`;
    if (changed) {
      text += changed.waitingLater > 0
        ? ` With your what-if changes, it would end at ${items(changed.waitingLater)}, with a wait of ${Q.formatDuration(changed.waitLater * p.days)}.`
        : " With your what-if changes, it would end empty, with no wait.";
    }
    return text;
  }

  function leverLabel(id, amount, p) {
    if (id === "finishMore") return `Finish ${Q.formatNumber(amount)}% more ${p.each}`;
    if (id === "fewerIn") return `Let ${Q.formatNumber(amount)}% fewer new items in`;
    return `Remove ${Q.formatItems(amount)} stale ${amount === 1 ? "item" : "items"} now`;
  }

  function leverEffect(id, amount, cmp, p) {
    const base = cmp.today.queue;
    const changed = Q.applyChanges(base, { [id]: amount });
    const assumed = cmp.assumed ? " (assumed)" : "";
    if (id === "finishMore") {
      return amount > 0
        ? `${Q.formatRate(changed.finished)} finished ${p.every}, up from ${Q.formatRate(base.finished)}.`
        : `No change: ${Q.formatRate(base.finished)} finished ${p.every}.`;
    }
    if (id === "fewerIn") {
      return amount > 0
        ? `${Q.formatRate(changed.arrivals)} arriving ${p.every}, down from ${Q.formatRate(base.arrivals)}${assumed}.`
        : `No change: ${Q.formatRate(base.arrivals)} arriving ${p.every}${assumed}.`;
    }
    return changed.waiting < base.waiting
      ? `${Q.formatItems(changed.waiting)} waiting, down from ${Q.formatItems(base.waiting)}.`
      : `No change: ${Q.formatItems(base.waiting)} waiting.`;
  }

  function bestSentence(cmp, p) {
    if (!cmp.changed) return "Move a slider to see what each change would do.";
    if (!cmp.best) return "None of these changes shortens the wait at these settings.";
    const best = cmp.single.find((s) => s.id === cmp.best);
    const n = cmp.today.points.length - 1;
    const verb = lowerFirst(leverLabel(best.id, best.amount, p));
    // If the lever ties with today in the long run (both queues empty by
    // then), it won on today's wait, so say that instead.
    const later = waitWord(best.waitLater, p) !== waitWord(cmp.today.waitLater, p);
    const when = later ? `After ${Q.span(n, p)}` : "Right now";
    const ours = later ? best.waitLater : best.waitNow;
    const theirs = later ? cmp.today.waitLater : cmp.today.waitNow;
    return `At these settings, the biggest help is to ${verb}. ${when}, the wait for a new item would be ${waitWord(ours, p)} with this change, compared with ${waitWord(theirs, p)} at today's rates.`;
  }

  // The same percentage applied to arrivals and then to finishing shows the
  // point of the article: the two look alike on a plan but pull the wait in
  // opposite directions.
  function peopleSentence(queue, p, percent = 20) {
    const base = Q.assumeSteady(queue);
    const today = Q.outlook(base);
    const more = Q.outlook(Q.applyChanges(base, { moreIn: percent }));
    const faster = Q.outlook(Q.applyChanges(base, { finishMore: percent }));
    const pct = `${Q.formatNumber(percent)}%`;
    return `For example, if extra people meant ${pct} more items arrived ${p.each}, while ${Q.formatRate(base.finished)} were still finished ${p.every}, then after ${Q.span(Q.HORIZON, p)} the wait for a new item would be ${waitWord(more.waitLater, p)}, compared with ${waitWord(today.waitLater, p)} at today's rates. Finishing ${pct} more instead would make it ${waitWord(faster.waitLater, p)}.`;
  }

  // details: { name, queue, p, cmp, levers, link }
  function summaryText({ name, queue, p, cmp, levers, link }) {
    const lines = [name || "Your queue", "", headline(queue, p), `${formula(queue, p)} It's an average, not a promise for any single item.`];
    if (!cmp.assumed) {
      const later = laterPhrase(cmp.today, p);
      lines.push("", `Trend: ${trendPhrase(queue, p)}`, `Clears: ${clearPhrase(queue, p)}`, `${later.label}: ${later.value}, ${lower(later.detail)}`);
    }
    if (cmp.changed) {
      const n = cmp.today.points.length - 1;
      lines.push("", "What if we:");
      for (const s of cmp.single) lines.push(`- ${leverLabel(s.id, s.amount, p)}`);
      lines.push(`All together: a wait of ${waitWord(cmp.together.waitNow, p)} now and ${waitWord(cmp.together.waitLater, p)} after ${Q.span(n, p)}.`);
      lines.push(bestSentence(cmp, p));
      if (cmp.assumed) lines.push("(No arrival rate was given, so this assumes as many items arrive as are finished.)");
    }
    lines.push("", "Worked out with Backlog Wait Calculator, using Little's Law.");
    if (link) lines.push(link);
    return lines.join("\n");
  }

  // ---------------------------------------------------------------------------

  function inPeriods(w, p) {
    const n = Q.formatRate(w);
    const word = n === "1" ? p.one : p.many;
    if (p.id === "custom" && p.days !== 1) return `${n} ${word} (${Q.formatRate(w * p.days)} days)`;
    return `${n} ${word}`;
  }

  function movement(a, b) {
    const from = Q.formatItems(a);
    const to = Q.formatItems(b);
    if (from === to) return `stays at ${items(a)}`;
    return `${b > a ? "grows" : "shrinks"} from ${from} to ${items(b)}`;
  }

  function items(n) {
    const text = Q.formatItems(n);
    return `${text} ${text === "1" ? "item" : "items"}`;
  }

  function lowerFirst(text) {
    return text.charAt(0).toLowerCase() + text.slice(1);
  }

  function lower(text) {
    return text.toLowerCase();
  }

  return {
    headline,
    formula,
    trendPhrase,
    trendDetail,
    clearPhrase,
    clearDetail,
    laterPhrase,
    waitWord,
    projectionSummary,
    leverLabel,
    leverEffect,
    bestSentence,
    peopleSentence,
    summaryText,
  };
});
