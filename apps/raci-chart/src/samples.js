/*
 * Sample charts. They're made up and only illustrate how RACI charts work.
 * Each one has something for the checks to find.
 *
 *   feature-release    a team shipping a new feature: one task with two A's,
 *                      one with no R, one with too many C's, and a Product
 *                      owner who is A on almost everything
 *   monthly-reporting  closing the month and sending reports: one task with
 *                      no A, and a role that is only ever informed
 *   new-hire-onboarding  getting a new employee ready for day one: one task
 *                      with no R, one with two A's, and a hiring manager
 *                      who is A on six tasks
 *
 * Link straight to one with #sample=<id>.
 *
 * TEMPLATES are starting points, not examples: the usual roles and tasks of
 * a team, with no letters filled in. One loads as the user's own chart.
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
    {
      id: "new-hire-onboarding",
      label: "New-hire onboarding",
      chart: {
        name: "Getting a new employee ready for day one",
        roles: ["Hiring manager", "HR advisor", "IT service desk", "Facilities", "Payroll", "New starter"],
        tasks: [
          { name: "Send the contract and collect the signed copy", cells: ["C", "A", "", "", "I", "R"] },
          { name: "Set up the laptop, email and accounts", cells: ["A", "I", "R", "", "", "I"] },
          { name: "Arrange the desk and building pass", cells: ["A", "", "", "R", "", "I"] },
          { name: "Add the new starter to payroll", cells: ["A", "R", "", "", "A", "C"] },
          { name: "Plan the first week", cells: ["A", "R", "", "", "", "I"] },
          { name: "Book the 30-day check-in", cells: ["A", "R", "", "", "", "I"] },
          { name: "Assign a buddy", cells: ["A", "C", "", "", "", "I"] },
        ],
      },
    },
  ];

  // Role sets with typical tasks and no letters, for the user to fill in.
  const blank = (roles, tasks) => ({ name: "", roles, tasks: tasks.map((name) => ({ name, cells: roles.map(() => "") })) });
  const TEMPLATES = [
    {
      id: "scrum-team",
      label: "Scrum team",
      chart: blank(["Product owner", "Scrum master", "Developers", "Stakeholders"], [
        "Order the product backlog",
        "Refine backlog items",
        "Plan the sprint",
        "Build and test the increment",
        "Run the sprint review",
        "Run the retrospective",
      ]),
    },
    {
      id: "project-team",
      label: "Project team",
      chart: blank(["Sponsor", "Project manager", "Business analyst", "Team lead", "Subject matter expert", "End users"], [
        "Approve the business case",
        "Write the requirements",
        "Approve changes to the scope",
        "Plan and track the work",
        "Test and accept the solution",
        "Report progress",
      ]),
    },
    {
      id: "vendor-roll-out",
      label: "Vendor roll-out",
      chart: blank(["Business owner", "Project manager", "Procurement", "Vendor", "IT team", "End users"], [
        "Choose the vendor",
        "Sign the contract",
        "Set up and configure the system",
        "Move the existing data",
        "Train the users",
        "Go live and support",
      ]),
    },
  ];

  return { SAMPLES, TEMPLATES };
});
