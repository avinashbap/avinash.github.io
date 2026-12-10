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
    // The customer returns story line is shared with Story Checker, Story
    // Splitter, Acceptance Criteria Generator and User Story Map: the same
    // roles and rules, so a story can be passed from one tool to the next.
    {
      id: "returns-workshop",
      label: "Customer returns workshop",
      title: "Customer returns workshop",
      roles: "customer, returns desk agent",
      notes: [
        "Customer returns workshop, notes",
        "- Customers need to start a return within 30 days of delivery, then send the item back, and then get their refund, so that they don't have to call us",
        "- Customers want to pick a reason from a list: wrong size, damaged on arrival, not as described, changed my mind or other",
        "- Customers need to add a photo when an item is damaged on arrival so that the returns desk agent can check the damage",
        "- Customers want a prepaid label or a QR code to show at a drop-off point so that they can choose how to send the item back",
        "- Customers need their refund on the original payment method within 5 working days after the item arrives back so that they know when to expect the money",
        "- Customers want an email at each step (return started, item received and refund sent) so that they know where their return is",
        "- Returns desk agents must approve refunds over $500 so that large refunds are checked",
        "- Decided: damaged-on-arrival returns are free; other returns pay a $4.95 label fee taken from the refund",
        "- Agreed that opened hygiene items such as earrings and swimwear can't be returned",
        "- Sam to update the returns policy page with the $4.95 label fee",
        "- Action: Priya to list the drop-off points that scan QR codes",
        "- TODO check how long we keep the damage photos",
        "- Can a customer return part of an order?",
        "- Exchange instead of refund: TBD",
        "- Coffee machine on floor 2 is fixed",
      ].join("\n"),
    },
    {
      id: "new-hire-onboarding",
      label: "New-hire onboarding kickoff",
      title: "New-hire onboarding kickoff",
      roles: "new hire, hiring manager, onboarding coordinator, service desk technician",
      notes: [
        "Onboarding kickoff, notes from the people team and service desk session",
        "1. New hires need to sign their contract and policies online before day one so that the first morning isn't spent on paperwork",
        "2. New hires want a first-week plan with who to meet and what to read",
        "3. Hiring managers need to request a laptop, accounts and a desk at least 10 working days before the start date so that everything is ready on day one",
        "4. Service desk technicians need a list of new starters for the next two weeks so they can prepare laptops in batches",
        "5. Onboarding coordinators should be able to see which onboarding tasks are overdue for each new hire",
        "6. Hiring managers want a reminder to book a 30-day check-in",
        "7. Decided: every new hire gets a buddy from another team",
        "8. Agreed that building passes are collected from reception, not posted",
        "9. Jordan to draft the first-week plan template",
        "10. Action: Alex to check how long laptop orders take today",
        "11. TODO list the systems every role needs access to",
        "12. Do contractors follow the same process?",
        "13. Who signs off the equipment request when the hiring manager is away? TBD",
        "14. Room booked for the next session",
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
