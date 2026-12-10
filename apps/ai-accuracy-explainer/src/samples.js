/*
 * Made-up test results for trying the tool. No real company, model or data
 * is behind any of these numbers.
 *
 * Each sample has a stable id, used in links such as index.html#sample=late-orders.
 *   words    describe the feature (see src/metrics.js)
 *   counts   the four test counts
 *   costs    what a false alarm and a miss cost, in one unit
 *   targets  draft acceptance targets, in percent
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AccuracyExplainer = Object.assign(root.AccuracyExplainer || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      // The first sample is the one in screenshots: precision is decent
      // (8 in 10) and recall is lower (6 in 10), which is the most common
      // real-world shape and shows every part of the page doing something.
      id: "late-orders",
      label: "Late orders: 500 past orders",
      words: {
        flags: "orders likely to ship late",
        action: "a planner reviews the order",
        one: "order",
        many: "orders",
        real: "late",
      },
      counts: { tp: 72, fp: 18, fn: 48, tn: 362 },
      // About 15 minutes of a planner's time, against a refunded shipping
      // fee plus a support call for each late order nobody caught.
      costs: { unit: "dollars", falseAlarm: 10, miss: 60 },
      targets: { precision: 80, recall: 70 },
    },
    {
      // Real cases are rare (2%), so an AI that never flags anything would
      // beat this one on accuracy. That is the accuracy trap.
      id: "invoice-review",
      label: "Invoices flagged for review: rare problems",
      words: {
        flags: "invoices likely to be incorrect",
        action: "an accounts clerk checks the invoice before it's paid",
        one: "invoice",
        many: "invoices",
        real: "incorrect",
      },
      counts: { tp: 25, fp: 94, fn: 15, tn: 1866 },
      costs: { unit: "dollars", falseAlarm: 15, miss: 500 },
      targets: { precision: 20, recall: 80 },
    },
    {
      id: "help-desk-routing",
      label: "Help desk tickets routed to the billing team",
      words: {
        flags: "tickets that belong to the billing team",
        action: "the ticket goes straight to the billing team",
        one: "ticket",
        many: "tickets",
        real: "for billing",
      },
      counts: { tp: 216, fp: 36, fn: 24, tn: 524 },
      costs: { unit: "minutes", falseAlarm: 12, miss: 30 },
      targets: { precision: 85, recall: 90 },
    },
    {
      // Duplicates are rare (2.5%), so the accuracy trap shows. Precision
      // clears its target even at the low end of the likely range; recall
      // falls short. A clerk's check costs a few dollars; a duplicate paid
      // twice costs the invoice amount, which is often hard to get back.
      id: "duplicate-invoices",
      label: "Duplicate supplier invoices caught before payment",
      words: {
        flags: "invoices that are likely duplicates",
        action: "an accounts payable clerk checks the invoice before it's paid",
        one: "invoice",
        many: "invoices",
        real: "duplicated",
      },
      counts: { tp: 135, fp: 27, fn: 15, tn: 5823 },
      costs: { unit: "dollars", falseAlarm: 6, miss: 850 },
      targets: { precision: 75, recall: 95 },
    },
    {
      // A small pilot: both targets are met on these 40 tickets, but with a
      // test this size the true figures could be well below them. "Met, but
      // not for certain" is the point of this sample.
      id: "it-ticket-pilot",
      label: "IT tickets routed to the network team: a 40-ticket pilot",
      words: {
        flags: "tickets that belong to the network team",
        action: "the ticket goes straight to the network team's queue",
        one: "ticket",
        many: "tickets",
        real: "for the network team",
      },
      counts: { tp: 11, fp: 1, fn: 1, tn: 27 },
      // A wrong ticket is bounced back and re-routed; a missed one waits in
      // the general queue until someone notices.
      costs: { unit: "minutes", falseAlarm: 20, miss: 45 },
      targets: { precision: 85, recall: 85 },
    },
  ];

  return { SAMPLES };
});
