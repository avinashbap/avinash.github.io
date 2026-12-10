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
 *
 * Link straight to one with #sample=<id>.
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
  ];

  return { SAMPLES };
});
