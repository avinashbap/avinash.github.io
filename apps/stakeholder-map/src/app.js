/*
 * The page. Builds everything with DOM methods, never innerHTML, because
 * names and notes are typed by the user. The logic lives in src/map.js.
 */
(function () {
  "use strict";

  const M = window.StakeholderMap;
  const DEFAULT_SAMPLE = "ordering-system";
  const SAVE_DELAY = 400;
  const SIZE = 400;
  const SVG = "http://www.w3.org/2000/svg";
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

  const $ = (id) => document.getElementById(id);
  const storage = M.openStorage(window);
  let map = M.blankMap();
  let saveTimer = null;
  let statusTimer = null;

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
    say(`Loaded the sample “${s.label}”. It's made up.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(M.blankMap());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty map.");
    $("name").focus();
  }

  $("name").addEventListener("input", (e) => {
    map.name = e.target.value;
    changed();
    renderOutputs();
  });

  $("add-person").addEventListener("click", () => {
    map.people.push(M.blankPerson());
    changed();
    renderAll();
    $(`p-name-${map.people.length - 1}`).focus();
  });

  // One listener for every field in the table.
  $("people-body").addEventListener("input", onField);
  $("people-body").addEventListener("change", onField);

  function onField(e) {
    const el = e.target;
    const i = Number(el.dataset.row);
    const field = el.dataset.field;
    if (!field || !map.people[i]) return;
    map.people[i][field] = field === "influence" || field === "interest" ? M.clampScore(el.value) : el.value;
    map.people[i] = M.normalizePerson(map.people[i]);
    changed();
    if (field === "name" || field === "notes") {
      if (e.type === "input") renderOutputs();
      return;
    }
    $(`p-quad-${i}`).textContent = M.quadrantOf(map.people[i]).label;
    renderOutputs();
  }

  $("people-body").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-remove]");
    if (!btn) return;
    const i = Number(btn.dataset.remove);
    const label = M.displayName(map.people[i], i);
    map.people.splice(i, 1);
    changed();
    renderAll();
    say(`Removed ${label}.`);
    const next = $(`p-remove-${Math.min(i, map.people.length - 1)}`);
    (next || $("add-person")).focus();
  });

  // ---------------------------------------------------------------------------
  // Export

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", async () => {
    const value = $("export").value;
    try {
      await navigator.clipboard.writeText(value);
      say("Copied.", "ok");
    } catch (e) {
      $("export").select();
      say("Couldn't copy. The text is selected: press Ctrl+C to copy it.", "warn");
    }
  });

  $("download").addEventListener("click", () => {
    const format = $("format").value;
    const base = M.slug(map.name) || "stakeholder-map";
    const name = format === "csv" ? `${base}.csv` : `${base}.md`;
    const type = format === "csv" ? "text/csv" : "text/markdown";
    const body = format === "csv" ? `﻿${$("export").value}` : $("export").value;
    const url = URL.createObjectURL(new Blob([body], { type: `${type};charset=utf-8` }));
    const link = h("a", { href: url, download: name, class: "visually-hidden" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Downloaded ${name}.`, "ok");
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // Drawing

  function load(next) {
    map = M.normalize(next);
    renderAll();
  }

  function renderAll() {
    $("name").value = map.name;
    renderPeople();
    renderOutputs();
  }

  function renderOutputs() {
    renderGrid();
    renderQuadrants();
    renderRisks();
    renderPlan();
    renderExport();
  }

  function renderPeople() {
    const body = $("people-body");
    body.replaceChildren();
    map.people.forEach((p, i) => {
      const label = M.displayName(p, i);
      body.append(h("tr", null,
        h("td", { class: "num" }, String(i + 1)),
        h("td", null,
          h("label", { for: `p-name-${i}`, class: "visually-hidden" }, `Name or role of stakeholder ${i + 1}`),
          h("input", { type: "text", id: `p-name-${i}`, value: p.name, "data-row": i, "data-field": "name", autocomplete: "off", placeholder: "Role or name" })),
        h("td", null, scoreSelect(i, "influence", p.influence)),
        h("td", null, scoreSelect(i, "interest", p.interest)),
        h("td", null,
          h("label", { for: `p-attitude-${i}`, class: "visually-hidden" }, `Attitude of stakeholder ${i + 1}`),
          select(`p-attitude-${i}`, i, "attitude", M.ATTITUDES.map((a) => [a, M.ATTITUDE_LABELS[a]]), p.attitude)),
        h("td", null,
          h("label", { for: `p-notes-${i}`, class: "visually-hidden" }, `Notes about stakeholder ${i + 1}`),
          h("input", { type: "text", id: `p-notes-${i}`, value: p.notes, "data-row": i, "data-field": "notes", autocomplete: "off" })),
        h("td", { id: `p-quad-${i}`, class: "quad-cell" }, M.quadrantOf(p).label),
        h("td", null, h("button", { type: "button", id: `p-remove-${i}`, "data-remove": i, "aria-label": `Remove ${label}` }, "Remove"))));
    });
    $("people-empty").hidden = map.people.length > 0;
  }

  function scoreSelect(i, field, value) {
    const id = `p-${field}-${i}`;
    const frag = document.createDocumentFragment();
    frag.append(
      h("label", { for: id, class: "visually-hidden" }, `${field === "influence" ? "Influence" : "Interest"} of stakeholder ${i + 1}, 1 to 5`),
      select(id, i, field, [1, 2, 3, 4, 5].map((n) => [String(n), String(n)]), String(value)));
    return frag;
  }

  function select(id, row, field, options, value) {
    const el = h("select", { id, "data-row": row, "data-field": field });
    for (const [v, text] of options) {
      const o = h("option", { value: v }, text);
      if (v === String(value)) o.selected = true;
      el.append(o);
    }
    return el;
  }

  function svg(tag, attrs, ...children) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
    for (const c of children) el.append(typeof c === "string" ? document.createTextNode(c) : c);
    return el;
  }

  function renderGrid() {
    const pad = 44;
    const total = SIZE + pad + 16;
    const root = svg("svg", { viewBox: `0 0 ${total} ${total}`, role: "img", "aria-labelledby": "grid-svg-title grid-svg-desc", class: "grid-svg" });
    const people = M.activePeople(map);
    root.append(
      svg("title", { id: "grid-svg-title" }, `Power/interest grid${map.name.trim() ? ` for ${map.name.trim()}` : ""}`),
      svg("desc", { id: "grid-svg-desc" }, people.length
        ? people.map((p) => M.describePerson(p, p.index)).join(" ")
        : "No stakeholders yet."));
    const g = svg("g", { transform: `translate(${pad} 8)` });
    const half = (SIZE / M.MAX) * 2; // the line between 2 and 3
    const split = SIZE - half; // y of the influence line
    const quads = [
      ["manage", half, 0, SIZE - half, split],
      ["satisfied", 0, 0, half, split],
      ["informed", half, split, SIZE - half, half],
      ["monitor", 0, split, half, half],
    ];
    for (const [id, x, y, w, hh] of quads) {
      g.append(svg("rect", { x, y, width: w, height: hh, class: `q q--${id}` }));
      g.append(svg("text", { x: x + 8, y: y + 20, class: "q-label" }, M.QUADRANTS.find((q) => q.id === id).label));
    }
    g.append(svg("rect", { x: 0, y: 0, width: SIZE, height: SIZE, class: "frame" }));
    for (let n = 1; n <= M.MAX; n += 1) {
      const c = (n - 0.5) * (SIZE / M.MAX);
      g.append(svg("text", { x: c, y: SIZE + 18, class: "tick", "text-anchor": "middle" }, String(n)));
      g.append(svg("text", { x: -10, y: SIZE - c + 4, class: "tick", "text-anchor": "end" }, String(n)));
    }
    g.append(svg("text", { x: SIZE / 2, y: SIZE + 36, class: "axis", "text-anchor": "middle" }, "Interest →"));
    g.append(svg("text", { x: -SIZE / 2, y: -30, class: "axis", "text-anchor": "middle", transform: "rotate(-90)" }, "Influence →"));
    for (const dot of M.layout(map, SIZE)) {
      const d = svg("g", { class: `dot dot--${dot.attitude}${dot.risk ? " dot--risk" : ""}` });
      if (dot.risk) d.append(svg("circle", { cx: dot.x, cy: dot.y, r: 17, class: "ring" }));
      d.append(svg("circle", { cx: dot.x, cy: dot.y, r: 12 }));
      d.append(svg("text", { x: dot.x, y: dot.y + 4, "text-anchor": "middle" }, String(dot.number)));
      g.append(d);
    }
    root.append(g);
    $("grid").replaceChildren(root);
  }

  function renderQuadrants() {
    const out = $("quadrants");
    out.replaceChildren();
    const table = h("table", { class: "quad-table" },
      h("caption", null, "Who is in each quadrant"),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Quadrant"), h("th", { scope: "col" }, "Stakeholders"))));
    const body = h("tbody");
    for (const g of M.groupByQuadrant(map)) {
      const list = g.people.length
        ? h("ul", null, ...g.people.map((p) => h("li", null,
          `${p.index + 1}. ${p.label} (${M.ATTITUDE_LABELS[p.attitude].toLowerCase()})`,
          M.isRisk(p) ? h("strong", { class: "flag" }, " Watch") : null)))
        : h("span", { class: "none" }, "Nobody");
      body.append(h("tr", null, h("th", { scope: "row" }, g.label, h("span", { class: "where" }, g.where)), h("td", null, list)));
    }
    table.append(body);
    out.append(table);
  }

  function renderRisks() {
    const r = M.risks(map);
    const out = $("risks");
    out.replaceChildren();
    if (!r.length) return;
    out.append(h("div", { class: "risk-box" },
      h("h3", null, `Watch closely: ${r.length === 1 ? "1 person is" : `${r.length} people are`} resistant with high influence`),
      h("p", null, "They can slow or stop the work. Meet them early, learn what worries them, and agree what would help."),
      h("ul", null, ...r.map((p) => h("li", null, h("strong", null, p.label), p.notes.trim() ? `: ${p.notes.trim()}` : "")))));
  }

  function renderPlan() {
    const out = $("plan");
    out.replaceChildren();
    const groups = M.groupByQuadrant(map).filter((g) => g.people.length);
    if (!groups.length) {
      out.append(h("p", { class: "empty" }, "Add stakeholders to see the plan."));
      return;
    }
    for (const g of groups) {
      out.append(h("div", { class: `plan-card plan-card--${g.id}` },
        h("h3", null, g.label),
        h("p", { class: "where" }, g.where),
        h("p", null, g.approach),
        h("p", null, h("strong", null, "How often: "), g.frequency),
        h("p", { class: "who" }, h("strong", null, "Who: "), g.people.map((p) => p.label).join(", "))));
    }
  }

  function renderExport() {
    $("export").value = $("format").value === "csv" ? M.toCSV(map) : M.toMarkdown(map);
  }

  // ---------------------------------------------------------------------------
  // Saving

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

  function say(text, kind) {
    const el = $("status");
    el.className = `status${kind ? ` status--${kind}` : ""}`;
    el.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { el.textContent = ""; }, 5000);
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
  // again when there is something to say.
  hideNote();
  const start = M.startingPoint(location.hash, storage, M.SAMPLES, DEFAULT_SAMPLE);
  load(start.map);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
