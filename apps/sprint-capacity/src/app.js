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
 * until it's changed. A sample never replaces saved work by itself: the
 * first change to a sample copies the saved work to a backup key and keeps
 * it as an Undo step. Undo also brings back anything removed or cleared.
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
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved plan couldn't be read, so the page starts with an empty one.",
  };
  // Projects, share links and comments (../shared/workspace.js). The page
  // works without it.
  const W = window.AvinashWorkspace || null;
  const ADOPT = "This example is now your work. Your earlier work is kept: Undo brings it back.";

  // The plan as typed. Numbers are kept as typed (strings) so a half-typed
  // value isn't rewritten under the cursor; C.normalize reads them.
  let plan = C.blankPlan();
  let saveTimer = null;
  let statusTimer = null;
  let showingSample = false;   // an untouched sample or shared copy is on screen; it isn't saved until it's changed
  let sampleNote = NOTE.example; // what the note says about it
  let holdStatus = false;      // keeps the "This example is now your work" message for the rest of this event
  const undoStack = [];        // { label, json, sample, note }
  const storage = C.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of C.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // plan saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = C.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    const had = showingSample || !C.isBlankWork(plan);
    if (had) record(`loading the ${s.label.toLowerCase()} sample`);
    load(s.plan);
    showingSample = true;
    history.replaceState(null, "", `#sample=${s.id}`);
    showSampleNote(NOTE.example);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to an empty plan, saved at once, so a reload shows the empty plan
  // and not the example. Undo brings the old plan back while the tab is open.
  function startOver() {
    const had = showingSample || !C.isBlankWork(plan);
    if (had) record("starting over");
    adoptSample();
    load(C.blankPlan());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with an empty plan for one person.${had ? " Undo brings back the old one." : ""}`);
    $("name").focus();
  }

  $("state-note-back").addEventListener("click", () => {
    const saved = C.loadWork(storage);
    if (!saved) return;
    showingSample = false;
    load(saved);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    refreshBar();
    say("Back to your work.");
    $("name").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    showingSample = false;
    load(JSON.parse(last.json));
    if (last.sample) {
      clearTimeout(saveTimer);
      saveTimer = null;
      showingSample = true;
      showSampleNote(last.note);
    } else changed();
    refreshBar();
    say(`Undid ${last.label}.`);
  });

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
    { key: "availability", label: "Availability %", type: "number" },
    { key: "daysOff", label: "Days off", type: "number" },
    { key: "hoursPerDay", label: "Hours per day", type: "number" },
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
        // Numbers are typed as text, so "80%" and "1,5" can be read and a
        // blank or odd value can be pointed out next to the field.
        const id = `member-${i}-${f.key}`;
        const attrs = { type: "text", id, class: f.key === "name" ? "member-name" : f.type === "number" ? "num-input" : null, autocomplete: "off", "aria-label": `${f.label} for ${label}` };
        if (f.type === "number") Object.assign(attrs, { inputmode: "decimal", "aria-describedby": `${id}-note` });
        if (f.key === "name") attrs.placeholder = "Name";
        if (f.key === "role") attrs.placeholder = "For example: Developer";
        const input = h("input", attrs);
        input.value = m[f.key];
        input.addEventListener("input", () => {
          plan.members[i][f.key] = input.value;
          edited();
        });
        const note = f.type === "number" ? h("span", { class: "field-note", id: `${id}-note`, hidden: "" }) : null;
        return h(f.key === "name" ? "th" : "td", f.key === "name" ? { scope: "row" } : { class: f.type === "number" ? "num" : null }, input, note);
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
      record(`removing ${name}`);
      plan.members.splice(i, 1);
    } else {
      const j = i + (kind === "up" ? -1 : 1);
      [plan.members[i], plan.members[j]] = [plan.members[j], plan.members[i]];
    }
    renderTeam();
    edited();
    if (kind === "del") {
      say(`Removed ${name}. Undo brings it back.`);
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
      const name = h("input", { type: "text", id: `story-${i}-name`, class: "story-name", autocomplete: "off", "aria-label": `Story ${i + 1} name`, placeholder: "Name this story" });
      name.value = s.name;
      name.addEventListener("input", () => {
        plan.stories[i].name = name.value;
        edited();
      });
      const points = h("input", { type: "text", id: `story-${i}-points`, class: "num-input", inputmode: "decimal", autocomplete: "off", "aria-label": `Points for ${label}`, "aria-describedby": `story-${i}-points-note` });
      points.value = s.points;
      points.addEventListener("input", () => {
        plan.stories[i].points = points.value;
        edited();
      });
      const remove = button("×", { "aria-label": `× Remove ${label}`, title: "Remove this story", class: "delete", "data-i": i });
      const note = h("span", { class: "field-note", id: `story-${i}-points-note`, hidden: "" });
      return h("tr", null, h("th", { scope: "row" }, name), h("td", { class: "num" }, points, note), h("td", null, h("div", { class: "row-actions" }, remove)));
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
    record(`removing ${name}`);
    plan.stories.splice(i, 1);
    renderStories();
    edited();
    say(`Removed ${name}. Undo brings it back.`);
    $("add-story").focus();
  });

  // ---------------------------------------------------------------------------
  // Paste or open planned stories (../shared/import.js draws the panel)

  // Add puts the stories after the ones planned and never removes any;
  // Replace swaps the planned stories. Only the stories change: the sprint
  // and team stay as typed. An example on screen isn't the person's plan,
  // so the stories start a plan of their own instead of joining it. Either
  // way there's an Undo step and the plan is saved at once.
  if (window.AvinashImport) {
    window.AvinashImport.panel($("import-box"), {
      idPrefix: "sc-imp",
      fields: C.STORY_FIELDS,
      hint: "Put column names in the first row, such as Story and Points. Jira and Azure DevOps exports work too: Summary or Title is the story, and Story Points, Story point estimate or Effort are the points. Tabs, commas and semicolons all work.",
      onImport({ records, mode }) {
        flushSave();
        const wasSample = showingSample;
        const res = C.importStories(wasSample ? C.blankPlan() : plan, records, mode);
        const notes = C.importNotes(res);
        if (!res.added) {
          say(`Nothing was added. ${notes.join(" ")}`.trim(), "warn");
          return false;
        }
        record(mode === "replace" ? "replacing the planned stories" : "adding the stories");
        const kept = adoptSample(true);
        if (wasSample) load(res.plan);
        else {
          plan = res.plan;
          renderStories();
        }
        changed();
        saveNow();
        let message = mode === "replace" && !wasSample ? `Replaced the planned stories with ${storyCount(res.added)}.` : `Added ${storyCount(res.added)}.`;
        if (notes.length) message += ` ${notes.join(" ")}`;
        message += kept ? " Your earlier work is kept: Undo brings it back."
          : mode === "replace" || wasSample ? " Undo brings back what you had." : " Undo takes them out again.";
        say(message, "ok");
        return message;
      },
    });
  }

  function storyCount(n) {
    return `${n} ${n === 1 ? "story" : "stories"}`;
  }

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

    markNotes(r.notes);
    renderPeople(r);
    renderWarnings(r);
    renderExport();
  }

  // A short note next to each field whose number isn't the one typed, such
  // as "Blank, so using 10", and an outline on the field.
  function markNotes(notes) {
    document.querySelectorAll(".field-note").forEach((el) => {
      el.textContent = "";
      el.hidden = true;
    });
    document.querySelectorAll("main input.is-odd").forEach((el) => el.classList.remove("is-odd"));
    for (const n of notes) {
      const note = $(`${n.id}-note`);
      if (note) {
        note.textContent = n.hint;
        note.hidden = false;
      }
      const input = $(n.id);
      if (input) input.classList.add("is-odd");
    }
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
    $("people").replaceChildren(h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Available hours per person, scrolls sideways" }, table));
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
        h("p", { class: "issue__text" }, x.text),
        x.fix && $(x.fix.id) ? h("p", { class: "issue__actions" }, button(`Go to ${x.fix.label}`, { class: "go-to", "data-go": x.fix.id })) : null))));
  }

  // "Go to …" scrolls to the field at fault and puts the cursor in it.
  $("warnings").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-go]");
    const el = b && $(b.dataset.go);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    if (el.select) el.select();
  });

  function renderExport() {
    $("export").value = $("format").value === "md" ? C.toMarkdown(plan) : C.toCSV(plan);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flash(btn);
      say("Copied.", "ok");
    });
  });

  // HTML and tab-separated text together, so Word, Outlook, Confluence, Jira
  // and Teams get tables and Excel gets columns.
  $("copy-formatted").addEventListener("click", (e) => copyFormatted(e.currentTarget, C.toHTML(plan), C.toTSV(plan)));

  function copyFormatted(btn, html, text) {
    const plain = () => copyText(text, () => {
      flash(btn);
      say("Copied as plain text; your browser can't copy formatting.");
    });
    if (!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write)) return plain();
    const item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    navigator.clipboard.write([item]).then(() => {
      flash(btn);
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.", "ok");
    }, plain);
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  // The button says "Copied" for 2 seconds.
  function flash(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(Number(btn.dataset.timer));
    btn.dataset.timer = String(setTimeout(() => (btn.textContent = btn.dataset.label), 2000));
  }

  $("download").addEventListener("click", () => {
    const md = $("format").value === "md";
    // The CSV starts with a byte order mark, so Excel reads it as UTF-8.
    const blob = md ? new Blob([$("export").value], { type: "text/markdown" }) : new Blob(["\uFEFF" + $("export").value], { type: "text/csv;charset=utf-8" });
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

  // The plan has been changed by the user: a sample becomes their work, the
  // note goes, a sample link leaves the address (it would win over the saved
  // plan on reload) and the change is saved shortly.
  function changed() {
    adoptSample();
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // The first change to a sample makes it the user's work. The plan saved
  // before goes to the backup key and onto the undo list, and the status
  // line says so, unless quiet leaves the message to the caller. Returns
  // true when there was saved work.
  function adoptSample(quiet) {
    if (!showingSample) return false;
    showingSample = false;
    const earlier = C.backupWork(storage);
    if (!earlier) return false;
    pushUndo("your changes to the example", JSON.stringify(earlier), false);
    if (!quiet) {
      say(ADOPT);
      holdStatus = true;
      setTimeout(() => (holdStatus = false), 0);
    }
    return true;
  }

  function pushUndo(label, json, sample) {
    undoStack.push({ label, json, sample: Boolean(sample), note: sampleNote });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Called just before a change made with a button, so Undo can go back to
  // the plan as it is now.
  function record(label) {
    pushUndo(label, JSON.stringify(plan), showingSample);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (C.saveWork(storage, plan) && W) W.saved(C.TOOL_ID, C.workInfo(plan));
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  // A share link pasted into this tab (only the part after # changes, so the
  // page doesn't reload by itself) opens the way it would in a new tab.
  window.addEventListener("hashchange", () => {
    if (!W || !W.hasShare()) return;
    flushSave();
    location.reload();
  });

  // The project bar looks again after clicks and edits; this is for changes
  // made from code, such as a sample or shared copy going away.
  function refreshBar() {
    if (wsBar) wsBar.refresh();
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  // The example (or shared copy) note, with "Back to my work" when there's
  // saved work to go back to.
  function showSampleNote(text) {
    sampleNote = text || NOTE.example;
    showNote(sampleNote);
    const saved = C.loadWork(storage);
    $("state-note-back").hidden = !(saved && !C.isBlankWork(saved));
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function say(message, tone) {
    if (holdStatus) return;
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
  //
  // Another tool may have sent stories here (#from=<tool>). They're added to
  // the saved plan's planned stories, or start a new plan when nothing is
  // saved, with an Undo step that takes them out again.
  //
  // The order: a share link (#share=), then a hand-off (#from=), then a
  // sample link (#sample=), then saved work, then the example.
  hideNote();
  const wsBar = W ? W.register(C.TOOL_ID, {
    items: () => C.commentItems(plan).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const it = C.commentItems(plan).find((x) => x.id === id);
      const el = it && $(it.field);
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.focus({ preventScroll: true });
    },
    isSample: () => showingSample,
    flush: flushSave,
  }) : null;
  if (W && W.hasShare()) openSharedLink();
  else begin();

  // A shared copy shows like a sample: it isn't saved until it's changed.
  async function openSharedLink() {
    let shared = null;
    try {
      shared = await W.receiveShare(C.TOOL_ID);
    } catch (e) {
      shared = null;
    }
    const got = shared ? C.workFrom(shared.data) : null;
    if (!got) {
      begin();
      if (shared) say("That link doesn't hold a sprint plan this tool can read, so your own work is showing.", "warn");
      return;
    }
    load(got);
    showingSample = true;
    showSampleNote(NOTE.shared);
    refreshBar();
  }

  function begin() {
    const incoming = window.AvinashHandoff ? window.AvinashHandoff.receive(C.TOOL_ID) : null;
    const start = C.startingPoint(location.hash, storage, C.SAMPLES, DEFAULT_SAMPLE);
    const got = incoming ? C.fromHandoff(start.from === "saved" ? start.plan : null, incoming) : null;
    if (got && got.added) {
      const before = start.from === "saved" ? start.plan : C.blankPlan();
      pushUndo(`bringing in the stories from ${toolName(incoming.from)}`, JSON.stringify(before), false);
      load(got.plan);
      saveNow();
      const notes = C.importNotes(got);
      say(`Brought in ${storyCount(got.added)} from ${toolName(incoming.from)}.${notes.length ? ` ${notes.join(" ")}` : ""} Undo takes them out again.`, "ok");
    } else {
      load(start.plan);
      if (start.from === "example" || start.from === "link") {
        showingSample = true;
        showSampleNote(NOTE.example);
      } else if (start.from === "saved") showNote(NOTE.saved);
      else if (start.from === "damaged") showNote(NOTE.damaged);
      if (incoming) say(`Nothing came in from ${toolName(incoming.from)}: it sent no stories this plan can use.`, "warn");
    }
    refreshBar();
  }

  function toolName(id) {
    const names = window.AvinashHandoff ? window.AvinashHandoff.TOOL_NAMES : {};
    return names[id] || "another tool";
  }
})();
