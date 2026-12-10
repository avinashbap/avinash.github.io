/*
 * Made-up samples for trying the calculator. The numbers are invented to show
 * a growing, a shrinking and a steady queue, and a finance approvals queue
 * counted by the month; they don't come from any real team.
 *
 * Each sample has a stable id, so #sample=<id> in the address loads it, and
 * `raw` holds the form values as strings, exactly as they'd be typed.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BacklogWait = Object.assign(root.BacklogWait || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      // The first sample is the one in screenshots, so it shows everything:
      // a growing queue, a projection, and what-if changes already set.
      id: "sign-off",
      label: "Stories waiting for business sign-off (growing)",
      raw: {
        name: "Stories waiting for business sign-off", waiting: "30", finished: "10", period: "week", days: "",
        arrivals: "12", finishMore: "20", fewerIn: "10", remove: "5",
      },
    },
    {
      id: "triage",
      label: "Bugs waiting for triage (shrinking)",
      raw: {
        name: "Bugs waiting for triage", waiting: "60", finished: "30", period: "sprint", days: "",
        arrivals: "24", finishMore: "0", fewerIn: "0", remove: "10",
      },
    },
    {
      id: "access",
      label: "Access requests waiting for approval (steady)",
      raw: {
        name: "Access requests waiting for approval", waiting: "24", finished: "8", period: "custom", days: "1",
        arrivals: "8", finishMore: "25", fewerIn: "0", remove: "0",
      },
    },
    {
      // A finance approvals queue counted by the month: slightly more
      // invoices arrive than are approved, and some are duplicates.
      id: "invoices",
      label: "Supplier invoices waiting for approval (monthly, growing)",
      raw: {
        name: "Supplier invoices waiting for approval", waiting: "240", finished: "400", period: "month", days: "",
        arrivals: "440", finishMore: "15", fewerIn: "0", remove: "30",
      },
    },
  ];

  return { SAMPLES };
});
