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
 * until it's changed.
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
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const HINTS = {
    rice: "Reach: how many people or orders it affects in a set period, such as a quarter. Impact: 3 massive, 2 high, 1 medium, 0.5 low, 0.25 minimal. Confidence: how sure you are, as a percentage. Effort: person-weeks or any unit, the same for every item.",
    wsjf: "Score business value, time criticality and risk reduction or opportunity against each other, and job size for how big the work is. Use 1, 2, 3, 5, 8, 13 or 20: give the smallest item 1 in each column and size the rest against it.",
    moscow: "Choose Must, Should, Could or Won't for each item, and add the effort in any unit. Musts should stay under about 60% of the planned effort, so there's room when things take longer.",
    "value-effort": "Value: 1 to 10, where 10 matters most. Effort: person-weeks or any unit, the same for every item. Items above 5 value are high value; effort is split at the middle of your items' efforts.",
  };
  const PLACEHOLDER = { reach: "e.g. 2000", impact: "0.25–3", confidence: "e.g. 80%", effort: "e.g. 3", value: "e.g. 5", time: "e.g. 3", risk: "e.g. 2", size: "e.g. 5" };

  let board = P.blankBoard();
  let result = P.rank(board);
  let saveTimer = null;
  let statusTimer = null;
  const storage = P.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of P.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = P.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.board);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own backlog comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(P.blankBoard(board.method));
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with three empty items.");
    const first = document.querySelector(".name-input");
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
    const out = P.importItems($("paste").value, board.method);
    showNotes(out.notes);
    if (!out.items) {
      say(out.notes[out.notes.length - 1] || "Nothing to import.", "warn");
      return;
    }
    load({ name: board.name, method: board.method, items: out.items });
    showNotes(out.notes);
    changed();
    $("paste").value = "";
    togglePaste(false);
    say(`Imported ${count(out.items.length, "item")}.`, "ok");
  });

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
    for (const radio of document.querySelectorAll('input[name="method"]')) radio.checked = radio.value === board.method;
    $("method-hint").textContent = HINTS[board.method];
    const table = $("items");
    const caption = table.querySelector("caption");
    const head = h("thead", null, h("tr", null,
      h("th", { scope: "col", class: "item-col" }, "Item"),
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
      const row = h("tr", { "data-i": i }, h("th", { scope: "row" }, name));
      for (const f of fields) {
        let input;
        if (f === "moscow") {
          input = h("select", { class: "field-input", "aria-label": `MoSCoW for item ${i + 1}`, "data-f": f },
            h("option", { value: "" }, "Choose…"),
            ...P.MOSCOW.map((m) => h("option", { value: m }, P.MOSCOW_LABEL[m])));
          input.value = item.moscow;
          input.addEventListener("change", () => {
            board.items[i].moscow = input.value;
            edited();
          });
        } else {
          input = h("input", { type: "text", inputmode: "decimal", class: "field-input", autocomplete: "off", "aria-label": `${colLabel(f)} for item ${i + 1}`, placeholder: PLACEHOLDER[f], "data-f": f });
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
    board = ops[act.dataset.act]();
    renderTable();
    edited();
    if (act.dataset.act === "del") say(`Removed ${name}.`);
    else {
      const again = document.querySelector(`button[data-act="${act.dataset.act}"][data-i="${i + (act.dataset.act === "up" ? -1 : 1)}"]`);
      if (again && !again.disabled) again.focus();
    }
  });

  // ---------------------------------------------------------------------------
  // Ranking, checks, chart, export

  function refresh() {
    result = P.rank(board);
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
    const table = h("table", { class: "rank-table" },
      h("caption", { class: "visually-hidden" }, `Ranked with ${P.METHODS[board.method].label}`),
      h("thead", null, h("tr", null,
        h("th", { scope: "col", class: "num" }, "Rank"),
        h("th", { scope: "col" }, "Item"),
        h("th", { scope: "col", class: mo ? "" : "num" }, mo ? "Group" : "Score"),
        ve ? h("th", { scope: "col" }, "Quadrant") : null,
        h("th", { scope: "col" }, "How it was worked out"))),
      h("tbody", null, ...result.rows.map((r) => {
        const notes = r.problems.map((p) => h("span", { class: "flag flag--error" }, p.text))
          .concat(r.warnings.map((w) => h("span", { class: "flag flag--warning" }, w.text)));
        if (r.tiedWith.length) notes.push(h("span", { class: "flag flag--info" }, `Tied with ${P.joinList(r.tiedWith)}`));
        return h("tr", { class: r.score === null ? "unscored" : "" },
          h("td", { class: "num rank-no" }, r.rank === null ? "–" : String(r.rank)),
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
      c.unknown ? h("p", { class: "hint" }, `${count(c.unknown, "item")} with no effort ${c.unknown === 1 ? "isn't" : "aren't"} counted.`) : "",
      h("div", { class: "table-wrap" }, h("table", { class: "summary-table" },
        h("caption", { class: "visually-hidden" }, "Effort by MoSCoW group"),
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "Group"), h("th", { scope: "col", class: "num" }, "Items"), h("th", { scope: "col", class: "num" }, "Effort"), h("th", { scope: "col", class: "num" }, "Share of planned effort"))),
        h("tbody", null, ...rows))));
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
    svg.append(s("text", { x: p.x + p.w, y: p.y + p.h + 14, class: "tick", "text-anchor": "end" }, P.fmt(L.maxEffort)));
    for (const d of L.dots) {
      const g = s("g", { class: `dot dot--${d.quadrant}` });
      g.append(s("circle", { cx: d.cx, cy: d.cy, r: 10 }), s("text", { x: d.cx, y: d.cy + 4, "text-anchor": "middle" }, String(d.n)));
      svg.append(g);
    }
    const key = h("table", { class: "summary-table chart-key" },
      h("caption", null, "Items on the chart"),
      h("thead", null, h("tr", null, h("th", { scope: "col", class: "num" }, "No."), h("th", { scope: "col" }, "Item"), h("th", { scope: "col", class: "num" }, "Value"), h("th", { scope: "col", class: "num" }, "Effort"), h("th", { scope: "col" }, "Quadrant"))),
      h("tbody", null, ...L.dots.map((d) => h("tr", null, h("td", { class: "num" }, String(d.n)), h("th", { scope: "row" }, d.label), h("td", { class: "num" }, P.fmt(d.value)), h("td", { class: "num" }, P.fmt(d.effort)), h("td", null, P.QUADRANTS[d.quadrant].label)))));
    box.replaceChildren(
      h("h3", { class: "section-title" }, "Value vs Effort chart"),
      h("p", { class: "hint" }, L.effortSplit === null ? "Add value and effort to place items on the chart." : `High value is above 5. High effort is above ${P.fmt(L.effortSplit)}, the middle of your items' efforts. ${Object.values(P.QUADRANTS).map((q) => `${q.label}: ${q.text}`).join(" ")}`),
      h("div", { class: "chart-row" }, h("div", { class: "chart-wrap" }, svg), h("div", { class: "table-wrap" }, key)));
  }

  function renderExport() {
    $("export").value = $("format").value === "md" ? P.toMarkdown(board) : P.toCSV(board);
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

  function changed() {
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    P.saveWork(storage, board);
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
  hideNote();
  const start = P.startingPoint(location.hash, storage, P.SAMPLES, DEFAULT_SAMPLE);
  load(start.board);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
