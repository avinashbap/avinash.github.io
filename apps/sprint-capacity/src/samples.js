/*
 * Sample plans. They're made up and only illustrate how capacity planning
 * works. Each one has something for the warnings to find.
 *
 *   five-person-team  a normal two-week sprint for the order history work:
 *                     one person on two days' leave, planned work a little
 *                     above the forecast
 *   holiday-sprint    a website relaunch sprint over the holidays, 8 days
 *                     instead of 10: one person off all sprint, capacity
 *                     well below 70% of normal and too much planned
 *   shared-team       the first sprint of an internal expense claims tool,
 *                     with a part-time developer and people shared with
 *                     other teams: no past velocity yet, so it plans by hours
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Capacity = Object.assign(root.Capacity || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "five-person-team",
      label: "Five-person team",
      plan: {
        name: "Sprint 14: order history",
        days: 10,
        normalDays: 10,
        meetingHours: 8,
        lowCapacity: 70,
        members: [
          { name: "Alex", role: "Developer", availability: 80, daysOff: 0, hoursPerDay: 8 },
          { name: "Bea", role: "Developer", availability: 80, daysOff: 2, hoursPerDay: 8 },
          { name: "Chris", role: "Tester", availability: 75, daysOff: 0, hoursPerDay: 8 },
          { name: "Dana", role: "Business analyst", availability: 60, daysOff: 0, hoursPerDay: 8 },
          { name: "Eli", role: "Designer", availability: 50, daysOff: 0, hoursPerDay: 6 },
        ],
        velocity: [32, 36, 29],
        stories: [
          { name: "See past orders on the account page", points: 8 },
          { name: "Filter orders by date", points: 5 },
          { name: "Download an order as a PDF", points: 8 },
          { name: "Reorder from a past order", points: 5 },
          { name: "Show the delivery status", points: 3 },
          { name: "Email when an order ships", points: 3 },
        ],
      },
    },
    {
      id: "holiday-sprint",
      label: "Holiday sprint",
      plan: {
        name: "Website relaunch, holiday sprint",
        days: 8,
        normalDays: 10,
        meetingHours: 6,
        lowCapacity: 70,
        members: [
          { name: "Fran", role: "Developer", availability: 80, daysOff: 3, hoursPerDay: 8 },
          { name: "Gus", role: "Developer", availability: 80, daysOff: 8, hoursPerDay: 8 },
          { name: "Hana", role: "Tester", availability: 75, daysOff: 2, hoursPerDay: 8 },
          { name: "Ivo", role: "Content writer", availability: 70, daysOff: 0, hoursPerDay: 6 },
        ],
        velocity: [24, 27, 21],
        stories: [
          { name: "Move the appointment booking page", points: 8 },
          { name: "Redirect the old links", points: 3 },
          { name: "Check the new pages on phones", points: 5 },
        ],
      },
    },
    {
      id: "shared-team",
      label: "Part-time team, first sprint",
      plan: {
        name: "Expense claims tool: first sprint",
        days: 10,
        normalDays: 10,
        meetingHours: 6,
        lowCapacity: 70,
        members: [
          { name: "Kai", role: "Developer, half time on payroll", availability: 50, daysOff: 0, hoursPerDay: 8 },
          { name: "Lena", role: "Developer, mornings only", availability: 80, daysOff: 0, hoursPerDay: 4 },
          { name: "Omar", role: "Tester, shared with two teams", availability: 40, daysOff: 1, hoursPerDay: 8 },
          { name: "Priya", role: "Business analyst", availability: 50, daysOff: 0, hoursPerDay: 7.5 },
        ],
        velocity: ["", "", ""],
        stories: [
          { name: "Submit a claim with a photo of the receipt", points: 5 },
          { name: "Manager approves or rejects a claim", points: 3 },
          { name: "Finance sees every approved claim in one list", points: 5 },
          { name: "Reminder when a claim waits more than 5 days", points: 2 },
          { name: "Export approved claims for payroll", points: 8 },
        ],
      },
    },
  ];

  return { SAMPLES };
});
