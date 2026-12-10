/*
 * Usage Review Sorter: the rules, kept in one place so they are easy to read
 * and change. Everything here is plain data. src/sorter.js does the work.
 *
 * Exports (window.UsageReviewSorter in the browser, require() in Node):
 *
 *   COLUMNS           the template's Inventory columns, in order, each with
 *                     the header names it is recognized by
 *   OPTIONAL_COLUMNS  extra numeric columns the sorter understands when a
 *                     header row names them: "Uses in last 90 days", "Users"
 *   LISTS             the template's dropdown lists (Type, How often,
 *                     Evidence, Group), each with other words that mean the
 *                     same thing, so "every day" is read as Daily
 *   GROUPS            the four groups plus Not decided, with their meanings
 *   QUESTIONS         the template's four questions, used to name what's missing
 *   SIGNALS           every rule: what it looks for, which side it counts
 *                     toward ("Retire", "Need", "Automate" or "Redesign")
 *   PHRASE_LISTS      what each phrase list is for and which answers it searches
 *   DEFAULT_RULES     { points, phrases, thresholds }: the part you can change.
 *                     The page lets people edit points and phrases, saved
 *                     only in their own browser; edit this file to change the
 *                     defaults for good.
 *
 * How phrases match: case doesn't matter, hyphens count as spaces ("re-key"
 * also finds "re key"), and each word may end in s, es, d, ed, ing or ly, so
 * "re-key" finds "re-keyed" and "manual" finds "manually". A * stands for up
 * to three words: "copy * into excel" finds "copy the list into Excel".
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.UsageReviewSorter = Object.assign(root.UsageReviewSorter || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Columns. The first ten match the template's Inventory sheet, in its order,
  // because the export has to paste straight back into that sheet. The
  // aliases include the names Jira and Azure DevOps give the same columns
  // (Summary, Title, Issue Type, Work Item Type, Description), so an
  // inventory kept as tickets reads too. "Task" stays with the decision or
  // task column, where the template uses it.

  const COLUMNS = [
    { key: "item", header: "Item", aliases: ["item", "items", "name", "item name", "screen report or job", "feature", "function", "title", "summary", "story", "requirement"] },
    { key: "type", header: "Type", aliases: ["type", "kind", "item type", "issue type", "work item type"] },
    { key: "who", header: "Who uses it", aliases: ["who uses it", "who", "used by", "who uses it by name or role", "user roles", "who uses this"] },
    { key: "often", header: "How often", aliases: ["how often", "frequency", "how often is it used", "usage frequency", "how often used"] },
    { key: "decision", header: "Decision or task it supports", aliases: ["decision or task it supports", "decision or task", "decision", "task", "purpose", "what decision or task does it support", "what it supports", "supports", "description", "details"] },
    { key: "impact", header: "What happens if it disappears", aliases: ["what happens if it disappears", "what happens if it disappeared", "what would happen if it disappeared", "what would happen if it disappeared tomorrow", "if it disappears", "if it disappeared", "impact", "impact if removed", "impact if it disappears"] },
    { key: "evidence", header: "Evidence", aliases: ["evidence", "source", "sources", "evidence source"] },
    { key: "group", header: "Group", aliases: ["group", "decision group", "outcome", "recommendation", "category"] },
    { key: "confirmedBy", header: "Confirmed by", aliases: ["confirmed by", "confirmed", "approved by", "signed off by"] },
    { key: "notes", header: "Notes", aliases: ["notes", "note", "comments", "comment", "remarks"] },
  ];

  // Not in the template, but easy to add as extra columns when usage logs
  // exist. They are only recognized by name, because without a header row
  // there is no telling what an eleventh column holds.
  const OPTIONAL_COLUMNS = [
    { key: "uses90", header: "Uses in last 90 days", aliases: ["uses in last 90 days", "uses in the last 90 days", "uses last 90 days", "uses 90 days", "uses", "usage count", "times used in last 90 days", "runs in last 90 days"] },
    { key: "users", header: "Users", aliases: ["users", "user count", "number of users", "distinct users", "active users"] },
  ];

  // ---------------------------------------------------------------------------
  // The template's dropdown lists, in the order the template shows them.
  // For How often, that order also runs from most to least frequent, which
  // the sorter relies on when an answer mentions two frequencies.

  const LISTS = {
    type: {
      label: "Type",
      values: ["Screen", "Report", "Scheduled job", "Integration", "Other"],
      synonyms: {
        Screen: ["screens", "form", "page", "window", "dialog", "ui", "user interface"],
        Report: ["reports", "dashboard", "printout", "extract", "query"],
        "Scheduled job": ["job", "jobs", "batch", "batch job", "scheduled task", "nightly job", "scheduled", "cron job"],
        Integration: ["integrations", "interface", "feed", "api", "file transfer", "connector", "edi"],
        Other: [],
      },
    },
    often: {
      label: "How often",
      values: ["Daily", "Weekly", "Monthly", "Quarterly", "Yearly", "Rarely", "Never", "Unknown"],
      synonyms: {
        Daily: ["every day", "each day", "several times a day", "many times a day", "hourly", "all day", "constantly", "continuously", "nightly", "every night", "real time"],
        Weekly: ["every week", "each week", "once a week", "twice a week", "a few times a week", "fortnightly", "every two weeks", "biweekly"],
        Monthly: ["every month", "each month", "once a month", "month end"],
        Quarterly: ["every quarter", "each quarter", "once a quarter", "quarter end"],
        Yearly: ["annually", "annual", "every year", "each year", "once a year", "year end"],
        Rarely: ["seldom", "occasionally", "ad hoc", "sometimes", "now and then", "hardly ever", "rare", "once or twice"],
        Never: ["not used", "unused", "never used", "none", "zero", "0"],
        Unknown: ["not sure", "don't know", "dont know", "no idea", "tbd", "?"],
      },
    },
    evidence: {
      label: "Evidence",
      values: ["Usage logs", "Interview", "Walk-through", "Documentation", "Several sources"],
      synonyms: {
        "Usage logs": ["logs", "log", "usage log", "usage data", "analytics", "audit log", "access logs", "telemetry"],
        Interview: ["interviews", "asked", "survey", "conversation", "workshop"],
        "Walk-through": ["walkthrough", "walk-throughs", "observation", "observed", "shadowing", "demo", "watched"],
        Documentation: ["docs", "documents", "manual", "spec", "specification", "wiki", "user guide"],
        "Several sources": ["several", "multiple", "multiple sources", "combined", "mixed", "all of the above"],
      },
    },
    group: {
      label: "Group",
      values: ["Migrate", "Redesign", "Automate", "Retire", "Not decided"],
      // No guessing for groups: an answer like "Migrate?" stays as the user
      // typed it, because a group is a decision, not a description.
      synonyms: {
        Migrate: ["migrate as is", "keep", "move", "move as is", "lift and shift", "carry over"],
        Redesign: ["rework", "improve"],
        Automate: ["automation"],
        Retire: ["retired", "remove", "drop", "decommission", "sunset", "switch off", "turn off"],
        "Not decided": ["undecided", "to be decided", "tbd", "pending", "open", "?"],
      },
    },
  };

  const GROUPS = [
    { name: "Migrate", meaning: "Used, working and still needed" },
    { name: "Redesign", meaning: "The need is real, but the way it's met is poor" },
    { name: "Automate", meaning: "A person is doing work a system could do" },
    { name: "Retire", meaning: "Nobody needs it anymore" },
    { name: "Not decided", meaning: "Not enough answers yet, or the answers disagree" },
  ];

  const QUESTIONS = [
    { key: "who", ask: "Who uses it, by name or role?", missing: "who uses it" },
    { key: "often", ask: "How often?", missing: "how often" },
    { key: "decision", ask: "What decision or task does it support?", missing: "what decision or task it supports" },
    { key: "impact", ask: "What would happen if it disappeared tomorrow?", missing: "what would happen if it disappeared" },
  ];

  // ---------------------------------------------------------------------------
  // Signals. Each one adds its points to one side:
  //   Retire    evidence that nobody needs it
  //   Need      evidence that the need is real (supports Migrate, Redesign
  //             and Automate, and counts against Retire)
  //   Automate  a person repeats work a system could do
  //   Redesign  the need is real, but the way it's met is poor
  // Set a signal's points to 0 to switch it off.

  const SIGNALS = [
    { id: "oftenNever", toward: "Retire", label: "How often is Never" },
    { id: "oftenRarely", toward: "Retire", label: "How often is Rarely" },
    { id: "usesNone", toward: "Retire", label: "No uses in the last 90 days" },
    { id: "usesNoneCycle", toward: "Retire", label: "No uses in 90 days, for quarterly or yearly work" },
    { id: "usesFew", toward: "Retire", label: "Only a few uses in the last 90 days" },
    { id: "usersNone", toward: "Retire", label: "Users is 0" },
    { id: "nobodyUses", toward: "Retire", label: "Who uses it names nobody" },
    { id: "nothingHappens", toward: "Retire", label: "Nothing would happen if it disappeared" },
    { id: "minorImpact", toward: "Retire", label: "Only a small effect if it disappeared" },
    { id: "needGone", toward: "Retire", label: "The need has gone or moved elsewhere" },
    { id: "oftenFrequent", toward: "Need", label: "Used daily or weekly" },
    { id: "oftenRegular", toward: "Need", label: "Used monthly, quarterly or yearly" },
    { id: "usesMany", toward: "Need", label: "Many uses in the last 90 days" },
    { id: "namedUsers", toward: "Need", label: "A person or role is named as a user" },
    { id: "clearPurpose", toward: "Need", label: "The decision or task is described" },
    { id: "seriousImpact", toward: "Need", label: "Something serious would happen if it disappeared" },
    { id: "fallback", toward: "Need", label: "People would have to do it another way" },
    { id: "someImpact", toward: "Need", label: "Some other effect if it disappeared" },
    { id: "manualRepeated", toward: "Automate", label: "Manual work that repeats" },
    { id: "manualOnce", toward: "Redesign", label: "Manual work that doesn't clearly repeat" },
    { id: "complaint", toward: "Redesign", label: "Complaints or workarounds" },
  ];

  // ---------------------------------------------------------------------------
  // Phrase lists. "fields" says which answers a list searches. "negatable"
  // lists ignore a phrase that follows a negation in the same clause, so
  // "no complaints" doesn't count as a complaint.

  const PHRASE_LISTS = [
    { id: "nobody", label: "Nobody uses it", fields: ["who"], negatable: false, description: "Answers to “Who uses it” that mean nobody." },
    { id: "nothing", label: "Nothing would happen", fields: ["impact"], negatable: false, description: "Answers to “What happens if it disappears” that mean nothing would." },
    { id: "minor", label: "Small effect", fields: ["impact"], negatable: false, description: "Words for a small effect if it disappeared." },
    { id: "needGone", label: "Need has gone", fields: ["who", "impact", "notes"], negatable: true, description: "Signs the need has gone, or something else already does the job." },
    { id: "serious", label: "Serious effect", fields: ["impact"], negatable: true, description: "Words for a serious effect if it disappeared: work stops, money, customers, audits." },
    { id: "fallback", label: "Would do it another way", fields: ["impact"], negatable: true, description: "Signs people would rebuild it or do it by hand if it disappeared, so the need is real." },
    { id: "manual", label: "Manual work", fields: ["decision", "notes", "who"], negatable: true, description: "Signs a person does work by hand today." },
    { id: "repetitive", label: "Repeats", fields: ["decision", "notes", "who"], negatable: false, description: "Signs the manual work repeats, beyond a Daily, Weekly or Monthly answer." },
    { id: "complaint", label: "Complaints and workarounds", fields: ["decision", "notes", "who"], negatable: true, description: "Complaints, workarounds and signs the current way is poor." },
    { id: "unanswered", label: "Not really an answer", fields: ["all"], negatable: false, description: "Answers that start with these count as not answered yet." },
    { id: "vagueWho", label: "Vague users", fields: ["who"], negatable: false, description: "Whole answers to “Who uses it” too vague to count as a named person or role." },
    { id: "vaguePurpose", label: "Vague purpose", fields: ["decision"], negatable: false, description: "Whole answers that don't say which decision or task it supports." },
    { id: "negations", label: "Negations", fields: ["all"], negatable: false, description: "Words that cancel a phrase from a negatable list when they come just before it." },
  ];

  const DEFAULT_RULES = {
    points: {
      oftenNever: 3,
      oftenRarely: 2,
      usesNone: 3,
      usesNoneCycle: 1,
      usesFew: 1,
      usersNone: 2,
      nobodyUses: 3,
      nothingHappens: 3,
      minorImpact: 1,
      needGone: 2,
      oftenFrequent: 2,
      oftenRegular: 1,
      usesMany: 1,
      namedUsers: 1,
      clearPurpose: 1,
      seriousImpact: 2,
      fallback: 2,
      someImpact: 1,
      manualRepeated: 2,
      manualOnce: 2,
      complaint: 2,
    },

    phrases: {
      nobody: ["nobody", "no one", "noone", "none", "no users", "not used", "no longer used", "unused"],
      nothing: ["nothing", "no one would notice", "nobody would notice", "wouldn't notice", "would not notice", "no one would miss it", "nobody would miss it", "not missed", "no impact", "no effect", "none"],
      minor: ["minor", "a little", "slight", "slightly", "inconvenient", "inconvenience", "might ask", "not much", "small"],
      needGone: ["replaced by", "replaced with", "duplicate of", "shows the same", "superseded", "moved to", "now done in", "done in the new", "obsolete", "no longer needed", "stopped"],
      serious: ["can't", "cannot", "couldn't", "could not", "wouldn't ship", "wouldn't get", "wouldn't be paid", "stop", "stops", "stuck", "late", "delay", "penalty", "penalties", "audit", "auditor", "compliance", "legal", "regulator", "lose", "lost", "miss", "customers would", "complaints", "angry", "blocked", "oversell", "wait", "errors", "paid", "money"],
      fallback: ["by hand", "manually", "rebuild", "rebuilds", "re-create", "recreate", "spreadsheet", "type in", "typed in", "re-key", "work around"],
      manual: ["by hand", "manually", "manual", "re-key", "rekey", "re-enter", "retype", "retypes", "type in", "types in", "typed in", "copy into a spreadsheet", "copy * into a spreadsheet", "copies * into a spreadsheet", "copy * into excel", "copies * into excel", "copy and paste", "copy paste", "export and email", "export * and email", "exports * and emails", "one by one", "check each", "checks each", "chase", "chases"],
      repetitive: ["every", "each", "daily", "weekly", "monthly", "routine", "per order", "for each", "same steps"],
      complaint: ["slow", "confusing", "confused", "workaround", "work around", "rebuild * in excel", "rebuilds * in excel", "rebuild * in a spreadsheet", "rebuilds * in a spreadsheet", "keep their own", "keeps their own", "own spreadsheet", "clunky", "hard to", "difficult", "error prone", "wrong", "missing", "out of date", "times out", "crash", "crashes", "freezes", "complain", "complaint", "frustrating", "frustrated", "nobody trusts", "don't trust", "too many steps", "three screens", "several screens", "too many screens", "duplicate entry"],
      unanswered: ["unknown", "not sure", "don't know", "dont know", "no idea", "tbd", "tbc", "n/a", "to check"],
      vagueWho: ["the business", "business", "users", "the users", "various", "various people", "many people", "lots of people", "people", "someone"],
      vaguePurpose: ["reporting", "reports", "various", "general", "general use", "misc", "miscellaneous", "admin", "information", "info", "data", "everything"],
      negations: ["no", "not", "never", "without", "nobody", "isn't", "aren't", "wasn't", "don't", "doesn't", "didn't", "won't", "no longer"],
    },

    thresholds: {
      minAnswers: 2, // fewer of the four questions answered than this: Not decided
      retireMin: 3, // Retire needs at least this many points...
      retireLead: 2, // ...and to beat the Need points by this much
      processMin: 2, // Automate or Redesign needs at least this many points...
      needForProcess: 2, // ...and the need has to be real: at least this many Need points
      migrateMin: 3, // Migrate needs this many Need points, a described task and a known frequency
      usesFewMax: 3, // 1 to this many uses in 90 days counts as "only a few"
      usesManyMin: 12, // about weekly or more
      repeatUsesMin: 3, // manual work used at least this often in 90 days repeats
      manyUsers: 10, // an item with this many users matters
      extraPhrasePoints: 2, // most extra points for finding more than one phrase
    },
  };

  return { COLUMNS, OPTIONAL_COLUMNS, LISTS, GROUPS, QUESTIONS, SIGNALS, PHRASE_LISTS, DEFAULT_RULES };
});
