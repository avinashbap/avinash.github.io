/*
 * Samples for trying the tool. The shop, the leave policy and the library are
 * made up. Each sample has a stable id, so #sample=<id> links keep working.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TextDiagram = Object.assign(root.TextDiagram || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "online-order",
      label: "Online order (sequence)",
      text: `title Placing an online order
actor Customer
participant "Web shop" as Shop
participant "Payment service" as Payment
participant Warehouse

Customer -> Shop: Place order
Shop -> Shop: Check the basket
Shop -> Warehouse: Check stock
Warehouse --> Shop: Stock levels
alt all items in stock
  Shop -> Payment: Take payment
  Payment --> Shop: Payment approved
  Shop -> Warehouse: Reserve items
  Shop --> Customer: Order confirmed
else an item is out of stock
  Shop --> Customer: Offer a back-order or a refund
end
note over Customer, Shop: An email goes out either way
`,
    },
    {
      id: "leave-request",
      label: "Leave request (state)",
      text: `state diagram
title Leave request

[*] -> Draft
Draft -> Submitted: submit
Submitted -> Approved: approve
Submitted -> Rejected: reject
# A manager can ask for changes instead of deciding
Submitted -> Draft: send back
Draft -> Cancelled: cancel
Approved -> Taken: leave starts
Approved -> Cancelled: cancel
Taken -> [*]
Rejected -> [*]
Cancelled -> [*]
`,
    },
    {
      id: "library-loan",
      label: "Library loan (sequence)",
      text: `title Borrowing books at a self-service kiosk
actor Member
participant Kiosk
participant "Library system" as Library

Member -> Kiosk: Scan library card
Kiosk -> Library: Look up member
Library --> Kiosk: Member found, no fines
loop for each book
  Member -> Kiosk: Scan book
  Kiosk -> Library: Record the loan
  Library --> Kiosk: Due date
end
opt member wants a receipt
  Kiosk --> Member: Print receipt
end
note right of Library: Loans last 21 days
`,
    },
  ];

  return { SAMPLES };
});
