/*
 * The story map model, the checks, the release summary, the exports and
 * saving in this browser. Pure functions with no DOM, so they run in Node
 * for the tests too.
 *
 * A map is:
 *   { name, releases: [{ id, name }],
 *     activities: [{ name, steps: [{ name, stories: [{ text, release }] }] }] }
 * A story's release is a release id, or "" when it isn't planned yet.
 * backlog is where the Backlog CSV export is for: "jira" or "azure-devops".
 * Every change returns a new map; the one passed in is left alone.
 *
 * Bringing rows in (the import panel and hand-offs from other tools) reads
 * an Activity, Step, Story, Release table with ../shared/import.js, and the
 * Backlog CSV is written by ../shared/backlog.js. In the page those load
 * first; in Node they're required.
 *
 * Projects (../shared/workspace.js, loaded first in the page): the map is
 * saved under the page's project (STORAGE_KEY). summary() is the line on
 * My workspace, commentItems() the things a comment can be about, and
 * pack() the map's part of the project pack.
 */
(function (root, factory) {
  const node = typeof module === "object" && module.exports;
  // The workspace (../shared/workspace.js) settles which project the page
  // saves to; in Node there is none, so the key is the one from before
  // projects existed.
  const shared = node
    ? { Import: need("../../shared/import.js"), Backlog: need("../../shared/backlog.js"), Workspace: null }
    : { Import: root.AvinashImport || null, Backlog: root.AvinashBacklog || null, Workspace: root.AvinashWorkspace || null };
  const api = factory(shared);
  if (node) module.exports = api;
  else root.StoryMap = Object.assign(root.StoryMap || {}, api);

  function need(path) {
    try {
      return require(path);
    } catch (e) {
      return null;
    }
  }
})(typeof self !== "undefined" ? self : this, function (shared) {
  "use strict";

  const Imp = shared.Import;
  const Backlog = shared.Backlog;
  const Workspace = shared.Workspace;

  const TOOL_ID = "story-map";
  // "My work" keeps the key used before projects; other projects add their
  // id (avinashba.story-map.v1.p-…).
  const STORAGE_KEY = Workspace && typeof Workspace.key === "function" ? Workspace.key(TOOL_ID) : "avinashba.story-map.v1";
  // Where the saved map is copied when a sample is first changed, so the
  // sample never replaces it without a way back.
  const BACKUP_KEY = `${STORAGE_KEY}.backup`;
  const STORAGE_VERSION = 1;
  const MAX_ACTIVITIES = 20;
  const MAX_STEPS = 20;
  const MAX_STORIES = 60;
  const MAX_RELEASES = 10;
  const UNPLANNED = "";
  const UNPLANNED_NAME = "Not planned yet";
  // Where rows brought in with no activity or no step go.
  const NOT_SORTED = "Not sorted yet";
  const DEFAULT_STEP = "Stories";
  const BACKLOG_TARGETS = ["jira", "azure-devops"];

  // ---------------------------------------------------------------------------
  // Building

  function blankMap() {
    return {
      name: "",
      releases: defaultReleases(),
      activities: [{ name: "", steps: [{ name: "", stories: [] }] }],
      backlog: "jira",
    };
  }

  function defaultReleases() {
    return [{ id: "r1", name: "MVP" }, { id: "r2", name: "Release 2" }];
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
    return { name: text(m.name), releases, activities, backlog: backlogTarget(m.backlog) };
  }

  function backlogTarget(v) {
    return BACKLOG_TARGETS.includes(v) ? v : BACKLOG_TARGETS[0];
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
    const unplanned = stories.filter((x) => x.story.release === UNPLANNED);
    if (unplanned.length) {
      const u = unplanned[0];
      issues.push({ level: "info", code: "unplanned", at: { a: u.a, s: u.s, i: u.i }, text: `${count(unplanned.length, "story")} ${unplanned.length === 1 ? "isn't" : "aren't"} in a release yet.` });
    }
    const seen = new Map();
    for (const x of stories) {
      const k = x.story.text.toLowerCase();
      if (seen.has(k)) issues.push({ level: "warning", code: "duplicate", at: { a: x.a, s: x.s, i: x.i }, text: `“${x.story.text}” appears more than once.` });
      else seen.set(k, true);
    }
    return { issues, holes };
  }

  // The flag on an activity with nothing in the first release. It's worked
  // out from the map each time, so renaming the release renames the flag.
  function holeLabel(map) {
    return map.releases.length ? `Nothing in ${releaseLabel(map, map.releases[0].id)}` : "";
  }

  // Where a check sends you to fix it: the id of the control in the page
  // and the words on its "Go to" button. Checks about the whole map have
  // no target. The ids are the ones src/app.js gives the map's controls.
  function issueTarget(map, issue) {
    const a = issue.activity;
    const first = map.releases[0];
    const act = map.activities[a];
    switch (issue.code) {
      case "skeleton-hole":
        if (!act || !first) return null;
        if (!act.steps.length) return { id: `act-${a}-step-add`, label: `Go to ${activityLabel(map, a)}` };
        return { id: addStoryId(a, 0, first.id), label: `Go to ${activityLabel(map, a)} in ${releaseLabel(map, first.id)}` };
      case "unnamed-activity":
        return act ? { id: `act-${a}`, label: `Go to activity ${a + 1}` } : null;
      case "no-steps":
        return act ? { id: `act-${a}-step-add`, label: `Go to ${activityLabel(map, a)}` } : null;
      case "unnamed-step":
        return act && act.steps[issue.step] ? { id: `step-${a}-${issue.step}`, label: `Go to step ${issue.step + 1} under ${activityLabel(map, a)}` } : null;
      case "empty-step":
        return act && act.steps[issue.step]
          ? { id: addStoryId(a, issue.step, first ? first.id : UNPLANNED), label: `Go to ${stepLabel(map, a, issue.step)}` }
          : null;
      case "empty-release": {
        const ri = map.releases.findIndex((r) => r.id === issue.release);
        if (ri < 0) return null;
        const p = flatSteps(map)[0];
        return { id: p ? addStoryId(p.a, p.s, issue.release) : `rel-${ri}`, label: `Go to ${releaseLabel(map, issue.release)}` };
      }
      case "unplanned":
        return issue.at && storyAt(map, issue.at.a, issue.at.s, issue.at.i)
          ? { id: `story-${issue.at.a}-${issue.at.s}-${issue.at.i}-rel`, label: "Go to the first one" }
          : null;
      case "duplicate":
        return issue.at && storyAt(map, issue.at.a, issue.at.s, issue.at.i)
          ? { id: `story-${issue.at.a}-${issue.at.s}-${issue.at.i}`, label: "Go to the repeat" }
          : null;
      default:
        return null;
    }
  }

  function addStoryId(a, s, release) {
    return `add-${a}-${s}-${release || "none"}`;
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
    out.push(backboneLine(map), "");
    out.push(...releaseSections(map, "##", (names) => `> Missing from this release: ${names}.`));
    return out.join("\n").replace(/\n+$/, "\n");
  }

  function backboneLine(map) {
    const backbone = map.activities.map((act, a) => `${mdText(activityLabel(map, a))} (${act.steps.map((s, i) => mdText(stepLabel(map, a, i))).join(", ") || "no steps"})`);
    return `**Backbone:** ${backbone.join(" → ") || "none yet"}`;
  }

  // The release sections of the Markdown: a heading per release (top), one
  // a level down per activity, and the first release's holes as `missing`
  // words.
  function releaseSections(map, top, missing) {
    const out = [];
    const stories = realStories(map);
    const holes = skeletonHoles(map);
    const groups = map.releases.concat({ id: UNPLANNED });
    for (const r of groups) {
      const mine = stories.filter((x) => x.story.release === r.id);
      if (r.id === UNPLANNED && !mine.length) continue;
      out.push(`${top} ${mdText(releaseLabel(map, r.id))} (${count(mine.length, "story")})`, "");
      if (!mine.length) out.push("No stories yet.", "");
      map.activities.forEach((act, a) => {
        const inAct = mine.filter((x) => x.a === a);
        if (!inAct.length) return;
        out.push(`${top}# ${mdText(activityLabel(map, a))}`, "");
        act.steps.forEach((step, s) => {
          for (const x of inAct.filter((y) => y.s === s)) out.push(`- **${mdText(stepLabel(map, a, s))}:** ${mdText(x.story.text)}`);
        });
        out.push("");
      });
      if (r === map.releases[0] && holes.length) {
        out.push(missing(holes.map((a) => mdText(activityLabel(map, a))).join(", ")), "");
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Projects: the line on My workspace, the things a comment can be about,
  // and the map's part of the project pack.

  // Counts in plain words, at most 60 characters: "12 stories, 4
  // activities, 3 releases".
  function summary(map) {
    const m = normalize(map);
    const n = realStories(m).length;
    if (isBlankWork(m) || (!n && !m.activities.length)) return "Empty map";
    const acts = plural(m.activities.length, "activity", "activities");
    if (!n) return `No stories yet, ${acts}`;
    return `${count(n, "story")}, ${acts}, ${plural(m.releases.length, "release", "releases")}`;
  }

  // What a comment can be about: each activity, then its steps, each with
  // its stories. { id, label, target }: target is the id src/app.js gives
  // the item's field. Ids come from the names, not places, so a comment
  // stays with its story when the story moves; a renamed item loses its
  // comments' "Go to". Unnamed activities and steps go by their place, and
  // stories with no text are left out.
  function commentItems(map) {
    const m = normalize(map);
    const out = [];
    const seen = new Map();
    const unique = (id) => {
      const n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      return n === 1 ? id : `${id}#${n}`;
    };
    m.activities.forEach((act, a) => {
      const actKey = idText(act.name) || `#${a + 1}`;
      const actName = activityLabel(m, a);
      out.push({ id: unique(`activity:${actKey}`), label: `Activity: ${actName}`, target: `act-${a}` });
      act.steps.forEach((step, s) => {
        out.push({ id: unique(`step:${actKey}/${idText(step.name) || `#${s + 1}`}`), label: `Step: ${stepLabel(m, a, s)} (${actName})`, target: `step-${a}-${s}` });
        step.stories.forEach((story, i) => {
          if (story.text) out.push({ id: unique(`story:${idText(story.text)}`), label: `Story: ${story.text}`, target: `story-${a}-${s}-${i}` });
        });
      });
    });
    return out;
  }

  // Something written on the map: its name, an activity or step name, or
  // a story. A template's empty activities aren't anything to pack yet.
  function hasContent(m) {
    return Boolean(m.name) || realStories(m).length > 0 || m.activities.some((a) => a.name || a.steps.some((st) => st.name));
  }

  function idText(v) {
    return text(v, 120).toLowerCase();
  }

  // The map's part of the project pack, from what's saved (untrusted):
  // { title, markdown }, or null when nothing is written on it or it can't
  // be read. Headings
  // start at ### because the pack gives each tool its own heading. Never
  // throws.
  function pack(saved) {
    try {
      const map = fromStored(saved);
      if (!map || !hasContent(map)) return null;
      const out = [`${mdText(summary(map))}.`, "", backboneLine(map), ""];
      out.push(...releaseSections(map, "###", (names) => `**Missing from this release:** ${names}.`));
      return { title: map.name, markdown: out.join("\n").replace(/\n+$/, "\n") };
    } catch (e) {
      return null;
    }
  }

  // "Copy formatted": one row per story, in release order (the releases,
  // then Not planned yet), and in map order inside each release.
  const TABLE_HEAD = ["Release", "Activity", "Step", "Story"];

  function storyRowsByRelease(map) {
    const stories = realStories(map);
    const rows = [];
    for (const id of map.releases.map((r) => r.id).concat(UNPLANNED)) {
      for (const x of stories.filter((y) => y.story.release === id)) {
        rows.push([releaseLabel(map, id), activityLabel(map, x.a), stepLabel(map, x.a, x.s), x.story.text]);
      }
    }
    return rows;
  }

  // Tab-separated, so a paste into Excel fills columns. A tab or line break
  // inside a cell would start a new column or row, so it becomes a space.
  function toTSV(map) {
    return [TABLE_HEAD].concat(storyRowsByRelease(map))
      .map((r) => r.map((c) => String(c).replace(/[\t\r\n]+/g, " ")).join("\t"))
      .join("\r\n") + "\r\n";
  }

  function escapeHTML(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  // A small HTML page fragment for Word, Outlook, Confluence, Jira and
  // Teams. Every piece of text is escaped; the few inline styles only draw
  // the table's borders and header row, which those apps need to see it.
  function toHTML(map) {
    const cell = "border:1px solid #8A93A3;padding:4px 8px;text-align:left;vertical-align:top";
    const head = `${cell};background:#E9EDF3;font-weight:bold`;
    const out = [`<h2>${escapeHTML(map.name || "Story map")}</h2>`];
    const backbone = map.activities.map((act, a) =>
      `${escapeHTML(activityLabel(map, a))} (${act.steps.map((s, i) => escapeHTML(stepLabel(map, a, i))).join(", ") || "no steps"})`);
    out.push(`<p><strong>Backbone:</strong> ${backbone.join(" → ") || "none yet"}</p>`);
    const rows = storyRowsByRelease(map);
    if (rows.length) {
      out.push(`<table style="border-collapse:collapse">`,
        `<thead><tr>${TABLE_HEAD.map((x) => `<th style="${head}">${x}</th>`).join("")}</tr></thead>`,
        `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td style="${cell}">${escapeHTML(c)}</td>`).join("")}</tr>`).join("")}</tbody>`,
        `</table>`);
    } else {
      out.push("<p>No stories yet.</p>");
    }
    const holes = skeletonHoles(map);
    if (holes.length) {
      out.push(`<p><strong>Missing from ${escapeHTML(releaseLabel(map, map.releases[0].id))}:</strong> ${holes.map((a) => escapeHTML(activityLabel(map, a))).join(", ")}.</p>`);
    }
    return out.join("\n");
  }

  // ---------------------------------------------------------------------------
  // Backlog CSV for Jira or Azure DevOps: every story, with its activity as
  // the parent (an epic) and its release as a label. A story that isn't in
  // a release yet gets no label.

  function backlogItems(map) {
    const m = normalize(map);
    return realStories(m).map((x) => {
      const sentence = /^as an?\s/i.test(x.story.text);
      return {
        title: sentence ? "" : x.story.text,
        story: sentence ? x.story.text : "",
        description: "",
        criteria: [],
        type: "story",
        parent: activityLabel(m, x.a),
        priority: "",
        labels: x.story.release === UNPLANNED ? [] : [releaseLabel(m, x.story.release)],
      };
    });
  }

  function toBacklogCSV(map, target) {
    if (!Backlog) return "";
    return Backlog.toCSV(backlogItems(map), backlogTarget(target || (map && map.backlog)));
  }

  // ---------------------------------------------------------------------------
  // Bringing rows in: from the import panel, or handed over by another tool
  // as a CSV with the columns Activity, Step, Story and Release.

  // The import panel's fields. Each also answers to the usual Jira and Azure
  // DevOps column names (../shared/import.js): Epic Link or Parent for the
  // activity, Summary or Title for the story, Fix Version, Sprint or
  // Iteration Path for the release.
  const IMPORT_FIELDS = [
    { key: "parent", label: "Activity", aliases: ["user activity", "backbone", "parent summary", "epic name", "epic link", "epic"] },
    { key: "step", label: "Step", aliases: ["user step", "user task", "steps"] },
    { key: "title", label: "Story", required: true, aliases: ["user story", "stories", "story text"] },
    { key: "release", label: "Release", aliases: ["release slice", "slice", "releases"] },
  ];

  // The import panel's records as rows: { activity, step, story, release }.
  function fromRecords(records) {
    return (Array.isArray(records) ? records : []).filter(isObject).map((r) => ({
      activity: text(r.parent),
      step: text(r.step),
      story: text(r.title, 300),
      release: releaseName(r.release),
    }));
  }

  // An Azure DevOps iteration path such as "Shop\Sprint 3" names its last
  // part; a semicolon list (several fix versions) takes the first.
  function releaseName(v) {
    const s = text(v).split(/\s*;\s*/)[0];
    const parts = s.split(/\s*\\\s*/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
  }

  // Reads pasted or handed-over text. Returns { rows, skipped }, where
  // skipped lists { line, reason } for rows with no story.
  function readRows(input) {
    if (!Imp) return { rows: [], skipped: [] };
    const table = Imp.parseTable(input);
    if (!table.rows.length) return { rows: [], skipped: [] };
    const guess = Imp.guessColumns(table.rows[0], IMPORT_FIELDS);
    const out = Imp.toRecords(table, guess.map, guess.hasHeader, IMPORT_FIELDS);
    return { rows: fromRecords(out.records), skipped: out.skipped };
  }

  // Where rows go when they're the whole map: no activities yet, and the
  // usual MVP and Release 2 slices unless the rows name their own releases,
  // which are then made in the order they first appear. The name and the
  // Backlog CSV choice of `keep` stay.
  function emptyMap(rows, keep) {
    const k = isObject(keep) ? normalize(keep) : null;
    const named = (Array.isArray(rows) ? rows : []).some((r) => r && releaseName(r.release) && !isUnplannedName(r.release));
    return {
      name: k ? k.name : "",
      releases: named ? [] : defaultReleases(),
      activities: [],
      backlog: k ? k.backlog : "jira",
    };
  }

  function isUnplannedName(v) {
    return text(v).toLowerCase() === UNPLANNED_NAME.toLowerCase();
  }

  // Adds rows to a map. A row's activity, step and release are matched by
  // name (or by the "Activity 2" style label of one with no name), and made
  // when they aren't there. No activity puts the story under Not sorted yet,
  // no step under Stories, and no release under Not planned yet. Nothing
  // already on the map is changed or removed.
  // Returns { map, added, notes }.
  function mergeRows(map, rows) {
    const m = clone(map);
    const notes = [];
    let added = 0;
    let full = 0;
    let noRelease = 0;
    for (const row of Array.isArray(rows) ? rows : []) {
      if (!isObject(row)) continue;
      const story = text(row.story, 300);
      if (!story) continue;
      const act = findOrAdd(m.activities, text(row.activity) || NOT_SORTED, MAX_ACTIVITIES, (a) => activityLabel(m, a), (name) => ({ name, steps: [] }));
      if (!act) { full++; continue; }
      const step = findOrAdd(act.steps, text(row.step) || DEFAULT_STEP, MAX_STEPS, (s) => (act.steps[s].name || `Step ${s + 1}`), (name) => ({ name, stories: [] }));
      if (!step || step.stories.length >= MAX_STORIES) { full++; continue; }
      const release = releaseFor(m, row.release);
      if (release === null) noRelease++;
      step.stories.push({ text: story, release: release || UNPLANNED });
      added++;
    }
    if (full) notes.push(`${count(full, "story")} didn't fit: a map holds up to ${MAX_ACTIVITIES} activities, ${MAX_STEPS} steps in each and ${MAX_STORIES} stories in a step.`);
    if (noRelease) notes.push(`${count(noRelease, "story")} went under ${UNPLANNED_NAME}: a map holds up to ${MAX_RELEASES} releases.`);
    return { map: normalize(m), added, notes };
  }

  function findOrAdd(list, name, max, labelOf, make) {
    const key = name.toLowerCase();
    let i = list.findIndex((x) => x.name.toLowerCase() === key);
    if (i < 0) i = list.findIndex((x, j) => !x.name && labelOf(j).toLowerCase() === key);
    if (i >= 0) return list[i];
    if (list.length >= max) return null;
    list.push(make(name));
    return list[list.length - 1];
  }

  // The release id for a release name: "" for none or Not planned yet, an
  // existing release with that name, or a new one. null when it would be
  // one release too many.
  function releaseFor(m, value) {
    const name = releaseName(value);
    if (!name || isUnplannedName(name)) return UNPLANNED;
    const key = name.toLowerCase();
    let r = m.releases.find((x) => x.name.toLowerCase() === key);
    if (!r) r = m.releases.find((x, i) => !x.name && `release ${i + 1}` === key);
    if (r) return r.id;
    if (m.releases.length >= MAX_RELEASES) return null;
    const id = nextReleaseId(m.releases);
    m.releases.push({ id, name });
    return id;
  }

  // The import panel's Add (replace false) and Replace. Rows added to a
  // blank map, or replacing it, become the whole map.
  function bringIn(map, rows, replace) {
    const base = !map || replace || isBlankWork(map) ? emptyMap(rows, map) : map;
    return mergeRows(base, rows);
  }

  // A hand-off from another tool (../shared/handoff.js): a CSV with the
  // columns Activity, Step, Story and Release ("csv"), or one story per
  // line ("lines"). saved is the work saved in this browser: the stories
  // are added to it, or become the whole map when it's blank or there's
  // none (a first visit would only show a sample).
  // Returns { map, added, notes, merged } or null when nothing came in.
  function receiveHandoff(payload, saved) {
    if (!isObject(payload)) return null;
    let rows = [];
    if (payload.format === "csv") rows = readRows(payload.text).rows;
    else if (payload.format === "lines") rows = String(payload.text || "").split(/\r\n|\r|\n/).map((l) => ({ story: text(l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""), 300) }));
    rows = rows.filter((r) => r.story);
    if (!rows.length) return null;
    const base = saved && !isBlankWork(saved) ? normalize(saved) : null;
    const out = bringIn(base, rows, false);
    return out.added ? Object.assign(out, { merged: Boolean(base) }) : null;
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
    return fromStored(data);
  }

  // The saved value once read ({ version, map }), from this browser, a
  // project file or a share link: the map, or null when it isn't one.
  // normalize caps every list and every name, so a huge value comes back
  // at the usual size.
  function fromStored(data) {
    if (!isObject(data) || data.version !== STORAGE_VERSION || !isObject(data.map)) return null;
    if (!Array.isArray(data.map.activities) || !Array.isArray(data.map.releases)) return null;
    return normalize(data.map);
  }

  // The work a share link carries (AvinashWorkspace.receiveShare's data):
  // the map, or null.
  function readShared(data) {
    try {
      return fromStored(data);
    } catch (e) {
      return null;
    }
  }

  function readRaw(storage) {
    if (!storage) return null;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      return typeof raw === "string" ? raw : null;
    } catch (e) {
      return null;
    }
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

  // The Backlog CSV choice alone doesn't make a map someone's work.
  function isBlankWork(map) {
    const a = normalize(map);
    const b = normalize(blankMap());
    a.backlog = b.backlog;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  // Called just before a sample that's on screen is first saved: copies the
  // saved map, if it's real work, to BACKUP_KEY. Returns that map, or null
  // when there was nothing worth keeping or storage can't be used.
  function backupSavedWork(storage) {
    if (!storage) return null;
    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
    } catch (e) {
      return null;
    }
    const map = parseWork(raw);
    if (!map || isBlankWork(map)) return null;
    try {
      storage.setItem(BACKUP_KEY, raw);
    } catch (e) {
      // Undo can still bring it back while the page is open.
    }
    return map;
  }

  // A #sample=<id> link wins over saved work; then saved work; then the
  // default sample as a worked example. Saved work that can't be read
  // (damaged, the wrong shape or from a newer version) opens an empty map,
  // "damaged", so the page can say so instead of showing an example as if
  // nothing had been saved. A share link and a hand-off are looked at
  // before this, in src/app.js.
  function startingPoint(hash, storage, samples, defaultId) {
    const list = Array.isArray(samples) ? samples : [];
    const linked = (String(hash || "").match(/^#sample=([\w-]+)$/) || [])[1];
    const sample = linked && list.find((s) => s.id === linked);
    if (sample) return { from: "link", map: normalize(sample.map), sampleId: sample.id };
    const raw = readRaw(storage);
    const saved = loadWork(storage);
    if (saved) return { from: isBlankWork(saved) ? "empty" : "saved", map: saved, sampleId: null };
    if (raw !== null && raw.trim() !== "") return { from: "damaged", map: blankMap(), sampleId: null };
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

  function plural(n, one, many) {
    return `${n} ${n === 1 ? one : many}`;
  }

  return {
    TOOL_ID, STORAGE_KEY, BACKUP_KEY, STORAGE_VERSION, MAX_ACTIVITIES, MAX_STEPS, MAX_STORIES, MAX_RELEASES, UNPLANNED, UNPLANNED_NAME,
    NOT_SORTED, DEFAULT_STEP, BACKLOG_TARGETS, IMPORT_FIELDS,
    blankMap, normalize,
    addActivity, removeActivity, moveActivity, addStep, removeStep, moveStep,
    addStory, removeStory, setStoryText, setStoryRelease, moveStory, moveStoryAcross, shiftStoryRelease,
    addRelease, removeRelease, moveRelease, renameRelease,
    storyAt, flatSteps, allStories, activityLabel, stepLabel, releaseLabel,
    releaseSummary, skeletonHoles, check, summaryLine, holeLabel, issueTarget,
    toCSV, toMarkdown, csvCell, toTSV, toHTML, escapeHTML, backlogItems, toBacklogCSV,
    fromRecords, readRows, emptyMap, mergeRows, bringIn, receiveHandoff,
    openStorage, serializeWork, parseWork, fromStored, readShared, loadWork, saveWork, isBlankWork, backupSavedWork, startingPoint,
    summary, commentItems, pack,
    count,
  };
});
