/*
 * Sample plans. They're made up and only illustrate how a Gantt chart works.
 * Each one has something for the checks to find.
 *
 *   website-relaunch  a site redesign in four phases: one task set to start
 *                     before the task it waits for ends, and one set to
 *                     start on a Saturday
 *   office-move       moving a small team to a new office: two tasks that
 *                     wait for each other, and a link to a task that
 *                     isn't in the plan
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Gantt = Object.assign(root.Gantt || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const t = (group, name, start, days, after, extra) => Object.assign({ group, name, start, days, end: "", after, milestone: false, done: 0 }, extra || {});

  const SAMPLES = [
    {
      id: "website-relaunch",
      label: "Website relaunch",
      plan: {
        name: "Relaunching the website",
        tasks: [
          t("Plan", "Kick-off", "2027-01-04", null, "", { milestone: true }),
          t("Plan", "Agree goals and scope", "", 3, "Kick-off", { done: 100 }),
          t("Plan", "Audit the current pages", "", 5, "Kick-off", { done: 60 }),
          t("Plan", "Sitemap and content plan", "", 4, "Agree goals and scope, Audit the current pages"),
          t("Design", "Wireframes", "", 5, "Sitemap and content plan", { done: 20 }),
          t("Design", "Visual design", "2027-01-20", 8, "Wireframes"),
          t("Build", "Write the new content", "", 10, "Sitemap and content plan"),
          t("Build", "Build the page templates", "", 10, "Visual design"),
          t("Build", "Load the content", "", 5, "Build the page templates, Write the new content"),
          t("Launch", "Test on phones and browsers", "", 4, "Load the content"),
          t("Launch", "Set up redirects from old pages", "2027-02-20", 2, ""),
          t("Launch", "Go live", "", null, "Test on phones and browsers, Set up redirects from old pages", { milestone: true }),
        ],
      },
    },
    {
      id: "office-move",
      label: "Office move",
      plan: {
        name: "Moving to the new office",
        tasks: [
          t("Prepare", "Sign the new lease", "2027-03-01", null, "", { milestone: true }),
          t("Prepare", "Plan the floor layout", "", 5, "Sign the new lease", { done: 40 }),
          t("Prepare", "Order furniture", "2027-03-08", null, "Plan the floor layout", { end: "2027-03-26" }),
          t("Prepare", "Book the movers", "", 2, "Plan the floor layout"),
          t("Prepare", "Set up internet and phones", "", 6, "Test the network"),
          t("Prepare", "Test the network", "", 1, "Set up internet and phones"),
          t("Move", "Pack the old office", "2027-03-29", 3, "Book the movers"),
          t("Move", "Moving day", "", null, "Pack the old office, Order furniture", { milestone: true }),
          t("Settle in", "Unpack and set up desks", "", 3, "Moving day"),
          t("Settle in", "Hand back the old keys", "", 1, "Unpack and set up desks, Final clean"),
        ],
      },
    },
  ];

  return { SAMPLES };
});
