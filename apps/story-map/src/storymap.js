/*
 * The story map model, the checks, the release summary, the exports and
 * saving in this browser. Pure functions with no DOM, so they run in Node
 * for the tests too.
 *
 * A map is:
 *   { name, releases: [{ id, name }],
 *     activities: [{ name, steps: [{ name, stories: [{ text, release }] }] }] }
 * A story's release is a release id, or "" when it isn't planned yet.
 * Every change returns a new map; the one passed in is left alone.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.StoryMap = Object.assign(root.StoryMap || {}, api);
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const STORAGE_KEY = "avinashba.story-map.v1";
  const STORAGE_VERSION = 1;
  const MAX_ACTIVITIES = 20;
  const MAX_STEPS = 20;
  const MAX_STORIES = 60;
  const MAX_RELEASES = 10;
  const UNPLANNED = "";
  const UNPLANNED_NAME = "Not planned yet";

  // ---------------------------------------------------------------------------
  // Building

  function blankMap() {
    return {
      name: "",
      releases: [{ id: "r1", name: "MVP" }, { id: "r2", name: "Release 2" }],
      activities: [{ name: "", steps: [{ name: "", stories: [] }] }],
    };
  }

  function normalize(map) {
    const m = isObject(map) ? map : {};
    const releases = [];
    const seen = new Set();
    for (const r of Array.isArray(m.releases) ? m.releases.slice(0, MAX_RELEASES) : []) {
      if (!isObject(r)) continue;
      let id = String(r.id == null ? "" : r.id).replace(/[^\w-]/g, "").slice(0, 20);
      if (!id || seen.has(id)) id = nextReleaseId(releases);
      seen.add(id);
      releases.push({ id, name: text(r.name) });
    }
    const ids = new Set(releases.map((r) => r.id));
    const activities = (Array.isArray(m.activities) ? m.activities.slice(0, MAX_ACTIVITIES) : [])
      .filter(isObject)
      .map((a) => ({
        name: text(a.name),
        steps: (Array.isArray(a.steps) ? a.steps.slice(0, MAX_STEPS) : []).filter(isObject).map((s) => ({
          name: text(s.name),
          stories: (Array.isArray(s.stories) ? s.stories.slice(0, MAX_STORIES) : [])
            .map((x) => (typeof x === "string" ? { text: x } : x))
            .filter(isObject)
            .map((x) => ({ text: text(x.text, 300), release: ids.has(String(x.release)) ? String(x.release) : UNPLANNED })),
        })),
      }));
    return { name: text(m.name), releases, activities };
  }

  function clone(map) {
    return normalize(JSON.parse(JSON.stringify(map)));
  }

  function nextReleaseId(releases) {
    let n = releases.length + 1;
    const taken = new Set(releases.map((r) => r.id));
    while (taken.has(`r${n}`)) n++;
    return `r${n}`;
  }

  // Activities

  function addActivity(map, name) {
    const m = clone(map);
    if (m.activities.length >= MAX_ACTIVITIES) return m;
    m.activities.push({ name: text(name), steps: [{ name: "", stories: [] }] });
    return m;
  }

  function removeActivity(map, a) {
    const m = clone(map);
    if (m.activities[a]) m.activities.splice(a, 1);
    return m;
  }

  function moveActivity(map, a, step) {
    const m = clone(map);
    const b = a + step;
    if (m.activities[a] && m.activities[b]) swap(m.activities, a, b);
    return m;
  }

  // Steps

  function addStep(map, a, name) {
    const m = clone(map);
    const act = m.activities[a];
    if (act && act.steps.length < MAX_STEPS) act.steps.push({ name: text(name), stories: [] });
    return m;
  }

  function removeStep(map, a, s) {
    const m = clone(map);
    const act = m.activities[a];
    if (act && act.steps[s]) act.steps.splice(s, 1);
    return m;
  }

  // Moves a step left or right. At the edge of its activity it moves into
  // the next activity, so a step can be put anywhere with the keyboard.
  function moveStep(map, a, s, dir) {
    const m = clone(map);
    const act = m.activities[a];
    if (!act || !act.steps[s]) return m;
    const t = s + dir;
    if (act.steps[t]) {
      swap(act.steps, s, t);
      return m;
    }
    const other = m.activities[a + dir];
    if (!other || other.steps.length >= MAX_STEPS) return m;
    const [moved] = act.steps.splice(s, 1);
    if (dir < 0) other.steps.push(moved);
    else other.steps.unshift(moved);
    return m;
  }

  // Stories

  function addStory(map, a, s, storyText, release) {
    const m = clone(map);
    const step = m.activities[a] && m.activities[a].steps[s];
    if (!step || step.stories.length >= MAX_STORIES) return m;
    step.stories.push({ text: text(storyText, 300), release: hasRelease(m, release) ? release : UNPLANNED });
    return m;
  }

  function removeStory(map, a, s, i) {
    const m = clone(map);
    const step = m.activities[a] && m.activities[a].steps[s];
    if (step && step.stories[i]) step.stories.splice(i, 1);
    return m;
  }

  function setStoryText(map, a, s, i, value) {
    const m = clone(map);
    const story = storyAt(m, a, s, i);
    if (story) story.text = text(value, 300);
    return m;
  }

  function setStoryRelease(map, a, s, i, release) {
    const m = clone(map);
    const story = storyAt(m, a, s, i);
    if (story) story.release = hasRelease(m, release) ? release : UNPLANNED;
    return m;
  }

  // Up and down move a story among the stories in its step: up means more
  // important. Returns the map and where the story now is.
  function moveStory(map, a, s, i, dir) {
    const m = clone(map);
    const step = m.activities[a] && m.activities[a].steps[s];
    if (step && step.stories[i] && step.stories[i + dir]) {
      swap(step.stories, i, i + dir);
      return { map: m, at: { a, s, i: i + dir } };
    }
    return { map: m, at: { a, s, i } };
  }

  // Left and right move a story to the previous or next step, across
  // activities if needed. It keeps its release and goes to the end.
  function moveStoryAcross(map, a, s, i, dir) {
    const m = clone(map);
    const from = m.activities[a] && m.activities[a].steps[s];
    const flat = flatSteps(m);
    const here = flat.findIndex((p) => p.a === a && p.s === s);
    const there = flat[here + dir];
    if (!from || !from.stories[i] || !there) return { map: m, at: { a, s, i } };
    const target = m.activities[there.a].steps[there.s];
    if (target.stories.length >= MAX_STORIES) return { map: m, at: { a, s, i } };
    const [story] = from.stories.splice(i, 1);
    target.stories.push(story);
    return { map: m, at: { a: there.a, s: there.s, i: target.stories.length - 1 } };
  }

  // Moves a story to the previous or next release slice (dir -1 or +1).
  // Not planned yet sits after the last release.
  function shiftStoryRelease(map, a, s, i, dir) {
    const m = clone(map);
    const story = storyAt(m, a, s, i);
    if (!story) return m;
    const order = m.releases.map((r) => r.id).concat(UNPLANNED);
    const t = order.indexOf(story.release) + dir;
    if (t >= 0 && t < order.length) story.release = order[t];
    return m;
  }

  // Releases

  function addRelease(map, name) {
    const m = clone(map);
    if (m.releases.length >= MAX_RELEASES) return m;
    m.releases.push({ id: nextReleaseId(m.releases), name: text(name) || `Release ${m.releases.length + 1}` });
    return m;
  }

  // Stories in a removed release go back to Not planned yet.
  function removeRelease(map, index) {
    const m = clone(map);
    const r = m.releases[index];
    if (!r) return m;
    m.releases.splice(index, 1);
    for (const st of allStories(m)) if (st.story.release === r.id) st.story.release = UNPLANNED;
    return m;
  }

  function moveRelease(map, index, step) {
    const m = clone(map);
    if (m.releases[index] && m.releases[index + step]) swap(m.releases, index, index + step);
    return m;
  }

  function renameRelease(map, index, name) {
    const m = clone(map);
    if (m.releases[index]) m.releases[index].name = text(name);
    return m;
  }

  // ---------------------------------------------------------------------------
  // Reading

  function storyAt(map, a, s, i) {
    const step = map.activities[a] && map.activities[a].steps[s];
    return (step && step.stories[i]) || null;
  }

  function hasRelease(map, id) {
    return typeof id === "string" && map.releases.some((r) => r.id === id);
  }

  function flatSteps(map) {
    const out = [];
    map.activities.forEach((act, a) => act.steps.forEach((step, s) => out.push({ a, s })));
    return out;
  }

  function allStories(map) {
    const out = [];
    map.activities.forEach((act, a) =>
      act.steps.forEach((step, s) => step.stories.forEach((story, i) => out.push({ a, s, i, story, activity: act, step }))));
    return out;
  }

  function activityLabel(map, a) {
    return (map.activities[a] && map.activities[a].name) || `Activity ${a + 1}`;
  }

  function stepLabel(map, a, s) {
    const step = map.activities[a] && map.activities[a].steps[s];
    return (step && step.name) || `Step ${s + 1}`;
  }

  function releaseLabel(map, id) {
    if (id === UNPLANNED) return UNPLANNED_NAME;
    const i = map.releases.findIndex((r) => r.id === id);
    return i < 0 ? UNPLANNED_NAME : map.releases[i].name || `Release ${i + 1}`;
  }

  // Stories with no text are left out of the checks, summary and exports.
  function realStories(map) {
    return allStories(map).filter((x) => x.story.text);
  }

  // One row per release, then Not planned yet.
  function releaseSummary(map) {
    const stories = realStories(map);
    const total = stories.length;
    const rows = map.releases.concat({ id: UNPLANNED, name: UNPLANNED_NAME }).map((r) => {
      const mine = stories.filter((x) => x.story.release === r.id);
      const acts = new Set(mine.map((x) => x.a));
      return {
        id: r.id,
        name: releaseLabel(map, r.id),
        stories: mine.length,
        activities: acts.size,
        share: total ? mine.length / total : 0,
      };
    });
    return { rows, total, activities: map.activities.length };
  }

  // The first release is the walking skeleton: it should touch every
  // activity, end to end, even thinly. Returns activity indexes with
  // nothing in it.
  function skeletonHoles(map) {
    const first = map.releases[0];
    if (!first) return [];
    const holes = [];
    map.activities.forEach((act, a) => {
      const has = act.steps.some((st) => st.stories.some((x) => x.text && x.release === first.id));
      if (!has) holes.push(a);
    });
    return holes;
  }

  function check(map) {
    const issues = [];
    const first = map.releases[0];
    const stories = realStories(map);
    if (!map.activities.length) {
      issues.push({ level: "info", code: "no-activities", text: "Add an activity to start the backbone." });
      return { issues, holes: [] };
    }
    if (!first) {
      issues.push({ level: "warning", code: "no-releases", text: "Add a release slice, such as MVP, to plan what goes first." });
    }
    const holes = skeletonHoles(map);
    for (const a of holes) {
      issues.push({
        level: "error",
        code: "skeleton-hole",
        activity: a,
        text: `${activityLabel(map, a)} has nothing in ${releaseLabel(map, first.id)}. The first release should let someone get through every activity, even in a basic way.`,
      });
    }
    map.activities.forEach((act, a) => {
      if (!act.name) issues.push({ level: "warning", code: "unnamed-activity", activity: a, text: `Activity ${a + 1} has no name.` });
      if (!act.steps.length) issues.push({ level: "warning", code: "no-steps", activity: a, text: `${activityLabel(map, a)} has no steps.` });
      act.steps.forEach((step, s) => {
        if (!step.name) issues.push({ level: "warning", code: "unnamed-step", activity: a, step: s, text: `Step ${s + 1} under ${activityLabel(map, a)} has no name.` });
        if (!step.stories.some((x) => x.text)) issues.push({ level: "info", code: "empty-step", activity: a, step: s, text: `${stepLabel(map, a, s)} under ${activityLabel(map, a)} has no stories yet.` });
      });
    });
    map.releases.forEach((r, i) => {
      if (i > 0 && !stories.some((x) => x.story.release === r.id)) {
        issues.push({ level: "info", code: "empty-release", release: r.id, text: `${releaseLabel(map, r.id)} has no stories yet.` });
      }
    });
    const unplanned = stories.filter((x) => x.story.release === UNPLANNED).length;
    if (unplanned) issues.push({ level: "info", code: "unplanned", text: `${count(unplanned, "story")} ${unplanned === 1 ? "isn't" : "aren't"} in a release yet.` });
    const seen = new Map();
    for (const x of stories) {
      const k = x.story.text.toLowerCase();
      if (seen.has(k)) issues.push({ level: "warning", code: "duplicate", text: `“${x.story.text}” appears more than once.` });
      else seen.set(k, true);
    }
    return { issues, holes };
  }

  function summaryLine(map, result) {
    const r = result || check(map);
    const errors = r.issues.filter((x) => x.level === "error").length;
    const warnings = r.issues.filter((x) => x.level === "warning").length;
    if (!map.activities.length) return "Nothing to check yet.";
    if (!errors && !warnings) return map.releases.length ? "The first release covers every activity." : "No problems found.";
    const parts = [];
    if (errors) parts.push(`${count(errors, "hole")} in the first release`);
    if (warnings) parts.push(count(warnings, "warning"));
    return parts.join(" and ") + ".";
  }

  // ---------------------------------------------------------------------------
  // Exports

  function toCSV(map) {
    const rows = [["Activity", "Step", "Story", "Release"]];
    for (const x of realStories(map)) {
      rows.push([activityLabel(map, x.a), stepLabel(map, x.a, x.s), x.story.text, releaseLabel(map, x.story.release)]);
    }
    return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function csvCell(v) {
    let s = String(v == null ? "" : v);
    // A leading = + - @ would be run as a formula by a spreadsheet.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function mdText(s) {
    return String(s).replace(/([\\`*_[\]#<>|])/g, "\\$1");
  }

  // By release: each release lists its stories under activity and step.
  function toMarkdown(map) {
    const out = [`# ${mdText(map.name || "Story map")}`, ""];
    const backbone = map.activities.map((act, a) => `${mdText(activityLabel(map, a))} (${act.steps.map((s, i) => mdText(stepLabel(map, a, i))).join(", ") || "no steps"})`);
    out.push(`**Backbone:** ${backbone.join(" → ") || "none yet"}`, "");
    const stories = realStories(map);
    const holes = skeletonHoles(map);
    const groups = map.releases.concat({ id: UNPLANNED });
    for (const r of groups) {
      const mine = stories.filter((x) => x.story.release === r.id);
      if (r.id === UNPLANNED && !mine.length) continue;
      out.push(`## ${mdText(releaseLabel(map, r.id))} (${count(mine.length, "story")})`, "");
      if (!mine.length) out.push("No stories yet.", "");
      map.activities.forEach((act, a) => {
        const inAct = mine.filter((x) => x.a === a);
        if (!inAct.length) return;
        out.push(`### ${mdText(activityLabel(map, a))}`, "");
        act.steps.forEach((step, s) => {
          for (const x of inAct.filter((y) => y.s === s)) out.push(`- **${mdText(stepLabel(map, a, s))}:** ${mdText(x.story.text)}`);
        });
        out.push("");
      });
      if (r === map.releases[0] && holes.length) {
        out.push(`> Missing from this release: ${holes.map((a) => mdText(activityLabel(map, a))).join(", ")}.`, "");
      }
    }
    return out.join("\n").replace(/\n+$/, "\n");
  }

  // ---------------------------------------------------------------------------
  // Saving in this browser

  function openStorage(win) {
    try {
      return (win && win.localStorage) || null;
    } catch (e) {
      return null;
    }
  }

  function serializeWork(map) {
    return JSON.stringify({ version: STORAGE_VERSION, map: normalize(map) });
  }

  function parseWork(raw) {
    if (typeof raw !== "string" || !raw) return null;
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return null;
    }
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.map)) return null;
    if (!Array.isArray(data.map.activities) || !Array.isArray(data.map.releases)) return null;
    return normalize(data.map);
  }

  function loadWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    if (raw === null || raw === undefined) return null;
    const map = parseWork(raw);
    if (!map) {
      try {
        storage.removeItem(STORAGE_KEY);
      } catch (e) {
        // Ignored either way.
      }
    }
    return map;
  }

  function saveWork(storage, map) {
    if (!storage) return false;
    try {
      storage.setItem(STORAGE_KEY, serializeWork(map));
      return true;
    } catch (e) {
      return false;
    }
  }

  function isBlankWork(map) {
    return JSON.stringify(normalize(map)) === JSON.stringify(normalize(blankMap()));
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", map: normalize(sample.map), sampleId: sample.id };
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", map: saved, sampleId: null };
    const example = list.find((s) => s.id === defaultId);
    if (example) return { from: "example", map: normalize(example.map), sampleId: example.id };
    return { from: "empty", map: blankMap(), sampleId: null };
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function text(v, max) {
    return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 120);
  }

  function isObject(x) {
    return x !== null && typeof x === "object" && !Array.isArray(x);
  }

  function swap(list, i, j) {
    [list[i], list[j]] = [list[j], list[i]];
  }

  function count(n, word) {
    return `${n} ${n === 1 ? word : word === "story" ? "stories" : `${word}s`}`;
  }

  return {
    STORAGE_KEY, STORAGE_VERSION, MAX_ACTIVITIES, MAX_STEPS, MAX_STORIES, MAX_RELEASES, UNPLANNED, UNPLANNED_NAME,
    blankMap, normalize,
    addActivity, removeActivity, moveActivity, addStep, removeStep, moveStep,
    addStory, removeStory, setStoryText, setStoryRelease, moveStory, moveStoryAcross, shiftStoryRelease,
    addRelease, removeRelease, moveRelease, renameRelease,
    storyAt, flatSteps, allStories, activityLabel, stepLabel, releaseLabel,
    releaseSummary, skeletonHoles, check, summaryLine,
    toCSV, toMarkdown, csvCell,
    openStorage, serializeWork, parseWork, loadWork, saveWork, isBlankWork, startingPoint,
    count,
  };
});
