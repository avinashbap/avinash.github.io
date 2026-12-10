/*
 * The word lists and limits behind every check. If you want Story Checker to
 * notice a new word or phrase, this is the only file you need to change.
 *
 * How words are matched:
 *   - Case doesn't matter: "fast" also matches "Fast" and "FAST".
 *   - Whole words only: "some" matches "some" but not "someone" or "handsome".
 *   - Spaces in a phrase match any spacing, so "as needed" also matches
 *     "as  needed" across a line break.
 *   - Straight and curly apostrophes are the same: "can't" matches "can’t".
 *   - Other forms are not guessed. List each one you want: "quick", "quickly".
 *
 * Exports (all plain data, no logic):
 *   VAGUE         groups of vague or hard-to-test words. Each group has its own
 *                 title, reason and suggestion, so a new kind of vagueness is
 *                 one new object. `except` lists longer phrases that contain a
 *                 word but are fine, such as "how many". `severity` is
 *                 "problem" or "look" (worth a look, the default).
 *   GENERIC_ROLES roles too broad to picture a real person, each with an
 *                 example of a sharper role to suggest
 *   DESIGN_WORDS  screen and technology words that describe a solution
 *                 rather than a need, when they appear in the goal
 *   DEPENDENCIES  patterns that show a story waits on other work
 *   ACTION_VERBS  verbs that, after "and" or "or" in the goal, suggest the
 *                 story holds a second goal
 *   UNHAPPY_WORDS words that show the criteria cover something going wrong
 *   RESULT_WORDS  words that show a criterion describes a result someone
 *                 could see or check
 *   FILLER_WORDS  words ignored when comparing the goal with the "so that"
 *   LIMITS        numbers for "too many criteria" and "long story text"
 *
 * Runs in the browser (window.StoryChecker.RULES) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const VAGUE = [
    {
      id: "speed",
      title: "Vague about speed",
      words: [
        "fast", "faster", "fastest", "quick", "quicker", "quickly", "rapid", "rapidly", "speedy",
        "promptly", "timely", "in a timely manner", "as soon as possible", "asap", "instantly",
        "real time", "real-time", "responsive", "slow", "slowly",
      ],
      why: "These words don't say how fast. Two people can read them differently, and nobody can test them.",
      suggest: 'Give a number someone can measure, for example "within 2 seconds" or "by the next working day".',
    },
    {
      id: "ease",
      title: "Vague about ease of use",
      words: [
        "easy", "easily", "easier", "simple", "simply", "simpler", "user-friendly", "user friendly",
        "intuitive", "intuitively", "straightforward", "seamless", "seamlessly", "convenient",
        "conveniently", "smooth", "smoothly", "nice", "friendly",
      ],
      why: "Easy for whom, and how would you check? Ease is a goal, not something a tester can confirm.",
      suggest: 'Say what the person can do and how you would check it, for example "in no more than three steps" or "without leaving the basket".',
    },
    {
      id: "quality",
      title: "Vague about quality",
      words: [
        "efficient", "efficiently", "flexible", "robust", "scalable", "reliable", "reliably",
        "optimal", "optimally", "optimize", "optimise", "optimized", "optimised", "better", "best",
        "improve", "improves", "improved", "enhance", "enhanced", "high quality", "high-quality",
        "powerful", "performant", "state of the art", "world-class",
      ],
      except: ["best-selling", "best seller", "best sellers", "best before"],
      why: "Quality words sound good but don't say what result to expect, so everyone fills in their own.",
      suggest: "Name the result you would measure, for example how many, how often or how long.",
    },
    {
      id: "amount",
      title: "Vague about amounts",
      words: [
        "some", "several", "many", "few", "a few", "a lot", "lots", "numerous", "various",
        "a number of", "most", "enough", "minimal", "maximal", "minimize", "minimise", "maximize",
        "maximise", "approximately", "approx", "roughly", "nearly", "almost",
      ],
      except: ["how many", "as many as", "most recent", "most recently", "at most"],
      why: "These words don't say how many or how much, so the team will guess and testers won't know when it passes.",
      suggest: 'Use an exact number or a range, for example "up to 50 items" or "between 3 and 5".',
    },
    {
      id: "judgement",
      title: "Leaves the rule open",
      words: [
        "appropriate", "appropriately", "as appropriate", "where appropriate", "adequate",
        "adequately", "sufficient", "sufficiently", "reasonable", "reasonably", "suitable",
        "suitably", "relevant", "properly", "correctly", "normal", "normally", "acceptable",
        "as needed", "as required", "as necessary", "if needed", "if necessary", "if required",
        "where possible", "when possible", "if possible", "etc", "and so on", "and more", "or similar",
      ],
      why: "Who decides what counts as appropriate or relevant? The real rule is still in someone's head.",
      suggest: "Write the rule down: list the cases, or say exactly what counts.",
    },
    {
      id: "open",
      title: "Not decided yet",
      severity: "problem",
      words: ["tbd", "tbc", "to be decided", "to be determined", "to be confirmed", "to be agreed", "todo", "??"],
      why: "Something here is still open. The team can't size or build what hasn't been decided.",
      suggest: "Decide it before refinement, or turn it into a question for the session with a named person to answer it.",
    },
    {
      id: "andor",
      title: 'Unclear "and/or"',
      words: ["and/or", "and / or"],
      why: '"And/or" leaves it open whether both, either or only one is needed.',
      suggest: 'Say which you mean: "both", "either" or "only one". If more than one case matters, write a criterion for each.',
    },
    {
      id: "soft",
      title: "Describes a wish, not a result",
      words: ["should be able to", "should be possible", "would be nice", "ideally"],
      why: '"Should be able to" says what someone hopes for, but not what actually happens.',
      suggest: 'Say what happens instead, for example "the shopper can …" or "the page shows …".',
    },
    {
      id: "weak",
      title: "Open-ended verb",
      words: [
        "support", "supports", "supported", "supporting", "handle", "handles", "handled",
        "handling", "manage", "manages", "deal with", "deals with", "take care of", "facilitate",
        "accommodate", "leverage",
      ],
      except: [
        "customer support", "support team", "support agent", "support agents", "support ticket",
        "support desk", "technical support", "tech support", "support staff", "support request",
        "support case", "handling fee", "handling charge", "shipping and handling", "postage and handling",
      ],
      why: 'Verbs like "support", "handle" and "manage" don\'t say what the system actually does, and they often hide several stories.',
      suggest: 'Use a verb you could see happen, for example "shows", "saves", "sends" or "rejects".',
    },
  ];

  // Lowercase role (without "a", "an" or "the") -> an example of a sharper one.
  const GENERIC_ROLES = {
    user: "a first-time visitor",
    users: "a first-time visitor",
    "end user": "a first-time visitor",
    "end-user": "a first-time visitor",
    customer: "a customer with an order on the way",
    customers: "a customer with an order on the way",
    client: "a client with an unpaid invoice",
    admin: "a store manager who sets prices",
    administrator: "a store manager who sets prices",
    person: "a returning shopper",
    people: "a returning shopper",
    someone: "a returning shopper",
    somebody: "a returning shopper",
    anyone: "a returning shopper",
    everyone: "a returning shopper",
    visitor: "a visitor who hasn't signed in",
    member: "a member with an overdue loan",
    stakeholder: "a finance manager who approves refunds",
    business: "the person in the business who gets the value, such as a store manager",
    system: "the person who benefits when the system does this",
  };

  const DESIGN_WORDS = [
    "button", "buttons", "radio button", "dropdown", "drop-down", "drop down", "click", "clicks",
    "clicking", "tap", "taps", "checkbox", "check box", "screen", "screens", "page", "pages", "web page",
    "webpage", "popup", "pop-up", "pop up", "modal", "dialog", "dialog box", "tab", "tabs", "table",
    "tables", "database", "db", "api", "endpoint", "field", "fields", "column", "columns", "grid", "menu",
    "icon", "form", "text box", "textbox", "toggle", "slider", "widget", "sql", "stored procedure",
    "json", "cache", "server", "backend", "back end", "frontend", "front end", "ui", "microservice",
  ];

  // Each entry is a regular expression and a short label for the highlight.
  const DEPENDENCIES = [
    { label: "depends on other work", pattern: /\bdepend(?:s|ent|ing)?\s+(?:up)?on\b/i },
    { label: "depends on other work", pattern: /\bdependenc(?:y|ies)\b/i },
    { label: "blocked by other work", pattern: /\bblocked\s+(?:by|on|until)\b/i },
    { label: "waits for another story", pattern: /\bafter\s+(?:the\s+)?(?:[\w-]+\s+){0,3}?(?:story|stories|epic|feature|ticket)\b/i },
    {
      label: "waits for other work",
      pattern: /\b(?:once|when|until|after)\s+(?:the\s+)?(?:[\w-]+\s+){0,4}?(?:story|stories|epic|feature|work|ticket|integration|migration|release|redesign|project|phase|api|service|team)\s+(?:is|are|has\s+been|have\s+been|gets?)\s+(?:done|finished|complete|completed|built|live|released|ready|delivered|shipped|merged|in\s+place|available)\b/i,
    },
    { label: "waits for other work", pattern: /\bwaiting\s+(?:on|for)\s+(?:the\s+)?(?:[\w-]+\s+){0,3}?(?:story|stories|team|api|integration|release|vendor|supplier)\b/i },
    { label: "needs other work first", pattern: /\bpre-?requisites?\b/i },
    { label: "needs another story first", pattern: /\b(?:requires|needs)\s+(?:the\s+)?(?:[\w-]+\s+){0,3}?(?:story|stories|epic)\b/i },
  ];

  const ACTION_VERBS = [
    "add", "edit", "change", "update", "delete", "remove", "view", "export", "import", "print", "share",
    "save", "cancel", "create", "track", "pay", "return", "download", "upload", "search", "filter", "sort",
    "compare", "send", "book", "reserve", "renew", "approve", "reject", "manage", "review", "rate",
    "choose", "select", "check", "buy", "order", "reorder", "find", "browse", "apply", "submit",
    "request", "schedule", "invite", "follow", "subscribe", "unsubscribe", "register", "reset", "assign",
    "archive", "restore", "merge", "copy", "move", "transfer", "refund", "exchange", "report", "notify",
    "open", "close", "modify", "configure", "customize", "customise", "attach", "publish", "rename",
  ];

  const UNHAPPY_WORDS = [
    "error", "errors", "invalid", "fail", "fails", "failed", "failure", "missing", "not allowed",
    "isn't allowed", "empty", "blank", "timeout", "time out", "times out", "timed out", "cannot", "can't",
    "can not", "unable", "reject", "rejects", "rejected", "decline", "declined", "denied", "wrong",
    "incorrect", "expired", "expires", "unavailable", "not available", "out of stock", "sold out",
    "not found", "no results", "exceeds", "too many", "too long", "too large", "duplicate", "already",
    "warning", "blocked", "offline", "insufficient", "over the limit", "unauthorized", "unauthorised",
    "not signed in", "isn't", "is not", "aren't", "are not", "doesn't", "does not", "won't", "no longer",
    "unless", "otherwise", "unhappy", "sad path", "edge case", "edge cases", "negative",
  ];

  const RESULT_WORDS = [
    "show", "shows", "shown", "showing", "display", "displays", "displayed", "see", "sees", "seen",
    "visible", "hidden", "hide", "hides", "appear", "appears", "appeared", "disappear", "disappears",
    "say", "says", "read", "reads", "label", "labelled", "labeled", "message", "receive", "receives",
    "received", "get", "gets", "send", "sends", "sent", "email", "emailed", "notify", "notifies",
    "notified", "notification", "alert", "save", "saves", "saved", "store", "stores", "stored",
    "record", "records", "recorded", "update", "updates", "updated", "change", "changes", "changed",
    "become", "becomes", "set", "sets", "list", "lists", "listed", "return", "returns", "returned",
    "contain", "contains", "include", "includes", "included", "has", "have", "can", "cannot", "can't",
    "must", "will", "won't", "is not", "isn't", "are not", "aren't", "does not", "doesn't", "error",
    "reject", "rejects", "rejected", "block", "blocks", "blocked", "disable", "disabled", "enable",
    "enabled", "remove", "removes", "removed", "delete", "deletes", "deleted", "add", "adds", "added",
    "create", "creates", "created", "mark", "marks", "marked", "highlight", "highlighted", "redirect",
    "redirects", "redirected", "take", "takes", "download", "downloads", "downloaded", "print", "prints",
    "printed", "open", "opens", "opened", "close", "closes", "closed", "stay", "stays", "remain",
    "remains", "move", "moves", "moved", "go", "goes", "leave", "leaves", "load", "loads", "count",
    "counts", "total", "totals", "equal", "equals", "match", "matches", "start", "starts", "end", "ends",
    "expire", "expires", "lock", "locks", "locked", "unlock", "unlocks", "allow", "allows", "allowed",
    "prevent", "prevents", "prevented", "require", "requires", "required", "optional", "sort", "sorts",
    "sorted", "filter", "filters", "filtered", "selected", "default", "defaults", "confirm", "confirms",
    "confirmed", "confirmation", "approve", "approves", "approved", "approval", "decline", "declines", "declined",
    "status", "charge", "charges", "charged", "refund", "refunds", "refunded", "lower", "lowers",
    "raise", "raises", "increase", "increases", "decrease", "decreases", "reduce", "reduces", "apply",
    "applies", "applied", "valid", "invalid", "fail", "fails", "pass", "passes",
  ];

  const FILLER_WORDS = [
    "a", "an", "the", "i", "me", "my", "mine", "we", "us", "our", "you", "your", "they", "them", "their",
    "it", "its", "this", "that", "these", "those", "to", "of", "for", "in", "on", "at", "by", "with",
    "from", "into", "onto", "and", "or", "but", "so", "as", "be", "is", "are", "am", "was", "were",
    "been", "being", "can", "could", "will", "would", "should", "must", "may", "might", "do", "does",
    "did", "done", "have", "has", "had", "get", "gets", "got", "able", "want", "wants", "need", "needs",
    "like", "use", "using", "used", "also", "just", "then", "there", "here", "all", "any", "each",
    "when", "which", "who", "what", "where", "how", "not", "no", "more", "feature", "functionality",
    "option", "thing", "things", "stuff", "work", "works", "it's", "i'm", "i'd", "don't", "can't",
  ];

  const LIMITS = {
    // More criteria than this and the story is probably more than one story.
    maxCriteria: 8,
    // A "As a …, I want …, so that …" sentence longer than this many words
    // usually carries detail that belongs in the criteria.
    maxStoryWords: 50,
  };

  return {
    RULES: { VAGUE, GENERIC_ROLES, DESIGN_WORDS, DEPENDENCIES, ACTION_VERBS, UNHAPPY_WORDS, RESULT_WORDS, FILLER_WORDS, LIMITS },
  };
});
