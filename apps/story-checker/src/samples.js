/*
 * Sample stories for trying the checker. They are made up: the shop, the
 * library and the leave request are generic examples, not real products.
 *
 * Each sample has a stable id, so a page can link to it with #sample=<id>.
 * The first one is shown in screenshots, so it shows all three verdicts.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "online-shop",
      label: "Online shop: three stories, mixed",
      text: [
        "Quick reorder",
        "As a returning shopper, I want to reorder a past order quickly so that restocking my usual items is easy.",
        "",
        "Acceptance criteria:",
        "- Each past order in my order history has a Reorder option.",
        "- Reorder adds every item from that order to the basket.",
        "- The basket loads fast, even with several items.",
        "- Prices are updated to today's prices as appropriate.",
        "",
        "Save items for later",
        "As a returning shopper, I want to move an item from my basket to a saved list so that I can buy it another time without searching for it again.",
        "",
        "Acceptance criteria:",
        '- Each item in the basket has a "Save for later" option.',
        "- Saving an item removes it from the basket, adds it to the saved list and lowers the basket total by its price.",
        "- A saved item can be moved back to the basket in one step.",
        "- The saved list stays the same when I sign in on another device.",
        '- If a saved item is out of stock, the saved list says "Out of stock" and the item can\'t be moved to the basket.',
        "",
        "---",
        "",
        "Order changes",
        "As a customer, I want to track my order and change the delivery address so that I know when it arrives and it goes to the right place.",
        "",
        "Acceptance criteria:",
        "- The order page shows the current delivery status.",
        "- The status updates each time the courier scans the parcel.",
        "- I can change the delivery address until the order ships.",
        "- Address changes are blocked after the cut-off time (TBD).",
        "- I get an email when the address changes.",
        "",
        "Notes: depends on the courier tracking integration.",
        "",
      ].join("\n"),
    },
    {
      id: "library-loan",
      label: "Library: e-book loan with Given/When/Then",
      text: [
        "Borrow an e-book",
        "As a library member with an active card, I want to borrow an e-book from the catalog so that I can read it on my own device for three weeks.",
        "",
        "Acceptance criteria:",
        "",
        "Scenario: Borrow an e-book that has a free copy",
        "Given I am signed in with an active library card",
        "And the e-book has at least one free copy",
        "When I choose Borrow",
        "Then the e-book appears in My loans with a due date 21 days from today",
        "And the number of free copies goes down by one",
        "",
        "Scenario: Every copy is on loan",
        "Given I am signed in with an active library card",
        "And every copy of the e-book is on loan",
        "When I choose Borrow",
        'Then I see the message "This e-book is not available right now"',
        "And I can join the waiting list",
        "",
        "Scenario: My card has expired",
        "Given my library card has expired",
        "When I choose Borrow",
        "",
      ].join("\n"),
    },
    {
      id: "leave-request",
      label: "Leave request: no acceptance criteria",
      text: [
        "Request time off",
        "As an employee, I want to request time off from my phone so that my manager can approve it before I book travel.",
        "",
      ].join("\n"),
    },
  ];

  return { SAMPLES };
});
