/*
 * Sample stories. They're made up and only illustrate how splitting works.
 *
 *   online-checkout          one big checkout story with steps, payment
 *                            types, customer types, rules, errors, several
 *                            channels and a speed target
 *   manage-customer-accounts a "manage" story that hides create, view,
 *                            change and close, plus one added story that
 *                            gives no value on its own
 *   expense-claims           internal work: an expense claim with steps,
 *                            receipt formats and an approval rule
 *   customer-returns         the customer returns story line shared with
 *                            Notes to Stories, Story Checker and Acceptance
 *                            Criteria Generator
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Splitter = Object.assign(root.Splitter || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "online-checkout",
      label: "Online checkout",
      work: {
        input: {
          title: "Online checkout",
          story: "As a shopper, I want to review my basket, then enter my delivery address, then pay by card, gift voucher or bank transfer, so that I get my order without phoning the shop.",
          criteria: [
            "If I am a returning customer, my saved address is filled in.",
            "Guest shoppers can check out without an account.",
            "When I enter a discount code, the total is updated.",
            "If the payment fails, I can try again with another way to pay.",
            "I get a confirmation by email and by text message.",
            "The checkout page loads fast, even at scale on sale days.",
          ].join("\n"),
          notes: "It must work on the website and on mobile.",
        },
        edits: {},
        custom: [],
      },
    },
    {
      id: "manage-customer-accounts",
      label: "Manage customer accounts",
      work: {
        input: {
          title: "Customer accounts",
          story: "As a support agent, I want to manage customer accounts, so that customers get help without waiting for another team.",
          criteria: [
            "I can create an account for a new customer.",
            "I can edit the name, email and phone number.",
            "I can search accounts by name or postcode.",
            "I can close an account unless it has open orders.",
            "Business accounts need a company number.",
          ].join("\n"),
          notes: "",
        },
        edits: {},
        custom: [{ id: "c1", text: "Build the database table for account history", keep: true }],
      },
    },
    {
      id: "expense-claims",
      label: "Expense claims (internal)",
      work: {
        input: {
          title: "Expense claims",
          story: "As an employee, I want to submit an expense claim, then get it approved by my manager, and then be paid back in my monthly pay, so that I'm not out of pocket for work costs.",
          criteria: [
            "I can attach each receipt as a photo, a PDF or a scan.",
            "If a claim is over $250, the finance team approves it as well.",
            "Mileage is paid at the company rate per mile.",
            "If a receipt is missing, I explain why in a note.",
            "My manager must give a reason to reject a claim.",
            "Claims older than 90 days are rejected.",
          ].join("\n"),
          notes: "Contractors claim through their agency, so they're out of scope.",
        },
        edits: {},
        custom: [],
      },
    },
    {
      id: "customer-returns",
      label: "Customer returns",
      work: {
        input: {
          title: "Customer returns",
          story: "As a customer, I want to start a return, then send the item back, and then get my refund, so that I don't have to phone the shop.",
          criteria: [
            "I can start a return within 30 days of delivery.",
            "If the item is damaged on arrival, I add a photo and the return is free.",
            "Other returns pay a $4.95 label fee, taken from the refund.",
            "Opened hygiene items, such as earrings and swimwear, can't be returned.",
            "I get a prepaid label or QR code to show at a drop-off point.",
            "The refund goes to my original payment method within 5 working days after the item arrives back.",
            "If the refund is over $500, a returns desk agent approves it first.",
            "I get a confirmation by email at each step of the return.",
          ].join("\n"),
          notes: "It must work on the website and in the phone app.",
        },
        edits: {},
        custom: [],
      },
    },
  ];

  return { SAMPLES };
});
