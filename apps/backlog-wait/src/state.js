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
 * Saved work. The form is also kept in this browser's localStorage, so a
 * refresh, or opening the page again later, doesn't lose it. Storage can be
 * missing, full or blocked, so every call is wrapped and a failure only means
 * nothing is saved. The storage object is passed in, so tests can fake it.
 *   STORAGE_KEY, EMPTY, DEFAULT_SAMPLE
 *   serialize(raw)        '{"version":1,"raw":{...}}'
 *   parseSaved(text)      raw | null when the text isn't saved work from this version
 *   loadSaved(storage)    raw | null; removes saved data it can't use
 *   save(storage, raw)    true when saved
 *   isBlank(raw)          true when there's nothing worth saying "welcome back" for
 *   startState(hash, storage, samples, options)
 *                         { source, raw, note } for opening the page. A link
 *                         wins, then saved work, then the example. source is
 *                         "link", "sample", "saved", "example" or "empty";
 *                         note is "example", "restored" or null. With
 *                         options.blankWhenDamaged, saved work that can't be
 *                         read opens a blank form instead of the example:
 *                         source "damaged", note "damaged".
 *   BACKUP_KEY, backupWork(storage)
 *                         copies non-blank saved work to BACKUP_KEY and
 *                         returns it, before a sample or link replaces it
 *   convertPeriod(raw, periodId)
 *                         { raw, changes, from, to, unknown }: the form with a
 *                         new period and its rates converted to keep their
 *                         meaning (10 a week becomes 20 a sprint)
 *
 * Projects, sharing and comments (see ../shared/workspace.js). The key
 * belongs to the page's project; "My work" and Node use the key above.
 *   workFrom(value)       raw | null: saved work that's already been read, as
 *                         stored or as a share link or project file carries it
 *   workInfo(raw)         { title, summary } for My workspace
 *   commentItems(raw)     the queue figures a comment can be about:
 *                         [{ id, label, field }]
 *   pack(saved)           { title, markdown } for the project pack, or null
 *
 * Runs in the browser (window.BacklogWait) and in Node (require).
 */
