/*
 * Sample roadmaps. They're made up and only illustrate how a Now, Next,
 * Later roadmap works. Each one has something for the checks to find.
 *
 *   customer-portal  a self-service portal for customers: six items in Now,
 *                    one with no outcome, one whose outcome describes the
 *                    work, and a theme with everything in Later
 *   mobile-app       a first mobile app for booking appointments: a feature
 *                    list in one item, low confidence in Now, and an item
 *                    with no theme
 *   hr-system        rolling out a new HR system: an item with no outcome,
 *                    an outcome that describes the work, and low confidence
 *                    in Now
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Roadmap = Object.assign(root.Roadmap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "customer-portal",
      label: "Customer portal",
      roadmap: {
        name: "Customer portal roadmap",
        themes: [
          { id: "t1", name: "Fewer support calls" },
          { id: "t2", name: "Faster ordering" },
          { id: "t3", name: "Trust and security" },
        ],
        items: [
          { title: "Order tracking page", column: "now", theme: "t1", outcome: "customers can see where their order is without calling us", confidence: "high" },
          { title: "Download past invoices", column: "now", theme: "t1", outcome: "account owners can get their own paperwork at month end", confidence: "high" },
          { title: "Reorder from history", column: "now", theme: "t2", outcome: "regular customers can repeat an order in under a minute", confidence: "medium" },
          { title: "Saved delivery addresses", column: "now", theme: "t2", outcome: "", confidence: "high" },
          { title: "Help centre search", column: "now", theme: "t1", outcome: "build a search box for the help pages", confidence: "medium" },
          { title: "Live chat", column: "now", theme: "t1", outcome: "customers get an answer while they're still on the page", confidence: "low" },
          { title: "Bulk order upload", column: "next", theme: "t2", outcome: "large accounts can order hundreds of lines at once", confidence: "medium" },
          { title: "Change or cancel an order", column: "next", theme: "t1", outcome: "customers can fix a mistake before it ships", confidence: "medium" },
          { title: "Two-step sign-in", column: "later", theme: "t3", outcome: "accounts are harder to break into", confidence: "medium" },
          { title: "Team members and permissions", column: "later", theme: "t3", outcome: "an account owner decides who can order and who can only look", confidence: "low" },
        ],
      },
    },
    {
      id: "mobile-app",
      label: "Mobile app",
      roadmap: {
        name: "Booking app: first year",
        themes: [
          { id: "t1", name: "Easy booking" },
          { id: "t2", name: "Fewer missed appointments" },
          { id: "t3", name: "Coming back" },
        ],
        items: [
          { title: "Book an appointment in three taps", column: "now", theme: "t1", outcome: "people can book on the bus, not just at a desk", confidence: "high" },
          { title: "Reminders", column: "now", theme: "t2", outcome: "fewer people forget their appointment", confidence: "high" },
          { title: "Offline mode", column: "now", theme: "t1", outcome: "people can see their bookings with no signal", confidence: "low" },
          { title: "Calendar sync, push alerts, dark mode and widgets", column: "next", theme: "t3", outcome: "", confidence: "medium" },
          { title: "Reschedule from the reminder", column: "next", theme: "t2", outcome: "people move a booking instead of just not turning up", confidence: "medium" },
          { title: "App store rating prompt", column: "next", theme: "", outcome: "more people find the app", confidence: "medium" },
          { title: "Loyalty points", column: "later", theme: "t3", outcome: "regular visitors feel it's worth booking with us again", confidence: "low" },
        ],
      },
    },
    {
      id: "hr-system",
      label: "HR system roll-out",
      roadmap: {
        name: "HR system roll-out",
        themes: [
          { id: "t1", name: "Fewer manual HR tasks" },
          { id: "t2", name: "One accurate record per person" },
          { id: "t3", name: "Self-service for staff" },
        ],
        items: [
          { title: "Move employee records to the new system", column: "now", theme: "t2", outcome: "every team sees the same, up-to-date record for each person", confidence: "high" },
          { title: "New starter checklist", column: "now", theme: "t1", outcome: "new starters have a laptop, access and a buddy on their first day", confidence: "high" },
          { title: "Leave requests and approvals", column: "now", theme: "t3", outcome: "staff book leave in a minute and managers approve it from one list", confidence: "medium" },
          { title: "Monthly payroll file", column: "now", theme: "t1", outcome: "", confidence: "medium" },
          { title: "Sign in with the usual work account", column: "now", theme: "t3", outcome: "staff don't need another password to remember", confidence: "low" },
          { title: "Absence reports for managers", column: "next", theme: "t1", outcome: "managers spot patterns early, not at the end of the year", confidence: "medium" },
          { title: "Training records", column: "next", theme: "t2", outcome: "migrate the training records from the old spreadsheets", confidence: "medium" },
          { title: "Staff update their own address and contact details", column: "later", theme: "t3", outcome: "HR stops retyping change forms", confidence: "low" },
          { title: "Yearly review cycle", column: "later", theme: "t1", outcome: "reviews finish on time with less chasing", confidence: "low" },
        ],
      },
    },
  ];

  return { SAMPLES };
});
