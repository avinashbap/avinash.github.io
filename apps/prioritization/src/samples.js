/*
 * Sample backlogs. They're made up and only illustrate how the methods work.
 * Every item has values for every method, so switching the method shows
 * the same backlog ranked another way. Each one has something to flag.
 *
 *   website-features       a website relaunch, ranked with RICE: two items
 *                          tie, one has no confidence yet, one impact is off
 *                          the usual scale
 *   internal-tool-requests requests for an internal orders tool, ranked with
 *                          WSJF: two items tie, one job size isn't on the
 *                          Fibonacci scale, and Musts are over 60% of effort
 *   service-desk-requests  improvements asked of an IT service desk, sorted
 *                          with MoSCoW: Musts are half the planned effort,
 *                          one item has no effort yet, and some items carry
 *                          a note
 *   customer-portal-ideas  ideas for a customer portal, ranked with weighted
 *                          scoring on its own criteria (cost and delivery
 *                          risk are lower-is-better): one item has no
 *                          delivery risk score yet
 *
 * Every item also has 1 to 5 scores for weighted scoring.
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Prio = Object.assign(root.Prio || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // scores are the weighted scoring scores, 1 to 5: an array for the
  // default criteria (Value, Urgency, Effort, Risk) or an object by
  // criterion id.
  const DEFAULT_IDS = ["value", "urgency", "effort", "risk"];
  const item = (name, reach, impact, confidence, effort, value, time, risk, size, moscow, notes, scores) => ({
    name, reach, impact, confidence, effort, value, time, risk, size, moscow, notes: notes || "",
    scores: Array.isArray(scores) ? Object.fromEntries(scores.map((n, i) => [DEFAULT_IDS[i], String(n)])) : scores || {},
  });
  const score = (custvalue, revenue, cost, delivery) =>
    Object.fromEntries(Object.entries({ custvalue, revenue, cost, delivery }).filter(([, n]) => n != null).map(([k, n]) => [k, String(n)]));

  const SAMPLES = [
    {
      id: "website-features",
      label: "Website features",
      board: {
        name: "Website relaunch: what to build first",
        method: "rice",
        items: [
          item("Faster checkout with saved addresses", "4000", "2", "80%", "4", "9", "8", "5", "8", "must", "", [5, 4, 4, 3]),
          item("Search that understands typos", "6000", "1", "50%", "3", "7", "3", "3", "5", "should", "", [4, 2, 3, 2]),
          item("Order tracking page", "2500", "2", "80%", "2", "8", "5", "3", "3", "must", "", [4, 3, 2, 1]),
          item("Book an appointment online", "1000", "3", "50%", "3", "6", "5", "8", "5", "could", "", [3, 3, 3, 3]),
          item("Dark mode", "3000", "0.5", "80%", "1", "3", "1", "1", "2", "wont", "", [1, 1, 1, 1]),
          item("Live chat with support", "1500", "1", "", "2", "5", "3", "2", "5", "could", "", [3, 2, 2, 2]),
          item("Product comparison table", "2000", "1.5", "100%", "2", "6", "2", "2", "3", "should", "", [3, 2, 2, 1]),
          item("Newsletter sign-up pop-up", "8000", "0.25", "100%", "1", "4", "2", "1", "1", "could", "", [2, 1, 1, 1]),
        ],
      },
    },
    {
      id: "internal-tool-requests",
      label: "Internal tool requests",
      board: {
        name: "Requests for the internal orders tool",
        method: "wsjf",
        items: [
          item("Bulk update order status", "40", "2", "90%", "5", "8", "8", "5", "5", "must", "", [5, 4, 3, 2]),
          item("Export accounts to a spreadsheet", "60", "1", "100%", "2", "5", "3", "2", "2", "must", "", [3, 2, 1, 1]),
          item("Audit log of who changed an order", "20", "2", "80%", "8", "8", "13", "13", "8", "must", "", [4, 5, 4, 3]),
          item("Saved filters on the orders list", "50", "1", "80%", "3", "5", "2", "3", "2", "should", "", [3, 2, 2, 1]),
          item("Single sign-on", "80", "1", "70%", "8", "5", "8", "13", "13", "must", "", [4, 4, 5, 4]),
          item("Keyboard shortcuts", "15", "0.5", "50%", "2", "2", "1", "1", "4", "could", "", [1, 1, 2, 1]),
          item("Reminder emails for overdue appointments", "30", "2", "60%", "5", "8", "5", "2", "5", "should", "", [4, 3, 3, 2]),
        ],
      },
    },
    {
      id: "service-desk-requests",
      label: "IT service desk requests",
      board: {
        name: "IT service desk: improvements for next quarter",
        method: "moscow",
        items: [
          item("Reset my own password", "900", "2", "90%", "3", "8", "5", "3", "3", "must", "About a third of all calls to the desk", [5, 4, 2, 2]),
          item("Laptop request form with manager approval", "150", "1", "80%", "5", "5", "3", "5", "5", "must", "Replaces the emailed spreadsheet", [3, 3, 3, 2]),
          item("Assign tickets by category automatically", "2000", "1", "70%", "3", "5", "2", "2", "3", "should", "", [3, 2, 2, 2]),
          item("Equipment checklist for new starters", "60", "2", "80%", "2", "5", "8", "3", "2", "should", "HR asked for it before the next intake", [3, 4, 1, 1]),
          item("Shared mailbox access requests", "300", "1", "60%", "", "3", "2", "2", "3", "should", "", [2, 2, 2, 1]),
          item("Status page for system outages", "1500", "0.5", "50%", "2", "3", "2", "5", "2", "could", "", [2, 2, 2, 1]),
          item("Short survey after each closed ticket", "2500", "0.25", "80%", "1", "2", "1", "1", "1", "could", "", [1, 1, 1, 1]),
          item("Chat assistant for common questions", "3000", "1", "30%", "8", "5", "1", "2", "13", "wont", "Look again once password resets are self-service", [2, 1, 5, 4]),
        ],
      },
    },
    {
      id: "customer-portal-ideas",
      label: "Customer portal ideas",
      board: {
        name: "Customer portal: which ideas to fund next",
        method: "weighted",
        criteria: [
          { id: "custvalue", name: "Customer value", weight: "35", better: "higher" },
          { id: "revenue", name: "Revenue", weight: "25", better: "higher" },
          { id: "cost", name: "Cost", weight: "25", better: "lower" },
          { id: "delivery", name: "Delivery risk", weight: "15", better: "lower" },
        ],
        items: [
          item("Pay invoices online", "1200", "2", "80%", "5", "8", "8", "5", "8", "must", "", score(5, 5, 4, 3)),
          item("Download statements as PDF", "900", "1", "100%", "2", "5", "3", "2", "2", "should", "", score(4, 2, 1, 1)),
          item("Track delivery status", "1500", "1", "80%", "3", "6", "5", "3", "3", "must", "", score(4, 3, 2, 2)),
          item("Live chat with an agent", "600", "2", "50%", "8", "6", "3", "3", "13", "could", "", score(3, 2, 5, 4)),
          item("Reorder from past orders", "800", "2", "80%", "3", "7", "5", "2", "3", "should", "", score(4, 4, 2, 1)),
          item("Loyalty points", "1000", "0.5", "50%", "5", "4", "2", "2", "5", "wont", "Finance wants a cost estimate first", score(2, 3, 4, 3)),
          item("Saved delivery addresses", "1100", "1", "100%", "1", "4", "2", "1", "1", "could", "", score(3, 1, 1)),
        ],
      },
    },
  ];

  return { SAMPLES };
});
