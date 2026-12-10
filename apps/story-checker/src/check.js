/*
 * The checks. Turns parsed stories into findings, an INVEST summary and a
 * verdict. The word lists live in rules.js; this file holds the logic that
 * uses them. These are rules, not AI: the same text always gets the same
 * result.
 *
 * checkText(text) returns
 *   { stories: [Result], summary, message }
 *
 * checkStory(story) returns a Result for one story from parse.js:
 *   story      the parsed story
 *   verdict    { key, label }. key is "ready" (nothing flagged), "work"
 *              (only things worth a look) or "rework" (at least one problem).
 *   findings   [{ id, severity, title, reason, suggestion, where }], problems
 *              first, then worth a look, then good. severity is "problem",
 *              "look" or "good". where lists the places it was found, such
 *              as ["the story", "criterion 2"]. Good findings have no
 *              suggestion.
 *   counts     { problem, look, good }
 *   invest     [{ letter, name, ok, reason }] for Independent, Negotiable,
 *              Valuable, Estimable, Small and Testable
 *   marks      words to highlight, as { start, end, kind, label }:
 *                narrative  offsets into story.narrative.text
 *                criteria   one list per criterion, one list per line
 *                notes      one list per note
 *              kind is "vague" (vague or hard to test), "design" (the goal
 *              names a design), "split" (joins two goals) or "dependency".
 *
 * summary is { stories, ready, work, rework, problems, looks }.
 * summaryLine(summary) turns it into a sentence for the page.
 * displayTitle(story) is the title to show, made from the goal if there's none.
 * keyedTitle(story) is that title with the story's issue key in front
 * ("S-1 Start a return"), unless the title already starts with it.
 * summaryText(summary) is a short count for the list of projects:
 * "4 stories: 1 ready, 2 need work, 1 needs rework" (at most 60 characters).
 * commentItems(stories) lists what a comment can be about, one per story:
 * [{ id, label }], with the issue key as the id when the story has one.
 * storyForItem(stories, id) is the story a comment id points at, or null.
 * pieces(text, marks) splits text into [{ text, mark }] for highlighting.
 * placeLines(story, place) gives the lines a finding's place ("the story",
 * "criterion 2", "the criteria" or "the notes") covers in the pasted text,
 * as { first, last } counting from 1, or null.
 * textRange(text, lines) turns those lines into { start, end } offsets in
 * the text, for selecting them in the text box.
 */
