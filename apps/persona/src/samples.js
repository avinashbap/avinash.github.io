/*
 * Sample personas. They're made up and describe no real people. Each one has
 * something for the checks to find.
 *
 *   shopper-and-manager  an online shopper and a busy store manager: one goal
 *                        that is really a feature, a frustration no goal
 *                        answers, and a persona with no research behind it
 *   clinic-receptionist  a clinic receptionist booking appointments: an
 *                        empty Thinks quadrant and a "wants an app" goal
 *   invoice-approval     an accounts payable clerk and a budget holder
 *                        approving supplier invoices: a dashboard goal, a
 *                        frustration no goal answers, and a budget holder
 *                        with no research behind it
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Persona = Object.assign(root.Persona || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SAMPLES = [
    {
      id: "shopper-and-manager",
      label: "Online shopper and store manager",
      set: {
        name: "Ordering online and picking up in store",
        personas: [
          {
            label: "Careful online shopper",
            role: "Buys household items online two or three times a month",
            basedOn: "8 customer interviews and 120 survey answers",
            quote: "I just want to know when it's coming, without logging in three times.",
            context: "Shops on a phone in the evening, often with children around. Picks up in store when delivery costs too much.",
            goals: ["Know exactly when an order will arrive", "Avoid paying for delivery", "Return items without a long wait"],
            frustrations: ["Delivery dates change without warning", "Has to log in again to see an order", "Long queues at the pickup desk"],
            tasks: ["Compare prices", "Place an order", "Track the order", "Collect from the store"],
            tools: ["Phone", "Email", "Shop website"],
            behaviours: ["Checks the order status several times", "Abandons the basket when delivery costs show up late"],
            says: ["Where's my order?", "Why does delivery cost so much?"],
            thinks: ["Will it come before the weekend?", "Is this cheaper somewhere else?"],
            does: ["Saves items to a wish list", "Opens the tracking email twice a day"],
            feels: ["Anxious when the date slips", "Relieved when the order is ready"],
            pains: ["Wasted trips to the store", "Surprise costs at checkout"],
            gains: ["A delivery date that holds", "A quick pickup in under five minutes"],
          },
          {
            label: "Busy store manager",
            role: "Runs a mid-sized store and its pickup desk",
            basedOn: "",
            quote: "By the time I see a problem, the customer is already at the desk.",
            context: "On the shop floor most of the day. Checks the back office between tasks.",
            goals: ["Wants a dashboard of today's pickups", "Keep staff on the floor, not at the desk"],
            frustrations: ["Orders arrive at the store without notice", "Staff shortages at peak times"],
            tasks: ["Plan the shifts", "Check today's pickups", "Handle complaints"],
            tools: ["Store back office", "Shared spreadsheet", "Phone"],
            behaviours: ["Prints the pickup list every morning"],
            says: ["Who is on the desk today?"],
            thinks: ["We'll get complaints if this queue grows"],
            does: ["Moves staff to the desk at lunch"],
            feels: ["Stretched", "Blamed for delays he can't see coming"],
            pains: ["No warning before busy pickups"],
            gains: ["Knowing the day's pickups by 9 a.m."],
          },
        ],
      },
    },
    {
      id: "clinic-receptionist",
      label: "Clinic receptionist",
      set: {
        name: "Booking and changing appointments at a clinic",
        personas: [
          {
            label: "Front desk receptionist",
            role: "Books and changes appointments at a small clinic",
            basedOn: "2 days of observation at the front desk and 5 short interviews",
            quote: "The phone rings while someone is standing right in front of me.",
            context: "Works at a shared desk with one screen. Constant interruptions from calls and walk-ins.",
            goals: ["Book an appointment in under a minute", "Wants an app for patients to rebook themselves", "Keep the waiting room calm"],
            frustrations: ["Patients miss appointments without telling anyone", "Double bookings after a schedule change", "Printer jams"],
            tasks: ["Answer calls", "Book and move appointments", "Check patients in", "Send reminders"],
            tools: ["Booking system", "Phone", "Paper day sheet"],
            behaviours: ["Writes changes on the day sheet first, then in the system"],
            says: ["Can you hold for a moment?", "We have a slot on Thursday."],
            thinks: [],
            does: ["Calls patients the day before", "Keeps a paper list of cancellations"],
            feels: ["Rushed in the morning", "Proud when the day runs on time"],
            pains: ["Missed appointments leave gaps nobody can fill", "Fixing double bookings in front of patients"],
            gains: ["Fewer missed appointments", "A schedule change that updates everywhere at once"],
          },
        ],
      },
    },
    {
      id: "invoice-approval",
      label: "Supplier invoice approval",
      set: {
        name: "Approving and paying supplier invoices",
        personas: [
          {
            label: "Accounts payable clerk",
            role: "Matches supplier invoices to orders and gets them approved and paid",
            basedOn: "4 interviews with the finance team, a week of shadowing at month end, and last quarter's late-payment report",
            quote: "Half my day is emailing people to ask if they've looked at an invoice yet.",
            context: "Works from two screens at a shared finance desk. The last three days of the month are twice as busy.",
            goals: ["Get every invoice approved before its due date", "Match an invoice to its order without retyping it", "Wants an approval dashboard for chasing managers"],
            frustrations: ["Approvers ignore reminder emails", "Invoices arrive as scanned images that can't be searched", "The office coffee machine is always broken"],
            tasks: ["Key in new invoices", "Match invoices to orders and goods received", "Chase approvers", "Prepare the weekly payment run"],
            tools: ["Finance system", "Shared mailbox", "Spreadsheet of invoices waiting for approval"],
            behaviours: ["Keeps a personal list of slow approvers", "Phones an approver when an invoice is a week from its due date"],
            says: ["Who is this invoice actually for?", "Can you approve this before Friday's payment run?"],
            thinks: ["If this is paid late, the supplier will put us on hold again"],
            does: ["Forwards the same invoice to three people", "Works late on the last day of the month"],
            feels: ["Stuck in the middle between suppliers and managers", "Relieved when the payment run balances"],
            pains: ["Late payment fees", "Suppliers phoning about overdue invoices"],
            gains: ["Invoices approved before the payment run", "Fewer emails asking who an invoice is for"],
          },
          {
            label: "Budget holder",
            role: "Manages a department budget and approves invoices for it",
            basedOn: "",
            quote: "I approve whatever is in front of me, when I get a minute.",
            context: "Approves on a phone between meetings. Doesn't use the finance system for anything else.",
            goals: ["Approve an invoice in under a minute", "Know what's been spent against the budget this month"],
            frustrations: ["Can't see the order an invoice belongs to", "Reminders arrive all at once at month end"],
            tasks: ["Approve or reject invoices", "Review monthly spend"],
            tools: ["Phone", "Email"],
            behaviours: ["Approves in batches on a Friday afternoon"],
            says: ["What is this one for again?"],
            thinks: ["Someone in finance has already checked this"],
            does: ["Approves from the email without opening the invoice"],
            feels: ["Interrupted"],
            pains: ["Being chased by finance"],
            gains: ["A short list of what needs approving this week"],
          },
        ],
      },
    },
  ];

  return { SAMPLES };
});
