/*
 * Sample registers. They're made up and only illustrate how a risk register
 * works. Each one has something for the checks to find. Due dates are given
 * as days from today (dueIn: -9 is nine days ago) and turned into dates when
 * a sample opens (Risk.sampleRegister), so the same actions are always
 * overdue and the rest are always still to come.
 *
 *   system-migration  moving orders and accounts to a new system: a critical
 *                     risk with no owner, an accepted high risk, and two
 *                     overdue actions
 *   office-move       moving the team to a new office: a high risk with no
 *                     action, one closed risk, and an action with no date
 *   finance-upgrade   upgrading the finance system: a high risk with no
 *                     owner and an overdue action, an accepted high risk,
 *                     and a cut-over planned for month-end
 *
 * Link straight to one with #sample=<id>.
 *
 * TEMPLATES are starting points that load as the user's own register, not
 * as examples: common project risks, each with a cause and a suggested
 * response, with likelihood and impact left blank to be rated and no owner.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Risk = Object.assign(root.Risk || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "system-migration",
      label: "System migration",
      register: {
        name: "Moving orders and accounts to the new system",
        risks: [
          { title: "Old data doesn't fit the new system", cause: "Account records have free-text fields and duplicates that the new system will reject.", likelihood: 4, impact: 5, owner: "", response: "reduce", action: "Run a trial load of all accounts and fix what fails.", dueIn: -25, status: "open" },
          { title: "Cut-over weekend runs late", cause: "The full load has never been timed end to end.", likelihood: 3, impact: 4, owner: "Project manager", response: "reduce", action: "Time a full rehearsal and agree a go/no-go point.", dueIn: 41, status: "open" },
          { title: "Staff not ready on day one", cause: "Training is planned for the week before go-live, when people are busiest.", likelihood: 3, impact: 3, owner: "Training lead", response: "reduce", action: "Move training earlier and record short videos.", dueIn: 31, status: "open" },
          { title: "Reports show different totals", cause: "The old and new systems round order values differently.", likelihood: 4, impact: 3, owner: "Business analyst", response: "accept", action: "Explain the difference in the release notes.", dueIn: 53, status: "open" },
          { title: "Supplier support ends early", cause: "The old system's support contract ends a month after go-live.", likelihood: 2, impact: 4, owner: "Finance lead", response: "transfer", action: "Agree a three-month extension with the supplier.", dueIn: -9, status: "open" },
          { title: "Test environment not available", cause: "Another team booked it for the same weeks.", likelihood: 2, impact: 2, owner: "Test lead", response: "avoid", action: "Book a second environment.", dueIn: -70, status: "closed" },
        ],
      },
    },
    {
      id: "office-move",
      label: "Office move",
      register: {
        name: "Moving the team to the new office",
        risks: [
          { title: "Network not ready on moving day", cause: "The building's internet line is ordered but has no install date yet.", likelihood: 3, impact: 5, owner: "IT lead", response: "reduce", action: "", due: "", status: "open" },
          { title: "Furniture arrives late", cause: "The supplier quotes six to ten weeks.", likelihood: 3, impact: 2, owner: "Office manager", response: "accept", action: "Keep the old desks for the first month.", dueIn: 52, status: "open" },
          { title: "Customer appointments missed", cause: "Appointments are booked by phone and the numbers move with the team.", likelihood: 2, impact: 4, owner: "Team manager", response: "reduce", action: "Forward calls to mobiles for the moving week.", status: "open" },
          { title: "Lease overlap costs more than planned", cause: "The old lease runs two months past the move.", likelihood: 5, impact: 2, owner: "Finance lead", response: "accept", action: "Note it in the budget.", dueIn: 10, status: "open" },
          { title: "Boxes lost or damaged", cause: "", likelihood: 2, impact: 2, owner: "Office manager", response: "transfer", action: "Use the movers' insurance.", dueIn: -71, status: "closed" },
        ],
      },
    },
    {
      id: "finance-upgrade",
      label: "Finance system upgrade",
      register: {
        name: "Upgrading the finance system",
        risks: [
          { title: "Cut-over lands in month-end close", cause: "Go-live is planned two working days before month-end, when the finance team is busiest.", likelihood: 4, impact: 5, owner: "Finance director", response: "avoid", action: "Move go-live to the second week of the month.", dueIn: 12, status: "open" },
          { title: "Supplier bank details don't carry over", cause: "Bank details sit in a custom field that the new version doesn't have.", likelihood: 3, impact: 5, owner: "", response: "reduce", action: "Export every supplier's bank details and check them again after the upgrade.", dueIn: -6, status: "open" },
          { title: "Management reports stop working", cause: "Twelve reports read tables that the upgrade renames.", likelihood: 4, impact: 3, owner: "Reporting analyst", response: "reduce", action: "Rebuild the reports in the test copy and compare the totals.", dueIn: 20, status: "open" },
          { title: "Approval limits set up wrongly", cause: "Purchase approval limits are typed in by hand in the new version.", likelihood: 3, impact: 4, owner: "Finance systems lead", response: "accept", action: "Check the limits in the first week after go-live.", dueIn: 35, status: "open" },
          { title: "Auditors question the moved balances", cause: "The year-end audit needs proof that every balance moved across unchanged.", likelihood: 2, impact: 4, owner: "Financial controller", response: "reduce", action: "Keep signed trial balances from before and after the move.", dueIn: 28, status: "open" },
          { title: "Accounts payable can't find the new screens", cause: "Invoice entry and payment runs move to different menus.", likelihood: 4, impact: 2, owner: "Training lead", response: "reduce", action: "Run short hands-on sessions for the accounts payable team.", dueIn: 14, status: "open" },
          { title: "Test copy refreshed too late", cause: "The test copy of live data needs a week's notice to refresh.", likelihood: 2, impact: 2, owner: "IT lead", response: "avoid", action: "Book the refresh with IT.", dueIn: -30, status: "closed" },
        ],
      },
    },
  ];

  const TEMPLATES = [
    {
      id: "common-project-risks",
      label: "Common project risks",
      register: {
        name: "",
        risks: [
          { title: "A key person leaves", cause: "Know-how sits with one or two people and isn't written down.", likelihood: null, impact: null, owner: "", response: "reduce", action: "Pair people on key tasks and write down how things are done.", due: "", status: "open" },
          { title: "A supplier delivers late", cause: "The plan depends on a supplier's date that isn't in the contract.", likelihood: null, impact: null, owner: "", response: "transfer", action: "Put delivery dates and late penalties in the contract, and check progress every week.", due: "", status: "open" },
          { title: "The data isn't good enough", cause: "Existing records have gaps, duplicates and old values that nobody has checked.", likelihood: null, impact: null, owner: "", response: "reduce", action: "Check the data early and agree who fixes what before it's moved.", due: "", status: "open" },
          { title: "The scope keeps growing", cause: "New requests are added without anything being taken out or the date moving.", likelihood: null, impact: null, owner: "", response: "avoid", action: "Agree the scope in writing; new requests go on the list for the next release.", due: "", status: "open" },
          { title: "People don't use the new system", cause: "Users aren't involved in the design, and training comes late.", likelihood: null, impact: null, owner: "", response: "reduce", action: "Involve users in testing, train them close to go-live and track use afterwards.", due: "", status: "open" },
          { title: "The budget runs out", cause: "Estimates were made before the work was understood, with nothing set aside.", likelihood: null, impact: null, owner: "", response: "accept", action: "Set aside a contingency and agree in advance what to cut if it runs low.", due: "", status: "open" },
        ],
      },
    },
  ];

  return { SAMPLES, TEMPLATES };
});
