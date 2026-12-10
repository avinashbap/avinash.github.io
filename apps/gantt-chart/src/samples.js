/*
 * Sample plans. They're made up and only illustrate how a Gantt chart works.
 * Each one has something for the checks to find.
 *
 * Dates are given as days from the Monday three weeks before today (0 is
 * that Monday, 16 the Wednesday two weeks later) and turned into dates when
 * a sample opens (Gantt.samplePlan). So a sample is always under way, with
 * the today line on the chart, and its weekdays never change.
 *
 *   website-relaunch  a site redesign in four phases: one task set to start
 *                     before the task it waits for ends, and one set to
 *                     start on a Saturday
 *   office-move       moving a small team to a new office: two tasks that
 *                     wait for each other, and a link to a task that
 *                     isn't in the plan
 *   month-end-close   cutting the finance team's month-end close from eight
 *                     days to five: one task pencilled in before the task
 *                     it waits for ends
 *
 * Link straight to one with #sample=<id>.
 *
 * TEMPLATES are starting points that load as the user's own plan, not as
 * examples. Their dates are days from the Monday after today
 * (Gantt.templatePlan).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Gantt = Object.assign(root.Gantt || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // startIn: days from the sample's first Monday, or null for no start date.
  const t = (group, name, startIn, days, after, extra) => Object.assign({ group, name, startIn, days, end: "", after, milestone: false, done: 0 }, extra || {});

  const SAMPLES = [
    {
      id: "website-relaunch",
      label: "Website relaunch",
      plan: {
        name: "Relaunching the website",
        tasks: [
          t("Plan", "Kick-off", 0, null, "", { milestone: true }),
          t("Plan", "Agree goals and scope", null, 3, "Kick-off", { done: 100 }),
          t("Plan", "Audit the current pages", null, 5, "Kick-off", { done: 60 }),
          t("Plan", "Sitemap and content plan", null, 4, "Agree goals and scope, Audit the current pages"),
          t("Design", "Wireframes", null, 5, "Sitemap and content plan", { done: 20 }),
          t("Design", "Visual design", 16, 8, "Wireframes"),
          t("Build", "Write the new content", null, 10, "Sitemap and content plan"),
          t("Build", "Build the page templates", null, 10, "Visual design"),
          t("Build", "Load the content", null, 5, "Build the page templates, Write the new content"),
          t("Launch", "Test on phones and browsers", null, 4, "Load the content"),
          t("Launch", "Set up redirects from old pages", 47, 2, ""),
          t("Launch", "Go live", null, null, "Test on phones and browsers, Set up redirects from old pages", { milestone: true }),
        ],
      },
    },
    {
      id: "office-move",
      label: "Office move",
      plan: {
        name: "Moving to the new office",
        tasks: [
          t("Prepare", "Sign the new lease", 0, null, "", { milestone: true }),
          t("Prepare", "Plan the floor layout", null, 5, "Sign the new lease", { done: 40 }),
          t("Prepare", "Order furniture", 7, null, "Plan the floor layout", { endIn: 25 }),
          t("Prepare", "Book the movers", null, 2, "Plan the floor layout"),
          t("Prepare", "Set up internet and phones", null, 6, "Test the network"),
          t("Prepare", "Test the network", null, 1, "Set up internet and phones"),
          t("Move", "Pack the old office", 28, 3, "Book the movers"),
          t("Move", "Moving day", null, null, "Pack the old office, Order furniture", { milestone: true }),
          t("Settle in", "Unpack and set up desks", null, 3, "Moving day"),
          t("Settle in", "Hand back the old keys", null, 1, "Unpack and set up desks, Final clean"),
        ],
      },
    },
    {
      id: "month-end-close",
      label: "Faster month-end close",
      plan: {
        name: "Closing the books in five days instead of eight",
        tasks: [
          t("Understand", "Kick-off with the finance team", 0, null, "", { milestone: true }),
          t("Understand", "Map today's close steps", null, 5, "Kick-off with the finance team", { done: 100 }),
          t("Understand", "Time each step over one close", null, 8, "Kick-off with the finance team", { done: 100 }),
          t("Understand", "Agree the five-day close calendar", null, 3, "Map today's close steps, Time each step over one close", { done: 100 }),
          t("Change", "Standard reconciliation templates", null, 6, "Agree the five-day close calendar", { done: 60 }),
          t("Change", "Automatic bank and card feeds", null, 10, "Agree the five-day close calendar", { done: 40 }),
          t("Change", "Journal approval workflow", null, 8, "Standard reconciliation templates", { done: 10 }),
          t("Change", "Accruals checklist", 28, 3, "Journal approval workflow"),
          t("Roll out", "Train the finance team", null, 2, "Journal approval workflow, Accruals checklist"),
          t("Roll out", "Trial close alongside the old one", null, 5, "Automatic bank and card feeds, Train the finance team"),
          t("Roll out", "First five-day close", null, null, "Trial close alongside the old one", { milestone: true }),
          t("Roll out", "Review what worked", null, 2, "First five-day close"),
        ],
      },
    },
  ];

  const TEMPLATES = [
    {
      id: "software-project",
      label: "Software project",
      plan: {
        name: "",
        tasks: [
          t("Plan", "Requirements", 0, 10, ""),
          t("Plan", "Design", null, 10, "Requirements"),
          t("Build", "Build", null, 20, "Design"),
          t("Build", "Test", null, 10, "Build"),
          t("Launch", "User acceptance testing", null, 5, "Test"),
          t("Launch", "Training", null, 5, "Test"),
          t("Launch", "Go-live", null, null, "User acceptance testing, Training", { milestone: true }),
          t("Launch", "Hypercare", null, 10, "Go-live"),
        ],
      },
    },
  ];

  return { SAMPLES, TEMPLATES };
});
