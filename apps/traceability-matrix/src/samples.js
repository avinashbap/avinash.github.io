/*
 * Made-up sample matrices. Each one leaves a few gaps on purpose, so the
 * coverage report has something to show.
 *
 * Runs in the browser (window.Trace.SAMPLES) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Trace = Object.assign(root.Trace || {}, factory());
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const link = (req, kind, items) => items.map((item) => ({ req, kind, item }));

  const SAMPLES = [
    {
      id: "customer-account",
      label: "Customer account",
      matrix: {
        name: "Customer account",
        extras: { design: false, release: false },
        requirements: [
          { id: "REQ-1", text: "A customer can create an account with an email address." },
          { id: "REQ-2", text: "A customer can reset a forgotten password." },
          { id: "REQ-3", text: "A customer can update their delivery address." },
          { id: "REQ-4", text: "A customer can close their account." },
          { id: "REQ-5", text: "The account is locked after five failed sign-ins." },
        ],
        items: {
          story: [
            { id: "US-1", text: "Sign up with email" },
            { id: "US-2", text: "Reset password by email link" },
            { id: "US-3", text: "Edit saved addresses" },
            { id: "US-4", text: "Lock account after failed sign-ins" },
            { id: "US-5", text: "Choose a profile picture" },
          ],
          test: [
            { id: "TC-1", text: "New account with a valid email" },
            { id: "TC-2", text: "Sign-up rejects an email already in use" },
            { id: "TC-3", text: "Reset link expires after one hour" },
            { id: "TC-4", text: "Sixth sign-in attempt is refused" },
            { id: "TC-5", text: "Old sign-up page redirects" },
          ],
          design: [],
          release: [],
        },
        links: [
          ...link("REQ-1", "story", ["US-1"]),
          ...link("REQ-1", "test", ["TC-1", "TC-2"]),
          ...link("REQ-2", "story", ["US-2"]),
          ...link("REQ-2", "test", ["TC-3"]),
          ...link("REQ-3", "story", ["US-3"]),
          ...link("REQ-5", "story", ["US-4"]),
          ...link("REQ-5", "test", ["TC-4"]),
        ],
      },
    },
    {
      id: "order-checkout",
      label: "Order checkout",
      matrix: {
        name: "Order checkout",
        extras: { design: true, release: true },
        requirements: [
          { id: "REQ-10", text: "The basket shows the total including tax before payment." },
          { id: "REQ-11", text: "A customer can pay by card." },
          { id: "REQ-12", text: "A customer can apply one discount code per order." },
          { id: "REQ-13", text: "The customer gets an order confirmation email." },
          { id: "REQ-14", text: "Orders over the stock level are refused with a clear message." },
          { id: "REQ-15", text: "A guest can check out without an account." },
        ],
        items: {
          story: [
            { id: "US-21", text: "Show tax in the basket" },
            { id: "US-22", text: "Pay by card" },
            { id: "US-23", text: "Apply a discount code" },
            { id: "US-24", text: "Send the confirmation email" },
            { id: "US-25", text: "Guest checkout" },
          ],
          test: [
            { id: "TC-31", text: "Basket total matches the invoice" },
            { id: "TC-32", text: "Declined card shows a message" },
            { id: "TC-33", text: "Second discount code is refused" },
            { id: "TC-34", text: "Confirmation email arrives with the order number" },
            { id: "TC-35", text: "Quantity above stock is refused" },
            { id: "TC-36", text: "Gift wrap option" },
          ],
          design: [
            { id: "DES-1", text: "Basket and payment screens" },
            { id: "DES-2", text: "Confirmation email layout" },
          ],
          release: [
            { id: "REL-1", text: "First release" },
            { id: "REL-2", text: "Second release" },
          ],
        },
        links: [
          ...link("REQ-10", "story", ["US-21"]),
          ...link("REQ-10", "test", ["TC-31"]),
          ...link("REQ-10", "design", ["DES-1"]),
          ...link("REQ-10", "release", ["REL-1"]),
          ...link("REQ-11", "story", ["US-22"]),
          ...link("REQ-11", "test", ["TC-32"]),
          ...link("REQ-11", "design", ["DES-1"]),
          ...link("REQ-11", "release", ["REL-1"]),
          ...link("REQ-12", "story", ["US-23"]),
          ...link("REQ-12", "test", ["TC-33"]),
          ...link("REQ-12", "release", ["REL-2"]),
          ...link("REQ-13", "story", ["US-24"]),
          ...link("REQ-13", "test", ["TC-34"]),
          ...link("REQ-13", "design", ["DES-2"]),
          ...link("REQ-13", "release", ["REL-1"]),
          ...link("REQ-14", "test", ["TC-35"]),
          ...link("REQ-15", "story", ["US-25"]),
          ...link("REQ-15", "release", ["REL-2"]),
        ],
      },
    },
  ];

  return { SAMPLES };
});
