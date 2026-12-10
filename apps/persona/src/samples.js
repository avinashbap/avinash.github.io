/*
 * Sample personas. They're made up and describe no real people. Each one has
 * something for the checks to find.
 *
 *   shopper-and-manager  an online shopper and a busy store manager: one goal
 *                        that is really a feature, a frustration no goal
 *                        answers, and a persona with no research behind it
 *   clinic-receptionist  a clinic receptionist booking appointments: an
 *                        empty Thinks quadrant and a "wants an app" goal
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
  ];

  return { SAMPLES };
});
