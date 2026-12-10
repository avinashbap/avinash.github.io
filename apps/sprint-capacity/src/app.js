/*
 * The page: holds the plan being edited, draws the team and story rows,
 * reruns the forecast after every change and fills in the export.
 * Everything on screen is built with DOM methods and textContent, never
 * innerHTML.
 *
 * Rows are rebuilt only after structural changes (a person or story added,
 * moved or removed, a sample loaded). Typing in a field updates the plan in
 * place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const C = window.Capacity;
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "five-person-team";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

  // The plan as typed. Numbers are kept as typed (strings) so a half-typed
  // value isn't rewritten under the cursor; C.normalize reads them.
  let plan = C.blankPlan();
  let saveTimer = null;
  let statusTimer = null;
  const storage = C.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of C.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = C.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.plan);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own plan comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(C.blankPlan());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty plan for one person.");
    $("name").focus();
  }

  // ---------------------------------------------------------------------------
  // Sprint fields

  const FIELDS = { name: "name", days: "days", "normal-days": "normalDays", meetings: "meetingHours", low: "lowCapacity" };
  for (const [id, key] of Object.entries(FIELDS)) {
    $(id).addEventListener("input", (e) => {
      plan[key] = e.target.value;
      edited();
    });
  }

  document.querySelectorAll(".velocity").forEach((input) => {
    input.addEventListener("input", () => {
      plan.velocity[Number(input.dataset.i)] = input.value;
      edited();
    });
  });

  // ---------------------------------------------------------------------------
  // Team rows

  const MEMBER_FIELDS = [
    { key: "name", label: "Name", type: "text" },
    { key: "role", label: "Role", type: "text" },
    { key: "availability", label: "Availability %", type: "number", min: 0, max: 100, step: 5 },
    { key: "daysOff", label: "Days off", type: "number", min: 0, max: 60, step: 0.5 },
    { key: "hoursPerDay", label: "Hours per day", type: "number", min: 0, max: 24, step: 0.5 },
  ];

  $("add-member").addEventListener("click", () => {
    if (plan.members.length >= C.MAX_MEMBERS) return say(`A plan can have up to ${C.MAX_MEMBERS} people.`, "warn");
    plan.members.push(C.blankMember());
    renderTeam();
    edited();
    const inputs = document.querySelectorAll(".member-name");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function renderTeam() {
    const rows = plan.members.map((m, i) => {
      const label = m.name || `Person ${i + 1}`;
      const cells = MEMBER_FIELDS.map((f) => {
        const attrs = { type: f.type, class: f.key === "name" ? "member-name" : f.type === "number" ? "num-input" : null, autocomplete: "off", "aria-label": `${f.label} for ${label}` };
        if (f.type === "number") Object.assign(attrs, { min: f.min, max: f.max, step: f.step, inputmode: "decimal" });
        if (f.key === "name") attrs.placeholder = "Name";
        if (f.key === "role") attrs.placeholder = "For example: Developer";
        const input = h("input", attrs);
        input.value = m[f.key];
        input.addEventListener("input", () => {
          plan.members[i][f.key] = input.value;
          edited();
        });
        return h(f.key === "name" ? "th" : "td", f.key === "name" ? { scope: "row" } : { class: f.type === "number" ? "num" : null }, input);
      });
      const actions = h("div", { class: "row-actions" },
        button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": i }, i === 0),
        button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": i }, i === plan.members.length - 1),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this person", class: "delete", "data-act": "del", "data-i": i }, plan.members.length === 1));
      return h("tr", null, ...cells, h("td", { class: "num hours", id: `hours-${i}` }), h("td", null, actions));
    });
    $("team-body").replaceChildren(...rows);
    refresh();
  }

  $("team-body").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = plan.members[i].name || `Person ${i + 1}`;
    const kind = act.dataset.act;
    if (kind === "del") {
      plan.members.splice(i, 1);
    } else {
      const j = i + (kind === "up" ? -1 : 1);
      [plan.members[i], plan.members[j]] = [plan.members[j], plan.members[i]];
    }
    renderTeam();
    edited();
    if (kind === "del") {
      say(`Removed ${name}.`);
      $("add-member").focus();
    } else {
      const again = document.querySelector(`#team-body button[data-act="${kind}"][data-i="${i + (kind === "up" ? -1 : 1)}"]`);
      if (again && !again.disabled) again.focus();
    }
  });

  // ---------------------------------------------------------------------------
  // Story rows

  $("add-story").addEventListener("click", () => {
    if (plan.stories.length >= C.MAX_STORIES) return say(`A plan can have up to ${C.MAX_STORIES} stories.`, "warn");
    plan.stories.push({ name: "", points: "" });
    renderStories();
    edited();
    const inputs = document.querySelectorAll(".story-name");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function renderStories() {
    const rows = plan.stories.map((s, i) => {
      const label = s.name || `Story ${i + 1}`;
      const name = h("input", { type: "text", class: "story-name", autocomplete: "off", "aria-label": `Story ${i + 1} name`, placeholder: "Name this story" });
      name.value = s.name;
      name.addEventListener("input", () => {
        plan.stories[i].name = name.value;
        edited();
      });
      const points = h("input", { type: "number", class: "num-input", min: 0, step: 1, inputmode: "decimal", autocomplete: "off", "aria-label": `Points for ${label}` });
      points.value = s.points;
      points.addEventListener("input", () => {
        plan.stories[i].points = points.value;
        edited();
      });
      const remove = button("×", { "aria-label": `× Remove ${label}`, title: "Remove this story", class: "delete", "data-i": i });
      return h("tr", null, h("th", { scope: "row" }, name), h("td", { class: "num" }, points), h("td", null, h("div", { class: "row-actions" }, remove)));
    });
    $("stories-body").replaceChildren(...rows);
    if (!rows.length) $("stories-body").append(h("tr", null, h("td", { colspan: "3", class: "empty" }, "No stories yet. Add the ones you plan to take on, to compare with the forecast.")));
    refresh();
  }

  $("stories-body").addEventListener("click", (e) => {
    const b = e.target.closest("button.delete");
    if (!b) return;
    const i = Number(b.dataset.i);
    const name = plan.stories[i].name || `Story ${i + 1}`;
    plan.stories.splice(i, 1);
    renderStories();
    edited();
    say(`Removed ${name}.`);
    $("add-story").focus();
  });

  // ---------------------------------------------------------------------------
  // Forecast and export

  function refresh() {
    const r = C.forecast(plan);
    r.people.forEach((x, i) => {
      const cell = $(`hours-${i}`);
      if (cell) cell.textContent = C.fmt(x.available);
    });
    $("team-total").textContent = C.fmt(r.total);
    $("stories-total").textContent = r.hasStories ? C.fmt(r.planned) : "";

    const line = $("forecast-line");
    line.textContent = C.summaryLine(r);
    const serious = r.warnings.some((w) => w.level !== "info");
    line.className = `check-status ${serious ? "check-status--warn" : "check-status--ok"}`;

    const figures = [
      ["Available hours", `${C.fmt(r.total)}`],
      ["Normal hours", `${C.fmt(r.normal)}`],
      ["Capacity", `${r.percent}% of normal`],
      ["Points forecast", r.points ? String(r.points.expected) : "Needs past velocity"],
      ["Range", r.points ? `${r.points.low}–${r.points.high}` : "–"],
      ["Planned", r.hasStories ? `${C.fmt(r.planned)} points` : "No stories yet"],
    ];
    $("figures").replaceChildren(...figures.map(([k, v]) => h("div", { class: "figure" }, h("dt", null, k), h("dd", null, v))));

    renderPeople(r);
    renderWarnings(r);
    renderExport();
  }

  // A table with a bar for each person; the numbers are the text equivalent.
  function renderPeople(r) {
    const most = Math.max(1, ...r.people.map((x) => x.normal));
    const table = h("table", { class: "summary-table" },
      h("caption", { class: "visually-hidden" }, "Available hours per person, against a normal sprint"),
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Person"),
        h("th", { scope: "col" }, "Role"),
        h("th", { scope: "col", class: "num" }, "Days present"),
        h("th", { scope: "col", class: "num" }, "Meeting hours"),
        h("th", { scope: "col", class: "num" }, "Available"),
        h("th", { scope: "col", class: "num" }, "Normal"),
        h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Bar")))),
      h("tbody", null, ...r.people.map((x) => h("tr", { class: x.available <= 0 ? "is-zero" : null },
        h("th", { scope: "row" }, x.label),
        h("td", null, x.role),
        h("td", { class: "num" }, C.fmt(x.present)),
        h("td", { class: "num" }, C.fmt(x.meetings)),
        h("td", { class: "num" }, C.fmt(x.available)),
        h("td", { class: "num" }, C.fmt(x.normal)),
        h("td", { "aria-hidden": "true" }, bar(x.available, x.normal, most))))));
    $("people").replaceChildren(h("div", { class: "table-wrap" }, table));
  }

  function bar(value, normal, most) {
    const track = h("span", { class: "bar" });
    const ghost = h("span", { class: "bar__normal" });
    ghost.style.width = `${(normal / most) * 100}%`;
    const fill = h("span", { class: "bar__fill" });
    fill.style.width = `${(value / most) * 100}%`;
    track.append(ghost, fill);
    return track;
  }

  function renderWarnings(r) {
    const box = $("warnings");
    if (!r.warnings.length) return box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Everyone has hours, capacity is close to normal and the plan fits the forecast."));
    box.replaceChildren(h("ul", { class: "issues" }, ...r.warnings.map((x) =>
      h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text)))));
  }

  function renderExport() {
    $("export").value = $("format").value === "md" ? C.toMarkdown(plan) : C.toCSV(plan);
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
    const md = $("format").value === "md";
    const blob = new Blob([$("export").value], { type: md ? "text/markdown" : "text/csv" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(C.normalize(plan).name) || "sprint-capacity"}.${md ? "md" : "csv"}` });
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
    plan = C.normalize(next);
    $("name").value = plan.name;
    $("days").value = plan.days;
    $("normal-days").value = plan.normalDays;
    $("meetings").value = plan.meetingHours;
    $("low").value = plan.lowCapacity;
    document.querySelectorAll(".velocity").forEach((input) => (input.value = plan.velocity[Number(input.dataset.i)]));
    renderTeam();
    renderStories();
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
    C.saveWork(storage, plan);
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
  const start = C.startingPoint(location.hash, storage, C.SAMPLES, DEFAULT_SAMPLE);
  load(start.plan);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
