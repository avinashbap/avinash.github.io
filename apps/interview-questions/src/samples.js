/*
 * Sample agendas. They're made up and only illustrate how the tool works.
 *
 *   returns-workshop     a requirements workshop with the experts on how
 *                        customer returns are handled, half answered
 *   reporting-interview  a process walkthrough with the people who read the
 *                        weekly sales and orders reports
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Interview = Object.assign(root.Interview || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "returns-workshop",
      label: "Returns process workshop",
      agenda: {
        title: "Returns process workshop",
        meeting: "workshop",
        audience: "E",
        minutes: 90,
        attendees: "Returns team lead, two customer service advisers",
        topics: ["rules", "exceptions", "data", "integrations"],
        items: [
          { qid: "process-2", notes: "A customer asks online or by phone. Returns from shops come in a weekly batch." },
          { qid: "rules-1", notes: "Within 30 days and unused: approve. After 30 days: a team leader decides. Damaged in transit: always approve." },
          { qid: "rules-2", notes: "Refunds over 500 need a second person to check them." },
          { qid: "rules-3", notes: "" },
          { qid: "", topic: "rules", text: "Do we refund the delivery charge, and in which cases?", notes: "Only when the item was faulty or wrong. To confirm with the finance lead." },
          { qid: "exceptions-3", notes: "" },
          { qid: "exceptions-5", notes: "" },
          { qid: "data-1", notes: "" },
          { qid: "integrations-2", notes: "" },
          { qid: "", topic: "exceptions", text: "What happens when the returned item doesn't match what was ordered?", notes: "" },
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
  ];

  return { SAMPLES };
});
