/*
 * Made-up samples for trying the generator. The stories, amounts and limits
 * only illustrate how acceptance criteria work. Each one has a vague word for
 * the checks to find. Scenarios are generated from the story and rules when
 * a sample loads.
 *
 *   online-order     placing an order: an approval limit, a date rule, a
 *                    required field and an item limit
 *   password-reset   resetting a password: a link that expires, a minimum
 *                    length and an error rule
 *   expense-claim    internal work: an approval limit, a required receipt
 *                    and an if rule
 *   customer-returns the customer returns story line shared with Notes to
 *                    Stories, Story Checker and Story Splitter: a 30-day
 *                    window, a reason, damaged items, the label fee,
 *                    hygiene items and refunds over $500
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AcGen = Object.assign(root.AcGen || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "online-order",
      label: "Online order",
      story: { asA: "customer", iWant: "to place an order", soThat: "I get my items delivered" },
      rules: [
        "Orders over $500 need approval",
        "Show an error if the delivery date is in the past",
        "The delivery address is required",
        "Up to 10 items per order",
        "Checkout should be fast",
      ].join("\n"),
    },
    {
      id: "password-reset",
      label: "Password reset",
      story: { asA: "account holder", iWant: "to reset my password", soThat: "I can sign in again when I forget it" },
      rules: [
        "The email address is required",
        "The reset link expires after 24 hours",
        "The new password must be at least 8 characters",
        "If the email address isn't registered, show the same message as for a registered one",
        "The page should be user-friendly",
      ].join("\n"),
    },
    {
      id: "expense-claim",
      label: "Expense claim (internal)",
      story: { asA: "employee", iWant: "to submit an expense claim", soThat: "I am paid back for what I spent on work" },
      rules: [
        "Claims over $250 need approval from the finance team",
        "A receipt is required",
        "If the receipt is missing, the employee must add a note",
        "Claims older than 90 days are rejected",
        "Approval should be quick",
      ].join("\n"),
    },
    {
      id: "customer-returns",
      label: "Customer returns",
      story: { asA: "customer", iWant: "to return an item", soThat: "I get my money back within 5 working days after the item arrives back" },
      rules: [
        "Returns can be started within 30 days of delivery",
        "The return reason is required",
        "If the item is damaged on arrival, the customer must add a photo",
        "If the item is damaged on arrival, the return is free",
        "Other returns pay a $4.95 label fee, taken from the refund",
        "Opened hygiene items such as earrings and swimwear cannot be returned",
        "Refunds over $500 need approval from a returns desk agent",
        "Refunds go to the original payment method",
        "Starting a return should be easy",
      ].join("\n"),
    },
  ];

  return { SAMPLES };
});
