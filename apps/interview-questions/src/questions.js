/*
 * The built-in question bank. Written for this tool. Each question has a
 * topic and the audiences it suits:
 *   S  sponsor          the person paying for or championing the work
 *   U  end user         the people who will do the work day to day
 *   E  subject matter expert   the person who knows the rules and the edge cases
 *   T  IT or support    the people who build, run and support the systems
 *
 * A question's id is its topic and its place in that topic's list, such as
 * "goals-3". Add new questions at the end of a list so saved agendas keep
 * pointing at the right question. Within a topic, the most useful questions
 * come first: the suggested set takes the first ones that fit.
 *
 * Runs in the browser (window.Interview) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Interview = Object.assign(root.Interview || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const BANK = {
    goals: [
      ["SE", "What problem are we solving, in one or two sentences?"],
      ["S", "Why does this matter now rather than next year?"],
      ["S", "Six months after go-live, how will we know this worked?"],
      ["SE", "Which numbers should move, and by roughly how much?"],
      ["S", "What happens if we do nothing?"],
      ["S", "What is out of scope, even if someone asks for it later?"],
      ["SE", "Who benefits most when this is done, and how will their day change?"],
      ["S", "What fixed dates, budgets or limits do we have to work within?"],
      ["ST", "Are there other projects or changes this depends on or could clash with?"],
      ["SUE", "If you could get only one thing from this work, what would it be?"],
      ["S", "Who makes the final call when priorities conflict?"],
      ["SE", "What has been tried before, and why didn't it stick?"],
    ],
    process: [
      ["UE", "Can you walk me through the last time you did this, step by step?"],
      ["UE", "What starts the process? What tells you it's time to begin?"],
      ["UE", "What does done look like, and who confirms it?"],
      ["UE", "Which steps happen in a system, and which happen on paper, in email or in a spreadsheet?"],
      ["UE", "Who hands work to you, and who do you hand it to next?"],
      ["UE", "How many times a day, week or month does this happen?"],
      ["UE", "How long does one run take from start to finish, including waiting time?"],
      ["U", "Where do you have to wait on someone else before you can carry on?"],
      ["UE", "Are there steps you do that aren't written down anywhere?"],
      ["E", "Does the process differ by region, team, customer type or product?"],
      ["UE", "What do you check by eye before you move on to the next step?"],
      ["ET", "Which steps would you change if no system stood in the way?"],
    ],
    pain: [
      ["UE", "Which part of this takes longer than it should?"],
      ["U", "Where do mistakes happen most often, and how are they found?"],
      ["U", "What do you have to type again or copy from one place to another?"],
      ["UE", "What workarounds have you built to get the job done?"],
      ["SUE", "What complaints do you hear most from customers or colleagues about this?"],
      ["U", "When did something last go badly wrong? What happened?"],
      ["UE", "Which step causes the most back-and-forth?"],
      ["SE", "Roughly how much time or money do these problems cost each month?"],
      ["U", "What would you stop doing tomorrow if you could?"],
      ["T", "Which support requests come up again and again for this area?"],
      ["UE", "What information is hard to find when you need it?"],
      ["SU", "Which of these problems would you fix first, and why?"],
    ],
    users: [
      ["SE", "Who will use this, and how many people are in each group?"],
      ["SET", "Which roles should be able to see, change or approve what?"],
      ["UE", "How comfortable are the people who'll use it with new systems today?"],
      ["U", "Where do people do this work: at a desk, on the shop floor, on the road, at home?"],
      ["UT", "Which devices and screen sizes will people use?"],
      ["E", "Are there occasional users who need it to be very easy to pick up again?"],
      ["SE", "Will customers, suppliers or partners use it directly?"],
      ["UE", "Does anyone need accessibility support, such as a screen reader or larger text?"],
      ["ET", "Who covers when someone is away, and what access do they need?"],
      ["SE", "Who is affected by this but won't use it themselves?"],
      ["UE", "Which languages, time zones or currencies do people work in?"],
    ],
    data: [
      ["ET", "What information do you need to start this work, and where does it come from?"],
      ["E", "Which details are required, and which are nice to have?"],
      ["ET", "Who owns each key piece of information, and who is allowed to change it?"],
      ["UE", "How do you know the information is correct? What do you check?"],
      ["ET", "How much data are we talking about, today and in three years?"],
      ["ET", "What existing data has to move into the new system, and how clean is it?"],
      ["ET", "How long must records be kept, and what happens to them after that?"],
      ["E", "Do any values come from a fixed list, like statuses or categories? Who keeps that list up to date?"],
      ["UE", "Which information do you look up most often?"],
      ["ET", "Are there duplicate records, and how do you decide which one is right?"],
      ["E", "Which changes to a record need a history of who changed what, and when?"],
      ["T", "Where is the main copy of this data held today?"],
    ],
    rules: [
      ["E", "What decides whether a request is approved or turned down?"],
      ["E", "Are there limits, like amounts, quantities or dates, that change what happens?"],
      ["E", "Who can override a rule, and do they have to give a reason?"],
      ["SE", "Which rules come from policy, which from law, and which are just habit?"],
      ["E", "How are prices, fees or discounts worked out?"],
      ["E", "What has to be true before the next step can start?"],
      ["UE", "Are there rules that apply only to certain customers, products or regions?"],
      ["E", "How often do these rules change, and who changes them?"],
      ["E", "When two rules disagree, which one wins?"],
      ["UE", "Which dates or deadlines drive the work, and what happens when one is missed?"],
      ["E", "Can you give a real example where a rule gave a surprising answer?"],
      ["SE", "Which decisions should stay with a person rather than be automated?"],
    ],
    exceptions: [
      ["UE", "What happens when something is missing or wrong at the start?"],
      ["UE", "What unusual cases do you see a few times a year?"],
      ["UE", "How do you handle a request that is cancelled or changed halfway through?"],
      ["U", "What do you do when the system is down?"],
      ["E", "What happens if the same request comes in twice?"],
      ["UE", "Who do you go to when you're not sure what to do?"],
      ["ET", "When something goes wrong, how should people be told, and what should they do next?"],
      ["UE", "Can a step be undone or reversed? Who is allowed to do that?"],
      ["E", "What happens when a deadline passes and nobody has acted?"],
      ["ET", "What partial failures can happen, like half an order going through?"],
      ["UE", "Which exceptions are handled by email or phone today?"],
      ["SE", "Which rare cases are we happy to handle by hand rather than build for?"],
    ],
    integrations: [
      ["T", "Which other systems does this need to send information to, or get it from?"],
      ["TE", "For each connection, what moves, how often, and in which direction?"],
      ["T", "When two systems disagree, which one is right?"],
      ["T", "Are there existing interfaces, files or reports we must keep working?"],
      ["T", "What should happen when a connected system is unavailable or slow?"],
      ["T", "Who owns each connected system, and how do we get changes made there?"],
      ["TE", "Does information need to arrive straight away, or is once a day enough?"],
      ["T", "Are there file formats, standards or partner requirements we have to follow?"],
      ["TE", "How will we spot and fix a message or file that failed to load?"],
      ["T", "Are there limits on how many requests a connected system will accept?"],
      ["UE", "Which other screens or tools do you keep open while doing this work?"],
    ],
    nonfunctional: [
      ["UT", "How quickly does a screen or search need to respond to feel fine?"],
      ["T", "How many people will use it at the same time at the busiest moment?"],
      ["ST", "Are there busy seasons, month-ends or peak days we must plan for?"],
      ["ST", "When must the system be available, and how long an outage can the business live with?"],
      ["ST", "If we lose data, how much of it could we afford to enter again?"],
      ["T", "How should people sign in, and does it need to match the company's existing sign-in?"],
      ["SET", "Which information is sensitive, and who must never see it?"],
      ["T", "What needs to be logged so we can tell who did what?"],
      ["T", "Are there security reviews or standards this must pass before launch?"],
      ["T", "How long can overnight jobs or big reports run before they get in someone's way?"],
      ["UT", "Does anything need to work offline or on a weak connection?"],
      ["T", "Who supports this out of hours, and how are they alerted?"],
      ["T", "How will we test that it copes with the busiest day of the year?"],
      ["ST", "Does the data have to be stored in a particular country or region?"],
    ],
    compliance: [
      ["SE", "Which laws, regulations or industry rules apply to this process?"],
      ["E", "What evidence do auditors ask for today, and how long does it take to gather?"],
      ["SE", "Must some approvals be done by someone other than the person doing the work?"],
      ["ET", "What personal information do we collect, and do we have a reason for each item?"],
      ["ET", "How do we handle a request from a person to see or delete their data?"],
      ["SE", "Have there been audit findings or near misses in this area?"],
      ["E", "Are there documents that must be signed, stamped or kept in a fixed format?"],
      ["S", "Who is our contact in legal, risk or compliance for sign-off?"],
      ["E", "Do any of the rules change by country or state?"],
      ["ET", "What must happen to records when a customer or account is closed?"],
    ],
    reporting: [
      ["SE", "What decisions will this report help someone make?"],
      ["SUE", "Who reads the report, how often, and on what device?"],
      ["E", "What does each number mean exactly, and how is it worked out?"],
      ["UE", "What do you do with the report after you get it? Do you copy it into something else?"],
      ["E", "Which filters, groupings or date ranges do you need?"],
      ["SE", "How fresh does the data need to be: live, as of this morning, or as of last month?"],
      ["ET", "Do the numbers need to match another report or the finance figures?"],
      ["SE", "Which numbers should raise an alert when they cross a line?"],
      ["UE", "Do you need to drill down from a total to the detail behind it?"],
      ["S", "Which current reports could be retired if this one works?"],
      ["ET", "Are there people who should see only some of the rows or columns?"],
      ["U", "Do you need to export it, print it or share it outside the company?"],
    ],
    change: [
      ["SE", "Which teams will need to work differently after this goes live?"],
      ["UE", "What worries people most about the change?"],
      ["S", "Who are the trusted people in each team who could help others take it up?"],
      ["U", "How do people like to learn: a short video, a written guide, a session, or trying it out?"],
      ["SE", "How much time can people spend on training, and when?"],
      ["ST", "Will everyone switch over at once, or one team at a time?"],
      ["ET", "What do we need to tell customers or partners, and when?"],
      ["UT", "Where will people go for help in the first few weeks?"],
      ["SE", "Which old tools, files or reports should be switched off, and when?"],
      ["S", "How will we hear early if people aren't using it?"],
      ["T", "Who will keep the help guides and training up to date after launch?"],
    ],
    acceptance: [
      ["S", "Who signs off that this is ready to go live?"],
      ["SE", "What must work on day one, and what can follow later?"],
      ["UE", "Which real situations should we test before sign-off?"],
      ["E", "Can you give us example data and the results you'd expect from it?"],
      ["SE", "What would make you say no to going live?"],
      ["UE", "Who will take part in user testing, and how much time can they give?"],
      ["ET", "How will we check the moved data is complete and correct?"],
      ["ST", "If something goes badly wrong after launch, what is the plan to go back?"],
      ["S", "How will known issues be agreed and tracked after go-live?"],
      ["SE", "When after go-live will we look back at whether the goals were met?"],
      ["U", "What would make you trust the new way enough to stop using the old one?"],
    ],
  };

  const QUESTIONS = [];
  for (const [topic, list] of Object.entries(BANK)) {
    list.forEach(([aud, text], i) => QUESTIONS.push({ id: `${topic}-${i + 1}`, topic, audiences: aud.split(""), text }));
  }

  return { QUESTIONS };
});
