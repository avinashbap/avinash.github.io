/*
 * Sample lists of finished work. They're made up and only show how the
 * rules sort and rewrite items.
 *
 *   customer-portal-2-4  a backlog export (id, title, type) for a customer
 *                        portal release, with ticket ids, team prefixes,
 *                        a few internal items and two lines that are too
 *                        technical for customers
 *   internal-sprint-12   plain lines from a sprint review of an internal
 *                        tool, for the team, with conventional commit
 *                        prefixes
 *   hr-portal-3-1        an Azure DevOps CSV export (ID, Work Item Type,
 *                        Title, State, Area Path, Iteration Path) for an
 *                        internal HR self-service portal, announced to
 *                        staff, with a test case and a task kept internal
 *                        and two lines too technical for staff
 *
 * Release dates are days from today (dateIn), so a sample is always recent.
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Notes = Object.assign(root.Notes || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "customer-portal-2-4",
      label: "Customer portal 2.4",
      work: { title: "Customer portal", version: "2.4", dateIn: -2, audience: "customers", youCanNow: true },
      input: [
        "ID\tTitle\tType",
        "CP-1201\tFE: Allow customers to download invoices as PDF\tUser Story",
        "CP-1188\t[API] Add order tracking page\tFeature",
        "CP-1210\tUsers can now save a delivery address for next time\tUser Story",
        "CP-1175\tImprove search speed on the orders list\tImprovement",
        "CP-1192\tUpdate appointment booking calendar to show the next free slot\tEnhancement",
        "CP-1199\tFix password reset email not arriving\tBug",
        "CP-1204\tNull pointer exception when account has no orders\tBug",
        "CP-1207\tBE: Cache API responses for the dashboard endpoint\tImprovement",
        "CP-1180\tRefactor the order service\tTask",
        "CP-1183\tUpgrade the build pipeline\tTech Debt",
      ].join("\n"),
    },
    {
      id: "internal-sprint-12",
      label: "Internal tool sprint 12",
      work: { title: "Orders admin tool", version: "Sprint 12", dateIn: -5, audience: "team" },
      input: [
        "- feat(search): add filter by order status (#412)",
        "- feat: bulk cancel for selected orders (#415)",
        "- perf: faster loading of the accounts list (#409)",
        "- [UI] improve the empty state on the appointments page",
        "- fix: wrong total shown when an order has a discount (#418)",
        "- Fix crash when exporting a long report",
        "- chore: bump dependencies",
        "- refactor: split the reports module (#420)",
        "- Add unit tests for the refund rules",
      ].join("\n"),
    },
    {
      id: "hr-portal-3-1",
      label: "HR portal 3.1 (Azure DevOps)",
      work: { title: "HR self-service portal", version: "3.1", dateIn: -1, audience: "customers" },
      input: [
        "ID,Work Item Type,Title,State,Area Path,Iteration Path",
        "4521,User Story,Show the leave balance on the home page,Closed,HR Portal\\Leave,HR Portal\\Release 3.1",
        "4524,User Story,Let managers approve leave requests from the email,Closed,HR Portal\\Leave,HR Portal\\Release 3.1",
        "4530,Feature,Add receipt photo upload to expense claims,Closed,HR Portal\\Expenses,HR Portal\\Release 3.1",
        "4533,User Story,Allow employees to download a letter confirming their employment,Closed,HR Portal\\Documents,HR Portal\\Release 3.1",
        "4537,Change Request,Update the holiday request form to show public holidays,Closed,HR Portal\\Leave,HR Portal\\Release 3.1",
        "4541,Change Request,Make the payslip page faster to open,Closed,HR Portal\\Pay,HR Portal\\Release 3.1",
        "4548,Change Request,Cache the org chart API response,Closed,HR Portal\\People,HR Portal\\Release 3.1",
        "4515,Bug,Fix payslip PDF showing the wrong tax year,Resolved,HR Portal\\Pay,HR Portal\\Release 3.1",
        "4519,Bug,Timeout when uploading a doctor's note over 5 MB,Resolved,HR Portal\\Leave,HR Portal\\Release 3.1",
        "4527,Bug,Fix new starters missing from the org chart,Resolved,HR Portal\\People,HR Portal\\Release 3.1",
        "4550,Task,Upgrade the single sign-on library,Closed,HR Portal\\Platform,HR Portal\\Release 3.1",
        "4552,Test Case,Regression tests for leave approval,Closed,HR Portal\\Leave,HR Portal\\Release 3.1",
      ].join("\n"),
    },
  ];

  return { SAMPLES };
});
