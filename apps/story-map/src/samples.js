/*
 * Sample story maps. They're made up and only illustrate how story maps work.
 *
 *   online-grocery        ordering groceries online: the MVP has nothing for
 *                         tracking the delivery, a hole in the walking skeleton
 *   appointment-booking   booking a visit: the MVP covers every activity,
 *                         and some stories aren't planned yet
 *
 * Link straight to one with #sample=<id>.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryMap = Object.assign(root.StoryMap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const three = [{ id: "r1", name: "MVP" }, { id: "r2", name: "Release 2" }, { id: "r3", name: "Later" }];
  const st = (text, release) => ({ text, release });

  const SAMPLES = [
    {
      id: "online-grocery",
      label: "Online grocery ordering",
      map: {
        name: "Online grocery ordering",
        releases: three,
        activities: [
          {
            name: "Find groceries",
            steps: [
              { name: "Search", stories: [st("Search products by name", "r1"), st("Suggest spellings for typos", "r2"), st("Search by recipe", "r3")] },
              { name: "Browse", stories: [st("Browse by aisle", "r1"), st("Filter by dietary needs", "r2")] },
            ],
          },
          {
            name: "Fill the basket",
            steps: [
              { name: "Add items", stories: [st("Add an item with a quantity", "r1"), st("Reorder a past order", "r2")] },
              { name: "Review basket", stories: [st("See the basket total", "r1"), st("Swap for a cheaper brand", "r3")] },
            ],
          },
          {
            name: "Check out",
            steps: [
              { name: "Choose a delivery slot", stories: [st("Pick a one-hour slot", "r1"), st("Save a favourite slot", "r2")] },
              { name: "Pay", stories: [st("Pay by card", "r1"), st("Use a saved card", "r2"), st("Pay with a voucher", "")] },
            ],
          },
          {
            name: "Get the delivery",
            steps: [
              { name: "Track", stories: [st("See the driver on a map", "r2"), st("Get a text when the driver is near", "r2")] },
              { name: "Receive", stories: [st("Report a missing item", "r2"), st("Rate the delivery", "r3")] },
            ],
          },
        ],
      },
    },
    {
      id: "appointment-booking",
      label: "Appointment booking",
      map: {
        name: "Appointment booking",
        releases: [{ id: "r1", name: "MVP" }, { id: "r2", name: "Release 2" }],
        activities: [
          {
            name: "Choose a service",
            steps: [
              { name: "See services", stories: [st("List services with prices", "r1"), st("Show how long each takes", "r2")] },
              { name: "Pick a person", stories: [st("Book with anyone available", "r1"), st("Choose a named staff member", "r2")] },
            ],
          },
          {
            name: "Book a time",
            steps: [
              { name: "Find a time", stories: [st("See free times this week", "r1"), st("Jump to a later week", "r2")] },
              { name: "Confirm", stories: [st("Enter name and phone", "r1"), st("Get a confirmation email", "r1"), st("Add to my calendar", "")] },
            ],
          },
          {
            name: "Manage the booking",
            steps: [
              { name: "Change", stories: [st("Cancel from the email link", "r1"), st("Move to another time", "r2")] },
              { name: "Get reminded", stories: [st("Reminder the day before", "r2"), st("Choose text or email reminders", "")] },
            ],
          },
        ],
      },
    },
  ];

  return { SAMPLES };
});