(function (root, factory) {
  // The project pack's wording comes from explain.js, which the page loads
  // before this file.
  const deps = typeof module === "object" && module.exports ? { ...require("./queue.js"), ...require("./explain.js") } : root.BacklogWait;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BacklogWait = Object.assign(root.BacklogWait || {}, api);
})(typeof self !== "undefined" ? self : this, function (Q) {
  "use strict";

  const DEFAULT_NAME = "stories waiting for sign-off";
  // The worked example from the About section. A link that leaves out the
  // name, period or what-if changes falls back to these.
  const DEFAULTS = Object.freeze({
    name: DEFAULT_NAME, waiting: "30", finished: "10", period: "week", days: "",
    arrivals: "", finishMore: "0", fewerIn: "0", remove: "0",
  });
  // Beyond a billion the answers stop meaning anything for a backlog.
  const LIMIT = 1e9;
  const NAME_LENGTH = 80;
  const PERIOD_IDS = ["week", "sprint", "month", "custom"];

  // What Start over leaves: every field blank, ready for your own numbers.
  const EMPTY = Object.freeze({
    name: "", waiting: "", finished: "", period: "week", days: "",
    arrivals: "", finishMore: "0", fewerIn: "0", remove: "0",
  });
  const FIELDS = Object.keys(EMPTY);
  // The sample a first visit opens with, so there are results straight away.
  const DEFAULT_SAMPLE = "sign-off";
  // On a tool page the key belongs to the page's project (../shared/workspace.js
  // loads first); "My work" and Node use the key the tool has always used.
  const STORAGE_KEY = typeof AvinashWorkspace !== "undefined" ? AvinashWorkspace.key("backlog-wait") : "avinashba.backlog-wait.v1";
  // Saved work from before a sample or a link became the user's work.
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const STORAGE_VERSION = 1;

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
      // A link without a name opens with the default name, so a blank name
      // is kept as "name=". Otherwise a refresh after Start over would fill
      // in a name nobody typed.
      if (value === "" && field !== "name") continue;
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
  // Saved work

  function serialize(raw) {
    const values = {};
    for (const f of FIELDS) values[f] = String(raw[f] === null || raw[f] === undefined ? "" : raw[f]);
    return JSON.stringify({ version: STORAGE_VERSION, raw: values });
  }

  // Anything that isn't exactly what serialize() writes is ignored: another
  // version, broken JSON, or a field that's missing or not text.
  function parseSaved(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      return null;
    }
    return workFrom(data);
  }

  // The same check for saved work that's already been read: what's stored,
  // or what a share link or project file carries.
  function workFrom(data) {
    if (!data || typeof data !== "object" || data.version !== STORAGE_VERSION) return null;
    const values = data.raw;
    if (!values || typeof values !== "object" || Array.isArray(values)) return null;
    const raw = {};
    for (const f of FIELDS) {
      if (typeof values[f] !== "string") return null;
      raw[f] = values[f].slice(0, f === "name" ? NAME_LENGTH : 30);
    }
    if (!PERIOD_IDS.includes(raw.period)) return null;
    return raw;
  }

  function loadSaved(storage) {
    let text;
    try {
      text = storage.getItem(STORAGE_KEY);
    } catch (err) {
      return null;
    }
    if (text === null || text === undefined) return null;
    const raw = parseSaved(text);
    if (!raw) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (err) {
        /* nothing more to do */
      }
    }
    return raw;
  }

  function save(storage, raw) {
    try {
      storage.setItem(STORAGE_KEY, serialize(raw));
      return true;
    } catch (err) {
      return false;
    }
  }

  // No name and no numbers: the state Start over leaves. The period alone
  // isn't worth a "your work is back" note.
  function isBlank(raw) {
    const zero = (text) => blank(text) || parseNumber(stripPercent(text)).value === 0;
    return ["name", "waiting", "finished", "days", "arrivals"].every((f) => blank(raw[f]))
      && ["finishMore", "fewerIn", "remove"].every((f) => zero(raw[f]));
  }

  // What the page shows when it opens. A link that carries numbers or names a
  // sample wins over everything. Without one, saved work comes back. A first
  // visit gets the example sample, so there are results straight away.
  function startState(hash, storage, samples, options) {
    const list = Array.isArray(samples) ? samples : [];
    const link = fromHash(hash);
    if (link && link.raw) return { source: "link", raw: link.raw, note: null };
    if (link && link.sample !== undefined) {
      const sample = list.find((s) => s.id === link.sample);
      if (sample) return { source: "sample", raw: { ...sample.raw }, note: null };
    }
    const text = rawSaved(storage);
    const saved = loadSaved(storage);
    if (saved) return { source: "saved", raw: saved, note: isBlank(saved) ? null : "restored" };
    if (options && options.blankWhenDamaged && text !== null && text.trim() !== "") return { source: "damaged", raw: { ...EMPTY }, note: "damaged" };
    const example = list.find((s) => s.id === DEFAULT_SAMPLE) || list[0];
    if (example) return { source: "example", raw: { ...example.raw }, note: "example" };
    return { source: "empty", raw: { ...EMPTY }, note: null };
  }

  // What's saved under the key, as text, or null when nothing is.
  function rawSaved(storage) {
    try {
      const text = storage.getItem(STORAGE_KEY);
      return typeof text === "string" ? text : null;
    } catch (err) {
      return null;
    }
  }

  // Copies non-blank saved work to the backup key, so a sample or a link that
  // becomes someone's work never loses what they had saved before. Returns
  // that saved work, or null when there's none. Never throws.
  function backupWork(storage) {
    const saved = loadSaved(storage);
    if (!saved || isBlank(saved)) return null;
    try {
      storage.setItem(BACKUP_KEY, serialize(saved));
    } catch (err) {
      /* the Undo step still has it */
    }
    return saved;
  }

  // ---------------------------------------------------------------------------
  // Changing the period

  // Days in the period the form describes, or null while custom days aren't
  // a whole number from 1 to 366.
  function periodDays(periodId, daysText) {
    if (periodId !== "custom") return Q.period(PERIOD_IDS.includes(periodId) ? periodId : "week").days;
    const n = parseNumber(daysText).value;
    return Number.isInteger(n) && n >= 1 && n <= 366 ? n : null;
  }

  // The rates are "per period", so a new period changes what they mean: 10
  // finished a week is 20 finished a two-week sprint. Returns the form with
  // the new period and the rates converted to keep their meaning:
  //   { raw, changes: [{ field, from, to }], from: period, to: period, unknown }
  // A switch to custom days with no days set yet starts from the old
  // period's length (7, 14 or 30 days). unknown is true when there were rates
  // but the old or new length isn't known, so nothing could be converted.
  function convertPeriod(input, toId) {
    const raw = { ...EMPTY, ...input };
    const to = PERIOD_IDS.includes(toId) ? toId : "week";
    const out = { ...raw, period: to };
    const fromDays = periodDays(raw.period, raw.days);
    if (to === "custom" && periodDays("custom", out.days) === null && fromDays !== null) out.days = String(Math.round(fromDays));
    const toDays = periodDays(to, out.days);
    const words = (id, days) => (id === "custom" && days === null ? null : Q.period(id, days));
    const result = { raw: out, changes: [], from: words(raw.period, fromDays), to: words(to, toDays), unknown: false };
    const rates = ["finished", "arrivals"].filter((f) => parseNumber(raw[f]).value !== undefined);
    if (!rates.length || fromDays === toDays) return result;
    if (fromDays === null || toDays === null) {
      result.unknown = true;
      return result;
    }
    for (const f of rates) {
      const value = parseNumber(raw[f]).value;
      const next = roundRate((value * toDays) / fromDays);
      out[f] = next;
      result.changes.push({ field: f, from: String(raw[f]).trim(), to: next });
    }
    return result;
  }

  // Two decimal places are plenty for an average, and keep a round trip
  // (week to month and back) on the number that was typed.
  function roundRate(n) {
    const r = Math.round(n * 100) / 100;
    if (r === 0 && n > 0) return String(Number(n.toPrecision(2)));
    return String(r);
  }

  // ---------------------------------------------------------------------------
  // Projects, sharing and comments

  // The queue's name and a short summary for My workspace:
  // "30 waiting, wait about 3 weeks, growing".
  function workInfo(input) {
    const raw = { ...EMPTY, ...(input && typeof input === "object" && !Array.isArray(input) ? input : {}) };
    const v = validate(raw);
    const title = v.values.name;
    if (isBlank(raw)) return { title, summary: "No numbers yet" };
    if (!v.queue) return { title, summary: "Not worked out yet: check the numbers" };
    const q = v.queue;
    const wait = q.waiting > 0 ? `wait ${Q.formatDuration(Q.waitPeriods(q.waiting, q.finished) * v.period.days)}` : "no wait";
    const direction = Q.trend(q).direction;
    const trend = ["growing", "shrinking", "steady"].includes(direction) ? `, ${direction}` : "";
    return { title, summary: `${Q.formatItems(q.waiting)} waiting, ${wait}${trend}` };
  }

  // The queue figures a comment can be about: the backlog, the finishes,
  // the arrivals and the forecast. field is the id of the input (or the
  // answer) to go to.
  function commentItems(input) {
    const raw = { ...EMPTY, ...(input && typeof input === "object" && !Array.isArray(input) ? input : {}) };
    const each = validate(raw).period.each;
    return [
      { id: "backlog", label: "Backlog: items waiting now", field: "waiting" },
      { id: "finishes", label: `Finishes: items finished ${each}`, field: "finished" },
      { id: "arrivals", label: `Arrivals: new items arriving ${each}`, field: "arrivals" },
      { id: "forecast", label: "Forecast: the wait for a new item", field: "answer" },
    ];
  }

  // The answer for the project pack: the wait, the sum behind it, the
  // numbers, the trend, the what-ifs and the projection table. saved is the
  // value stored for this tool (untrusted). Returns { title, markdown }, or
  // null when there's nothing to show or the wait can't be worked out.
  // Never throws.
  function pack(saved) {
    try {
      const raw = workFrom(saved);
      if (!raw || isBlank(raw)) return null;
      const v = validate(raw);
      if (!v.queue) return null;
      const { queue, period: p } = v;
      const cmp = Q.compareLevers(queue, v.levers);
      const lines = [`**${Q.headline(queue, p)}**`, "", `${Q.formula(queue, p)} It's an average, not a promise for any single item.`, ""];
      lines.push("#### The numbers", "");
      lines.push(`- Items waiting now: ${Q.formatItems(queue.waiting)}`);
      lines.push(`- Items finished: ${Q.formatRate(queue.finished)} ${p.every}`);
      lines.push(`- New items arriving: ${queue.arrivals === null ? "not given" : `${Q.formatRate(queue.arrivals)} ${p.every}`}`);
      if (!cmp.assumed) {
        const later = Q.laterPhrase(cmp.today, p);
        lines.push(`- Trend: ${Q.trendPhrase(queue, p)}`, `- Clears: ${Q.clearPhrase(queue, p)}`, `- ${later.label}: ${later.value}, ${later.detail.charAt(0).toLowerCase()}${later.detail.slice(1)}`);
      }
      lines.push("");
      if (cmp.changed) {
        const n = cmp.today.points.length - 1;
        lines.push("#### What if we", "");
        for (const one of cmp.single) lines.push(`- ${Q.leverLabel(one.id, one.amount, p)}`);
        lines.push("", `All together: a wait of ${Q.waitWord(cmp.together.waitNow, p)} now and ${Q.waitWord(cmp.together.waitLater, p)} after ${Q.span(n, p)}. ${Q.bestSentence(cmp, p)}`, "");
        if (cmp.assumed) lines.push("_No arrival rate was given, so this assumes as many items arrive as are finished._", "");
      }
      if (!cmp.assumed) {
        const t = Q.projectionRows(cmp, p);
        lines.push("#### The next " + Q.span(Q.HORIZON, p), "", t.caption, "");
        lines.push(`| ${t.head.join(" | ")} |`, `| ${t.head.map(() => "---").join(" | ")} |`);
        for (const r of t.rows) lines.push(`| ${r.join(" | ")} |`);
        lines.push("");
      }
      return { title: v.values.name, markdown: lines.join("\n").replace(/\n+$/, "\n") };
    } catch (err) {
      return null;
    }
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

  return {
    DEFAULT_NAME, DEFAULTS, LIMIT, parseNumber, validate, toHash, fromHash,
    STORAGE_KEY, BACKUP_KEY, EMPTY, DEFAULT_SAMPLE, serialize, parseSaved, loadSaved, save, isBlank, startState, backupWork,
    periodDays, convertPeriod,
    workFrom, workInfo, commentItems, pack,
  };
});
