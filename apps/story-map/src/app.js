/*
 * The page: holds the map being edited, draws it, reruns the checks after
 * every change and fills in the export. Everything on screen is built with
 * DOM methods and textContent, never innerHTML.
 *
 * The map is redrawn only after structural changes (something added, moved
 * or removed). Typing in a name updates the map in place, so focus is never
 * lost. After a redraw, focus goes back to the control that was used.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A sample (a first visit, the sample list or a #sample= link) is
 * never saved by itself. The first change to a sample makes it your work:
 * the map saved before is copied to a backup first, and Undo brings it back.
 *
 * Undo keeps up to 100 steps: every button-made change, and each field
 * edit as one step when the field is left. Ctrl+Z in a field is left to the
 * browser.
 *
 * Rows come in two more ways: pasted or opened in the "Paste or open rows"
 * panel (../shared/import.js), and handed over by another tool, such as
 * Notes to Stories or Story Splitter (../shared/handoff.js). Both add to
 * the user's own map, never to a sample, and Undo takes them out again. A
 * template loads as the user's own work, saved straight away.
 *
 * Projects (../shared/workspace.js): the map is saved under the page's
 * project, the project bar can share it as a link and keep comments on
 * each activity, step and story. A share link opens as a shared copy,
 * which works like a sample: shown, not saved, until it's changed.
 */
