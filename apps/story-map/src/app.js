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
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const M = window.StoryMap;
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Hole", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "online-grocery";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

  let map = M.blankMap();
  let result = M.check(map);
  let saveTimer = null;
  let statusTimer = null;
  const storage = M.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of M.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = M.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.map);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own map comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(M.blankMap());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty map.");
    focusId("act-0");
  }

  $("name").addEventListener("input", (e) => {
    map.name = e.target.value;
    edited();
  });

  $("add-activity").addEventListener("click", () => {
    if (map.activities.length >= M.MAX_ACTIVITIES) return say(`A map can have up to ${M.MAX_ACTIVITIES} activities.`, "warn");
    apply(M.addActivity(map), `act-${map.activities.length}`);
  });

  $("add-release").addEventListener("click", () => {
    if (map.releases.length >= M.MAX_RELEASES) return say(`A map can have up to ${M.MAX_RELEASES} releases.`, "warn");
    apply(M.addRelease(map), `rel-${map.releases.length}`, true);
  });

  // ---------------------------------------------------------------------------
  // The map

  function renderMap() {
    const table = $("map");
    const caption = table.querySelector("caption");
    result = M.check(map);
    const holes = new Set(result.holes);
    const flat = M.flatSteps(map);
    const firstName = map.releases.length ? M.releaseLabel(map, map.releases[0].id) : "";

    // Row 1: activities. Row 2: steps.
    const actRow = h("tr", null, h("td", { class: "corner", rowspan: "2" }, h("span", { class: "corner__text" }, "Activities, then steps")));
    const stepRow = h("tr", null);
    map.activities.forEach((act, a) => {
      const label = M.activityLabel(map, a);
      const input = textInput(`act-${a}`, `Activity ${a + 1} name`, act.name, "Name this activity", (v) => (map.activities[a].name = v));
      const hole = firstName ? h("span", { class: "flag flag--error hole-flag", hidden: holes.has(a) ? null : "" }, `Nothing in ${firstName}`) : null;
      const actions = h("div", { class: "row-actions" },
        button("←", { "aria-label": `← Move ${label} left`, title: "Move left", "data-act": "act-left", "data-a": a, id: `act-${a}-left` }, a === 0),
        button("→", { "aria-label": `→ Move ${label} right`, title: "Move right", "data-act": "act-right", "data-a": a, id: `act-${a}-right` }, a === map.activities.length - 1),
        button("+ Step", { "aria-label": `+ Step: add a step to ${label}`, title: "Add a step", "data-act": "step-add", "data-a": a }),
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
    input.addEventListener("input", () => {
      map.activities[a].steps[s].stories[i].text = input.value;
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
    return h("li", { class: "card" }, input, h("div", { class: "card-tools" },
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
        return apply(M.moveActivity(map, a, d), `act-${a + d}-${act.slice(4)}`);
      }
      case "act-del": {
        const n = M.activityLabel(map, a);
        apply(M.removeActivity(map, a), map.activities.length > 1 ? `act-${Math.max(0, a - 1)}` : "add-activity");
        return say(`Removed ${n}.`);
      }
      case "step-add":
        if (map.activities[a].steps.length >= M.MAX_STEPS) return say(`An activity can have up to ${M.MAX_STEPS} steps.`, "warn");
        return apply(M.addStep(map, a), `step-${a}-${map.activities[a].steps.length}`);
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
        return apply(next, after ? `step-${after.a}-${after.s}-${act.slice(5)}` : null);
      }
      case "step-del": {
        const n = M.stepLabel(map, a, s);
        apply(M.removeStep(map, a, s), `act-${a}`);
        return say(`Removed ${n}.`);
      }
      case "rel-up":
      case "rel-down": {
        const d = act === "rel-up" ? -1 : 1;
        return apply(M.moveRelease(map, r, d), `rel-${r + d}-${act.slice(4)}`);
      }
      case "rel-del": {
        const n = M.releaseLabel(map, map.releases[r].id);
        apply(M.removeRelease(map, r), map.releases.length > 1 ? `rel-${Math.max(0, r - 1)}` : "add-release");
        return say(`Removed ${n}. Its stories are now under ${M.UNPLANNED_NAME}.`);
      }
      case "story-add": {
        if (map.activities[a].steps[s].stories.length >= M.MAX_STORIES) return say(`A step can have up to ${M.MAX_STORIES} stories.`, "warn");
        return apply(M.addStory(map, a, s, "", b.dataset.rel), `story-${a}-${s}-${map.activities[a].steps[s].stories.length}`);
      }
      case "story-del": {
        const n = map.activities[a].steps[s].stories[i].text || "the story";
        apply(M.removeStory(map, a, s, i), `add-${a}-${s}-${map.activities[a].steps[s].stories[i].release || "none"}`);
        return say(`Removed ${n}.`);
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
    apply(out.map, fromButton ? `${base}-${way}` : base);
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
    apply(M.setStoryRelease(map, a, s, i, t.value), `story-${a}-${s}-${i}-rel`);
    say(`Moved to ${M.releaseLabel(map, t.value)}.`);
  });

  // A structural change: take the new map, redraw, save, and put focus back.
  // If the button used is now disabled (moved to the end), focus its
  // neighbour in the same control instead.
  function apply(next, focus, select) {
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

  function textInput(id, label, value, placeholder, set) {
    const input = h("input", { type: "text", id, autocomplete: "off", "aria-label": label, placeholder });
    input.value = value;
    input.addEventListener("input", () => {
      set(input.value);
      edited();
    });
    return input;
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
    renderChecks();
    renderSummary();
    renderExport();
  }

  // Typing can open or close a hole without a redraw, so the marks are
  // updated in place.
  function paintHoles() {
    const holes = new Set(result.holes);
    for (const el of $("map").querySelectorAll(".act-col[data-a], .slice--first .cell[data-a]")) {
      const on = holes.has(Number(el.dataset.a));
      el.classList.toggle("is-hole", on);
      const flag = el.querySelector(".hole-flag");
      if (flag) flag.hidden = !on;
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
        list.append(h("li", { class: `issue issue--${x.level}` }, h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.text)));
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
    $("summary").replaceChildren(h("div", { class: "table-wrap" }, table));
  }

  function renderExport() {
    $("export").value = $("format").value === "csv" ? M.toCSV(map) : M.toMarkdown(map);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", () => {
    const text = $("export").value;
    const done = () => say("Copied.", "ok");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(done));
    else fallbackCopy(done);
  });

  function fallbackCopy(done) {
    $("export").select();
    document.execCommand("copy");
    done();
  }

  $("download").addEventListener("click", () => {
    const csv = $("format").value === "csv";
    const blob = new Blob([$("export").value], { type: csv ? "text/csv" : "text/markdown" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(map.name) || "story-map"}.${csv ? "csv" : "md"}` });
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

  function changed() {
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    M.saveWork(storage, map);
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
    status.textContent = message;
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
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  hideNote();
  const start = M.startingPoint(location.hash, storage, M.SAMPLES, DEFAULT_SAMPLE);
  load(start.map);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
