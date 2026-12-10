/*
 * Sample tables for trying the builder. They're made up: the amounts, rules
 * and policies only illustrate how decision tables work. Each one has
 * something for the checks to find.
 *
 *   late-orders     the late-orders example from the Excel template, plus a
 *                   new-customer rule that leaves one gap; rules 1 and 4
 *                   overlap and disagree. Only one rule may match.
 *   free-shipping   a clean first-match table where two rules can be merged
 *   leave-requests  first match wins: an early rule hides parts of two later
 *                   rules, and one rule has no outcome yet
 *   invoice-approval  paying supplier invoices: every case is covered, but a
 *                   new supplier's invoice that doesn't match its order
 *                   gets two different answers
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DecisionTable = Object.assign(root.DecisionTable || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const AI = "AI recommends, person decides";
  const PERSON = "Person decides";

  // Rules are written as [conditions..., outcome, handled by, notes] to keep
  // them as readable as the table on screen.
  function rules(rows, conditionCount) {
    return rows.map((r) => ({
      when: r.slice(0, conditionCount),
      outcome: r[conditionCount] || "",
      handledBy: r[conditionCount + 1] || "",
      notes: r[conditionCount + 2] || "",
    }));
  }

  const SAMPLES = [
    {
      id: "late-orders",
      label: "Late orders to expedite",
      table: {
        name: "Which late orders to expedite",
        conditions: [
          { name: "Days late", values: ["Less than 2", "2 or more"], phrase: "an order that is {value} days late" },
          { name: "Order value", values: ["Under $500", "$500 or more"], phrase: "" },
          { name: "Customer", values: ["Standard", "Key account", "New"], phrase: "" },
        ],
        outcome: "What happens",
        outcomePhrase: "",
        useHandledBy: true,
        hitPolicy: "unique",
        rules: rules([
          ["Less than 2", "Any", "Any", "No action", "Rule"],
          ["2 or more", "Under $500", "Standard", "Expedite with the default carrier", "Rule"],
          ["2 or more", "$500 or more", "Standard", "Choose a carrier to expedite", AI, "AI ranks carriers by cost and arrival date"],
          ["Any", "Any", "Key account", "Decide case by case", PERSON, "AI shows the order history"],
          ["2 or more", "Under $500", "New", "Expedite with the default carrier", "Rule"],
        ], 3),
      },
    },
    {
      id: "free-shipping",
      label: "Free shipping in an online shop",
      table: {
        name: "Shipping charge at checkout",
        conditions: [
          { name: "Destination", values: ["Domestic", "International"], phrase: "" },
          { name: "Order total", values: ["Under $35", "$35 or more"], phrase: "" },
          { name: "Member", values: ["Yes", "No"], phrase: "the shopper is a member: {value}" },
        ],
        outcome: "Shipping charge",
        outcomePhrase: "the shipping charge is {value}",
        useHandledBy: true,
        hitPolicy: "first",
        rules: rules([
          ["International", "Under $35", "Any", "$19.99", "Rule"],
          ["International", "$35 or more", "Any", "$19.99", "Rule"],
          ["Domestic", "$35 or more", "Any", "Free", "Rule"],
          ["Domestic", "Under $35", "Yes", "Free", "Rule", "Members get free shipping on any order"],
          ["Domestic", "Under $35", "No", "$4.99", "Rule"],
        ], 3),
      },
    },
    {
      id: "leave-requests",
      label: "Leave request approval",
      table: {
        name: "Approve a leave request",
        conditions: [
          { name: "Leave type", values: ["Annual", "Sick", "Unpaid"], phrase: "" },
          { name: "Days asked for", values: ["Up to 5", "More than 5"], phrase: "the request is for {value} days" },
          { name: "Enough leave left", values: ["Yes", "No"], phrase: "the employee has enough leave left: {value}" },
        ],
        outcome: "Decision",
        outcomePhrase: "",
        useHandledBy: true,
        hitPolicy: "first",
        rules: rules([
          ["Any", "Any", "No", "Reject and explain the balance", "Rule"],
          ["Annual", "Up to 5", "Yes", "Approve automatically", "Rule"],
          ["Annual", "More than 5", "Yes", "Send to the manager", AI, "AI flags clashes with the team calendar"],
          ["Sick", "Any", "Any", "Approve automatically", "Rule", "Ask for a doctor's note after 5 days"],
          ["Unpaid", "Any", "Any", "", PERSON, "Waiting for the HR policy"],
        ], 3),
      },
    },
    {
      id: "invoice-approval",
      label: "Supplier invoice approval",
      table: {
        name: "Approve a supplier invoice for payment",
        conditions: [
          { name: "Matches the order", values: ["Yes", "No"], phrase: "the invoice matches the purchase order: {value}" },
          { name: "Invoice total", values: ["Under $5,000", "$5,000 or more"], phrase: "the invoice total is {value}" },
          { name: "Supplier", values: ["Approved", "New"], phrase: "the supplier is {value}" },
        ],
        outcome: "What happens",
        outcomePhrase: "",
        useHandledBy: true,
        hitPolicy: "unique",
        rules: rules([
          ["Yes", "Under $5,000", "Approved", "Approve for the next payment run", "Rule"],
          ["Yes", "$5,000 or more", "Approved", "Send to the budget holder", AI, "AI compares the total with the budget left"],
          ["No", "Any", "Any", "Hold and ask the buyer", PERSON, "The buyer checks what was received"],
          ["Any", "Any", "New", "Check the supplier's bank details first", PERSON, "Call the supplier on a known number"],
        ], 3),
      },
    },
  ];

  return { SAMPLES };
});
