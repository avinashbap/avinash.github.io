/*
 * Sample agendas. They're made up and only illustrate how the tool works.
 *
 *   returns-workshop     a requirements workshop with the experts and IT
 *                        support on how customer returns are handled, half
 *                        way through (some questions asked, two to follow up)
 *   reporting-interview  a process walkthrough with the people who read the
 *                        weekly sales and orders reports
 *   invoice-walkthrough  a process walkthrough of supplier invoice approval
 *                        with the finance team, held yesterday, with notes
 *                        and statuses, ready to turn into stories
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Interview = Object.assign(root.Interview || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // "2026-03-01" for today plus n days, in this computer's time zone, so a
  // sample's date stays near today.
  function daysFromToday(n) {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const pad = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  const SAMPLES = [
    {
      id: "returns-workshop",
      label: "Returns process workshop",
      agenda: {
        title: "Returns process workshop",
        meeting: "workshop",
        audience: "E",
        minutes: 90,
        attendees: "Returns team lead, two customer service advisers, IT support analyst",
        topics: ["rules", "exceptions", "data", "integrations"],
        items: [
          { qid: "process-2", audience: "E", status: "asked", notes: "A customer asks online or by phone. Returns from shops come in a weekly batch." },
          { qid: "rules-1", audience: "E", status: "asked", notes: "Within 30 days and unused: approve. After 30 days: a team leader decides. Damaged in transit: always approve." },
          { qid: "rules-2", audience: "E", status: "asked", notes: "Refunds over 500 need a second person to check them." },
          { qid: "rules-3", audience: "E", status: "later", notes: "" },
          { qid: "", topic: "rules", audience: "E", status: "later", text: "Do we refund the delivery charge, and in which cases?", notes: "Only when the item was faulty or wrong. To confirm with the finance lead." },
          { qid: "exceptions-3", audience: "E", notes: "" },
          { qid: "exceptions-5", audience: "E", notes: "" },
          { qid: "data-1", audience: "T", notes: "" },
          { qid: "integrations-2", audience: "T", notes: "" },
          { qid: "", topic: "exceptions", audience: "E", text: "What happens when the returned item doesn't match what was ordered?", notes: "" },
          { qid: "acceptance-4", notes: "" },
        ],
      },
    },
    {
      id: "reporting-interview",
      label: "Reporting needs interview",
      agenda: {
        title: "Weekly sales and orders report: what people need",
        meeting: "walkthrough",
        audience: "U",
        minutes: 45,
        topics: ["reporting", "data"],
        items: [
          { qid: "reporting-1", notes: "" },
          { qid: "reporting-2", notes: "" },
          { qid: "reporting-4", notes: "" },
          { qid: "reporting-9", notes: "" },
          { qid: "reporting-12", notes: "" },
          { qid: "data-4", notes: "" },
          { qid: "pain-11", notes: "" },
          { qid: "", topic: "reporting", text: "Which three numbers do you look at first on a Monday morning?", notes: "" },
        ],
      },
    },
    {
      id: "invoice-walkthrough",
      label: "Supplier invoice approval walkthrough",
      agenda: {
        title: "Supplier invoice approval: how it works today",
        meeting: "walkthrough",
        audience: "U",
        minutes: 60,
        date: daysFromToday(-1),
        attendees: "Accounts payable clerk, finance team lead, two budget holders",
        topics: ["process", "pain", "exceptions", "data", "users"],
        items: [
          { qid: "process-1", status: "asked", notes: "Invoices arrive in the shared mailbox as PDFs.\nThe clerk keys each one into the finance system and looks up the order number.\nThe budget holder gets an email and approves it from their phone." },
          { qid: "process-8", status: "asked", notes: "Budget holders need to see the order and the goods received note next to the invoice so that they can approve without asking finance." },
          { qid: "pain-3", status: "asked", notes: "The clerk wants invoices read from the PDF automatically so that nobody retypes the supplier, amount and order number." },
          { qid: "pain-7", status: "asked", notes: "Chasing approvals by email takes about a day a week at month end.\nAgreed: reminders go out 5 working days before the due date, then every 2 days." },
          { qid: "exceptions-1", status: "later", notes: "Invoices with no order number are sent back to the supplier.\nShould invoices under 100 with no order number be approved by the team lead instead?" },
          { qid: "exceptions-9", status: "asked", notes: "Decided: an invoice not approved 2 days before its due date goes to the budget holder's manager." },
          { qid: "data-4", status: "asked", notes: "Action: finance team lead to send five example invoices with tricky order numbers." },
          { qid: "users-9", status: "asked", notes: "A budget holder needs to name a stand-in approver before going on leave." },
          { qid: "acceptance-11", status: "skipped", notes: "" },
        ],
      },
    },
  ];

  return { SAMPLES };
});
