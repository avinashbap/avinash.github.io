/*
 * Sample backlogs. They're made up and only illustrate how the methods work.
 * Every item has values for all four methods, so switching the method shows
 * the same backlog ranked another way. Each one has something to flag.
 *
 *   website-features       a website relaunch, ranked with RICE: two items
 *                          tie, one has no confidence yet, one impact is off
 *                          the usual scale
 *   internal-tool-requests requests for an internal orders tool, ranked with
 *                          WSJF: two items tie, one job size isn't on the
 *                          Fibonacci scale, and Musts are over 60% of effort
 *   service-desk-requests  improvements asked of an IT service desk, sorted
 *                          with MoSCoW: Musts are half the planned effort,
 *                          one item has no effort yet, and some items carry
 *                          a note
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Prio = Object.assign(root.Prio || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const item = (name, reach, impact, confidence, effort, value, time, risk, size, moscow, notes) =>
    ({ name, reach, impact, confidence, effort, value, time, risk, size, moscow, notes: notes || "" });

  const SAMPLES = [
    {
      id: "website-features",
      label: "Website features",
      board: {
        name: "Website relaunch: what to build first",
        method: "rice",
        items: [
          item("Faster checkout with saved addresses", "4000", "2", "80%", "4", "9", "8", "5", "8", "must"),
          item("Search that understands typos", "6000", "1", "50%", "3", "7", "3", "3", "5", "should"),
          item("Order tracking page", "2500", "2", "80%", "2", "8", "5", "3", "3", "must"),
          item("Book an appointment online", "1000", "3", "50%", "3", "6", "5", "8", "5", "could"),
          item("Dark mode", "3000", "0.5", "80%", "1", "3", "1", "1", "2", "wont"),
          item("Live chat with support", "1500", "1", "", "2", "5", "3", "2", "5", "could"),
          item("Product comparison table", "2000", "1.5", "100%", "2", "6", "2", "2", "3", "should"),
          item("Newsletter sign-up pop-up", "8000", "0.25", "100%", "1", "4", "2", "1", "1", "could"),
        ],
      },
    },
    {
      id: "internal-tool-requests",
      label: "Internal tool requests",
      board: {
        name: "Requests for the internal orders tool",
        method: "wsjf",
        items: [
          item("Bulk update order status", "40", "2", "90%", "5", "8", "8", "5", "5", "must"),
          item("Export accounts to a spreadsheet", "60", "1", "100%", "2", "5", "3", "2", "2", "must"),
          item("Audit log of who changed an order", "20", "2", "80%", "8", "8", "13", "13", "8", "must"),
          item("Saved filters on the orders list", "50", "1", "80%", "3", "5", "2", "3", "2", "should"),
          item("Single sign-on", "80", "1", "70%", "8", "5", "8", "13", "13", "must"),
          item("Keyboard shortcuts", "15", "0.5", "50%", "2", "2", "1", "1", "4", "could"),
          item("Reminder emails for overdue appointments", "30", "2", "60%", "5", "8", "5", "2", "5", "should"),
        ],
      },
    },
    {
      id: "service-desk-requests",
      label: "IT service desk requests",
      board: {
        name: "IT service desk: improvements for next quarter",
        method: "moscow",
        items: [
          item("Reset my own password", "900", "2", "90%", "3", "8", "5", "3", "3", "must", "About a third of all calls to the desk"),
          item("Laptop request form with manager approval", "150", "1", "80%", "5", "5", "3", "5", "5", "must", "Replaces the emailed spreadsheet"),
          item("Assign tickets by category automatically", "2000", "1", "70%", "3", "5", "2", "2", "3", "should"),
          item("Equipment checklist for new starters", "60", "2", "80%", "2", "5", "8", "3", "2", "should", "HR asked for it before the next intake"),
          item("Shared mailbox access requests", "300", "1", "60%", "", "3", "2", "2", "3", "should"),
          item("Status page for system outages", "1500", "0.5", "50%", "2", "3", "2", "5", "2", "could"),
          item("Short survey after each closed ticket", "2500", "0.25", "80%", "1", "2", "1", "1", "1", "could"),
          item("Chat assistant for common questions", "3000", "1", "30%", "8", "5", "1", "2", "13", "wont", "Look again once password resets are self-service"),
        ],
      },
    },
  ];

  return { SAMPLES };
});
