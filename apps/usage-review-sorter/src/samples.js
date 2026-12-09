/*
 * Sample inventories for trying the sorter. Every system, item, team and
 * number here is made up. Each sample is tab-separated text, the way rows
 * arrive when you copy them from the template's Inventory sheet in Excel.
 *
 * SAMPLES: [ { id, label, text } ]. Link to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.UsageReviewSorter = Object.assign(root.UsageReviewSorter || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const tsv = (rows) => rows.map((r) => r.join("\t")).join("\n") + "\n";

  const HEADER = ["Item", "Type", "Who uses it", "How often", "Decision or task it supports", "What happens if it disappears",
    "Evidence", "Group", "Confirmed by", "Notes", "Uses in last 90 days", "Users"];

  const SAMPLES = [
    {
      id: "order-system",
      label: "Old order system (15 items)",
      // Copied with the header row and two extra columns from the usage logs.
      // Three rows already have a group: two agree with the rules, and one
      // (the carrier label interface) is there to show a disagreement.
      text: tsv([
        HEADER,
        ["Order entry screen", "Screen", "Customer service team", "Daily", "Enter phone and email orders", "We couldn't take phone or email orders", "Several sources", "Migrate", "Customer service lead", "", "4,210", "8"],
        ["Order search screen", "Screen", "Customer service, warehouse supervisors", "Daily", "Find an order to answer a customer's question", "Customers would wait on the phone while we searched", "Several sources", "", "", "Slow, and only finds exact order numbers. People keep their own spreadsheet of recent orders as a workaround.", "2,940", "14"],
        ["Daily pick list", "Report", "Warehouse pickers", "Daily", "Which items to pick for today's orders", "Orders wouldn't ship on time", "Usage logs", "", "", "", "88", "6"],
        ["Supplier invoice matching", "Screen", "Accounts payable clerk", "Daily", "Decide whether a supplier invoice can be paid", "Invoices would sit unpaid, or be paid twice", "Interview", "", "", "Checks each invoice by hand against the delivery note, then re-keys the approval", "610", "1"],
        ["Web order import", "Integration", "Runs on its own; customer service fixes the orders that fail", "Daily", "Brings web shop orders into the order system", "Web orders would have to be typed in by hand", "Several sources", "", "", "About 20 orders a week don't come through and are re-keyed by hand from the alert email", "", ""],
        ["Month-end sales report", "Report", "Finance team, sales director", "Monthly", "Monthly sales figures for the board pack", "Finance would rebuild it from raw exports", "Several sources", "", "", "Totals are wrong because returns are missing, so finance rebuilds it in Excel every month", "3", "4"],
        ["Fax order screen", "Screen", "Nobody since 2021", "Never", "Entered orders that arrived by fax", "Nothing. We stopped taking fax orders.", "Several sources", "", "", "", "0", "0"],
        ["Price change audit report", "Report", "Finance controller", "Yearly", "Year-end check of price overrides for the auditors", "Auditors would ask for it and we couldn't answer them", "Interview", "", "", "Run once at year end", "0", "2"],
        ["Carrier label interface", "Integration", "No one. Carriers moved to the new shipping portal", "Never", "Sent parcel details to the old carrier", "No one would notice", "Interview", "Migrate", "", "", "", ""],
        ["Backorder report", "Report", "Customer service supervisor", "Weekly", "Tell customers about late orders", "We'd only hear about late orders from complaints", "Interview", "", "", "Each Monday the supervisor copies the list into a spreadsheet and emails each customer one by one", "13", "1"],
        ["Returns screen", "Screen", "Returns clerk", "Weekly", "Record returned items and issue credits", "Customers couldn't get refunds", "Walk-through", "", "", "Confusing: three screens to record one return, and a workaround for partial returns", "41", "2"],
        ["Promotion history report", "Report", "Sales manager, now and then", "Rarely", "Check promotions run last quarter", "Probably nothing. The new sales dashboard shows the same figures.", "Interview", "Retire", "Sales director", "", "2", "1"],
        ["Printed price list", "Scheduled job", "Nobody. Prices are on the web shop now", "Never", "Printed the weekly price list for sales reps", "No one would notice", "Usage logs", "", "", "Still runs every Sunday night", "0", "0"],
        ["Region code setup", "Screen", "", "", "", "", "", "", "", "Found in the menu. No one has asked about it yet.", "", ""],
        ["Customer list export", "Scheduled job", "Marketing, we think", "Unknown", "Sends customer details to the mailing tool", "Not sure", "Documentation", "", "", "", "", ""],
      ]),
    },
    {
      id: "hr-thin",
      label: "HR system, thin answers (8 items)",
      // Copied without the header row, starting at the template's example
      // row, with many answers still blank. Most items stay Not decided.
      text: tsv([
        ["Weekly late-orders report", "Report", "Logistics planners", "Weekly", "Which orders to expedite this week", "Planners would rebuild it by hand in a spreadsheet", "Usage logs", "Redesign", "Logistics lead", "Example row: replace with your own"],
        ["Leave request screen", "Screen", "All employees", "Weekly", "Ask for time off and see the balance left", "", "Interview", "", "", ""],
        ["Headcount report", "Report", "HR", "", "", "", "", "", "", ""],
        ["Training records", "Screen", "", "Unknown", "Record completed courses", "", "", "", "", ""],
        ["Payroll hours export", "Integration", "Payroll officer", "Monthly", "Send worked hours to the payroll provider", "", "", "", "", ""],
        ["Old appraisal form", "Screen", "Not sure", "Rarely", "", "", "", "", "", ""],
        ["Org chart printout", "Report", "Nobody", "Never", "", "Nothing", "Interview", "", "", ""],
        ["Sick leave alerts", "Scheduled job", "Team managers", "Daily", "", "", "", "", "", ""],
        ["Holiday calendar", "Other", "", "", "", "", "", "Not decided", "", "Ask the office manager"],
      ]),
    },
  ];

  return { SAMPLES };
});
