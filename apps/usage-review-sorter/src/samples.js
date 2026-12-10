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
      id: "reports-cleanup",
      label: "Reports clean-up before a new BI tool (50 reports)",
      // A finance and operations reporting portal, reviewed before the
      // reports move to a new BI tool. Copied with the header row and the
      // usage log columns. Six rows already have a group: four agree with
      // the rules, and the board pack (Not decided) and the supplier
      // scorecard (Retire) are there to show disagreements.
      text: tsv([
        HEADER,
        ["Daily cash position", "Report", "Treasury analyst", "Daily", "Decide how much cash to move between bank accounts", "We couldn't plan payments and could go overdrawn", "Several sources", "", "", "", "188", "3"],
        ["Aged debtors report", "Report", "Credit control team", "Weekly", "Decide which overdue customer accounts to call this week", "Late payments would go unnoticed and cash would come in later", "Several sources", "Migrate", "Credit control lead", "", "96", "5"],
        ["Open purchase orders report", "Report", "Buyers, accounts payable clerks", "Daily", "See which orders are still open before an invoice is approved", "Invoices could be paid for goods never received", "Several sources", "", "", "", "1,240", "11"],
        ["Headcount by department dashboard", "Report", "HR business partners", "Monthly", "Monthly headcount for the leadership pack", "Leadership would ask HR for the numbers by email", "Several sources", "", "", "", "14", "6"],
        ["Stock valuation report", "Report", "Finance controller", "Monthly", "Value the stock for the month-end accounts", "We couldn't close the month", "Several sources", "Migrate", "Finance controller", "", "9", "2"],
        ["Sales by region dashboard", "Report", "Regional sales managers", "Daily", "Compare each region's sales with its target", "Managers wouldn't know which regions are behind until month end", "Usage logs", "", "", "", "2,310", "9"],
        ["Payroll reconciliation report", "Report", "Payroll officer", "Monthly", "Check payroll totals against the bank file before payday", "Staff could be paid the wrong amount", "Several sources", "", "", "", "6", "1"],
        ["Nightly data refresh", "Scheduled job", "Runs on its own; the BI team looks at the log each morning", "Daily", "Loads yesterday's sales and stock into the report database", "Every report would stop updating", "Several sources", "", "", "", "90", ""],
        ["Budget vs actual report", "Report", "Budget holders", "Monthly", "Compare spending with the budget for each cost centre", "Overspending would go unnoticed until year end", "Interview", "", "", "", "41", "23"],
        ["VAT return workings", "Report", "Tax accountant", "Quarterly", "Prepare the quarterly VAT return", "We'd miss the filing deadline and pay penalties", "Several sources", "", "", "Run in the first week after each quarter end", "0", "1"],
        ["Fixed asset register report", "Report", "Finance controller", "Yearly", "Year-end depreciation and the asset list for the auditors", "The auditors would ask for it and we couldn't answer them", "Interview", "", "", "", "0", "1"],
        ["Month-end close tracker", "Report", "Finance team", "Monthly", "Track which month-end tasks are done and which are still open", "Tasks would be missed and the close would take longer", "Walk-through", "", "", "", "38", "12"],
        ["Weekly sales pack", "Report", "Sales operations analyst", "Weekly", "Weekly sales figures for the Monday meeting", "The Monday meeting would have no figures", "Several sources", "", "", "Exports five reports, copies them into a spreadsheet and emails the pack every Monday", "52", "1"],
        ["Supplier spend extract", "Report", "Procurement analyst", "Monthly", "Monthly spend by supplier for contract reviews", "Procurement would rebuild it from raw invoice data", "Interview", "", "", "Re-keys the supplier names by hand because the codes don't match", "4", "1"],
        ["Overtime check report", "Report", "Payroll officer", "Weekly", "Check overtime claims before payroll runs", "Overtime could be paid twice", "Several sources", "", "", "Checks each claim by hand against the timesheet", "26", "1"],
        ["Bank statement import", "Integration", "Accounts assistant", "Daily", "Brings bank transactions into the ledger", "Cash couldn't be reconciled", "Several sources", "", "", "The file fails about once a week and the lines are typed in by hand from the bank's website", "", ""],
        ["Card spending report", "Report", "Accounts assistant", "Monthly", "Match staff card spending to receipts", "Card spending would go unchecked", "Interview", "", "", "Copies the statement into Excel and matches each line one by one", "3", "1"],
        ["Intercompany balances report", "Report", "Group accountant", "Monthly", "Agree balances between group companies at month end", "We couldn't close the group accounts", "Several sources", "", "", "Exports the balances and emails each company to confirm them", "5", "1"],
        ["Customer statements run", "Scheduled job", "Credit control team", "Monthly", "Sends each customer a statement of what they owe", "Customers wouldn't know what they owe and would pay later", "Walk-through", "", "", "The job only makes PDFs; the team prints them and posts each one by hand", "3", "2"],
        ["Tax rate table update", "Screen", "Tax accountant", "Rarely", "Update sales tax rates when they change", "Invoices would show the wrong tax", "Interview", "", "", "Types in every rate by hand for each country, so mistakes creep in", "", "1"],
        ["Late deliveries report", "Report", "Logistics coordinator", "Daily", "See which deliveries missed their slot", "Customers would call before we knew a delivery was late", "Several sources", "", "", "Every morning the coordinator copies the list into a spreadsheet and emails each carrier", "61", "2"],
        ["Customer profitability report", "Report", "Commercial director, account managers", "Monthly", "Decide which customers to review prices with", "We'd set prices without knowing which customers make money", "Several sources", "", "", "Slow: takes 20 minutes to run and often times out", "11", "7"],
        ["Inventory ageing report", "Report", "Warehouse manager", "Weekly", "Decide which old stock to discount or write off", "Old stock would pile up and lose value", "Walk-through", "", "", "Confusing: the ageing buckets are wrong for stock held for customers, so the manager keeps their own spreadsheet", "14", "2"],
        ["Project cost report", "Report", "Project managers", "Weekly", "Track spend against each project's budget", "Overspends would be found late", "Interview", "", "", "Nobody trusts the figures, so finance rebuilds it in Excel every Friday", "33", "8"],
        ["Expense claims report", "Report", "Finance assistant", "Weekly", "Check expense claims against the policy before payment", "Claims could be paid without approval", "Several sources", "", "", "Hard to filter: it shows every claim since the system went live and the date filter is missing", "19", "2"],
        ["Sales forecast dashboard", "Report", "Sales director, demand planner", "Weekly", "Agree the sales forecast for production planning", "Production would be planned on guesswork", "Several sources", "", "", "Out of date by Thursday because it only refreshes on Mondays; the planner keeps their own copy", "27", "4"],
        ["Product returns report", "Report", "Quality manager", "Weekly", "Spot products that keep coming back with the same fault", "Faulty products would reach more customers", "Interview", "", "", "Clunky: three screens to filter by product", "15", "1"],
        ["Debtor days figure", "Report", "Finance director", "Monthly", "Track how quickly customers pay, for the board pack", "The board would ask why the figure is missing", "Interview", "", "", "The figure is wrong because credit notes are missing from it", "4", "1"],
        ["Purchase price variance report", "Report", "Buyers", "Monthly", "See which items cost more than the standard price", "Buyers would rebuild it from the purchase orders", "Several sources", "", "", "Hard to read: 40 columns, and the buyers rebuild it in a spreadsheet every month", "8", "5"],
        ["Warehouse pick rate dashboard", "Report", "Warehouse supervisors", "Daily", "See how fast each shift is picking", "Supervisors couldn't move people to where the work is", "Walk-through", "", "", "Slow to load, and it freezes on Monday mornings", "410", "6"],
        ["Old divisional profit and loss", "Report", "Nobody since the restructure", "Never", "Profit and loss for a division that was merged", "Nothing. The division no longer exists", "Usage logs", "", "", "", "0", "0"],
        ["Printed management pack", "Scheduled job", "No one. The pack is read online now", "Never", "Printed the monthly management pack for the board", "No one would notice", "Several sources", "", "", "Still prints 40 pages each month", "0", "0"],
        ["Legacy KPI dashboard", "Report", "No one. Replaced by the new KPI dashboard", "Rarely", "Weekly figures for the old operations team", "Nothing. The new dashboard shows the same figures", "Several sources", "Retire", "Operations director", "", "2", "1"],
        ["Sales by product line report", "Report", "Sales analyst, now and then", "Rarely", "Sales by product line", "Probably nothing. It's a duplicate of the sales by region dashboard with another filter", "Interview", "", "", "", "1", "1"],
        ["Old warehouse capacity report", "Report", "Nobody. The warehouse moved to the new site", "Never", "Shelf space at the old warehouse", "Nothing", "Usage logs", "", "", "", "0", "0"],
        ["Catalogue mailing list extract", "Scheduled job", "Marketing used it for printed catalogues", "Never", "Sent customer addresses to the printing company", "Nothing. Printed catalogues stopped last year", "Several sources", "", "", "Still runs on the first of each month", "0", "0"],
        ["Archived orders report", "Report", "Not used", "Never", "Look up orders from before the current system", "No one would miss it; the archive is in the data warehouse", "Usage logs", "", "", "", "0", "0"],
        ["Branch league table", "Report", "Nobody since the branches closed", "Never", "Ranked branch sales each week", "No one would notice", "Several sources", "", "", "", "0", "0"],
        ["Sales report (test copy)", "Report", "No one", "Never", "A copy someone made to test a change", "Nothing", "Usage logs", "", "", "Looks like a leftover test copy", "0", "0"],
        ["Cheque register report", "Report", "Accounts assistant, once or twice", "Rarely", "List of cheques written", "Nothing. We stopped paying by cheque", "Interview", "", "", "", "0", "1"],
        ["Budget template export", "Scheduled job", "No one. Budgets are prepared in the planning tool now", "Yearly", "Exported last year's figures into the old budget spreadsheet", "No one would notice", "Several sources", "", "", "", "0", "0"],
        ["Margin by product report", "Report", "Pricing analyst", "Rarely", "Check margins before a price review", "We'd lose sight of falling margins", "Interview", "", "", "", "0", "1"],
        ["Ad hoc query screen", "Screen", "Various", "Unknown", "Various", "Not sure", "Documentation", "", "", "", "", ""],
        ["Data quality exceptions report", "Report", "Unknown", "Unknown", "", "", "", "", "", "Found in the scheduler. No one has claimed it yet.", "6", ""],
        ["Commission statement", "Report", "Sales managers", "", "Work out each sales rep's commission", "", "", "", "", "", "", "4"],
        ["Board KPI pack", "Report", "Finance director", "Quarterly", "Quarterly figures for the board", "", "Interview", "Not decided", "", "Waiting for the finance director to say which pages the board still reads", "0", "1"],
        ["Customer churn dashboard", "Report", "Marketing, we think", "Unknown", "Spot customers who stopped ordering", "Not sure", "Documentation", "", "", "", "", ""],
        ["Supplier performance scorecard", "Report", "Procurement manager", "Quarterly", "Decide which suppliers to review at the quarterly meeting", "We'd lose the only view of late deliveries by supplier", "Interview", "Retire", "", "", "0", "1"],
        ["Cost centre list", "Report", "", "", "", "", "", "", "", "Found in the menu. Nobody has asked about it yet.", "", ""],
        ["Shift rota report", "Report", "Warehouse supervisors", "Weekly", "Plan next week's shifts", "", "Interview", "Migrate", "Warehouse manager", "", "30", "4"],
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
