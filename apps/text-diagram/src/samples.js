/*
 * Samples for trying the tool. The shop, the leave policy, the library, the
 * expense policy and Fernbrook Outdoor's returns are made up. Each sample has a stable id, so
 * #sample=<id> links keep working.
 *
 * TEMPLATES are skeletons to start from. Unlike a sample, a template becomes
 * your own work straight away: it's saved, and Undo brings back what you
 * had. They have no #sample= link.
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
      id: "expense-claim",
      label: "Expense claim approval (sequence)",
      text: `title Expense claim approval
actor Employee
participant "Expense app" as App
actor "Line manager" as Manager
participant "Finance team" as Finance
participant Payroll

Employee -> App: Submit claim with receipts
App -> App: Check against the expense policy
alt within the policy limits
  App -> Manager: Ask for approval
  alt manager approves
    Manager --> App: Approved
    App -> Finance: Send for a receipt check
    Finance --> App: Receipts match
    App -> Payroll: Add to the next pay run
    App --> Employee: Approved, paid with your next salary
  else manager rejects
    Manager --> App: Rejected, with a reason
    App --> Employee: Returned to you for changes
  end
else over a limit or a receipt is missing
  App --> Employee: Ask for the receipt or a reason
end
note over Employee, App: Claims older than 90 days can't be submitted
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
    {
      id: "return-request",
      label: "Returning an item (flowchart)",
      text: `flowchart
title Returning an item to Fernbrook Outdoor

lane Customer
start: Customer asks to return an item

lane Support team
step: Check the order date
decision: Within 30 days?
  yes -> step: Email a returns label
  no -> end: Explain the returns policy

lane Customer
step: Post the item back

lane Warehouse
step: Inspect the item
decision: Is it unused?
  yes -> step: Put it back in stock
  no -> step: Offer a repair instead

lane Support team
step: Refund or repair as agreed
end: Tell the customer it's done
`,
    },
  ];

  const TEMPLATES = [
    {
      id: "sequence-skeleton",
      label: "Sequence diagram skeleton",
      text: `# A skeleton to start from: rename the participants and change the messages.
title Sequence diagram title
actor User
participant System
participant "Other system" as Other

User -> System: Ask for something
System -> Other: Request the data
Other --> System: The data
alt it works
  System --> User: Show the result
else something goes wrong
  System --> User: Say what to do next
end
note over User, System: One line per message: Sender -> Receiver: text
`,
    },
    {
      id: "state-skeleton",
      label: "State diagram skeleton",
      text: `state diagram
# A skeleton to start from: rename the states and the events on the arrows.
title State diagram title

[*] -> New
New -> In progress: start
In progress -> Waiting: needs input
Waiting -> In progress: input received
In progress -> Done: finish
New -> Cancelled: cancel
Done -> [*]
Cancelled -> [*]
`,
    },
    {
      id: "flowchart-skeleton",
      label: "Flowchart skeleton",
      text: `flowchart
# A skeleton to start from: rename the lanes and change the steps.
title Flowchart title

lane First team
start: Something starts the process
step: Do the first step
decision: Is everything there?
  yes -> step: Do the next step
  no -> step: Ask for what's missing
Ask for what's missing -> Do the first step

lane Second team
step: Check the work
end: Done
`,
    },
  ];

  return { SAMPLES, TEMPLATES };
});
