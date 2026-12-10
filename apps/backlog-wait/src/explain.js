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
 *   summaryHTML(details)               the same with the projection table, as escaped HTML for "Copy formatted"
 *   periodChangeSentence(change)       what changing the period did to the rates (change from convertPeriod)
 *   inputsSummary(v)                   the numbers in one line, for printing (v from validate)
 *   projectionRows(cmp, p)             { caption, head, rows } of the projection table
 *   projectionCSV / projectionTSV(cmp, p)  that table as CSV (no BOM) or tab-separated rows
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
  // Changing the period, the inputs in one line, and the projection table

  // What a period change did to the rates. change is from convertPeriod.
  function periodChangeSentence(change) {
    if (change.unknown) {
      return `The rates weren't converted, because the number of days in a period isn't set. Check they're per ${change.to ? change.to.one : "period"}.`;
    }
    if (!change.changes.length) return "";
    const verb = { finished: "finished", arrivals: "arriving" };
    const parts = change.changes.map((c) => `${c.from} ${verb[c.field]} ${change.from.every} is ${c.to} ${change.to.every}`);
    return `The rates were converted to match: ${parts.join(", and ")}.`;
  }

  // The numbers the answer is based on, for printing. v is from validate().
  function inputsSummary(v) {
    const { values, period: p } = v;
    const parts = [];
    parts.push(values.waiting === null ? "items waiting not entered" : `${Q.formatItems(values.waiting)} waiting`);
    parts.push(values.finished === null ? "items finished not entered" : `${Q.formatRate(values.finished)} finished ${p.every}`);
    parts.push(values.arrivals === null ? "new items arriving not given" : `${Q.formatRate(values.arrivals)} arriving ${p.every}`);
    let text = `${values.name ? cap(values.name) : "Your queue"}: ${parts.join(", ")}.`;
    const levers = ["finishMore", "fewerIn", "remove"].filter((id) => values[id] > 0).map((id) => lowerFirst(leverLabel(id, values[id], p)));
    if (levers.length) text += ` What-if changes: ${levers.join(", ")}.`;
    return text;
  }

  // The projection as rows of text: { caption, head, rows }. One pair of
  // columns per line in the charts: today's rates, then your changes.
  function projectionRows(cmp, p) {
    const custom = p.id === "custom";
    const xTitle = custom ? "Days from now" : `${cap(p.many)} from now`;
    const series = cmp.changed ? [cmp.today, cmp.together] : [cmp.today];
    const head = [xTitle, "Items waiting", "Wait for a new item"];
    if (series.length > 1) head.push("Items waiting, with your changes", "Wait, with your changes");
    // "about" on every row is noise; the caption says these are averages.
    const wait = (periods) => (periods > 0 ? cap(Q.formatDuration(periods * p.days, { about: false })) : "No wait");
    const rows = cmp.today.points.map((pt, i) => {
      const label = pt.period === 0 ? "Now" : custom ? Q.formatNumber(pt.period * p.days) : String(pt.period);
      return [label, ...series.flatMap((s) => [Q.formatItems(s.points[i].waiting), wait(s.points[i].wait)])];
    });
    return { caption: `Projection for the next ${Q.span(Q.HORIZON, p)}. Waits are averages.`, head, rows };
  }

  // One CSV cell. A leading =, +, - or @ would run as a formula in a
  // spreadsheet, so it gets an apostrophe in front.
  function csvCell(value) {
    let s = String(value === null || value === undefined ? "" : value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // The projection table as CSV, without the byte-order mark (the download
  // adds it, so Excel reads the text as UTF-8).
  function projectionCSV(cmp, p) {
    const t = projectionRows(cmp, p);
    return [t.head, ...t.rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  // The projection table as tab-separated rows, so it pastes into columns.
  function projectionTSV(cmp, p) {
    const cell = (v) => {
      const s = String(v).replace(/[\t\r\n]+/g, " ");
      return /^[=+\-@]/.test(s) ? `'${s}` : s;
    };
    const t = projectionRows(cmp, p);
    return [t.head, ...t.rows].map((r) => r.map(cell).join("\t")).join("\r\n") + "\r\n";
  }

  // The summary as a small HTML fragment for "Copy formatted": the answer,
  // the trend, the what-ifs and the projection table. Every piece of text is
  // escaped, because the name can be anything someone typed or sent.
  // details: { name, queue, p, cmp, levers, link }
  function summaryHTML({ name, queue, p, cmp, link }) {
    const CELL = "border:1px solid #999;padding:4px 8px;text-align:left;vertical-align:top";
    const out = [`<h2>${esc(name || "Your queue")}</h2>`, `<p><strong>${esc(headline(queue, p))}</strong></p>`,
      `<p>${esc(`${formula(queue, p)} It's an average, not a promise for any single item.`)}</p>`];
    if (!cmp.assumed) {
      const later = laterPhrase(cmp.today, p);
      out.push("<ul>",
        `<li><strong>Trend:</strong> ${esc(trendPhrase(queue, p))}</li>`,
        `<li><strong>Clears:</strong> ${esc(clearPhrase(queue, p))}</li>`,
        `<li><strong>${esc(later.label)}:</strong> ${esc(`${later.value}, ${lower(later.detail)}`)}</li>`,
        "</ul>");
    }
    if (cmp.changed) {
      const n = cmp.today.points.length - 1;
      out.push("<h3>What if we:</h3>", "<ul>", ...cmp.single.map((s) => `<li>${esc(leverLabel(s.id, s.amount, p))}</li>`), "</ul>",
        `<p>${esc(`All together: a wait of ${waitWord(cmp.together.waitNow, p)} now and ${waitWord(cmp.together.waitLater, p)} after ${Q.span(n, p)}.`)}</p>`,
        `<p>${esc(bestSentence(cmp, p))}</p>`);
      if (cmp.assumed) out.push("<p>(No arrival rate was given, so this assumes as many items arrive as are finished.)</p>");
    }
    if (!cmp.assumed) {
      const t = projectionRows(cmp, p);
      out.push('<table style="border-collapse:collapse">',
        `<caption style="text-align:left;font-weight:bold;padding:0 0 4px">${esc(t.caption)}</caption>`,
        `<thead><tr>${t.head.map((c) => `<th style="${CELL};background:#eef2f7">${esc(c)}</th>`).join("")}</tr></thead>`,
        `<tbody>${t.rows.map((r) => `<tr>${r.map((c, i) => (i === 0 ? `<th style="${CELL}">${esc(c)}</th>` : `<td style="${CELL}">${esc(c)}</td>`)).join("")}</tr>`).join("")}</tbody>`,
        "</table>");
    }
    out.push(`<p>Worked out with Backlog Wait Calculator, using Little's Law.${link ? ` <a href="${esc(link)}">${esc(link)}</a>` : ""}</p>`);
    return out.join("");
  }

  function esc(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function cap(text) {
    return text.charAt(0).toUpperCase() + text.slice(1);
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
    periodChangeSentence,
    inputsSummary,
    projectionRows,
    csvCell,
    projectionCSV,
    projectionTSV,
    summaryHTML,
    escapeHTML: esc,
  };
});
