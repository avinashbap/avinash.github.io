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
  ];

  return { SAMPLES };
});
