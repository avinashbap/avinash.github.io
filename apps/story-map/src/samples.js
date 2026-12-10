/*
 * Sample story maps. They're made up and only illustrate how story maps work.
 *
 *   online-grocery        ordering groceries online: the MVP has nothing for
 *                         tracking the delivery, a hole in the walking skeleton
 *   appointment-booking   booking a visit: the MVP covers every activity,
 *                         and some stories aren't planned yet
 *   customer-returns      returning an item for a refund, with a returns
 *                         desk agent for the exceptions. The same storyline
 *                         as the Customer returns samples in Notes to
 *                         Stories, Story Checker, Story Splitter and
 *                         Acceptance Criteria Generator: 30 days to start a
 *                         return, a $4.95 label fee unless damaged, a refund
 *                         within 5 working days, over $500 needs an agent
 *   new-hire-onboarding   an internal journey for a new employee: the MVP
 *                         leaves the first-month check-in out, a hole
 *
 * Link straight to one with #sample=<id>.
 *
 * TEMPLATES are starting points, not examples: one loads as the user's own
 * work, saved straight away.
 *
 *   blank-journey         four unnamed activities of two steps each, and
 *                         MVP, Release 2 and Later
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
    {
      id: "customer-returns",
      label: "Customer returns",
      map: {
        name: "Customer returns",
        releases: three,
        activities: [
          {
            name: "Start a return",
            steps: [
              { name: "Find the order", stories: [st("See orders delivered in the last 30 days", "r1"), st("Leave opened earrings and swimwear out of the return list", "r1"), st("Start a return from the delivery email", "r2")] },
              { name: "Choose a reason", stories: [st("Pick a reason from the list", "r1"), st("Add a photo when the item was damaged on arrival", "r1"), st("Add a note when the reason is Other", "r2")] },
              { name: "Confirm the return", stories: [st("See the $4.95 label fee before confirming", "r1"), st("Return a damaged item for free", "r1"), st("Get an email when the return is started", "r1")] },
            ],
          },
          {
            name: "Send the item back",
            steps: [
              { name: "Get a label", stories: [st("Download a prepaid label", "r1"), st("Get a QR code to show at a drop-off point", "r2")] },
              { name: "Drop it off", stories: [st("Find the nearest drop-off point", "r2"), st("See a drop-off point's opening hours", "r3")] },
              { name: "Hear it arrived", stories: [st("Get an email when the item arrives back", "r1")] },
            ],
          },
          {
            name: "Get the refund",
            steps: [
              { name: "Get paid", stories: [st("Refund to the original payment method", "r1"), st("Take the $4.95 label fee off the refund", "r1"), st("Send the refund within 5 working days of the item arriving", "r1")] },
              { name: "Hear about it", stories: [st("Get an email when the refund is sent", "r1"), st("See the refund's progress in my account", "r2")] },
            ],
          },
          {
            name: "Handle exceptions",
            steps: [
              { name: "Approve large refunds", stories: [st("See refunds over $500 waiting for a returns desk agent", "r1"), st("Approve or refuse a refund over $500", "r1")] },
              { name: "Check damaged items", stories: [st("See the customer's photo of the damage", "r2"), st("Record why a return was refused", "r3")] },
            ],
          },
        ],
      },
    },
    {
      id: "new-hire-onboarding",
      label: "New-hire onboarding",
      map: {
        name: "New-hire onboarding",
        releases: three,
        activities: [
          {
            name: "Prepare before day one",
            steps: [
              { name: "Send the paperwork", stories: [st("Send the contract to sign online", "r1"), st("Collect bank and tax details", "r1"), st("Remind the new starter about forms not sent back", "r2")] },
              { name: "Set up equipment", stories: [st("Order a laptop and phone", "r1"), st("Create the email account", "r1"), st("Give building access from day one", "r2")] },
            ],
          },
          {
            name: "Welcome on day one",
            steps: [
              { name: "Meet the team", stories: [st("Assign a buddy", "r1"), st("Show who's who on a team page", "r2")] },
              { name: "Get logged in", stories: [st("Set the first password at the service desk", "r1"), st("Set up multi-factor sign-in", "r1")] },
            ],
          },
          {
            name: "Learn the job",
            steps: [
              { name: "Do the training", stories: [st("List the courses to finish in the first month", "r1"), st("Track which courses are done", "r2")] },
              { name: "Read the policies", stories: [st("Sign the code of conduct", "r1"), st("Search the policy library", "")] },
            ],
          },
          {
            name: "Check in",
            steps: [
              { name: "First-month review", stories: [st("Book a 30-day check-in with the manager", "r2"), st("Send a short survey after 30 days", "r3")] },
            ],
          },
        ],
      },
    },
  ];

  // Starting points that load as the user's own work.
  const blankStep = () => ({ name: "", stories: [] });
  const TEMPLATES = [
    {
      id: "blank-journey",
      label: "Blank journey: 4 activities",
      map: {
        name: "",
        releases: three,
        activities: [1, 2, 3, 4].map(() => ({ name: "", steps: [blankStep(), blankStep()] })),
      },
    },
  ];

  return { SAMPLES, TEMPLATES };
});
