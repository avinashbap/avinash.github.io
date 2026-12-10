/*
 * Sample maps. They're made up and use roles, not real names.
 *
 *   ordering-system   rolling out a new ordering system; one resistant
 *                     high-influence role to watch
 *   office-move       moving to a new office; people in all four quadrants
 *   expense-claims    a new way to claim and approve expenses; line
 *                     managers are resistant with high influence
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StakeholderMap = Object.assign(root.StakeholderMap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const p = (name, influence, interest, attitude, notes) => ({ name, influence, interest, attitude, notes: notes || "" });

  const SAMPLES = [
    {
      id: "ordering-system",
      label: "New ordering system",
      map: {
        name: "New ordering system",
        people: [
          p("Project sponsor", 5, 5, "supportive", "Signs off the budget and the go-live date"),
          p("Head of sales", 5, 4, "resistant", "Worried the new screens slow down big orders"),
          p("Finance lead", 4, 2, "neutral", "Cares about invoices matching orders"),
          p("Order desk team", 2, 5, "supportive", "Use the system all day; want fewer manual steps"),
          p("Warehouse supervisor", 3, 4, "neutral", "Needs pick lists in the same format"),
          p("Customer service team", 2, 4, "neutral", "Answer questions about order status"),
          p("IT support", 2, 2, "supportive"),
          p("Outside auditor", 4, 1, "neutral", "Checks approvals once a year"),
        ],
      },
    },
    {
      id: "office-move",
      label: "Office move",
      map: {
        name: "Office move",
        people: [
          p("Office manager", 4, 5, "supportive", "Runs the move day to day"),
          p("Department heads", 5, 3, "resistant", "Unhappy about fewer meeting rooms"),
          p("Building landlord", 4, 2, "neutral", "Must approve any changes to the space"),
          p("Staff who commute far", 1, 5, "resistant", "The new site adds travel time"),
          p("Reception team", 2, 4, "neutral"),
          p("Cleaning contractor", 1, 2, "neutral"),
          p("Health and safety rep", 3, 3, "supportive", "Signs off fire exits and desks"),
        ],
      },
    },
    {
      id: "expense-claims",
      label: "Expense claims process",
      map: {
        name: "New expense claims process",
        people: [
          p("Finance director", 5, 4, "supportive", "Wants claims paid in the same month they are made"),
          p("Line managers", 4, 4, "resistant", "Worried approving every claim on their phone adds work"),
          p("Payroll team", 3, 5, "neutral", "Pay approved claims with salaries; need a clean cut-off date"),
          p("Staff who travel often", 2, 5, "supportive", "Fed up with paper receipts and slow refunds"),
          p("Internal audit", 4, 2, "neutral", "Checks that every claim has a receipt and an approver"),
          p("Company card provider", 2, 2, "neutral", "Sends the card statement file each month"),
          p("IT service desk", 1, 3, "supportive", "Answers questions about signing in to the new app"),
        ],
      },
    },
  ];

  return { SAMPLES };
});
