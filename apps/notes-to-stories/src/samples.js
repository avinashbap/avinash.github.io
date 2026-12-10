/*
 * Made-up meeting notes to try the tool with. Any resemblance to a real
 * meeting is a coincidence.
 *
 * Runs in the browser (window.NotesToStories.SAMPLES) and in Node (require).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NotesToStories = Object.assign(root.NotesToStories || {}, factory());
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "returns-workshop",
      label: "Returns process workshop",
      title: "Returns process workshop",
      roles: "customer, support agent, warehouse manager, admin",
      notes: [
        "Returns process workshop, notes",
        "- Customers need to start a return online so that they don't have to call us",
        "- Customers want to see the refund status after sending an item back",
        "- Support agents should be able to look up a return by order number",
        "- Warehouse managers need a daily list of expected returns so they can plan staff",
        "- Admins must be able to change the return window",
        "- We need a printable return label",
        "- Decided: keep the 30-day return window for now",
        "- Agreed that refunds go back to the original payment method",
        "- Sam to draft the new returns policy page",
        "- Action: Priya to check how long refunds take today",
        "- TODO collect the top 5 return reasons from last quarter",
        "- Who pays for return shipping on damaged items?",
        "- Exchange instead of refund: TBD",
        "- Not sure if gift returns need a receipt",
        "- Coffee machine on floor 2 is fixed",
      ].join("\n"),
    },
    {
      id: "booking-kickoff",
      label: "Appointment booking kickoff",
      title: "Appointment booking kickoff",
      roles: "customer, staff member, manager, admin",
      notes: [
        "Kickoff: online appointment booking",
        "* Customers should be able to book an appointment without creating an account",
        "* Customers want a reminder the day before so that they don't miss it",
        "* Customers need to reschedule or cancel from the reminder",
        "* Staff members need to see their day's appointments in one place",
        "* Managers want to block out holidays and training days",
        "* Must work on a phone",
        "* We agreed on 30-minute slots to start",
        "* Decision: no payment at booking in the first release",
        "* Alex will set up the test calendar",
        "* Jordan to write the reminder message text",
        "* TODO: list the services and how long each takes (owner: Sam)",
        "* How far ahead can people book?",
        "* Cancellation fee? not sure we want one",
        "* Next meeting Thursday",
      ].join("\n"),
    },
  ];

  return { SAMPLES };
});
