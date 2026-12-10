/*
 * The page: holds the plan being edited, draws the task rows, reruns the
 * schedule after every change and redraws the chart, the table, the checks
 * and the export. Everything on screen is built with DOM methods and
 * textContent, never innerHTML, because pasted rows are untrusted text.
 *
 * The task rows are rebuilt only after structural changes (a task added,
 * moved or removed, an import). Typing in a field updates the plan in
 * place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const G = window.Gantt;
  const $ = (id) => document.getElementById(id);
  const SVG_NS = "http://www.w3.org/2000/svg";
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "website-relaunch";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

  let plan = G.blankPlan();
  let result = G.schedule(plan);
  let saveTimer = null;
  let statusTimer = null;
  const storage = G.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of G.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = G.SAMPLES.find((x) => x.id === e.target.value);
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
    load(G.blankPlan());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with one empty task.");
    const first = document.querySelector(".task-name");
    if (first) first.focus();
  }

  $("paste-toggle").addEventListener("click", () => togglePaste(true));
  $("paste-cancel").addEventListener("click", () => togglePaste(false));

  function togglePaste(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  $("paste-import").addEventListener("click", () => {
    const out = G.importPlan($("paste").value);
    showNotes(out.notes);
    if (!out.plan) {
      say(out.notes[out.notes.length - 1] || "Nothing to import.", "warn");
      return;
    }
    out.plan.name = plan.name;
    load(out.plan);
    showNotes(out.notes);
    changed();
    $("paste").value = "";
    togglePaste(false);
    say(`Imported ${count(out.plan.tasks.length, "task")}.`, "ok");
  });

  function showNotes(notes) {
    const list = $("import-notes");
    list.replaceChildren(...notes.slice(0, 20).map((n) => h("li", null, n)));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = notes.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Task rows

  $("name").addEventListener("input", (e) => {
    plan.name = e.target.value;
    edited();
  });

  $("add-task").addEventListener("click", () => {
    if (plan.tasks.length >= G.MAX_TASKS) return say(`A plan can have up to ${G.MAX_TASKS} tasks.`, "warn");
    plan = G.addTask(plan);
    renderRows();
    edited();
    const inputs = document.querySelectorAll(".task-name");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  const FIELDS = [
    { key: "group", head: "Group", type: "text", cls: "group-input", hint: "Group or phase" },
    { key: "name", head: "Task", type: "text", cls: "task-name", hint: "Task name" },
    { key: "start", head: "Start", type: "date", cls: "date-input", hint: "Start date" },
    { key: "days", head: "Working days", type: "number", cls: "days-input", hint: "Working days" },
    { key: "end", head: "Or end date", type: "date", cls: "date-input", hint: "End date" },
    { key: "after", head: "Depends on", type: "text", cls: "after-input", hint: "Depends on" },
    { key: "milestone", head: "Milestone", type: "checkbox", cls: "", hint: "Milestone" },
    { key: "done", head: "% done", type: "number", cls: "done-input", hint: "Percent done" },
  ];

  function renderRows() {
    const table = $("tasks");
    const caption = table.querySelector("caption");
    const head = h("thead", null, h("tr", null,
      h("th", { scope: "col", class: "num" }, "#"),
      ...FIELDS.map((f) => h("th", { scope: "col", class: f.type === "checkbox" ? "center" : null }, f.head)),
      h("th", { scope: "col" }, "Ends"),
      h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Row actions"))));
    const body = h("tbody", null);
    plan.tasks.forEach((task, ti) => {
      const row = h("tr", { "data-task": ti }, h("th", { scope: "row", class: "num" }, String(ti + 1), h("div", { class: "flags", id: `flags-${ti}` })));
      for (const f of FIELDS) {
        const attrs = { type: f.type, class: f.cls || null, "data-key": f.key, "data-i": ti, "aria-label": `${f.hint}, row ${ti + 1}`, autocomplete: "off" };
        if (f.key === "days") Object.assign(attrs, { min: "1", max: "2000", step: "1", inputmode: "numeric" });
        if (f.key === "done") Object.assign(attrs, { min: "0", max: "100", step: "5", inputmode: "numeric" });
        if (f.key === "name") attrs.placeholder = "Name this task";
        if (f.key === "after") attrs.placeholder = "Task name or #row";
        const input = h("input", attrs);
        if (f.type === "checkbox") input.checked = task.milestone;
        else input.value = task[f.key] === null || task[f.key] === undefined ? "" : String(task[f.key]);
        if (f.key === "days" || f.key === "end") input.disabled = task.milestone;
        row.append(h("td", { class: f.type === "checkbox" ? "center" : null }, input));
      }
      row.append(h("td", { class: "ends", id: `ends-${ti}` }));
      const label = task.name || `Task ${ti + 1}`;
      row.append(h("td", null, h("div", { class: "row-actions" },
        button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": ti }, ti === 0),
        button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": ti }, ti === plan.tasks.length - 1),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this task", class: "delete", "data-act": "del", "data-i": ti }))));
      body.append(row);
    });
    table.replaceChildren(caption, head, body);
    refresh();
  }

  $("tasks").addEventListener("input", (e) => {
    const input = e.target.closest("input[data-key]");
    if (!input) return;
    const t = plan.tasks[Number(input.dataset.i)];
    const key = input.dataset.key;
    if (key === "milestone") {
      t.milestone = input.checked;
      input.closest("tr").querySelectorAll('input[data-key="days"], input[data-key="end"]').forEach((x) => (x.disabled = t.milestone));
    } else if (key === "days") t.days = G.readDays(input.value);
    else if (key === "done") t.done = G.readDone(input.value);
    else t[key] = input.value;
    edited();
  });

  $("tasks").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = plan.tasks[i].name || `Task ${i + 1}`;
    const kind = act.dataset.act;
    plan = kind === "del" ? G.removeTask(plan, i) : G.moveTask(plan, i, kind === "up" ? -1 : 1);
    renderRows();
    edited();
    if (kind === "del") say(`Removed ${name}. Tasks that pointed to it by row number may now point to another task.`);
    else {
      const again = document.querySelector(`button[data-act="${kind}"][data-i="${i + (kind === "up" ? -1 : 1)}"]`);
      if (again && !again.disabled) again.focus();
    }
  });

  // ---------------------------------------------------------------------------
  // Schedule, chart, table, checks, export

  function refresh() {
    result = G.schedule(plan);
    result.rows.forEach((r, i) => {
      const cell = $(`ends-${i}`);
      if (cell) cell.textContent = r.end === null ? "" : G.niceDate(r.end);
    });
    renderFlags();
    renderChart();
    renderSchedule();
    renderChecks();
    renderExport();
    const status = $("check-status");
    status.textContent = G.summaryLine(result);
    const bad = result.issues.some((x) => x.level !== "info");
    status.className = `check-status${result.counted ? (bad ? " check-status--warn" : " check-status--ok") : ""}`;
    $("project-dates").textContent = result.counted
      ? `Starts ${G.niceDate(result.projectStart)}, ends ${G.niceDate(result.projectEnd)}: ${count(result.totalDays, "working day")}.`
      : "";
  }

  function renderFlags() {
    result.byTask.forEach((issues, ti) => {
      const box = $(`flags-${ti}`);
      if (!box) return;
      box.replaceChildren(...issues.filter((x) => x.level !== "info").map((x) => h("span", { class: `flag flag--${x.level}` }, shortFlag(x))));
      const row = box.closest("tr");
      row.classList.toggle("has-error", issues.some((x) => x.level === "error"));
      row.classList.toggle("has-warning", !issues.some((x) => x.level === "error") && issues.some((x) => x.level === "warning"));
      row.classList.toggle("is-critical", Boolean(result.rows[ti] && result.rows[ti].critical));
    });
  }

  function shortFlag(x) {
    return { loop: "Loop", self: "Loop", "early-start": "Moved", "unknown-dep": "Unknown link", "no-start": "No start", "no-length": "No length", "end-before-start": "Ends early", "no-name": "No name" }[x.kind] || LEVEL[x.level];
  }

  function renderChart() {
    const lay = G.layout(result, { today: G.todayDay() });
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${lay.width} ${lay.height}`);
    svg.setAttribute("width", String(lay.width));
    svg.setAttribute("height", String(lay.height));
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-labelledby", "svg-title");
    svg.setAttribute("aria-describedby", "schedule-title");
    svg.setAttribute("class", "gantt");
    const title = document.createElementNS(SVG_NS, "title");
    title.id = "svg-title";
    title.textContent = `Gantt chart${plan.name ? ` for ${plan.name}` : ""}. ${G.summaryLine(result)}. The table below has the same plan.`;
    svg.append(title);
    for (const it of lay.items) {
      const el = document.createElementNS(SVG_NS, it.tag);
      for (const [k, v] of Object.entries(it.attrs)) el.setAttribute(k, String(v));
      if (it.title) {
        const t = document.createElementNS(SVG_NS, "title");
        t.textContent = it.title;
        el.append(t);
      }
      if (it.text !== undefined) el.append(document.createTextNode(it.text));
      svg.append(el);
    }
    $("chart-wrap").replaceChildren(svg);
  }

  function renderSchedule() {
    const rows = result.rows.filter((r) => r.used);
    if (!rows.length) return $("schedule").replaceChildren(h("p", { class: "empty" }, "Add a task to see the plan."));
    const table = h("table", { class: "schedule-table" },
      h("caption", { class: "visually-hidden" }, "The plan: one task per row, with its dates"),
      h("thead", null, h("tr", null, ...["Group", "Task", "Starts", "Ends", "Working days", "Waits for", "% done", "Critical"].map((x, i) => h("th", { scope: "col", class: [4, 6].includes(i) ? "num" : null }, x)))),
      h("tbody", null, ...rows.map((r) => h("tr", { class: r.critical ? "is-critical" : null },
        h("td", null, r.group),
        h("th", { scope: "row" }, r.label, r.milestone ? h("span", { class: "tag" }, "Milestone") : null),
        h("td", null, r.start === null ? "No dates yet" : G.niceDate(r.start)),
        h("td", null, r.end === null ? "" : G.niceDate(r.end)),
        h("td", { class: "num" }, r.milestone ? "0" : r.days === null ? "" : String(r.days)),
        h("td", null, r.deps.map((j) => result.rows[j].label).join(", ")),
        h("td", { class: "num" }, `${r.done}%`),
        h("td", null, r.critical ? "Yes" : "")))));
    const path = result.criticalPath.length
      ? h("p", { class: "summary-line" }, h("strong", null, "Critical path: "), result.criticalPath.map((i) => result.rows[i].label).join(" → "))
      : null;
    $("schedule").replaceChildren(table);
    if (path) $("schedule").append(path);
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted && !result.issues.length) return box.replaceChildren(h("p", { class: "empty" }, "Add a task with a start date to check the plan."));
    const items = [];
    if (result.counted) items.push(h("li", { class: "issue issue--info" },
      h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, "Project end: "), G.niceDate(result.projectEnd)),
      h("p", { class: "issue__text" }, `The plan starts on ${G.niceDate(result.projectStart)} and takes ${count(result.totalDays, "working day")}.`)));
    for (const x of result.issues) items.push(h("li", { class: `issue issue--${x.level}` },
      h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
      h("p", { class: "issue__text" }, x.text)));
    const nodes = [h("ul", { class: "issues" }, ...items)];
    if (!result.issues.some((x) => x.level !== "info")) nodes.unshift(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every task has dates, no task starts before the task it waits for, and there are no loops."));
    box.replaceChildren(...nodes);
  }

  function renderExport() {
    $("export").value = $("format").value === "md" ? G.toMarkdown(result) : G.toCSV(result);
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
    download($("export").value, md ? "text/markdown" : "text/csv", md ? "md" : "csv");
  });

  $("download-svg").addEventListener("click", () => {
    download(G.toSVG(result, { today: G.todayDay() }), "image/svg+xml", "svg");
  });

  function download(text, type, ext) {
    const blob = new Blob([text], { type });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(plan.name) || "gantt-chart"}.${ext}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  }

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  function load(next) {
    plan = G.normalize(next);
    $("name").value = plan.name;
    showNotes([]);
    renderRows();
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
    G.saveWork(storage, plan);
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

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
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
  const start = G.startingPoint(location.hash, storage, G.SAMPLES, DEFAULT_SAMPLE);
  load(start.plan);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
