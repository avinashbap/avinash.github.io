/*
 * The page. Builds everything with DOM methods, never innerHTML, because
 * names and notes are typed by the user. The logic lives in src/map.js.
 *
 * Every change is saved in this browser shortly after it's made. A sample
 * (from the picker, a #sample= link or a first visit) is never saved by
 * itself: the first change to it makes it the user's work, and their own
 * earlier map goes on the Undo list and into a backup copy first.
 *
 * The map is saved in the project this page is on (../shared/workspace.js,
 * which also draws the project bar). A share link (#share=) opens as a
 * shared copy, which behaves like a sample: shown, not saved until changed.
 */
(function () {
  "use strict";

  const M = window.StakeholderMap;
  const W = window.AvinashWorkspace || null;
  const TOOL = "stakeholder-map";
  const DEFAULT_SAMPLE = "ordering-system";
  const SAVE_DELAY = 400;
  const SIZE = 400;
  const SVG = "http://www.w3.org/2000/svg";
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    exampleOverWork: "This is an example, so you can see how it works. Your own map is still saved: Back to my work brings it back.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved map couldn't be read, so the page starts with an empty map. Anything you add is saved as usual.",
    badLink: "That link doesn't hold a stakeholder map this page can open, so it shows your own work instead.",
  };
  const EARLIER = "your earlier work";
  const keptMessage = () => `This ${copyKind === "shared" ? "shared copy" : "example"} is now your work. Your earlier work is kept: Undo brings it back.`;

  const $ = (id) => document.getElementById(id);
  const storage = M.openStorage(window);
  const undoStack = [];
  const copiedTimers = new WeakMap();
  let map = M.blankMap();
  let saveTimer = null;
  let statusTimer = null;
  let sampleOnScreen = false; // an unchanged sample is showing, not the user's work
  let copyKind = "example"; // what that sample is: "example" or "shared" (from a share link)
  let editStart = null; // the map when focus entered a field, for undoing typed edits

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of M.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = M.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = !sampleOnScreen && hasWork();
    flushSave();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`, JSON.stringify(map));
    load(s.map);
    sampleOnScreen = true;
    copyKind = "example";
    history.replaceState(null, "", `#sample=${s.id}`);
    showSampleNote();
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your work." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to the empty map, saved at once, so a reload shows the empty map
  // and not the example. Undo brings the old map back while the tab is open.
  // The backup copy is removed too: on a shared computer Start over is how
  // you leave nothing behind.
  function startOver() {
    // On a sample, the user's own saved map is what Undo should bring back.
    const kept = sampleOnScreen && adoptSample(false);
    const had = !kept && hasWork();
    if (had) pushUndo("starting over", JSON.stringify(map));
    sampleOnScreen = false;
    load(M.blankMap());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    M.clearBackup(storage);
    say(kept
      ? "Started over with an empty map. Your earlier work is kept until you close this tab: Undo brings it back."
      : `Started over with an empty map.${had ? " Undo brings back the old one." : ""}`);
    $("name").focus();
  }

  $("state-note-back").addEventListener("click", () => {
    const saved = M.keepableWork(storage);
    hideNote();
    if (!saved) return;
    sampleOnScreen = false;
    load(saved);
    history.replaceState(null, "", location.pathname + location.search);
    refreshBar();
    say("Back to your work.");
    $("name").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    updateUndo();
    if (!last) return;
    sampleOnScreen = false;
    load(JSON.parse(last.json));
    changed();
    say(last.label === EARLIER ? "Your earlier work is back." : `Undid ${last.label}.`);
  });

  // ---------------------------------------------------------------------------
  // Editing

  $("name").addEventListener("input", (e) => {
    map.name = e.target.value;
    changed();
    renderOutputs();
  });

  $("add-person").addEventListener("click", () => {
    const kept = record("adding a stakeholder");
    map.people.push(M.blankPerson());
    changed();
    renderAll();
    if (kept) say(keptMessage());
    $(`p-name-${map.people.length - 1}`).focus();
  });

  // One listener for every field in the table: text fields on input, the
  // pickers on change.
  $("people-body").addEventListener("input", (e) => {
    if (e.target.tagName === "INPUT") onField(e.target);
  });
  $("people-body").addEventListener("change", (e) => {
    if (e.target.tagName === "SELECT") onField(e.target);
  });

  function onField(el) {
    const i = Number(el.dataset.row);
    const field = el.dataset.field;
    if (!field || !map.people[i]) return;
    map.people[i][field] = field === "influence" || field === "interest" ? M.scoreOf(el.value) : el.value;
    map.people[i] = M.normalizePerson(map.people[i]);
    changed();
    updateRow(i);
    renderOutputs();
  }

  $("people-body").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-remove]");
    if (!btn) return;
    const i = Number(btn.dataset.remove);
    const label = M.displayName(map.people[i], i);
    const kept = record(`removing ${label}`);
    map.people.splice(i, 1);
    changed();
    renderAll();
    say(kept ? keptMessage() : `Removed ${label}. Undo brings it back.`);
    const next = $(`p-remove-${Math.min(i, map.people.length - 1)}`);
    (next || $("add-person")).focus();
  });

  // Typing shouldn't add an undo step per key. The map as it was when a
  // field got focus becomes one step when the field's change is committed.
  // The field handlers above run first, because they sit deeper in the page.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isMapField(e.target)) editStart = JSON.stringify(map);
  });
  main.addEventListener("change", (e) => {
    if (!isMapField(e.target)) return;
    const now = JSON.stringify(map);
    if (editStart !== null && now !== editStart) pushUndo("your last edit", editStart);
    editStart = now;
  });

  // "Go to …" buttons and the dots on the grid take you to the field to fix.
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) focusField(go.dataset.go);
  });
  $("grid").addEventListener("keydown", (e) => {
    const go = e.target.closest("[data-go]");
    if (!go || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    focusField(go.dataset.go);
  });

  function focusField(id) {
    const el = $(id);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------------------
  // Paste or open rows (../shared/import.js draws the panel; it saves nothing)

  // The list the rows go into: the map on screen, or, while an untouched
  // sample is showing, the map saved in this browser (the sample isn't
  // anyone's list).
  function ownMap() {
    return sampleOnScreen ? (M.keepableWork(storage) || M.blankMap()) : M.normalize(map);
  }

  // Makes next the user's work in one step: Undo goes back to before, the
  // example note goes, and it's saved at once. With keep, the map saved
  // before is also copied to the backup key, as for a sample that's changed.
  function bringIn(next, undoLabel, before, keep) {
    flushSave();
    if (keep && sampleOnScreen) {
      const earlier = M.keepableWork(storage);
      if (earlier) M.saveBackup(storage, earlier);
    }
    pushUndo(undoLabel, JSON.stringify(before));
    sampleOnScreen = false;
    editStart = null;
    load(next);
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    saveNow();
  }

  if (window.AvinashImport) {
    window.AvinashImport.panel($("import-box"), {
      idPrefix: "sm-imp",
      fields: M.IMPORT_FIELDS,
      hint: "Put column names in the first row: Name or Role, Influence, Interest, Attitude and Notes. Scores can be 1 to 5, High, Medium or Low, or a percentage. Attitudes such as champion or blocker become supportive or resistant. This tool's own CSV download reads back in too.",
      onImport({ records, mode }) {
        const before = ownMap();
        const result = M.importPeople(before, records, mode, window.AvinashImport.readLevel);
        if (!result.added) return false;
        bringIn(result.map, mode === "replace" ? "replacing your list" : "the rows you added", before, mode === "replace");
        const who = result.added === 1 ? "1 stakeholder" : `${result.added} stakeholders`;
        const rate = result.unrated ? ` ${result.unrated === 1 ? "1 still needs" : `${result.unrated} still need`} an influence and an interest score.` : "";
        return mode === "replace"
          ? `Replaced your list with ${who}. Undo brings back what you had.${rate}`
          : `Added ${who}. Undo takes them out again.${rate}`;
      },
    });
  } else {
    $("import-details").hidden = true;
  }

  // ---------------------------------------------------------------------------
  // Next step: send the names to another tool (../shared/handoff.js)

  for (const btn of document.querySelectorAll("#handoff [data-to]")) {
    btn.addEventListener("click", () => {
      const payload = M.handoffPayload(map, btn.dataset.to);
      if (!payload) return;
      flushSave();
      if (!window.AvinashHandoff || !window.AvinashHandoff.send(payload)) {
        say("Couldn't open the other tool from here, because this browser is blocking the page's storage. Copy the names from the export instead.", "warn");
      }
    });
  }

  // Without the shared files (a copy of this folder on its own) there is
  // nowhere to send to, so the box stays out of the way.
  $("handoff").hidden = !window.AvinashHandoff;

  function renderHandoff() {
    const names = M.namedPeople(map);
    for (const btn of document.querySelectorAll("#handoff [data-to]")) btn.disabled = !names.length;
    $("handoff-hint").textContent = names.length
      ? `${names.length === 1 ? "1 name goes" : `${names.length} names go`} across, in table order.`
      : "Give at least one stakeholder a name or a role to send them.";
  }

  // ---------------------------------------------------------------------------
  // Export

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyPlain($("export").value).then(() => {
      flashCopied(btn);
      say("Copied.", "ok");
    }, () => {
      $("export").select();
      say("Couldn't copy. The text is selected: press Ctrl+C to copy it.", "warn");
    });
  });

  // HTML and plain text together, so Word, Outlook, Confluence, Jira and
  // Teams paste a real table, and Excel pastes it into columns.
  $("copy-formatted").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const html = M.toHTML(map);
    const plain = M.toPlainText(map);
    if (typeof window.ClipboardItem === "function" && navigator.clipboard && navigator.clipboard.write) {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        })]);
        flashCopied(btn);
        say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.", "ok");
        return;
      } catch (err) {
        // Copy plain text instead, below.
      }
    }
    try {
      await copyPlain(plain);
      flashCopied(btn);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    } catch (err) {
      say("Couldn't copy. Use Copy with the export below instead.", "warn");
    }
  });

  $("download").addEventListener("click", () => {
    const format = $("format").value;
    const base = M.slug(map.name) || "stakeholder-map";
    const csv = format === "csv";
    const name = csv ? `${base}.csv` : `${base}.md`;
    // The byte order mark tells Excel the file is UTF-8, so dashes and
    // accented names aren't garbled.
    const body = csv ? `\uFEFF${$("export").value}` : $("export").value;
    const type = csv ? "text/csv;charset=utf-8" : "text/markdown;charset=utf-8";
    const url = URL.createObjectURL(new Blob([body], { type }));
    const link = h("a", { href: url, download: name, class: "visually-hidden" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Downloaded ${name}.`, "ok");
  });

  // Download PNG: the grid as it's drawn, at its own size, with a key of
  // the numbered names under it so the picture reads on its own.
  $("download-png").addEventListener("click", async () => {
    const grid = $("grid").querySelector("svg");
    const IMG = window.AvinashImage;
    if (!grid || !IMG) return say("Couldn't make a picture in this browser. Use Print instead.", "warn");
    const button = $("download-png");
    button.disabled = true;
    try {
      const pic = IMG.inlineStyles(grid);
      const [, , w, gridH] = grid.getAttribute("viewBox").split(" ").map(Number);
      const key = M.gridKey(map, Math.floor((w - 40) / 7));
      const colour = {};
      for (const a of M.ATTITUDES) {
        const spot = grid.querySelector(`.dot--${a} .spot`);
        colour[a] = spot ? getComputedStyle(spot).fill : "#4A5263";
      }
      const ink = getComputedStyle(document.body).color;
      let y = gridH + 14;
      for (const k of key) {
        y += 22;
        const dot = document.createElementNS(SVG, "circle");
        for (const [a, v] of Object.entries({ cx: 14, cy: y - 5, r: 6, fill: colour[k.attitude] })) dot.setAttribute(a, v);
        const text = document.createElementNS(SVG, "text");
        for (const [a, v] of Object.entries({ x: 28, y, fill: ink, "font-size": 13, "font-weight": k.risk ? 700 : 400 })) text.setAttribute(a, v);
        text.textContent = k.text;
        pic.append(dot, text);
      }
      const tall = key.length ? y + 14 : gridH;
      pic.setAttribute("viewBox", `0 0 ${w} ${tall}`);
      pic.setAttribute("width", String(w));
      pic.setAttribute("height", String(tall));
      const blob = await IMG.toPng(new XMLSerializer().serializeToString(pic), { scale: 2 });
      const name = IMG.fileName(map.name.trim() || "stakeholder-map");
      IMG.download(blob, name);
      say(`Downloaded ${name}, a picture of the grid.`, "ok");
    } catch (e) {
      say("Couldn't make the picture in this browser. Use Print instead.", "warn");
    } finally {
      button.disabled = false;
    }
  });

  $("print").addEventListener("click", () => window.print());

  function copyPlain(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).catch(() => execCopy(text));
    return execCopy(text);
  }

  function execCopy(text) {
    return new Promise((resolve, reject) => {
      const back = document.activeElement;
      const area = h("textarea", { class: "visually-hidden", readonly: "" });
      area.value = text;
      document.body.append(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      area.remove();
      if (back && back.focus) back.focus();
      if (ok) resolve();
      else reject(new Error("Copy failed"));
    });
  }

  // The button itself says "Copied" for two seconds.
  function flashCopied(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(copiedTimers.get(btn));
    copiedTimers.set(btn, setTimeout(() => { btn.textContent = btn.dataset.label; }, 2000));
  }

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
    renderUnrated();
    renderGrid();
    renderQuadrants();
    renderRisks();
    renderPlan();
    renderExport();
    renderHandoff();
  }

  function renderPeople() {
    const body = $("people-body");
    body.replaceChildren();
    map.people.forEach((p, i) => {
      const label = M.displayName(p, i);
      const status = M.rowStatus(p);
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
        h("td", { id: `p-quad-${i}`, class: `quad-cell quad-cell--${status.id}` }, status.text),
        h("td", null, h("button", { type: "button", id: `p-remove-${i}`, "data-remove": i, "aria-label": `Remove ${label}` }, "Remove"))));
    });
    $("people-empty").hidden = map.people.length > 0;
  }

  // The Quadrant cell and the Remove button's name follow the row's fields.
  function updateRow(i) {
    const p = map.people[i];
    const status = M.rowStatus(p);
    const cell = $(`p-quad-${i}`);
    cell.textContent = status.text;
    cell.className = `quad-cell quad-cell--${status.id}`;
    $(`p-remove-${i}`).setAttribute("aria-label", `Remove ${M.displayName(p, i)}`);
  }

  function scoreSelect(i, field, value) {
    const id = `p-${field}-${i}`;
    const frag = document.createDocumentFragment();
    const options = [["", "Not rated"], ...[1, 2, 3, 4, 5].map((n) => [String(n), M.scoreLabel(n)])];
    frag.append(
      h("label", { for: id, class: "visually-hidden" }, `${field === "influence" ? "Influence" : "Interest"} of stakeholder ${i + 1}, 1 to 5, 3 or more is high`),
      select(id, i, field, options, value === null ? "" : String(value)));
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

  // Rows that aren't on the grid yet: not rated, or rated but with no name.
  // The note says how many and takes you to the first one.
  function renderUnrated() {
    const out = $("unrated");
    out.replaceChildren();
    const waiting = [];
    let toRate = 0;
    let toName = 0;
    map.people.forEach((p, i) => {
      const status = M.rowStatus(p);
      if (status.id === "unrated") {
        toRate += 1;
        waiting.push({ i, field: p.influence === null ? `p-influence-${i}` : `p-interest-${i}` });
      } else if (status.id === "unnamed") {
        toName += 1;
        waiting.push({ i, field: `p-name-${i}` });
      }
    });
    if (!waiting.length) return;
    const counts = [toRate ? `${toRate} to rate` : "", toName ? `${toName} to name` : ""].filter(Boolean).join(", ");
    const first = waiting[0];
    out.append(h("p", { class: "unrated-note" },
      `${counts}. Stakeholders join the grid, the quadrant counts and the plan once they have a name, an influence and an interest. `,
      h("button", { type: "button", class: "link go-to", "data-go": first.field }, `Go to ${M.displayName(map.people[first.i], first.i)}`)));
  }

  function renderGrid() {
    const pad = 44;
    const total = SIZE + pad + 16;
    const people = M.activePeople(map);
    // A group, not an image: each dot is a button that goes to its row.
    const root = svg("svg", { viewBox: `0 0 ${total} ${total}`, role: "group", "aria-labelledby": "grid-svg-title", "aria-describedby": "grid-svg-desc", class: "grid-svg" });
    root.append(
      svg("title", { id: "grid-svg-title" }, `Power/interest grid${map.name.trim() ? ` for ${map.name.trim()}` : ""}`),
      svg("desc", { id: "grid-svg-desc" }, people.length
        ? `${people.length === 1 ? "1 stakeholder" : `${people.length} stakeholders`} on the grid. Each dot is a button that takes you to that stakeholder's row.`
        : "No stakeholders on the grid yet."));
    const g = svg("g", { transform: `translate(${pad} 8)` });
    const art = svg("g", { "aria-hidden": "true" });
    const half = (SIZE / M.MAX) * 2; // the line between 2 and 3
    const split = SIZE - half; // y of the influence line
    const quads = [
      ["manage", half, 0, SIZE - half, split],
      ["satisfied", 0, 0, half, split],
      ["informed", half, split, SIZE - half, half],
      ["monitor", 0, split, half, half],
    ];
    for (const [id, x, y, w, hh] of quads) {
      art.append(svg("rect", { x, y, width: w, height: hh, class: `q q--${id}` }));
      art.append(svg("text", { x: x + 8, y: y + 20, class: "q-label" }, M.QUADRANTS.find((q) => q.id === id).label));
    }
    art.append(svg("rect", { x: 0, y: 0, width: SIZE, height: SIZE, class: "frame" }));
    for (let n = 1; n <= M.MAX; n += 1) {
      const c = (n - 0.5) * (SIZE / M.MAX);
      art.append(svg("text", { x: c, y: SIZE + 18, class: "tick", "text-anchor": "middle" }, String(n)));
      art.append(svg("text", { x: -10, y: SIZE - c + 4, class: "tick", "text-anchor": "end" }, String(n)));
    }
    art.append(svg("text", { x: SIZE / 2, y: SIZE + 36, class: "axis", "text-anchor": "middle" }, "Interest →"));
    art.append(svg("text", { x: -SIZE / 2, y: -30, class: "axis", "text-anchor": "middle", transform: "rotate(-90)" }, "Influence →"));
    g.append(art);
    for (const dot of M.layout(map, SIZE)) {
      const d = svg("g", {
        class: `dot dot--${dot.attitude}${dot.risk ? " dot--risk" : ""}`,
        tabindex: "0",
        role: "button",
        "data-go": `p-name-${dot.index}`,
      },
      svg("title", null, `${dot.number}. ${dot.label}`),
      svg("desc", null, M.describePerson(map.people[dot.index], dot.index)));
      if (dot.risk) d.append(svg("circle", { cx: dot.x, cy: dot.y, r: 17, class: "ring" }));
      d.append(svg("circle", { cx: dot.x, cy: dot.y, r: 12, class: "spot" }));
      d.append(svg("text", { x: dot.x, y: dot.y + 4, "text-anchor": "middle", "aria-hidden": "true" }, String(dot.number)));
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
      h("ul", null, ...r.map((p) => h("li", null,
        h("strong", null, p.label),
        p.notes.trim() ? `: ${p.notes.trim()}` : "",
        " ",
        h("button", { type: "button", class: "link go-to", "data-go": `p-attitude-${p.index}` }, `Go to ${p.label}`))))));
  }

  function renderPlan() {
    const out = $("plan");
    out.replaceChildren();
    const groups = M.groupByQuadrant(map).filter((g) => g.people.length);
    if (!groups.length) {
      const waiting = M.listedPeople(map).length > 0;
      out.append(h("p", { class: "empty" }, waiting ? "Rate the stakeholders' influence and interest to see the plan." : "Add stakeholders to see the plan."));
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
  // Saving and Undo

  // Called by every change. The first change to a sample makes it the
  // user's work; then the note goes, a sample link leaves the address (it
  // would win over the saved map on reload) and the map is saved shortly.
  function changed() {
    if (sampleOnScreen && adoptSample(true)) say(keptMessage());
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // The sample on screen is about to become the user's work. Their own
  // saved map, if there is one, goes on the Undo list so one Undo brings it
  // back, and (for an edit) into the backup copy. True when there was one.
  function adoptSample(backup) {
    sampleOnScreen = false;
    const earlier = M.keepableWork(storage);
    if (!earlier) return false;
    if (backup) M.saveBackup(storage, earlier);
    const json = JSON.stringify(earlier);
    const top = undoStack[undoStack.length - 1];
    if (!top || top.json !== json) pushUndo(EARLIER, json);
    editStart = null; // the sample itself isn't an undo step
    return true;
  }

  // Called just before a change made with a button, so Undo can go back to
  // the map as it is now. True when a sample just became the user's work.
  function record(label) {
    if (sampleOnScreen && adoptSample(true)) return true;
    pushUndo(label, JSON.stringify(map));
    return false;
  }

  function pushUndo(label, json) {
    undoStack.push({ label, json });
    if (undoStack.length > 100) undoStack.shift();
    updateUndo();
  }

  function updateUndo() {
    $("undo").disabled = undoStack.length === 0;
  }

  function hasWork() {
    return Boolean(map.name.trim()) || map.people.length > 0;
  }

  function isMapField(el) {
    return el.matches("input, select") && Boolean(el.closest("#people-body, .name-field"));
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (M.saveWork(storage, map) && W) W.saved(TOOL, { title: map.name.replace(/\s+/g, " ").trim(), summary: M.workSummary(map) });
  }

  // Saves a change that's still waiting, and nothing otherwise, so an
  // untouched sample is never saved.
  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  // The example note, with "Back to my work" when the user has a map of
  // their own saved. A shared copy says so instead.
  function showSampleNote(shared) {
    const mine = Boolean(M.keepableWork(storage));
    showNote(shared ? NOTE.shared : mine ? NOTE.exampleOverWork : NOTE.example, mine);
  }

  function showNote(text, back) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = !back;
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
    statusTimer = setTimeout(() => { el.textContent = ""; }, 8000);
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
  // The project bar (../shared/workspace.js): comments can be about a person,
  // and Go to takes you to their row. It works the same without the bar.

  const bar = W ? W.register(TOOL, {
    items: () => M.commentItems(map).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const item = M.commentItems(map).find((x) => x.id === id);
      if (item) focusField(`p-name-${item.index}`);
    },
    isSample: () => sampleOnScreen,
    flush: flushSave,
  }) : null;

  function refreshBar() {
    if (bar) bar.refresh();
  }

  // ---------------------------------------------------------------------------
  // Start: a share link, then a sample link, then the saved map, then the
  // example. The note starts visible in the page; hide it first, then show
  // it again when there is something to say.
  hideNote();
  if (W && W.hasShare()) W.receiveShare(TOOL).then(begin, () => begin(null));
  else begin(null);

  function begin(shared) {
    const start = M.startingPoint(location.hash, storage, M.SAMPLES, DEFAULT_SAMPLE, shared ? shared.data : null);
    load(start.map);
    sampleOnScreen = start.from === "link" || start.from === "example" || start.from === "shared";
    copyKind = start.from === "shared" ? "shared" : "example";
    if (sampleOnScreen) showSampleNote(start.from === "shared");
    else if (start.from === "saved") showNote(NOTE.saved, false);
    else if (start.from === "damaged") showNote(NOTE.damaged, false);
    if (shared && start.from !== "shared") say(NOTE.badLink, "warn");
    updateUndo();
    refreshBar();
  }
})();