(function (root, factory) {
  const deps = typeof module === "object" && module.exports
    ? Object.assign({}, require("./rules.js"), require("./parse.js"))
    : root.StoryChecker;
  const api = factory(deps);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryChecker = Object.assign(root.StoryChecker || {}, api);
})(typeof self !== "undefined" ? self : this, function (S) {
  "use strict";

  const R = S.RULES;
  const VERDICTS = { ready: "Ready for refinement", work: "Needs a little work", rework: "Needs rework" };
  const ORDER = { problem: 0, look: 1, good: 2 };
  const NONE = /^(?:none|n\/?a|no|nil|nothing|-+|—)\.?$/i;

  // Compile the word lists once.
  const VAGUE = R.VAGUE.map((g) => Object.assign({}, g, { severity: g.severity || "look", match: terms(g.words, g.except) }));
  const DESIGN = terms(R.DESIGN_WORDS);
  const UNHAPPY = terms(R.UNHAPPY_WORDS);
  const RESULT = terms(R.RESULT_WORDS);
  const FILLER = new Set(R.FILLER_WORDS);
  const DEPENDENCIES = R.DEPENDENCIES.map((d) => ({ label: d.label, re: new RegExp(d.pattern.source, d.pattern.flags.replace("g", "") + "g") }));
  // "and change", "or export", "and also cancel", "and I want to share"
  const SPLIT = new RegExp(
    `(?<!\\w)(and|or|as\\s+well\\s+as|plus|&)\\s+(?:(?:also|then|to|be\\s+able\\s+to|i\\s+(?:also\\s+)?(?:want|need|can)(?:\\s+to)?)\\s+)*(?:${R.ACTION_VERBS.map(escape).join("|")})\\b`,
    "gi");
  const SECOND_GOAL = /\b(?:i|we)\s+(?:also\s+)?(?:want|need|would\s+like)\b/gi;

  function checkText(text) {
    const parsed = S.parseStories(text);
    const stories = parsed.stories.map(checkStory);
    const summary = { stories: stories.length, ready: 0, work: 0, rework: 0, problems: 0, looks: 0 };
    for (const r of stories) {
      summary[r.verdict.key]++;
      summary.problems += r.counts.problem;
      summary.looks += r.counts.look;
    }
    return { stories, summary, message: parsed.message };
  }

  function checkStory(story) {
    const ctx = {
      story,
      findings: [],
      flags: {},
      marks: {
        narrative: [],
        criteria: story.criteria.map((c) => c.lines.map(() => [])),
        notes: story.notes.map(() => []),
      },
    };
    // Vague words are marked first, so they win when two marks overlap.
    checkShape(ctx);
    checkVague(ctx);
    checkDependencies(ctx);
    checkDesign(ctx);
    checkSize(ctx);
    checkCriteria(ctx);

    const findings = ctx.findings.map((f, i) => [f, i]).sort((a, b) => ORDER[a[0].severity] - ORDER[b[0].severity] || a[1] - b[1]).map(([f]) => f);
    const counts = { problem: 0, look: 0, good: 0 };
    for (const f of findings) counts[f.severity]++;
    const key = counts.problem ? "rework" : counts.look ? "work" : "ready";
    const byStart = (list) => list.sort((a, b) => a.start - b.start);
    byStart(ctx.marks.narrative);
    ctx.marks.criteria.forEach((c) => c.forEach(byStart));
    ctx.marks.notes.forEach(byStart);
    return { story, verdict: { key, label: VERDICTS[key] }, findings, counts, invest: invest(ctx), marks: ctx.marks };
  }

  // ---------------------------------------------------------------------------
  // Story shape: As a <role>, I want <goal>, so that <benefit>

  function checkShape(ctx) {
    const { role, goal, benefit } = ctx.story.narrative;
    const f = ctx.flags;
    const here = ["the story"];
    if (!role) {
      f.noRole = true;
      add(ctx, "problem", "no-role", "No role",
        'There\'s no "As a …" part, so it isn\'t clear who this story is for.',
        'Start with who needs it, for example "As a returning shopper, …".', here);
    } else {
      const key = role.text.toLowerCase().replace(/^(?:a|an|the)\s+/, "").replace(/\s+/g, " ");
      if (Object.prototype.hasOwnProperty.call(R.GENERIC_ROLES, key)) {
        f.genericRole = true;
        add(ctx, "look", "generic-role", `Generic role: "${role.text}"`,
          `"${role.text}" could be almost anyone. A specific role tells the team whose problem they're solving and helps them picture real situations.`,
          `Name the kind of person and their situation, for example "${R.GENERIC_ROLES[key]}".`, here);
      }
    }
    if (!goal) {
      f.noGoal = true;
      add(ctx, "problem", "no-goal", "No goal",
        'There\'s no "I want …" part, so the story doesn\'t say what the person needs.',
        'Add "I want …" and what they need to do, for example "I want to save an item for later".', here);
    }
    if (!benefit) {
      f.noBenefit = true;
      add(ctx, "look", "no-benefit", 'No "so that"',
        "The story doesn't say why this matters, so the team can't weigh it against other work or look for a simpler way to get the same value.",
        'Add "so that …" with what the person gets out of it, for example "so that I can buy it another time".', here);
    } else if (goal && repeats(goal.text, benefit.text)) {
      f.repeats = true;
      add(ctx, "look", "benefit-repeats-goal", 'The "so that" doesn\'t add a reason',
        "It repeats the goal, or says nothing new, instead of saying why the person wants this.",
        'Ask "why?" once more and write that answer after "so that", for example the time saved or the mistake avoided.', here);
    }
    if (role && goal && benefit && !f.genericRole && !f.repeats) {
      add(ctx, "good", "shape-ok", "Says who, what and why",
        "The story names a specific role, what they want and why it matters to them.", "", here);
    }
  }

  // True when the "so that" has no words of its own beyond the goal's.
  function repeats(goal, benefit) {
    const why = contentWords(benefit);
    if (!why.size) return true;
    const what = contentWords(goal);
    let same = 0;
    for (const w of why) if (what.has(w)) same++;
    return same / why.size >= 0.6;
  }

  function contentWords(text) {
    const words = text.toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}']+/gu) || [];
    return new Set(words.filter((w) => !FILLER.has(w)).map(stem));
  }

  // A rough stem, good enough to match "orders" with "order" and "saved" with "save".
  function stem(word) {
    let w = word;
    if (w.length > 4) w = w.replace(/ies$/, "y").replace(/(?:ing|ed|es|s)$/, "");
    return w.length > 3 ? w.replace(/e$/, "") : w;
  }

  // ---------------------------------------------------------------------------
  // Vague and untestable words, anywhere in the story, criteria or notes

  function checkVague(ctx) {
    const s = ctx.story;
    const found = new Map();
    const scan = (text, marks, place) => {
      for (const g of VAGUE) {
        for (const m of find(text, g.match)) {
          addMark(marks, { start: m.start, end: m.end, kind: "vague", label: g.title });
          if (!found.has(g.id)) found.set(g.id, { words: new Map(), where: [] });
          const entry = found.get(g.id);
          const key = m.text.toLowerCase().replace(/\s+/g, " ");
          if (!entry.words.has(key)) entry.words.set(key, m.text.replace(/\s+/g, " "));
          if (!entry.where.includes(place)) entry.where.push(place);
        }
      }
    };
    scan(s.narrative.text, ctx.marks.narrative, "the story");
    s.criteria.forEach((c, i) => c.lines.forEach((l, j) => scan(l.text, ctx.marks.criteria[i][j], `criterion ${c.number}`)));
    s.notes.forEach((n, i) => scan(n.text, ctx.marks.notes[i], "the notes"));

    for (const g of VAGUE) {
      const entry = found.get(g.id);
      if (!entry) continue;
      add(ctx, g.severity, `vague-${g.id}`, `${g.title}: ${quoteList([...entry.words.values()])}`, g.why, g.suggest, entry.where);
      if (entry.where.some((w) => w.startsWith("criterion"))) ctx.flags.vagueInCriteria = true;
      if (g.id === "open") ctx.flags.undecided = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Dependencies on other work

  function checkDependencies(ctx) {
    const s = ctx.story;
    const where = [];
    const phrases = [];
    const note = (place, phrase) => {
      if (!where.includes(place)) where.push(place);
      if (!phrases.includes(phrase)) phrases.push(phrase);
    };
    const scan = (text, marks, place) => {
      for (const d of DEPENDENCIES) {
        for (const m of text.matchAll(d.re)) {
          addMark(marks, { start: m.index, end: m.index + m[0].length, kind: "dependency", label: d.label });
          // Quote the whole clause, "depends on the payment story", not just "depends on".
          note(place, text.slice(m.index).match(/^[^.;,()]*/)[0].replace(/\s+/g, " ").trim());
        }
      }
    };
    scan(s.narrative.text, ctx.marks.narrative, "the story");
    s.criteria.forEach((c, i) => c.lines.forEach((l, j) => scan(l.text, ctx.marks.criteria[i][j], `criterion ${c.number}`)));
    s.notes.forEach((n, i) => {
      if (NONE.test(n.text)) return;
      scan(n.text, ctx.marks.notes[i], "the notes");
      // Anything listed under a "Dependencies:" heading counts, whatever the wording.
      if (/^depend/i.test(n.heading)) note("the notes", `${n.heading}: ${n.text}`);
    });
    if (!where.length) return;
    ctx.flags.dependency = true;
    add(ctx, "look", "dependency", "Depends on other work",
      `It says ${quoteList(phrases.map(shorten))}, so it can't be planned or released on its own.`,
      "Agree the order in refinement, or split out a part that can go first without the other work.", where);
  }

  // ---------------------------------------------------------------------------
  // Solution instead of need: screen or technology words in the goal

  function checkDesign(ctx) {
    const goal = ctx.story.narrative.goal;
    if (!goal) return;
    const words = [];
    for (const m of find(goal.text, DESIGN)) {
      addMark(ctx.marks.narrative, { start: goal.start + m.start, end: goal.start + m.end, kind: "design", label: "Describes a design" });
      if (!words.includes(m.text.toLowerCase())) words.push(m.text.toLowerCase());
    }
    if (!words.length) return;
    ctx.flags.design = true;
    add(ctx, "look", "design-in-goal", `Describes a design: ${quoteList(words)}`,
      "The goal names part of the screen or the technology. That settles the design before the team has talked about it, and it can hide the real need.",
      'Describe the need and leave the design open, for example "save an item for later" instead of "click a Save button".', ["the story"]);
  }

  // ---------------------------------------------------------------------------
  // Too big: two goals, many criteria, a long story sentence

  function checkSize(ctx) {
    const s = ctx.story;
    const goal = s.narrative.goal;
    const f = ctx.flags;
    if (goal) {
      const joins = [];
      const ranges = [];
      for (const m of goal.text.matchAll(SPLIT)) {
        addMark(ctx.marks.narrative, { start: goal.start + m.index, end: goal.start + m.index + m[1].length, kind: "split", label: "May join two goals" });
        joins.push(m[0]);
        ranges.push([m.index, m.index + m[0].length]);
      }
      for (const m of goal.text.matchAll(SECOND_GOAL)) {
        if (ranges.some(([a, b]) => m.index >= a && m.index < b)) continue;
        addMark(ctx.marks.narrative, { start: goal.start + m.index, end: goal.start + m.index + m[0].length, kind: "split", label: "May join two goals" });
        joins.push(m[0]);
      }
      if (joins.length) {
        f.split = true;
        add(ctx, "look", "two-goals", "Might be two stories",
          `The goal joins two things (${quoteList(joins.map((j) => j.replace(/\s+/g, " ")))}). Each part could probably be built, tested and released on its own.`,
          "Try one story for each action. If both really must ship together, keep them together and say why.", ["the story"]);
      }
    }
    if (s.criteria.length > R.LIMITS.maxCriteria) {
      f.manyCriteria = true;
      add(ctx, "look", "many-criteria", `${s.criteria.length} acceptance criteria`,
        `That's more than ${R.LIMITS.maxCriteria}. A story with this many criteria is often more than one story, and it's hard to finish in one go.`,
        "Look for criteria that belong together, such as one set for each action or each rule, and split the story along those lines.", ["the criteria"]);
    }
    const words = (s.narrative.text.match(/\S+/g) || []).length;
    if (words > R.LIMITS.maxStoryWords) {
      f.long = true;
      add(ctx, "look", "long-story", "Long story sentence",
        `The story sentence has ${words} words. Long sentences usually carry detail that belongs in the criteria, or more than one need.`,
        "Keep the sentence to who, what and why, and move the details into acceptance criteria.", ["the story"]);
    }
  }

  // ---------------------------------------------------------------------------
  // Acceptance criteria

  function checkCriteria(ctx) {
    const s = ctx.story;
    const list = s.criteria;
    const f = ctx.flags;
    if (!list.length) {
      f.noCriteria = true;
      add(ctx, "problem", "no-criteria", "No acceptance criteria",
        "Acceptance criteria are the conditions that must be true for the story to be done. Without them, the team can't tell when it's finished, and testers have nothing to check.",
        "Add 3 to 6 short criteria that each describe a result someone could check, including what happens when something goes wrong.", ["the story"]);
      return;
    }

    const noThen = list.filter((c) => c.style === "gwt" && (c.gwt.given || c.gwt.when) && !c.gwt.then);
    if (noThen.length) {
      f.gwtIncomplete = true;
      add(ctx, "problem", "gwt-no-then", `No "Then" in ${numbers(noThen)}`,
        'Given/When/Then describes a starting point (Given), an action (When) and the expected result (Then). Without a "Then", the scenario doesn\'t say what should happen.',
        'Add a "Then" line with a result someone could see or check, for example "Then I see a message that my card has expired".', places(noThen));
    }

    const noResult = list.filter((c) => !noThen.includes(c) && !hasResult(c.outcome));
    if (noResult.length) {
      f.noResult = true;
      add(ctx, "look", "no-result", `No result to check in ${numbers(noResult)}`,
        "A criterion should describe something you could see or check when the story is done. This reads more like a goal or a note.",
        'Say what happens or what someone sees, for example "the basket shows the new total".', places(noResult));
    }

    // Prefer a complete criterion as the example of an unhappy path.
    const unhappyIn = (c) => find(c.text, UNHAPPY).length > 0;
    const unhappy = list.find((c) => unhappyIn(c) && !noThen.includes(c)) || list.find(unhappyIn);
    const unhappyHeading = s.headings.find((h) => find(h, UNHAPPY).length);
    if (!unhappy && !unhappyHeading) {
      f.noUnhappy = true;
      add(ctx, "look", "no-unhappy", "No unhappy path",
        'Every criterion describes things going right. The "unhappy path" is what happens when something goes wrong, and it\'s where many bugs hide.',
        "Add at least one criterion for when something goes wrong, for example what the person sees when a detail is missing or wrong, when they aren't allowed to do it, or when another system doesn't respond.", ["the criteria"]);
    } else {
      add(ctx, "good", "unhappy-ok", "Covers an unhappy path",
        unhappy ? `Criterion ${unhappy.number} covers a case where something goes wrong.` : `The criteria have a section called "${unhappyHeading}".`, "",
        unhappy ? [`criterion ${unhappy.number}`] : ["the criteria"]);
    }

    if (!noThen.length && !noResult.length && !f.vagueInCriteria && list.length <= R.LIMITS.maxCriteria) {
      const gwt = list.every((c) => c.style === "gwt");
      add(ctx, "good", "criteria-ok", `${list.length} acceptance ${list.length === 1 ? "criterion" : "criteria"} you can test`,
        gwt ? 'Each scenario says what should happen in its "Then".' : "Each one describes a result someone could see or check.", "", ["the criteria"]);
    }
  }

  function hasResult(text) {
    return find(text, RESULT).length > 0 || /\d/.test(text) || /["“][^"”]+["”]/.test(text);
  }

  // ---------------------------------------------------------------------------
  // INVEST

  function invest(ctx) {
    const f = ctx.flags;
    const n = ctx.story.criteria.length;
    const item = (letter, name, ok, okReason, lookReason) => ({ letter, name, ok, reason: ok ? okReason : lookReason });
    return [
      item("I", "Independent", !f.dependency,
        "No dependencies mentioned. Ask the team about hidden ones.",
        "It mentions other work it depends on."),
      item("N", "Negotiable", !f.design,
        "Leaves the design open for the team to discuss.",
        "The goal already names a design."),
      item("V", "Valuable", !(f.noRole || f.noBenefit || f.genericRole || f.repeats),
        "Says who benefits and why.",
        f.noRole ? "It doesn't say who benefits." : f.noBenefit ? 'No "so that", so the value isn\'t stated.' : f.repeats ? 'The "so that" doesn\'t add a reason.' : "The role is too general to picture."),
      item("E", "Estimable", !(f.undecided || f.noGoal || f.noCriteria),
        "Nothing obviously undecided. Only the team can say if they can size it.",
        f.undecided ? "Something is still to be decided." : f.noGoal ? "It doesn't say what's needed." : "With no criteria, the scope is open."),
      item("S", "Small", !(f.split || f.manyCriteria || f.long),
        "One goal and a manageable set of criteria.",
        f.split ? "The goal may hold two stories." : f.manyCriteria ? `${n} criteria is a lot for one story.` : "The story sentence is long."),
      item("T", "Testable", !(f.noCriteria || f.gwtIncomplete || f.noResult || f.vagueInCriteria),
        "Every criterion has a result you can check.",
        f.noCriteria ? "No acceptance criteria to test against." : f.gwtIncomplete ? 'A scenario has no "Then".' : f.noResult ? "Some criteria have no result to check." : "Vague or undecided words make some criteria hard to test."),
    ];
  }

  // ---------------------------------------------------------------------------
  // Text for the page and the report

  function summaryLine(sum) {
    if (!sum || !sum.stories) return "";
    const verdicts = [];
    if (sum.ready) verdicts.push(`${sum.ready} ready for refinement`);
    if (sum.work) verdicts.push(`${sum.work} ${sum.work === 1 ? "needs" : "need"} a little work`);
    if (sum.rework) verdicts.push(`${sum.rework} ${sum.rework === 1 ? "needs" : "need"} rework`);
    const head = sum.stories === 1
      ? `1 story checked: ${verdicts[0].replace(/^1 /, "")}.`
      : `${sum.stories} stories checked: ${joinAnd(verdicts)}.`;
    const flagged = [];
    if (sum.problems) flagged.push(count(sum.problems, "problem"));
    if (sum.looks) flagged.push(`${count(sum.looks, "thing")} worth a look`);
    return flagged.length ? `${head} ${capitalize(joinAnd(flagged))}${sum.stories > 1 ? " in total" : ""}.` : `${head} Nothing flagged.`;
  }

  function displayTitle(story) {
    if (story.title) return story.title;
    const from = story.narrative.goal ? story.narrative.goal.text : story.narrative.text;
    if (!from) return `Story ${story.number}`;
    const short = from.length > 70 ? `${from.slice(0, 67).replace(/\s+\S*$/, "")}…` : from;
    return capitalize(short);
  }

  function keyedTitle(story) {
    const title = displayTitle(story);
    const key = story.key || "";
    if (!key || title === key || title.startsWith(`${key} `) || title.startsWith(`${key}:`)) return title;
    return `${key} ${title}`;
  }

  function summaryText(sum) {
    if (!sum || !sum.stories) return "";
    const parts = [];
    if (sum.ready) parts.push(`${sum.ready} ready`);
    if (sum.work) parts.push(`${sum.work} ${sum.work === 1 ? "needs" : "need"} work`);
    if (sum.rework) parts.push(`${sum.rework} ${sum.rework === 1 ? "needs" : "need"} rework`);
    const head = `${sum.stories} ${sum.stories === 1 ? "story" : "stories"}`;
    let text = `${head}: ${parts.join(", ")}`;
    while (text.length > 60 && parts.length > 1) {
      parts.pop();
      text = `${head}: ${parts.join(", ")}`;
    }
    return text;
  }

  // A story's id for comments: its issue key, so a comment stays with it
  // when stories are added above it; "story-<n>" when it has none, or when
  // another story above has the same key.
  function commentItems(stories) {
    const seen = new Set();
    return (stories || []).map((s) => {
      const key = s.key || "";
      const id = key && !seen.has(key) ? key : `story-${s.number}`;
      if (key) seen.add(key);
      return { id, label: keyedTitle(s) };
    });
  }

  function storyForItem(stories, id) {
    const list = commentItems(stories);
    const at = list.findIndex((it) => it.id === id);
    return at < 0 ? null : stories[at];
  }

  function pieces(text, marks) {
    const out = [];
    let at = 0;
    for (const m of [...marks].sort((a, b) => a.start - b.start)) {
      if (m.start < at) continue;
      if (m.start > at) out.push({ text: text.slice(at, m.start), mark: null });
      out.push({ text: text.slice(m.start, m.end), mark: m });
      at = m.end;
    }
    if (at < text.length) out.push({ text: text.slice(at), mark: null });
    return out;
  }

  // ---------------------------------------------------------------------------
  // Where a finding is, so the page can take you to it

  function placeLines(story, place) {
    const at = story && story.at;
    if (!at) return null;
    const span = (list) => (list.length ? { first: Math.min(...list.map((x) => x.first)), last: Math.max(...list.map((x) => x.last)) } : null);
    const p = String(place || "");
    if (p === "the story") return at.narrative || { first: at.first, last: at.first };
    if (p === "the criteria") return span(at.criteria);
    if (p === "the notes") return span(at.notes);
    const n = /^criterion (\d+)$/.exec(p);
    if (n) return at.criteria[Number(n[1]) - 1] || null;
    return null;
  }

  function textRange(text, lines) {
    if (!lines) return null;
    const all = String(text == null ? "" : text).split("\n");
    if (lines.first < 1 || lines.first > all.length) return null;
    const last = Math.min(Math.max(lines.last, lines.first), all.length);
    let start = 0;
    for (let i = 0; i < lines.first - 1; i++) start += all[i].length + 1;
    let end = start;
    for (let i = lines.first - 1; i < last; i++) end += all[i].length + (i < last - 1 ? 1 : 0);
    // A Windows line ending stays out of the selection.
    if (end > start && all[last - 1].endsWith("\r")) end--;
    return { start, end };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function add(ctx, severity, id, title, reason, suggestion, where) {
    ctx.findings.push({ id, severity, title, reason, suggestion, where: where || [] });
  }

  // Keeps marks from overlapping: the first one added wins.
  function addMark(list, mark) {
    if (!list.some((m) => m.start < mark.end && mark.start < m.end)) list.push(mark);
  }

  // Compiles a word list into a whole-word, case-insensitive pattern.
  function terms(words, except) {
    const build = (list) => new RegExp(
      `(?<![\\p{L}\\p{N}])(?:${[...list].sort((a, b) => b.length - a.length).map(pattern).join("|")})(?![\\p{L}\\p{N}])`,
      "giu");
    return { re: build(words), except: except && except.length ? build(except) : null };
  }

  function pattern(phrase) {
    return phrase.trim().split(/\s+/).map((w) => escape(w).replace(/'/g, "['’]")).join("\\s+");
  }

  function escape(text) {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }

  function find(text, t) {
    const skip = t.except ? [...text.matchAll(t.except)].map((m) => [m.index, m.index + m[0].length]) : [];
    const out = [];
    for (const m of text.matchAll(t.re)) {
      const start = m.index;
      const end = start + m[0].length;
      if (!skip.some(([a, b]) => start >= a && end <= b)) out.push({ start, end, text: m[0] });
    }
    return out;
  }

  function quoteList(items) {
    const shown = items.slice(0, 4).map((x) => `"${x}"`);
    if (items.length > 4) shown.push(`${items.length - 4} more`);
    return joinAnd(shown);
  }

  function shorten(text) {
    return text.length > 60 ? `${text.slice(0, 57).replace(/\s+\S*$/, "")}…` : text;
  }

  function numbers(list) {
    const n = list.map((c) => c.number);
    return n.length === 1 ? `criterion ${n[0]}` : `criteria ${joinAnd(n.map(String))}`;
  }

  function places(list) {
    return list.map((c) => `criterion ${c.number}`);
  }

  function joinAnd(items) {
    return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }

  function capitalize(text) {
    return text ? text[0].toUpperCase() + text.slice(1) : text;
  }

  return { checkText, checkStory, summaryLine, summaryText, displayTitle, keyedTitle, commentItems, storyForItem, pieces, placeLines, textRange };
});
