/*
 * The page: holds the backlog being edited, draws the input table for the
 * chosen method, reranks after every change and fills in the export.
 * Everything on screen is built with DOM methods and textContent, never
 * innerHTML, because pasted rows are untrusted text.
 *
 * The input table is rebuilt only after structural changes (an item added,
 * moved or removed, the method changed, an import). Typing updates the
 * backlog in place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed. Opening a sample never saves; the first change to one
 * makes it the person's work, and the work saved before it is copied to a
 * backup key and kept as an Undo step. Every change made with a button
 * (Start over, Remove, an import, a sample) can be undone.
 */
(function () {
  "use strict";

  const P = window.Prio;
  const $ = (id) => document.getElementById(id);
  const SVG = "http://www.w3.org/2000/svg";
  const DEFAULT_SAMPLE = "website-features";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved backlog couldn't be read, so the page starts with an empty one.",
  };
  // Projects, share links and comments (../shared/workspace.js). The page
  // works without it.
  const W = window.AvinashWorkspace || null;
  const HINTS = {
    rice: "Reach: how many people or orders it affects in a set period, such as a quarter. Impact: 3 massive, 2 high, 1 medium, 0.5 low, 0.25 minimal. Confidence: how sure you are, as a percentage. Effort: person-weeks or any unit, the same for every item.",
    wsjf: "Score business value, time criticality and risk reduction or opportunity against each other, and job size for how big the work is. Use 1, 2, 3, 5, 8, 13 or 20: give the smallest item 1 in each column and size the rest against it.",
    moscow: "Choose Must, Should, Could or Won't for each item, and add the effort in any unit. Musts should stay under about 60% of the planned effort, so there's room when things take longer.",
    "value-effort": "Value: 1 to 10, where 10 matters most. Effort: person-weeks or any unit, the same for every item. Items above 5 value are high value; effort is split at the middle of your items' efforts.",
  };
  const PLACEHOLDER = { reach: "e.g. 2000", impact: "0.25–3", confidence: "e.g. 80%", effort: "e.g. 3", value: "e.g. 5", time: "e.g. 3", risk: "e.g. 2", size: "e.g. 5" };

  const ADOPT = "This example is now your work. Your earlier work is kept: Undo brings it back.";

  let board = P.blankBoard();
  let result = P.rank(board);
  let saveTimer = null;
  let statusTimer = null;
  let showingSample = false;   // an untouched sample or shared copy is on screen; it isn't saved until it's changed
  let sampleNote = NOTE.example; // what the note says about it
  let holdStatus = false;      // keeps the "now your work" message for the rest of this event
  const storage = P.openStorage(window);
  const undoStack = [];        // { label, json, sample, note }: what Undo brings back

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of P.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // backlog saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = P.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    const had = hasWork();
    if (had) record(`loading the ${s.label.toLowerCase()} sample`);
    load(s.board);
    showingSample = true;
    history.replaceState(null, "", `#sample=${s.id}`);
    showSampleNote(NOTE.example);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to three empty items, saved at once, so a reload shows the empty
  // list and not the example. Undo brings the old list back.
  function startOver() {
    const had = hasWork();
    if (had) record("starting over");
    const kept = adoptSample(true);
    load(P.blankBoard(board.method));
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(kept ? "Started over with three empty items. Your earlier work is kept: Undo brings it back."
      : `Started over with three empty items.${had ? " Undo brings back the old one." : ""}`);
    focusFirstItem();
  }

  // While a sample is showing, the note offers the backlog saved in this
  // browser. The sample stays one Undo step away.
  $("state-note-back").addEventListener("click", () => {
    const saved = P.loadWork(storage);
    if (!saved) return;
    record("going back to your work");
    showingSample = false;
    load(saved);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    refreshBar();
    say("Back to your work.");
    focusFirstItem();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    showingSample = false;
    load(JSON.parse(last.json));
    if (last.sample) {
      // An untouched sample comes back as a sample, so it isn't saved.
      clearTimeout(saveTimer);
      saveTimer = null;
      showingSample = true;
      showSampleNote(last.note);
    } else changed();
    refreshBar();
    say(`Undid ${last.label}.`);
  });

  $("paste-toggle").addEventListener("click", () => togglePaste(true));
  $("paste-cancel").addEventListener("click", () => togglePaste(false));

  function togglePaste(open) {
    $("paste-panel").hidden = !open;
    $("paste-toggle").setAttribute("aria-expanded", String(open));
    if (open) $("paste").focus();
    else $("paste-toggle").focus();
  }

  $("paste-import").addEventListener("click", () => importPasted(false));
  $("paste-add").addEventListener("click", () => importPasted(true));

  // Replace swaps the list for the pasted rows; Add puts them after the
  // items already there and never removes any. An example on screen isn't
  // the person's list, so the rows start a list of their own instead of
  // joining it. Either way Undo brings back what was there.
  function importPasted(add) {
    const out = P.importItems($("paste").value, board.method);
    if (!out.items) {
      showNotes(out.notes);
      say(out.notes[out.notes.length - 1] || "Nothing to import.", "warn");
      return;
    }
    const had = hasWork();
    const wasSample = showingSample;
    if (had) record(add ? "adding the pasted rows" : "replacing the list");
    const kept = adoptSample(true);
    const base = wasSample ? P.blankBoard(board.method) : board;
    let message;
    if (add) {
      const next = P.appendItems(base, out.items);
      load(next.board);
      if (next.dropped) out.notes.push(`${count(next.dropped, "row")} didn't fit: a backlog can have up to ${P.MAX_ITEMS} items.`);
      message = `Added ${count(next.added, "item")}.`;
    } else {
      load({ name: base.name, method: board.method, items: out.items });
      message = `Replaced the list with ${count(out.items.length, "item")}.`;
    }
    if (kept) message += " Your earlier work is kept: Undo brings it back.";
    else if (had) message += add && !wasSample ? " Undo takes them out again." : " Undo brings back what you had.";
    showNotes(out.notes);
    $("paste").value = "";
    togglePaste(false);
    changed();
    saveNow();
    say(message, "ok");
  }

  function showNotes(notes) {
    const list = $("import-notes");
    list.replaceChildren(...notes.slice(0, 20).map((n) => h("li", null, n)));
    if (notes.length > 20) list.append(h("li", null, `And ${notes.length - 20} more.`));
    list.hidden = notes.length === 0;
  }

  // ---------------------------------------------------------------------------
  // Backlog

  $("name").addEventListener("input", (e) => {
    board.name = e.target.value;
    edited();
  });

  for (const radio of document.querySelectorAll('input[name="method"]')) {
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      board.method = radio.value;
      renderTable();
      changed();
      say(`Now ranking with ${P.METHODS[board.method].label}. Your values for the other methods are kept.`);
    });
  }

  $("add-item").addEventListener("click", () => {
    if (board.items.length >= P.MAX_ITEMS) return say(`A backlog can have up to ${P.MAX_ITEMS} items.`, "warn");
    board = P.addItem(board);
    renderTable();
    edited();
    const inputs = document.querySelectorAll(".name-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function colLabel(f) {
    if (f === "value") return board.method === "wsjf" ? "Business value" : "Value (1–10)";
    return P.LABELS[f];
  }

  function renderTable() {
    const fields = P.METHODS[board.method].fields;
    const refs = P.hasRefs(board);
    const notes = P.hasNotes(board);
    for (const radio of document.querySelectorAll('input[name="method"]')) radio.checked = radio.value === board.method;
    $("method-hint").textContent = HINTS[board.method];
    const table = $("items");
    const caption = table.querySelector("caption");
    const head = h("thead", null, h("tr", null,
      refs ? h("th", { scope: "col" }, "Ref") : null,
      h("th", { scope: "col", class: "item-col" }, "Item"),
      notes ? h("th", { scope: "col", class: "notes-col" }, "Notes") : null,
      ...fields.map((f) => h("th", { scope: "col", class: "field-col" }, colLabel(f))),
      h("th", { scope: "col" }, h("span", { class: "visually-hidden" }, "Row actions"))));
    const body = h("tbody", null);
    board.items.forEach((item, i) => {
      const label = P.itemLabel(item, i);
      const name = h("input", { type: "text", class: "name-input", id: `item-${i}`, autocomplete: "off", "aria-label": `Item ${i + 1} name`, placeholder: "Name this item" });
      name.value = item.name;
      name.addEventListener("input", () => {
        board.items[i].name = name.value;
        edited();
      });
      const row = h("tr", { "data-i": i });
      if (refs) {
        const ref = h("input", { type: "text", class: "ref-input", id: `item-${i}-ref`, autocomplete: "off", "aria-label": `Ref for item ${i + 1}`, placeholder: "Ref" });
        ref.value = item.ref;
        ref.addEventListener("input", () => {
          board.items[i].ref = ref.value;
          edited();
        });
        row.append(h("td", null, ref));
      }
      row.append(h("th", { scope: "row" }, name));
      // Notes come with pasted rows or another tool's hand-off.
      if (notes) {
        const note = h("input", { type: "text", class: "notes-input", id: `item-${i}-notes`, autocomplete: "off", "aria-label": `Notes for item ${i + 1}`, placeholder: "Notes" });
        note.value = item.notes;
        note.addEventListener("input", () => {
          board.items[i].notes = note.value;
          edited();
        });
        row.append(h("td", null, note));
      }
      for (const f of fields) {
        let input;
        if (f === "moscow") {
          input = h("select", { class: "field-input", id: `item-${i}-${f}`, "aria-label": `MoSCoW for item ${i + 1}`, "data-f": f },
            h("option", { value: "" }, "Choose…"),
            ...P.MOSCOW.map((m) => h("option", { value: m }, P.MOSCOW_LABEL[m])));
          input.value = item.moscow;
          input.addEventListener("change", () => {
            board.items[i].moscow = input.value;
            edited();
          });
        } else {
          input = h("input", { type: "text", inputmode: "decimal", class: "field-input", id: `item-${i}-${f}`, autocomplete: "off", "aria-label": `${colLabel(f)} for item ${i + 1}`, placeholder: PLACEHOLDER[f], "data-f": f });
          input.value = item[f];
          input.addEventListener("input", () => {
            board.items[i][f] = input.value;
            edited();
          });
        }
        row.append(h("td", null, input));
      }
      row.append(h("td", null, h("div", { class: "row-actions" },
        button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "up", "data-i": i }, i === 0),
        button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "down", "data-i": i }, i === board.items.length - 1),
        button("×", { "aria-label": `× Remove ${label}`, title: "Remove this item", class: "delete", "data-act": "del", "data-i": i }))));
      body.append(row);
    });
    table.replaceChildren(caption, head, body);
    refresh();
  }

  $("items").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = P.itemLabel(board.items[i], i);
    const ops = {
      up: () => P.moveItem(board, i, -1),
      down: () => P.moveItem(board, i, 1),
      del: () => P.removeItem(board, i),
    };
    if (act.dataset.act === "del") record(`removing ${name}`);
    board = ops[act.dataset.act]();
    renderTable();
    if (act.dataset.act === "del") {
      say(`Removed ${name}. Undo brings it back.`);
      // Focus moves to the item that took its place, or the one above.
      const next = $(`item-${Math.min(i, board.items.length - 1)}`);
      if (next) next.focus();
      else $("add-item").focus();
    } else {
      const again = document.querySelector(`button[data-act="${act.dataset.act}"][data-i="${i + (act.dataset.act === "up" ? -1 : 1)}"]`);
      if (again && !again.disabled) again.focus();
    }
    edited();
  });

  // Flags and checks are buttons that take you to the value to fix.
  document.querySelector("main").addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) goTo(go.dataset.go);
  });

  function goTo(id) {
    const el = $(id);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------------------
  // Ranking, checks, chart, export

  function refresh() {
    result = P.rank(board);
    $("print-title").textContent = board.name;
    markInputs();
    renderRanking();
    renderMoscow();
    renderChart();
    renderExport();
    const status = $("rank-status");
    status.textContent = P.summaryLine(result);
    const flagged = result.unscored || result.rows.some((r) => r.tiedWith.length || r.warnings.length);
    status.className = `check-status${result.rows.length ? (flagged ? " check-status--warn" : " check-status--ok") : ""}`;
  }

  // Outlines the inputs that are missing or can't be read.
  function markInputs() {
    const byIndex = {};
    for (const r of result.rows) byIndex[r.index] = r;
    document.querySelectorAll("#items .field-input").forEach((input) => {
      const r = byIndex[Number(input.closest("tr").dataset.i)];
      const bad = r && r.problems.some((p) => p.field === input.dataset.f);
      const odd = r && !bad && r.warnings.some((w) => w.field === input.dataset.f);
      input.classList.toggle("is-bad", Boolean(bad));
      input.classList.toggle("is-odd", Boolean(odd));
      if (bad) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    });
  }

  function renderRanking() {
    const box = $("ranking");
    if (!result.rows.length) return box.replaceChildren(h("p", { class: "empty" }, "Add an item and its values to rank it."));
    const ve = board.method === "value-effort";
    const mo = board.method === "moscow";
    const refs = P.hasRefs(board);
    // Each problem or warning is a button to the value at fault.
    const flag = (r, f, kind) => h("button", {
      type: "button", class: `flag flag--${kind}`, "data-go": `item-${r.index}-${f.field}`,
      "aria-label": `${f.text} Go to ${colLabel(f.field)} for ${r.label}`,
    }, f.text);
    const table = h("table", { class: "rank-table" },
      h("caption", { class: "visually-hidden" }, `Ranked with ${P.METHODS[board.method].label}`),
      h("thead", null, h("tr", null,
        h("th", { scope: "col", class: "num" }, "Rank"),
        refs ? h("th", { scope: "col" }, "Ref") : null,
        h("th", { scope: "col" }, "Item"),
        h("th", { scope: "col", class: mo ? "" : "num" }, mo ? "Group" : "Score"),
        ve ? h("th", { scope: "col" }, "Quadrant") : null,
        h("th", { scope: "col" }, "How it was worked out"))),
      h("tbody", null, ...result.rows.map((r) => {
        const notes = r.problems.map((p) => flag(r, p, "error"))
          .concat(r.warnings.map((w) => flag(r, w, "warning")));
        if (r.tiedWith.length) notes.push(h("span", { class: "flag flag--info" }, `Tied with ${P.joinList(r.tiedWith)}`));
        return h("tr", { class: r.score === null ? "unscored" : "" },
          h("td", { class: "num rank-no" }, r.rank === null ? "–" : String(r.rank)),
          refs ? h("td", null, r.item.ref) : null,
          h("th", { scope: "row" }, r.label),
          h("td", { class: mo ? "" : "num score" }, r.score === null ? "Not ranked" : mo ? P.MOSCOW_LABEL[r.item.moscow] : P.fmt(r.score)),
          ve ? h("td", null, r.quadrant ? P.QUADRANTS[r.quadrant].label : "") : null,
          h("td", null, r.explain ? h("span", { class: "explain" }, r.explain) : null, notes.length ? h("div", { class: "flags" }, ...notes) : null));
      })));
    box.replaceChildren(h("p", { class: "hint" }, `${P.METHODS[board.method].label}: ${P.METHODS[board.method].formula}. Equal scores share a rank. Items with missing values go to the bottom.`), h("div", { class: "table-wrap" }, table));
  }

  function renderMoscow() {
    const box = $("moscow-check");
    box.hidden = board.method !== "moscow";
    if (box.hidden) return box.replaceChildren();
    const c = P.moscowCheck(board);
    const rows = P.MOSCOW.map((m) => h("tr", null, h("th", { scope: "row" }, P.MOSCOW_LABEL[m]),
      h("td", { class: "num" }, String(c.counts[m])),
      h("td", { class: "num" }, P.fmt(c.totals[m])),
      h("td", { class: "num" }, m === "wont" || !c.planned ? "–" : P.pct(c.totals[m] / c.planned))));
    let verdict;
    if (c.share === null) verdict = h("p", { class: "issue issue--info" }, "Add effort to the Must, Should and Could items to check the balance.");
    else if (c.over) verdict = h("p", { class: "issue issue--warning" }, h("strong", null, "Too many Musts. "), `Must haves are ${P.pct(c.share)} of the planned effort, over the ${P.pct(c.limit)} guide. If anything takes longer, there's nothing left to drop. Move some to Should.`);
    else verdict = h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), ` Must haves are ${P.pct(c.share)} of the planned effort, under the ${P.pct(c.limit)} guide.`);
    box.replaceChildren(
      h("h3", { class: "section-title" }, "Must check"),
      verdict,
      c.unknown ? h("p", { class: "hint" }, `${count(c.unknown, "item")} with no effort ${c.unknown === 1 ? "isn't" : "aren't"} counted.`,
        h("button", { type: "button", class: "go-to", "data-go": `item-${firstWithoutEffort()}-effort` }, c.unknown === 1 ? "Go to its effort" : "Go to the first one")) : "",
      h("div", { class: "table-wrap" }, h("table", { class: "summary-table" },
        h("caption", { class: "visually-hidden" }, "Effort by MoSCoW group"),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Group"), h("th", { scope: "col", class: "num" }, "Items"), h("th", { scope: "col", class: "num" }, "Effort"), h("th", { scope: "col", class: "num" }, "Share of planned effort"))),
        h("tbody", null, ...rows))));
  }

  // The first item with a MoSCoW group but no effort the Must check can use.
  function firstWithoutEffort() {
    return board.items.findIndex((it) => {
      if (!P.isUsed(it) || !it.moscow) return false;
      const e = P.readNumber(it.effort);
      return e === null || Number.isNaN(e) || e < 0;
    });
  }

  function renderChart() {
    const box = $("chart-box");
    box.hidden = board.method !== "value-effort";
    if (box.hidden) return box.replaceChildren();
    const L = P.chartLayout(board);
    const svg = s("svg", { viewBox: `0 0 ${L.width} ${L.height}`, class: "quadrant-chart", role: "img", "aria-labelledby": "chart-svg-title chart-svg-desc" });
    svg.append(s("title", { id: "chart-svg-title" }, "Value vs Effort chart"),
      s("desc", { id: "chart-svg-desc" }, `${count(L.dots.length, "item")} placed by value (up) and effort (right). The table below lists the same items.`));
    const p = L.plot;
    const sx = L.splitX === null ? p.x + p.w / 2 : L.splitX;
    const zones = [
      ["quick-win", p.x, p.y, sx - p.x, L.splitY - p.y],
      ["big-bet", sx, p.y, p.x + p.w - sx, L.splitY - p.y],
      ["fill-in", p.x, L.splitY, sx - p.x, p.y + p.h - L.splitY],
      ["money-pit", sx, L.splitY, p.x + p.w - sx, p.y + p.h - L.splitY],
    ];
    for (const [q, x, y, w, hh] of zones) {
      svg.append(s("rect", { x, y, width: Math.max(0, w), height: Math.max(0, hh), class: `zone zone--${q}` }));
      svg.append(s("text", { x: x + 6, y: y + 16, class: "zone-label" }, P.QUADRANTS[q].label));
    }
    svg.append(s("rect", { x: p.x, y: p.y, width: p.w, height: p.h, class: "frame" }));
    svg.append(s("text", { x: p.x + p.w / 2, y: L.height - 10, class: "axis-label", "text-anchor": "middle" }, "Effort →"));
    svg.append(s("text", { x: 14, y: p.y + p.h / 2, class: "axis-label", "text-anchor": "middle", transform: `rotate(-90 14 ${p.y + p.h / 2})` }, "Value →"));
    svg.append(s("text", { x: p.x - 4, y: p.y + 10, class: "tick", "text-anchor": "end" }, "10"));
    svg.append(s("text", { x: p.x - 4, y: p.y + p.h, class: "tick", "text-anchor": "end" }, "0"));
    svg.append(s("text", { x: p.x, y: p.y + p.h + 14, class: "tick" }, "0"));
    // The tick marks the largest effort itself; the axis runs a little past it.
    if (L.effortTick) svg.append(s("text", { x: L.effortTick.x, y: p.y + p.h + 14, class: "tick", "text-anchor": "middle" }, L.effortTick.label));
    // Dots carry each item's rank, the same number as in the ranking. A
    // title shows the item, value and effort on hover.
    for (const d of L.dots) {
      const g = s("g", { class: `dot dot--${d.quadrant}` });
      g.append(s("title", null, d.title), s("circle", { cx: d.cx, cy: d.cy, r: 10 }), s("text", { x: d.cx, y: d.cy + 4, "text-anchor": "middle" }, String(d.n)));
      svg.append(g);
    }
    const key = h("table", { class: "summary-table chart-key" },
      h("caption", null, "Items on the chart, by rank"),
      h("thead", null, h("tr", null, h("th", { scope: "col", class: "num" }, "Rank"), h("th", { scope: "col" }, "Item"), h("th", { scope: "col", class: "num" }, "Value"), h("th", { scope: "col", class: "num" }, "Effort"), h("th", { scope: "col" }, "Quadrant"))),
      h("tbody", null, ...L.dots.map((d) => h("tr", null, h("td", { class: "num" }, String(d.n)), h("th", { scope: "row" }, d.label), h("td", { class: "num" }, P.fmt(d.value)), h("td", { class: "num" }, P.fmt(d.effort)), h("td", null, P.QUADRANTS[d.quadrant].label)))));
    box.replaceChildren(
      h("h3", { class: "section-title" }, "Value vs Effort chart"),
      h("p", { class: "hint" }, L.effortSplit === null ? "Add value and effort to place items on the chart." : `High value is above 5. High effort is above ${P.fmt(L.effortSplit)}, the middle of your items' efforts. ${Object.values(P.QUADRANTS).map((q) => `${q.label}: ${q.text}`).join(" ")}`),
      h("div", { class: "chart-row" }, h("div", { class: "chart-wrap" }, svg), h("div", { class: "table-wrap" }, key)));
  }

  function renderExport() {
    $("export").value = $("format").value === "md" ? P.toMarkdown(board) : P.toCSV(board);
    renderHandoff();
  }

  // ---------------------------------------------------------------------------
  // Next step: send the ranked items to the roadmap or the sprint planner

  const SEND = { "send-roadmap": "roadmap", "send-sprint": "sprint-capacity" };

  function renderHandoff() {
    const roadmap = P.handoffTo(board, "roadmap");
    const sprint = P.handoffTo(board, "sprint-capacity");
    $("send-roadmap").disabled = !roadmap.payload;
    $("send-sprint").disabled = !sprint.payload;
    let hint = "";
    if (!sprint.payload) hint = "Add an item to send it on.";
    else if (!roadmap.payload) hint = "Every item is Won't have this time, so there's nothing for the roadmap.";
    else if (board.method === "moscow") hint = roadmap.left ? `Must goes to Now, Should to Next and Could to Later. ${count(roadmap.left, "Won't have item")} ${roadmap.left === 1 ? "stays" : "stay"} here.` : "Must goes to Now, Should to Next and Could to Later.";
    else if (!result.scored) hint = "Nothing is ranked yet, so every item would go to Later. Fill in the values first.";
    else hint = "The top third of the ranking goes to Now, the next third to Next and the rest to Later.";
    $("handoff-hint").textContent = hint;
  }

  for (const [id, to] of Object.entries(SEND)) {
    $(id).addEventListener("click", () => {
      const out = P.handoffTo(board, to);
      if (!out.payload) return;
      flushSave();
      const AH = window.AvinashHandoff;
      if (!AH || !AH.send(out.payload)) {
        say("This browser is blocking storage, so the items can't be sent. Download the CSV and paste it into the other tool instead.", "warn");
      }
    });
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flash(btn);
      say("Copied.", "ok");
    });
  });

  // HTML for Word, Outlook, Confluence, Jira and Teams, with tab-separated
  // text alongside, so a spreadsheet puts each value in its own column.
  $("copy-formatted").addEventListener("click", (e) => copyFormatted(e.currentTarget, P.toHTML(board), P.toTSV(board)));

  function copyFormatted(btn, html, text) {
    const plain = () => copyText(text, () => {
      flash(btn);
      say("Copied as plain text; your browser can't copy formatting.");
    });
    if (!(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write)) return plain();
    const item = new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([text], { type: "text/plain" }),
    });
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
    const area = h("textarea", { class: "visually-hidden", "aria-hidden": "true" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  // The button itself says "Copied" for 2 seconds.
  function flash(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(Number(btn.dataset.timer));
    btn.dataset.timer = String(setTimeout(() => (btn.textContent = btn.dataset.label), 2000));
  }

  $("download").addEventListener("click", () => {
    const md = $("format").value === "md";
    // The CSV starts with a UTF-8 marker so Excel shows accents and symbols.
    const blob = md
      ? new Blob([$("export").value], { type: "text/markdown" })
      : new Blob(["\uFEFF" + $("export").value], { type: "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(board.name) || "prioritized-backlog"}.${md ? "md" : "csv"}` });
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
    board = P.normalize(next);
    $("name").value = board.name;
    showNotes([]);
    renderTable();
  }

  function edited() {
    refresh();
    changed();
  }

  // Every change by the person comes through here: it makes a showing
  // sample their work, drops a sample link from the address (it would win
  // over the saved backlog on reload) and saves shortly.
  function changed() {
    adoptSample();
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (P.saveWork(storage, board) && W) W.saved(P.TOOL_ID, P.workInfo(board));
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

  // The first change to a sample makes it the person's work. The backlog
  // saved before it is copied to the backup key and put on top of the Undo
  // list, so one Undo brings it back. Returns true when there was one.
  function adoptSample(quiet) {
    if (!showingSample) return false;
    showingSample = false;
    const earlier = P.backupWork(storage);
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
  // the backlog as it is now.
  function record(label) {
    pushUndo(label, JSON.stringify(board), showingSample);
  }

  // The project bar looks again after clicks and edits; this is for changes
  // made from code, such as a sample or shared copy going away.
  function refreshBar() {
    if (bar) bar.refresh();
  }

  function hasWork() {
    return !P.isBlankWork(board);
  }

  function focusFirstItem() {
    const first = document.querySelector(".name-input");
    if (first) first.focus();
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  // The example (or shared copy) note, with Back to my work when there's a
  // saved backlog.
  function showSampleNote(text) {
    sampleNote = text || NOTE.example;
    showNote(sampleNote);
    const saved = P.loadWork(storage);
    $("state-note-back").hidden = !(saved && !P.isBlankWork(saved));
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

  function slug(str) {
    return String(str).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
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

  function s(tag, attrs, text) {
    const el = document.createElementNS(SVG, tag);
    for (const [k, val] of Object.entries(attrs || {})) el.setAttribute(k, String(val));
    if (text !== undefined) el.textContent = text;
    return el;
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  //
  // Another tool may have sent items here (#from=<tool>). They're added to
  // the saved backlog, or become the backlog when nothing is saved, with an
  // Undo step that takes them out again.
  //
  // The order: a share link (#share=), then a hand-off (#from=), then a
  // sample link (#sample=), then saved work, then the example.
  hideNote();
  const bar = W ? W.register(P.TOOL_ID, {
    items: () => P.commentItems(board).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const it = P.commentItems(board).find((x) => x.id === id);
      if (it) goTo(`item-${it.index}`);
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
      shared = await W.receiveShare(P.TOOL_ID);
    } catch (e) {
      shared = null;
    }
    const got = shared ? P.workFrom(shared.data) : null;
    if (!got) {
      begin();
      if (shared) say("That link doesn't hold a backlog this tool can read, so your own work is showing.", "warn");
      return;
    }
    load(got);
    showingSample = true;
    showSampleNote(NOTE.shared);
    refreshBar();
  }

  function begin() {
    const incoming = window.AvinashHandoff ? window.AvinashHandoff.receive(P.TOOL_ID) : null;
    const start = P.startingPoint(location.hash, storage, P.SAMPLES, DEFAULT_SAMPLE);
    const got = incoming ? P.mergeHandoff(start.from === "saved" ? start.board : null, incoming) : null;
    if (got && got.added) {
      const before = start.from === "saved" ? start.board : P.blankBoard();
      pushUndo(`bringing in the items from ${toolName(incoming.from)}`, JSON.stringify(before), false);
      load(got.board);
      saveNow();
      const extra = got.dropped ? ` ${count(got.dropped, "item")} didn't fit: a backlog can have up to ${P.MAX_ITEMS} items.` : "";
      say(`Brought in ${count(got.added, "item")} from ${toolName(incoming.from)}.${extra} Undo takes them out again.`, "ok");
    } else {
      load(start.board);
      if (start.from === "example" || start.from === "link") {
        showingSample = true;
        showSampleNote(NOTE.example);
      } else if (start.from === "saved") showNote(NOTE.saved);
      else if (start.from === "damaged") showNote(NOTE.damaged);
      if (incoming) say(`Nothing came in from ${toolName(incoming.from)}: it sent no items this tool can read.`, "warn");
    }
    refreshBar();
  }

  function toolName(id) {
    const names = window.AvinashHandoff ? window.AvinashHandoff.TOOL_NAMES : {};
    return names[id] || "another tool";
  }
})();
