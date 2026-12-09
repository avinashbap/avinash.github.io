/*
 * Reading and checking what people type, and keeping it in the page address
 * so a link reproduces the numbers.
 *
 * "raw" values are the strings in the form, keyed by field:
 *   { name, waiting, finished, period, days, arrivals, finishMore, fewerIn, remove }
 * period is "week", "sprint", "month" or "custom" (then days is used).
 *
 * The address keeps them after the # sign, for example
 *   #q=30&done=10&per=week&in=12
 * Browsers never send the part after # to a server, so a shared link carries
 * the numbers without them going anywhere else.
 *
 * API
 *   DEFAULT_NAME, DEFAULTS, LIMIT
 *   parseNumber(text)     { value } | { blank: true } | { error: true }
 *   validate(raw)         { ok, empty, errors: { field: message }, values,
 *                           queue, period, levers }. queue is null until the
 *                           queue's own fields are valid; a lever with a
 *                           problem is 0 in levers and null in values.
 *   toHash(raw)           "#q=30&done=10&per=week&in=12"
 *   fromHash(hash)        { raw } | { sample: id } | null when the hash isn't ours
 *
 * Runs in the browser (window.BacklogWait) and in Node (require).
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports ? require("./queue.js") : root.BacklogWait;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BacklogWait = Object.assign(root.BacklogWait || {}, api);
})(typeof self !== "undefined" ? self : this, function (Q) {
  "use strict";

  const DEFAULT_NAME = "stories waiting for sign-off";
  // The worked example from the About section. Arrivals are left blank so the
  // field invites people to add their own.
  const DEFAULTS = Object.freeze({
    name: DEFAULT_NAME, waiting: "30", finished: "10", period: "week", days: "",
    arrivals: "", finishMore: "0", fewerIn: "0", remove: "0",
  });
  // Beyond a billion the answers stop meaning anything for a backlog.
  const LIMIT = 1e9;
  const NAME_LENGTH = 80;
  const PERIOD_IDS = ["week", "sprint", "month", "custom"];

  // Short keys keep shared links readable.
  const HASH_KEYS = [
    ["q", "waiting"], ["done", "finished"], ["per", "period"], ["days", "days"], ["in", "arrivals"],
    ["more", "finishMore"], ["fewer", "fewerIn"], ["stale", "remove"], ["name", "name"],
  ];

  // Accepts "30", " 1,000 ", "2.5" and "1e3". Rejects "2,5", "0x10" and
  // "Infinity" rather than guessing what they mean.
  function parseNumber(text) {
    const s = String(text === null || text === undefined ? "" : text).trim().replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
    if (s === "") return { blank: true };
    if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return { error: true };
    const value = Number(s);
    return Number.isFinite(value) ? { value } : { error: true };
  }

  function validate(input) {
    const raw = { ...DEFAULTS, name: "", ...input };
    const errors = {};

    const periodId = PERIOD_IDS.includes(raw.period) ? raw.period : "week";
    let days = null;
    if (periodId === "custom") {
      days = check(errors, "days", raw.days, {
        blank: "Enter how many days are in your period, for example 10.",
        error: "Enter the days as a whole number, for example 10.",
        test: (n) => (Number.isInteger(n) && n >= 1 && n <= 366 ? "" : "Enter a whole number of days from 1 to 366."),
      });
    }
    // Words for messages even while the custom days are being typed.
    const p = periodId === "custom" && days === null
      ? { id: "custom", days: 1, one: "period", many: "periods", every: "a period", each: "each period" }
      : Q.period(periodId, days);

    const waiting = check(errors, "waiting", raw.waiting, {
      blank: "Enter how many items are waiting now, for example 30.",
      error: "Enter the items waiting as a number, for example 30.",
      test: (n) => (n < 0 ? "Items waiting can't be negative." : !Number.isInteger(n) ? "Enter a whole number of items, for example 30." : tooBig(n)),
    });

    const finished = check(errors, "finished", raw.finished, {
      blank: `Enter how many items are finished in a typical ${p.one}, for example 10.`,
      error: "Enter the items finished as a number, for example 10.",
      test: (n) => (n < 0 ? "Items finished can't be negative."
        : n === 0 ? `If nothing is finished, the queue never moves and the wait never ends. Enter the average for a typical ${p.one}, even if it's small, like 0.5.`
          : tooBig(n)),
    });

    const arrivals = check(errors, "arrivals", raw.arrivals, {
      blank: null, // optional: blank means "I don't know"
      error: "Enter the new items as a number, for example 12, or leave it blank.",
      test: (n) => (n < 0 ? "New items arriving can't be negative. Leave it blank if you don't know." : tooBig(n)),
    });

    const percent = (max) => ({
      blank: 0,
      error: `Enter a percentage from 0 to ${max}.`,
      test: (n) => (n >= 0 && n <= max ? "" : `Enter a percentage from 0 to ${max}.`),
    });
    const finishMore = check(errors, "finishMore", stripPercent(raw.finishMore), percent(500));
    const fewerIn = check(errors, "fewerIn", stripPercent(raw.fewerIn), percent(100));
    let remove = check(errors, "remove", raw.remove, {
      blank: 0,
      error: "Enter a whole number of items, 0 or more.",
      test: (n) => (Number.isInteger(n) && n >= 0 ? tooBig(n) : "Enter a whole number of items, 0 or more."),
    });
    // You can't remove more than is there. The slider stops at the queue size
    // anyway, so a typed number past it quietly means "all of them".
    if (remove !== null && waiting !== null) remove = Math.min(remove, waiting);

    const name = String(raw.name || "").replace(/\s+/g, " ").trim().slice(0, NAME_LENGTH);
    const empty = blank(raw.waiting) && blank(raw.finished);
    const ok = Object.keys(errors).length === 0;
    // A mistake in a what-if field shouldn't hide the main answer, so the
    // queue is ready as soon as its own fields are fine, and a lever with a
    // problem counts as no change.
    const queueOk = !["waiting", "finished", "arrivals", "days"].some((f) => errors[f]);
    const levers = { finishMore: finishMore || 0, fewerIn: fewerIn || 0, remove: remove || 0 };
    return {
      ok,
      empty,
      errors,
      period: p,
      values: { name, periodId, days, waiting, finished, arrivals, finishMore, fewerIn, remove },
      queue: queueOk ? { waiting, finished, arrivals } : null,
      levers,
    };
  }

  function toHash(raw) {
    const params = new URLSearchParams();
    for (const [key, field] of HASH_KEYS) {
      let value = String(raw[field] === null || raw[field] === undefined ? "" : raw[field]).trim();
      if (field === "name") value = value.replace(/\s+/g, " ").slice(0, NAME_LENGTH);
      if (value === "") continue;
      if (field === "days" && raw.period !== "custom") continue;
      if (field === "name" && value === DEFAULT_NAME) continue;
      if (["finishMore", "fewerIn", "remove"].includes(field) && parseNumber(stripPercent(value)).value === 0) continue;
      params.set(key, value);
    }
    return `#${params.toString()}`;
  }

  // Ignores hashes that aren't ours (like #how-it-works) and keys it doesn't
  // know, and cuts long values short, because a link can come from anyone.
  function fromHash(hash) {
    const text = String(hash || "").replace(/^#/, "");
    if (!text) return null;
    const params = new URLSearchParams(text);
    const sample = params.get("sample");
    if (sample !== null) return { sample: sample.slice(0, 40) };
    const raw = { ...DEFAULTS, waiting: "", finished: "", arrivals: "" };
    let found = false;
    for (const [key, field] of HASH_KEYS) {
      if (!params.has(key)) continue;
      raw[field] = params.get(key).slice(0, field === "name" ? NAME_LENGTH : 30);
      found = true;
    }
    if (!found) return null;
    if (!PERIOD_IDS.includes(raw.period)) raw.period = "week";
    return { raw };
  }

  // ---------------------------------------------------------------------------

  // Returns the number, or null with a message in errors. rules.blank is the
  // message for a blank required field, or the value to use when optional.
  function check(errors, field, text, rules) {
    const parsed = parseNumber(text);
    if (parsed.blank) {
      if (typeof rules.blank === "string") {
        errors[field] = rules.blank;
        return null;
      }
      return rules.blank;
    }
    if (parsed.error) {
      errors[field] = rules.error;
      return null;
    }
    const problem = rules.test(parsed.value);
    if (problem) {
      errors[field] = problem;
      return null;
    }
    return parsed.value;
  }

  function tooBig(n) {
    return n > LIMIT ? "That's more than this calculator can sensibly work with. Enter a number under 1 billion." : "";
  }

  function stripPercent(text) {
    return String(text === null || text === undefined ? "" : text).replace(/%\s*$/, "");
  }

  function blank(text) {
    return String(text === null || text === undefined ? "" : text).trim() === "";
  }

  return { DEFAULT_NAME, DEFAULTS, LIMIT, parseNumber, validate, toHash, fromHash };
});
