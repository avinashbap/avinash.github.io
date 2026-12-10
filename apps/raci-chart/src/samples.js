/*
 * Sample charts. They're made up and only illustrate how RACI charts work.
 * Each one has something for the checks to find.
 *
 *   feature-release    a team shipping a new feature: one task with two A's,
 *                      one with no R, one with too many C's, and a Product
 *                      owner who is A on almost everything
 *   monthly-reporting  closing the month and sending reports: one task with
 *                      no A, and a role that is only ever informed
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Raci = Object.assign(root.Raci || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "feature-release",
      label: "Feature release",
      chart: {
        name: "Releasing a new feature",
        roles: ["Product owner", "Business analyst", "Developer", "Tester", "Support lead"],
        tasks: [
          { name: "Agree what's in the release", cells: ["A", "R", "C", "C", "I"] },
          { name: "Write the user stories", cells: ["A", "R", "C", "C", ""] },
          { name: "Build the feature", cells: ["A", "C", "R", "C", ""] },
          { name: "Test the feature", cells: ["A", "C", "C", "A", "I"] },
          { name: "Approve the release", cells: ["A", "C", "C", "C", "C"] },
          { name: "Update the help pages", cells: ["A", "R", "I", "I", "C"] },
          { name: "Train the support team", cells: ["I", "R", "", "", "A"] },
        ],
      },
    },
    {
      id: "monthly-reporting",
      label: "Monthly reporting",
      chart: {
        name: "Closing the month and sending the reports",
        roles: ["Finance lead", "Business analyst", "Data owner", "Report reader", "Team manager"],
        tasks: [
          { name: "Check the orders and accounts for the month", cells: ["A", "C", "R", "", "I"] },
          { name: "Refresh the report data", cells: ["I", "R", "A", "", ""] },
          { name: "Explain big changes from last month", cells: ["C", "R", "C", "I", ""] },
          { name: "Sign off the numbers", cells: ["A", "I", "C", "I", "R"] },
          { name: "Send the reports", cells: ["A", "R", "", "I", "I"] },
        ],
      },
    },
  ];

  return { SAMPLES };
});
