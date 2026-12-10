/*
 * Sample stories for trying the checker. They are made up: the shop, the
 * library, the leave request, the supplier invoices and the customer returns
 * are generic examples, not real products. The customer returns stories
 * follow the same roles and rules as the returns samples in Notes to
 * Stories, Story Splitter, Acceptance Criteria Generator and User Story Map.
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
    {
      id: "supplier-invoices",
      label: "Supplier invoices: matching, approval and payment",
      text: [
        "Match invoices to orders",
        "As an accounts payable clerk, I want each supplier invoice matched to its purchase order and goods receipt so that we only pay for what we ordered and received.",
        "",
        "Acceptance criteria:",
        "- An invoice within 2% of its purchase order and goods receipt is marked Ready to approve.",
        "- An invoice that differs by more than 2% is marked On hold, and the lines that differ are shown.",
        "- An invoice with no purchase order number goes to the Exceptions list with the reason \"No PO number\".",
        "- A duplicate invoice number from the same supplier is rejected with an error.",
        "",
        "Approve large invoices",
        "As a finance manager, I want to approve invoices over $10,000 so that large payments get a second check.",
        "",
        "Acceptance criteria:",
        "- Invoices over $10,000 can't be paid until a finance manager approves them.",
        "- A rejected invoice needs a reason, and it goes back to the clerk who matched it.",
        "- The clerk gets an email when an invoice is approved or rejected.",
        "",
        "Weekly payment run",
        "As a finance manager, I want to run the weekly payment run and send remittance advice to suppliers as needed so that suppliers are paid on time.",
        "",
      ].join("\n"),
    },
    {
      id: "customer-returns",
      label: "Customer returns: four stories",
      text: [
        "Start a return",
        "As a customer, I want to start a return within 30 days of delivery so that I don't have to phone the shop.",
        "",
        "Acceptance criteria:",
        "- I can start a return up to 30 days after the delivery date.",
        "- I pick a reason from a list: wrong size, damaged on arrival, not as described, changed my mind or other.",
        "- If the reason is damaged on arrival, I must add a photo before I can continue.",
        "- Opened hygiene items, such as earrings and swimwear, can't be returned, and the page says why.",
        "- I get an email saying the return has started.",
        "",
        "Send the item back",
        "As a customer, I want to get a prepaid label or a QR code to show at a drop-off point and track the item until it arrives back so that I know my return is on its way.",
        "",
        "Acceptance criteria:",
        "- Returns of items damaged on arrival are free.",
        "- Other returns show a $4.95 label fee, taken from the refund.",
        "- I get an email when the item is received.",
        "",
        "Get the refund",
        "As a customer, I want my refund on my original payment method within 5 working days after the item arrives back so that I know when the money will arrive.",
        "",
        "Acceptance criteria:",
        "- The refund goes to the payment method used for the order.",
        "- The refund is sent within 5 working days after the item arrives back.",
        "- The refund is the item price minus the $4.95 label fee, unless the item was damaged on arrival.",
        "- If the refund fails, a returns desk agent sees it in a list to sort out.",
        "- I get an email when the refund is sent.",
        "",
        "Approve large refunds",
        "As a returns desk agent, I want to approve refunds over $500 so that large refunds are checked before the money goes out.",
        "",
      ].join("\n"),
    },
  ];

  return { SAMPLES };
});
