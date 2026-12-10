/*
 * Sample stories. They're made up and only illustrate how splitting works.
 *
 *   online-checkout          one big checkout story with steps, payment
 *                            types, customer types, rules, errors, several
 *                            channels and a speed target
 *   manage-customer-accounts a "manage" story that hides create, view,
 *                            change and close, plus one added story that
 *                            gives no value on its own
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
  ];

  return { SAMPLES };
});