(function () {
  "use strict";

  const M = window.StoryMap;
  const W = window.AvinashWorkspace || null;
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Hole", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "online-grocery";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved map couldn't be read, so the page starts with an empty map. Add an activity to begin, or pick a sample to see how it works.",
  };
  const ADOPTED = {
    example: "This example is now your work. Your earlier work is kept: Undo brings it back.",
    shared: "This shared copy is now your work. Your earlier work is kept: Undo brings it back.",
  };
  const KEPT = "Your earlier work is kept: Undo brings it back.";

  let map = M.blankMap();
  let result = M.check(map);
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // a sample is on screen and hasn't been saved
  let sampleKind = "example";  // what that sample is: "example" or "shared" (a share link)
  let bar = null;              // the project bar, when the workspace is there
  let adoptNote = "";          // said after the action that made a sample your work
  let editStart = null;        // the map when focus entered a field, for undoing typed edits
  let editSample = false;      // whether that map was an unsaved sample
  const undoStack = [];
  const storage = M.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of M.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  $("sample").append(h("optgroup", { label: "Start from a template" },
    ...M.TEMPLATES.map((t) => h("option", { value: `template:${t.id}` }, t.label))));

  // A sample is shown, not saved: the map saved in this browser stays as it
  // was until the sample is changed, and "Back to my work" brings it back.
  // A template is different: it becomes the user's own map at once.
  $("sample").addEventListener("change", (e) => {
    const value = e.target.value;
    e.target.value = "";
    const template = M.TEMPLATES.find((x) => `template:${x.id}` === value);
    if (template) return useTemplate(template);
    const s = M.SAMPLES.find((x) => x.id === value);
    if (!s) return;
    flushSave();
    const had = hasWork();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`, JSON.stringify(map), sampleShowing);
    load(s.map);
    showSample("example");
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up, and it isn't saved until you change it.${had ? " Undo brings back your map." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to an empty map, saved at once so a reload shows it. Undo brings
  // the old map back while the tab is open.
  function startOver() {
    const had = hasWork();
    if (had) pushUndo("starting over", JSON.stringify(map), sampleShowing);
    if (sampleShowing) adopt(KEPT);
    load(M.blankMap());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with an empty map.${had && !adoptNote ? " Undo brings back the old one." : ""}`);
    focusId("act-0");
  }

  // A template replaces what's on screen and is saved as the user's own
  // map. When a sample was showing over saved work, that saved work is what
  // Undo brings back, and a copy goes to the backup key first.
  function useTemplate(t) {
    flushSave();
    const before = workBefore();
    pushUndo(`starting from the ${t.label.toLowerCase()} template`, before ? before.json : JSON.stringify(map), before ? before.sample : false, savedRaw());
    if (sampleShowing) M.backupSavedWork(storage);
    sampleShowing = false;
    updateBack();
    load(t.map);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started from the template “${t.label}”. It's your map now, saved in this browser.${before ? " Undo brings back what you had." : ""}`, "ok");
    focusId("act-0");
  }

  // What the user had before a template or rows brought in replace or add
  // to it: the map on screen, or, while a sample is showing, the work saved
  // under it. Returns { json, sample, map } or null when there was nothing.
  function workBefore() {
    if (!sampleShowing) return hasWork() ? { json: JSON.stringify(map), sample: false, map } : null;
    const saved = M.loadWork(storage);
    if (saved && !M.isBlankWork(saved)) return { json: JSON.stringify(saved), sample: false, map: saved };
    return { json: JSON.stringify(map), sample: true, map: null };
  }

  // Rows from the import panel or another tool. Added rows join the user's
  // own map (the saved one, when a sample is showing); Replace starts a new
  // map from them. Returns the result of M.bringIn.
  function bringRowsIn(rows, replace, label) {
    flushSave();
    const before = workBefore();
    const out = M.bringIn(before ? before.map : null, rows, replace);
    if (!out.added) return out;
    pushUndo(label, before ? before.json : JSON.stringify(map), before ? before.sample : false, savedRaw());
    if (sampleShowing && replace) M.backupSavedWork(storage);
    sampleShowing = false;
    updateBack();
    load(out.map);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    return out;
  }

  if (window.AvinashImport) window.AvinashImport.panel($("import-box"), {
    idPrefix: "sm-imp",
    fields: M.IMPORT_FIELDS,
    hint: "Put column names in the first row: Activity, Step, Story and Release, such as this map's own CSV. Only Story is needed. Jira and Azure DevOps exports work too: Summary or Title is the story, Epic Link or Parent the activity, and Fix Version, Sprint or Iteration Path the release. Rows with no activity go under “Not sorted yet”, with no step under “Stories”, and with no release under “Not planned yet”.",
    onImport({ records, skipped, mode }) {
      const replace = mode === "replace";
      const out = bringRowsIn(M.fromRecords(records), replace, replace ? "replacing your map with the rows" : "adding the rows");
      if (!out.added) return false;
      const extra = [skipped.length ? `${M.count(skipped.length, "row")} had no story and ${skipped.length === 1 ? "was" : "were"} skipped.` : "", ...out.notes].filter(Boolean).join(" ");
      const message = replace
        ? `Replaced your map with ${M.count(out.added, "story")}. Undo brings back what you had.`
        : `Added ${M.count(out.added, "story")}. Undo takes them out again.`;
      return extra ? `${message} ${extra}` : message;
    },
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    // A save still waiting belongs to the map on screen now, so it's done
    // before that map is replaced.
    flushSave();
    editStart = null;
    load(JSON.parse(last.json));
    if (last.sample) {
      // Back to a sample that was never saved: show it as a sample again,
      // and put back what was saved under it, if the step changed that.
      if (last.saved !== undefined) restoreSaved(last.saved);
      showSample(last.kind);
    } else {
      sampleShowing = false;
      updateBack();
      changed();
    }
    $("undo").disabled = !undoStack.length;
    say(`Undid ${last.label}.`);
    refreshBar();
  });

  // Puts the saved map back in place of the sample, without saving anything.
  $("state-note-back").addEventListener("click", () => {
    const saved = M.loadWork(storage);
    if (!saved) return updateBack();
    pushUndo("going back to your work", JSON.stringify(map), true);
    load(saved);
    sampleShowing = false;
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    say(`Back to your work. Undo shows the ${sampleKind === "shared" ? "shared copy" : "example"} again.`);
    refreshBar();
    focusId("name");
  });

  // Typing shouldn't add an undo step per key. The map as it was when a
  // field got focus becomes one step when the field's change is committed.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (!isMapField(e.target)) return;
    editStart = JSON.stringify(map);
    editSample = sampleShowing;
  });
  main.addEventListener("change", (e) => {
    if (!isMapField(e.target)) return;
    const now = JSON.stringify(map);
    if (editStart !== null && now !== editStart) pushUndo("your last edit", editStart, editSample);
    editStart = now;
    editSample = sampleShowing;
  });

  $("name").addEventListener("input", (e) => {
    map.name = e.target.value;
    edited();
  });

  $("add-activity").addEventListener("click", () => {
    if (map.activities.length >= M.MAX_ACTIVITIES) return say(`A map can have up to ${M.MAX_ACTIVITIES} activities.`, "warn");
    apply("adding an activity", M.addActivity(map), `act-${map.activities.length}`);
  });

  $("add-release").addEventListener("click", () => {
    if (map.releases.length >= M.MAX_RELEASES) return say(`A map can have up to ${M.MAX_RELEASES} releases.`, "warn");
    apply("adding a release", M.addRelease(map), `rel-${map.releases.length}`, true);
  });

  // ---------------------------------------------------------------------------
  // The map

  function renderMap() {
    const table = $("map");
    const caption = table.querySelector("caption");
    result = M.check(map);
    const holes = new Set(result.holes);
    const flat = M.flatSteps(map);
    const holeText = M.holeLabel(map);

    // Row 1: activities. Row 2: steps.
    const actRow = h("tr", null, h("td", { class: "corner", rowspan: "2" }, h("span", { class: "corner__text" }, "Activities, then steps")));
    const stepRow = h("tr", null);
    map.activities.forEach((act, a) => {
      const label = M.activityLabel(map, a);
      const input = textInput(`act-${a}`, `Activity ${a + 1} name`, act.name, "Name this activity", (v) => (map.activities[a].name = v));
      const hole = holeText ? h("span", { class: "flag flag--error hole-flag", hidden: holes.has(a) ? null : "" }, holeText) : null;
      const actions = h("div", { class: "row-actions" },
        button("←", { "aria-label": `← Move ${label} left`, title: "Move left", "data-act": "act-left", "data-a": a, id: `act-${a}-left` }, a === 0),
        button("→", { "aria-label": `→ Move ${label} right`, title: "Move right", "data-act": "act-right", "data-a": a, id: `act-${a}-right` }, a === map.activities.length - 1),
        button("+ Step", { "aria-label": `+ Step: add a step to ${label}`, title: "Add a step", "data-act": "step-add", "data-a": a, id: `act-${a}-step-add` }),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this activity and its steps", class: "delete", "data-act": "act-del", "data-a": a }));
      actRow.append(h("th", { scope: "colgroup", "data-a": a, colspan: String(Math.max(1, act.steps.length)), class: `act-col${holes.has(a) ? " is-hole" : ""}` }, input, hole, actions));

      if (!act.steps.length) stepRow.append(h("td", { class: "step-col empty" }, "No steps yet"));
      act.steps.forEach((step, s) => {
        const sl = M.stepLabel(map, a, s);
        const pos = flat.findIndex((p) => p.a === a && p.s === s);
        stepRow.append(h("th", { scope: "col", class: "step-col" },
          textInput(`step-${a}-${s}`, `Step ${s + 1} of ${label}`, step.name, "Name this step", (v) => (map.activities[a].steps[s].name = v)),
          h("div", { class: "row-actions" },
            button("←", { "aria-label": `← Move ${sl} left`, title: "Move left", "data-act": "step-left", "data-a": a, "data-s": s, id: `step-${a}-${s}-left` }, pos === 0),
            button("→", { "aria-label": `→ Move ${sl} right`, title: "Move right", "data-act": "step-right", "data-a": a, "data-s": s, id: `step-${a}-${s}-right` }, pos === flat.length - 1),
            button("×", { "aria-label": `× Remove ${sl}`, title: "Remove this step and its stories", class: "delete", "data-act": "step-del", "data-a": a, "data-s": s }))));
      });
    });

    // One row per release, then Not planned yet.
    const body = h("tbody", null);
    const slices = map.releases.concat({ id: M.UNPLANNED });
    slices.forEach((rel, ri) => {
      const unplanned = rel.id === M.UNPLANNED;
      const rl = M.releaseLabel(map, rel.id);
      const head = unplanned
        ? h("th", { scope: "row", class: "rel-col rel-col--none" }, M.UNPLANNED_NAME)
        : h("th", { scope: "row", class: `rel-col${ri === 0 ? " rel-col--first" : ""}` },
          textInput(`rel-${ri}`, `Release ${ri + 1} name`, rel.name, "Name this release", (v) => (map.releases[ri].name = v)),
          ri === 0 ? h("span", { class: "rel-tag" }, "First release") : null,
          h("div", { class: "row-actions" },
            button("↑", { "aria-label": `↑ Move ${rl} up`, title: "Move up", "data-act": "rel-up", "data-r": ri, id: `rel-${ri}-up` }, ri === 0),
            button("↓", { "aria-label": `↓ Move ${rl} down`, title: "Move down", "data-act": "rel-down", "data-r": ri, id: `rel-${ri}-down` }, ri === map.releases.length - 1),
            button("×", { "aria-label": `× Remove ${rl}`, title: "Remove this release. Its stories go to Not planned yet.", class: "delete", "data-act": "rel-del", "data-r": ri })));
      const row = h("tr", { class: unplanned ? "slice slice--none" : `slice${ri === 0 ? " slice--first" : ""}` }, head);
      map.activities.forEach((act, a) => {
        if (!act.steps.length) row.append(h("td", { class: "cell", "data-a": ri === 0 ? a : null }));
        act.steps.forEach((step, s) => {
          const cell = h("td", { class: `cell${ri === 0 && holes.has(a) ? " is-hole" : ""}`, "data-a": ri === 0 && !unplanned ? a : null });
          const list = h("ul", { class: "cards", "aria-label": `${M.stepLabel(map, a, s)}, ${rl}` });
          step.stories.forEach((story, i) => {
            if (story.release === rel.id) list.append(storyCard(a, s, i, story));
          });
          if (list.children.length) cell.append(list);
          cell.append(button("+ Story", {
            class: "add-story", "aria-label": `+ Story: add a story to ${M.stepLabel(map, a, s)} in ${rl}`,
            "data-act": "story-add", "data-a": a, "data-s": s, "data-rel": rel.id, id: `add-${a}-${s}-${rel.id || "none"}`,
          }));
          row.append(cell);
        });
      });
      body.append(row);
    });

    table.replaceChildren(caption, h("thead", null, actRow, stepRow), body);
    refresh();
  }

  function storyCard(a, s, i, story) {
    const id = `story-${a}-${s}-${i}`;
    const name = story.text || `Story ${i + 1}`;
    const input = h("textarea", { id, class: "story-text", rows: "2", "aria-label": `Story under ${M.stepLabel(map, a, s)}`, placeholder: "Describe this story", "data-a": a, "data-s": s, "data-i": i });
    input.value = story.text;
    // A textarea prints at its own size and cuts long text off, so the text
    // is also in a block that only shows when printing.
    const printed = h("div", { class: "print-text story-print", "aria-hidden": "true" }, story.text);
    input.addEventListener("input", () => {
      map.activities[a].steps[s].stories[i].text = input.value;
      printed.textContent = input.value;
      edited();
    });
    const select = h("select", { class: "story-rel", id: `${id}-rel`, "aria-label": `Release for ${name}`, "data-a": a, "data-s": s, "data-i": i });
    for (const r of map.releases) select.append(h("option", { value: r.id }, M.releaseLabel(map, r.id)));
    select.append(h("option", { value: M.UNPLANNED }, M.UNPLANNED_NAME));
    select.value = story.release;
    const step = map.activities[a].steps[s];
    const flat = M.flatSteps(map);
    const pos = flat.findIndex((p) => p.a === a && p.s === s);
    const same = step.stories.map((x, j) => [x, j]).filter(([x]) => x.release === story.release).map(([, j]) => j);
    return h("li", { class: "card" }, input, printed, h("div", { class: "card-tools" },
      select,
      h("div", { class: "row-actions" },
        button("↑", { "aria-label": `↑ Move ${name} up`, title: "Move up (Alt+Up)", "data-act": "story-up", "data-a": a, "data-s": s, "data-i": i, id: `${id}-up` }, same[0] === i),
        button("↓", { "aria-label": `↓ Move ${name} down`, title: "Move down (Alt+Down)", "data-act": "story-down", "data-a": a, "data-s": s, "data-i": i, id: `${id}-down` }, same[same.length - 1] === i),
        button("←", { "aria-label": `← Move ${name} to the previous step`, title: "Previous step (Alt+Left)", "data-act": "story-left", "data-a": a, "data-s": s, "data-i": i, id: `${id}-left` }, pos === 0),
        button("→", { "aria-label": `→ Move ${name} to the next step`, title: "Next step (Alt+Right)", "data-act": "story-right", "data-a": a, "data-s": s, "data-i": i, id: `${id}-right` }, pos === flat.length - 1),
        button("×", { "aria-label": `× Remove ${name}`, title: "Remove this story", class: "delete", "data-act": "story-del", "data-a": a, "data-s": s, "data-i": i }))));
  }

  // Up and down move among the stories in the same step and release, so the
  // swap is always with the card you can see above or below.
  function moveWithinSlice(a, s, i, dir) {
    const stories = map.activities[a].steps[s].stories;
    const rel = stories[i].release;
    let j = i + dir;
    while (stories[j] && stories[j].release !== rel) j += dir;
    if (!stories[j]) return null;
    const m = M.normalize(JSON.parse(JSON.stringify(map)));
    const list = m.activities[a].steps[s].stories;
    const [x] = list.splice(i, 1);
    list.splice(j, 0, x);
    return { map: m, at: { a, s, i: j } };
  }

  $("map").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-act]");
    if (!b) return;
    const a = Number(b.dataset.a);
    const s = Number(b.dataset.s);
    const i = Number(b.dataset.i);
    const r = Number(b.dataset.r);
    const act = b.dataset.act;
    switch (act) {
      case "act-left":
      case "act-right": {
        const d = act === "act-left" ? -1 : 1;
        return apply(`moving ${M.activityLabel(map, a)}`, M.moveActivity(map, a, d), `act-${a + d}-${act.slice(4)}`);
      }
      case "act-del": {
        const n = M.activityLabel(map, a);
        apply(`removing ${n}`, M.removeActivity(map, a), map.activities.length > 1 ? `act-${Math.max(0, a - 1)}` : "add-activity");
        return say(`Removed ${n}, with its steps and stories.${undoHint()}`);
      }
      case "step-add":
        if (map.activities[a].steps.length >= M.MAX_STEPS) return say(`An activity can have up to ${M.MAX_STEPS} steps.`, "warn");
        return apply("adding a step", M.addStep(map, a), `step-${a}-${map.activities[a].steps.length}`);
      case "step-left":
      case "step-right": {
        const d = act === "step-left" ? -1 : 1;
        const flat = M.flatSteps(map);
        const pos = flat.findIndex((p) => p.a === a && p.s === s);
        const next = M.moveStep(map, a, s, d);
        // Inside an activity the step swaps places; at its edge it joins the
        // next activity and keeps its place in the order.
        const inside = Boolean(map.activities[a].steps[s + d]);
        const after = M.flatSteps(next)[inside ? pos + d : pos];
        return apply(`moving ${M.stepLabel(map, a, s)}`, next, after ? `step-${after.a}-${after.s}-${act.slice(5)}` : null);
      }
      case "step-del": {
        const n = M.stepLabel(map, a, s);
        apply(`removing ${n}`, M.removeStep(map, a, s), `act-${a}`);
        return say(`Removed ${n}, with its stories.${undoHint()}`);
      }
      case "rel-up":
      case "rel-down": {
        const d = act === "rel-up" ? -1 : 1;
        return apply(`moving ${M.releaseLabel(map, map.releases[r].id)}`, M.moveRelease(map, r, d), `rel-${r + d}-${act.slice(4)}`);
      }
      case "rel-del": {
        const n = M.releaseLabel(map, map.releases[r].id);
        apply(`removing ${n}`, M.removeRelease(map, r), map.releases.length > 1 ? `rel-${Math.max(0, r - 1)}` : "add-release");
        return say(`Removed ${n}. Its stories are now under ${M.UNPLANNED_NAME}.${undoHint()}`);
      }
      case "story-add": {
        if (map.activities[a].steps[s].stories.length >= M.MAX_STORIES) return say(`A step can have up to ${M.MAX_STORIES} stories.`, "warn");
        return apply("adding a story", M.addStory(map, a, s, "", b.dataset.rel), `story-${a}-${s}-${map.activities[a].steps[s].stories.length}`);
      }
      case "story-del": {
        const n = map.activities[a].steps[s].stories[i].text || "the story";
        apply(`removing ${n}`, M.removeStory(map, a, s, i), `add-${a}-${s}-${map.activities[a].steps[s].stories[i].release || "none"}`);
        return say(`Removed ${n}.${undoHint()}`);
      }
      default:
        return moveStoryBy(a, s, i, act.replace("story-", ""), true);
    }
  });

  function moveStoryBy(a, s, i, way, fromButton) {
    let out = null;
    if (way === "up") out = moveWithinSlice(a, s, i, -1);
    else if (way === "down") out = moveWithinSlice(a, s, i, 1);
    else if (way === "left") out = M.moveStoryAcross(map, a, s, i, -1);
    else if (way === "right") out = M.moveStoryAcross(map, a, s, i, 1);
    if (!out || (out.at.a === a && out.at.s === s && out.at.i === i)) return false;
    const base = `story-${out.at.a}-${out.at.s}-${out.at.i}`;
    const name = map.activities[a].steps[s].stories[i].text || "the story";
    apply(`moving ${name}`, out.map, fromButton ? `${base}-${way}` : base);
    if (way === "left" || way === "right") say(`Moved to ${M.stepLabel(map, out.at.a, out.at.s)} under ${M.activityLabel(map, out.at.a)}.`);
    return true;
  }

  const ARROWS = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

  $("map").addEventListener("keydown", (e) => {
    const t = e.target;
    if (!t.classList.contains("story-text") || !e.altKey || !ARROWS[e.key]) return;
    e.preventDefault();
    moveStoryBy(Number(t.dataset.a), Number(t.dataset.s), Number(t.dataset.i), ARROWS[e.key], false);
  });

  $("map").addEventListener("change", (e) => {
    const t = e.target;
    if (!t.classList.contains("story-rel")) return;
    const a = Number(t.dataset.a);
    const s = Number(t.dataset.s);
    const i = Number(t.dataset.i);
    apply("moving a story to another release", M.setStoryRelease(map, a, s, i, t.value), `story-${a}-${s}-${i}-rel`);
    say(`Moved to ${M.releaseLabel(map, t.value)}.`);
  });

  // A structural change: keep an undo step, take the new map, redraw, save,
  // and put focus back. If the button used is now disabled (moved to the
  // end), focus its neighbour in the same control instead.
  function apply(label, next, focus, select) {
    if (JSON.stringify(next) !== JSON.stringify(map)) pushUndo(label, JSON.stringify(map), sampleShowing);
    map = next;
    renderMap();
    changed();
    if (!focus) return;
    const el = $(focus);
    if (!el) return;
    if (el.disabled) {
      const other = el.parentElement && el.parentElement.querySelector("button:not(:disabled)");
      if (other) other.focus();
    } else el.focus();
    if (select && el.select) el.select();
  }

  function focusId(id) {
    const el = $(id);
    if (el) el.focus();
  }

  // A name field, and a copy of its text that only shows when printing, so
  // a long name isn't cut off at the field's width on paper.
  function textInput(id, label, value, placeholder, set) {
    const input = h("input", { type: "text", id, autocomplete: "off", "aria-label": label, placeholder });
    input.value = value;
    const printed = h("span", { class: "print-text", "aria-hidden": "true" }, value);
    input.addEventListener("input", () => {
      set(input.value);
      printed.textContent = input.value;
      edited();
    });
    const both = document.createDocumentFragment();
    both.append(input, printed);
    return both;
  }

  // ---------------------------------------------------------------------------
  // Checks, summary, export

  function refresh() {
    result = M.check(map);
    const line = M.summaryLine(map, result);
    const holes = result.issues.some((x) => x.level === "error");
    const warns = result.issues.some((x) => x.level === "warning");
    $("check-status").textContent = line;
    $("check-status").className = `check-status${holes ? " check-status--warn" : !warns && map.activities.length ? " check-status--ok" : ""}`;
    paintHoles();
    relabel();
    renderChecks();
    renderSummary();
    renderExport();
  }

  // Typing can open or close a hole without a redraw, so the marks are
  // updated in place. The flag's words follow the first release's name.
  function paintHoles() {
    const holes = new Set(result.holes);
    const text = M.holeLabel(map);
    for (const el of $("map").querySelectorAll(".act-col[data-a], .slice--first .cell[data-a]")) {
      const on = holes.has(Number(el.dataset.a));
      el.classList.toggle("is-hole", on);
      const flag = el.querySelector(".hole-flag");
      if (flag) {
        flag.hidden = !on;
        if (flag.textContent !== text) flag.textContent = text;
      }
    }
  }

  // Renaming a release doesn't redraw the map, so the release names shown
  // in each story's list and in the "+ Story" buttons are updated here.
  function relabel() {
    for (const select of $("map").querySelectorAll(".story-rel")) {
      for (const option of select.options) {
        const name = M.releaseLabel(map, option.value);
        if (option.textContent !== name) option.textContent = name;
      }
    }
    for (const b of $("map").querySelectorAll(".add-story")) {
      const label = `+ Story: add a story to ${M.stepLabel(map, Number(b.dataset.a), Number(b.dataset.s))} in ${M.releaseLabel(map, b.dataset.rel)}`;
      if (b.getAttribute("aria-label") !== label) b.setAttribute("aria-label", label);
    }
  }

  function renderChecks() {
    const groups = ["error", "warning", "info"].map((level) => result.issues.filter((x) => x.level === level));
    const out = [];
    if (!groups[0].length && map.activities.length && map.releases.length) {
      out.push(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every activity has at least one story in the first release."));
    }
    const shown = groups.flat();
    if (shown.length) {
      const list = h("ul", { class: "issues" });
      for (const x of shown.slice(0, 40)) {
        const item = h("li", { class: `issue issue--${x.level}` }, h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.text));
        const target = M.issueTarget(map, x);
        if (target) {
          const go = h("button", { type: "button", class: "link" }, target.label);
          go.addEventListener("click", () => goTo(target.id));
          item.append(h("p", { class: "issue__actions" }, go));
        }
        list.append(item);
      }
      if (shown.length > 40) list.append(h("li", { class: "issue issue--info" }, `And ${shown.length - 40} more.`));
      out.push(list);
    }
    $("checks").replaceChildren(...out);
  }

  function renderSummary() {
    const sum = M.releaseSummary(map);
    const table = h("table", { class: "summary-table" },
      h("caption", { class: "visually-hidden" }, "Stories in each release"),
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Release"),
        h("th", { scope: "col", class: "num" }, "Stories"),
        h("th", { scope: "col" }, "Share of all stories"),
        h("th", { scope: "col", class: "num" }, "Activities covered"))),
      h("tbody", null, ...sum.rows.filter((r) => r.id !== M.UNPLANNED || r.stories).map((r, i) => {
        const pct = Math.round(r.share * 100);
        const short = i === 0 && r.id !== M.UNPLANNED && r.activities < sum.activities;
        return h("tr", null,
          h("th", { scope: "row" }, r.name),
          h("td", { class: "num" }, String(r.stories)),
          h("td", null, h("span", { class: "bar", "aria-hidden": "true" }, h("span", { class: "bar__fill", style: null, "data-w": pct })), h("span", { class: "share" }, `${pct}%`)),
          h("td", { class: `num${short ? " too-many" : ""}` }, `${r.activities} of ${sum.activities}`));
      })),
      h("tfoot", null, h("tr", null, h("th", { scope: "row" }, "Total"), h("td", { class: "num" }, String(sum.total)), h("td", null), h("td", null))));
    // Widths are set from script, not a style attribute, so the page's
    // Content Security Policy can keep inline styles blocked.
    for (const fill of table.querySelectorAll(".bar__fill")) fill.style.width = `${fill.dataset.w}%`;
    $("summary").replaceChildren(h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Stories in each release, scrolls sideways" }, table));
  }

  function renderExport() {
    const format = $("format").value;
    const backlog = format === "backlog";
    $("backlog-for-wrap").hidden = !backlog;
    $("backlog-hint").hidden = !backlog;
    if (backlog && $("backlog-for").value !== map.backlog) $("backlog-for").value = map.backlog;
    $("export").value = backlog ? M.toBacklogCSV(map, map.backlog) : format === "csv" ? M.toCSV(map) : M.toMarkdown(map);
  }

  $("format").addEventListener("change", renderExport);

  // The Backlog CSV's target is kept with the map, so it's still chosen next
  // time. It isn't an edit to the map, so it has no Undo step of its own.
  $("backlog-for").addEventListener("change", (e) => {
    map.backlog = M.normalize({ backlog: e.target.value }).backlog;
    renderExport();
    if (!sampleShowing) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, SAVE_DELAY);
    }
  });

  $("copy").addEventListener("click", () => {
    copyText($("export").value, () => {
      flashCopied($("copy"));
      say("Copied.", "ok");
    });
  });

  // HTML for Word, Outlook, Confluence, Jira and Teams, and tab-separated
  // text, so Excel pastes into columns. Both go on the clipboard together.
  $("copy-formatted").addEventListener("click", () => {
    const btn = $("copy-formatted");
    const html = M.toHTML(map);
    const text = M.toTSV(map);
    const plainOnly = () => copyText(text, () => {
      flashCopied(btn);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return plainOnly();
    let item;
    try {
      item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
    } catch (e) {
      return plainOnly();
    }
    navigator.clipboard.write([item]).then(() => {
      flashCopied(btn);
      say("Copied as a table. Paste it into Word, Outlook, Confluence, Jira or Teams, or into Excel to get columns.", "ok");
    }, plainOnly);
  });

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden", "aria-hidden": "true" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  // The button itself says "Copied" for two seconds, where the eye already is.
  const copiedTimers = new Map();
  function flashCopied(btn) {
    if (!copiedTimers.has(btn)) btn.dataset.label = btn.textContent;
    clearTimeout(copiedTimers.get(btn));
    btn.textContent = "Copied";
    copiedTimers.set(btn, setTimeout(() => {
      btn.textContent = btn.dataset.label;
      copiedTimers.delete(btn);
    }, 2000));
  }

  $("download").addEventListener("click", () => {
    const format = $("format").value;
    const csv = format === "csv" || format === "backlog";
    // A byte order mark tells Excel the CSV is UTF-8, so characters such as
    // "é" or "€" open correctly. It's only in the file, never in a copy.
    const body = csv ? `\uFEFF${$("export").value}` : $("export").value;
    const blob = new Blob([body], { type: csv ? "text/csv;charset=utf-8" : "text/markdown;charset=utf-8" });
    const base = slug(map.name) || "story-map";
    const file = format === "backlog" ? `${base}-backlog-${map.backlog}.csv` : `${base}.${csv ? "csv" : "md"}`;
    const a = h("a", { href: URL.createObjectURL(blob), download: file });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  function load(next) {
    map = M.normalize(next);
    $("name").value = map.name;
    renderMap();
  }

  function edited() {
    refresh();
    changed();
  }

  // The map has been changed by the user: a sample on screen becomes their
  // work, the note goes, a sample link leaves the address (it would win
  // over the saved map on reload), and the map is saved shortly.
  function changed() {
    if (sampleShowing) adopt(ADOPTED[sampleKind]);
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (sampleShowing) adopt(ADOPTED[sampleKind]);
    if (M.saveWork(storage, map)) noteSaved();
  }

  // Tells the workspace the project's map changed: its name and counts
  // show on My workspace.
  function noteSaved() {
    if (!W) return;
    try {
      W.saved(M.TOOL_ID, { title: map.name, summary: M.summary(map) });
    } catch (e) {
      // Only the note on My workspace is missed; the map itself is saved.
    }
  }

  // The first change to a sample, before anything is saved: the saved map,
  // if it's real work, is copied to the backup and becomes an undo step, so
  // the first Undo brings it back.
  function adopt(note) {
    sampleShowing = false;
    updateBack();
    const earlier = M.backupSavedWork(storage);
    if (!earlier) return;
    pushUndo(`making the ${sampleKind === "shared" ? "shared copy" : "example"} your work`, JSON.stringify(earlier), false);
    // The field being typed in shouldn't add its own step on top, or the
    // first Undo would only take the typing back.
    editStart = null;
    say(note);
    adoptNote = note;
    setTimeout(() => (adoptNote = ""), 0);
  }

  // Shows what's on screen as an unsaved sample, with its note: an example,
  // or a shared copy from a link.
  function showSample(kind) {
    sampleShowing = true;
    sampleKind = kind === "shared" ? "shared" : "example";
    showNote(NOTE[sampleKind]);
    updateBack();
  }

  // "Back to my work" shows only while a sample is on screen and there is
  // real work saved to go back to.
  function updateBack() {
    const saved = sampleShowing ? M.loadWork(storage) : null;
    $("state-note-back").hidden = !(saved && !M.isBlankWork(saved));
  }

  // saved, when given, is what was saved in this browser before the step
  // (null for nothing). Undo puts it back when it returns to a sample, so
  // rows or a template taken out don't come back on the next visit.
  function pushUndo(label, json, sample, saved) {
    undoStack.push({ label, json, sample: Boolean(sample), kind: sampleKind, saved });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // " Undo brings it back." after a removal, unless the same click made a
  // sample your work: then the first Undo brings back your earlier work.
  function undoHint() {
    return adoptNote ? "" : " Undo brings it back.";
  }

  function hasWork() {
    return !M.isBlankWork(map);
  }

  function savedRaw() {
    try {
      return storage ? storage.getItem(M.STORAGE_KEY) : null;
    } catch (e) {
      return null;
    }
  }

  function restoreSaved(raw) {
    try {
      if (!storage) return;
      if (raw === null) storage.removeItem(M.STORAGE_KEY);
      else storage.setItem(M.STORAGE_KEY, raw);
    } catch (e) {
      // Storage is blocked: nothing was saved to take back.
    }
  }

  // Fields that edit the map. The sample list and export controls change
  // it in other ways, with their own undo steps.
  function isMapField(el) {
    return el.matches('input[type="text"], textarea') && (el.id === "name" || Boolean(el.closest("#map")));
  }

  function goTo(id) {
    const el = $(id);
    if (!el) return;
    el.scrollIntoView({ block: "center", inline: "nearest" });
    el.focus({ preventScroll: true });
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function say(message, tone) {
    const status = $("status");
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    // Keep the "your earlier work is kept" line when the same action says more.
    status.textContent = adoptNote && message !== adoptNote ? `${message} ${adoptNote}` : message;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" ? 15000 : 8000);
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  }

  function button(text, attrs, disabled) {
    const b = h("button", { type: "button", ...attrs }, text);
    b.disabled = Boolean(disabled);
    return b;
  }

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) if (val !== null && val !== undefined) el.setAttribute(k, val);
    for (const c of children) {
      if (c === null || c === undefined || c === "" || c === false) continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------------------------------------------------------------------------
  // The project bar (../shared/workspace.js): comments can be about each
  // activity, step and story, and "Go to" takes you to its field.

  function commentItems() {
    return M.commentItems(map).map(({ id, label }) => ({ id, label }));
  }

  function focusItem(id) {
    const item = M.commentItems(map).find((x) => x.id === id);
    if (item) goTo(item.target);
  }

  // The bar looks again after clicks and edits; this is for changes made
  // from code, such as the page starting.
  function refreshBar() {
    if (!bar) return;
    try {
      bar.refresh();
    } catch (e) {
      // The bar keeps what it showed.
    }
  }

  try {
    bar = W ? W.register(M.TOOL_ID, { items: commentItems, focusItem, isSample: () => sampleShowing, flush: flushSave }) : null;
  } catch (e) {
    bar = null;
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  //
  // In order: a share link (#share=…) opens as a shared copy, not saved; a
  // hand-off from another tool (#from=<tool>) adds its stories to the saved
  // map, or becomes the whole map when there's no saved work or it's blank;
  // then a sample link, saved work, and the example on a first visit.
  hideNote();
  start().then(refreshBar, refreshBar);

  async function start() {
    let badShare = false;
    if (W && W.hasShare()) {
      let s = null;
      try {
        s = await W.receiveShare(M.TOOL_ID);
      } catch (e) {
        s = null;
      }
      const shared = s ? M.readShared(s.data) : null;
      if (shared) {
        load(shared);
        showSample("shared");
        return;
      }
      // A link that couldn't be opened at all is explained in the bar.
      badShare = Boolean(s);
    }
    const incoming = window.AvinashHandoff ? window.AvinashHandoff.receive("story-map") : null;
    const received = incoming ? M.receiveHandoff(incoming, M.loadWork(storage)) : null;
    if (received) {
      const saved = M.loadWork(storage);
      const before = saved && !M.isBlankWork(saved) ? saved : null;
      load(received.map);
      pushUndo(`bringing in the stories from ${toolName(incoming.from)}`, JSON.stringify(before || M.blankMap()), false);
      saveNow();
      say(`Brought in ${M.count(received.added, "story")} from ${toolName(incoming.from)}. Undo takes them out again.${received.notes.length ? ` ${received.notes.join(" ")}` : ""}`, "ok");
    } else {
      const begin = M.startingPoint(location.hash, storage, M.SAMPLES, DEFAULT_SAMPLE);
      load(begin.map);
      if (begin.from === "example" || begin.from === "link") showSample("example");
      else if (begin.from === "saved") showNote(NOTE.saved);
      else if (begin.from === "damaged") showNote(NOTE.damaged);
      if (incoming) say(`Nothing came in from ${toolName(incoming.from)}: it had no stories to add.`, "warn");
    }
    if (badShare) say("That link doesn't hold a story map this page can open, so your own work is shown instead.", "warn");
  }

  function toolName(id) {
    const names = (window.AvinashHandoff && window.AvinashHandoff.TOOL_NAMES) || {};
    return names[id] || "another tool";
  }
})();
