/*
 * The page: holds the register being edited, draws the risk cards, the heat
 * map, the ranked list and the checks, and fills in the export. Everything
 * on screen is built with DOM methods and textContent, never innerHTML.
 *
 * The cards are rebuilt only after structural changes (a risk added, moved
 * or removed, a sample loaded). Typing updates the register in place, so
 * focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const R = window.Risk;
  const $ = (id) => document.getElementById(id);
  const SVG = "http://www.w3.org/2000/svg";
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "system-migration";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

  let reg = R.blankRegister();
  let result = R.check(reg, today());
  let saveTimer = null;
  let statusTimer = null;
  const storage = R.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of R.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = R.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.register);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own register comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(R.blankRegister());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with one empty risk.");
    const first = document.querySelector(".risk-title");
    if (first) first.focus();
  }

  // ---------------------------------------------------------------------------
  // Risk cards

  $("name").addEventListener("input", (e) => {
    reg.name = e.target.value;
    edited();
  });

  $("add-risk").addEventListener("click", () => {
    if (reg.risks.length >= R.MAX_RISKS) return say(`A register can have up to ${R.MAX_RISKS} risks.`, "warn");
    reg = R.addRisk(reg);
    renderRisks();
    edited();
    const inputs = document.querySelectorAll(".risk-title");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function renderRisks() {
    const list = $("risks");
    list.replaceChildren(...reg.risks.map((risk, i) => riskCard(risk, i)));
    refresh();
  }

  function riskCard(risk, i) {
    const id = (f) => `r${i}-${f}`;
    const name = R.label(risk, i);
    const field = (f, labelText, control, cls) => h("div", { class: `field ${cls || ""}` }, h("label", { for: id(f) }, labelText), control);
    const input = (f, attrs) => {
      const el = h("input", { type: "text", id: id(f), autocomplete: "off", "data-f": f, ...attrs });
      el.value = risk[f];
      return el;
    };
    const area = (f) => {
      const el = h("textarea", { id: id(f), class: "small-area", rows: "2", "data-f": f });
      el.value = risk[f];
      return el;
    };
    const select = (f, options) => {
      const el = h("select", { id: id(f), "data-f": f }, ...options.map(([v, t]) => h("option", { value: String(v) }, t)));
      el.value = String(risk[f]);
      return el;
    };
    const ratings = (words) => [1, 2, 3, 4, 5].map((n) => [n, `${n} ${words[n]}`]);

    return h("li", { class: "risk", "data-i": i },
      h("div", { class: "risk-head" },
        h("span", { class: "risk-no" }, `Risk ${i + 1}`),
        h("span", { class: "score-badge", id: id("score") }),
        h("div", { class: "row-actions" },
          button("↑", { "aria-label": `↑ Move ${name} up`, title: "Move up", "data-act": "up", "data-i": i }, i === 0),
          button("↓", { "aria-label": `↓ Move ${name} down`, title: "Move down", "data-act": "down", "data-i": i }, i === reg.risks.length - 1),
          button("×", { "aria-label": `× Remove ${name}`, title: "Remove this risk", class: "delete", "data-act": "del", "data-i": i }))),
      h("div", { class: "risk-grid" },
        field("title", "Risk", input("title", { class: "risk-title", placeholder: "What might go wrong?" }), "span-2"),
        field("cause", "Cause or description", area("cause"), "span-2"),
        field("likelihood", "Likelihood", select("likelihood", ratings(R.LIKELIHOOD_WORDS))),
        field("impact", "Impact", select("impact", ratings(R.IMPACT_WORDS))),
        field("owner", "Owner", input("owner", { placeholder: "Who looks after it?" })),
        field("response", "Response", select("response", [["", "Choose…"], ...R.RESPONSES.map((r) => [r, R.RESPONSE_LABEL[r]])])),
        field("action", "Action", area("action"), "span-2"),
        field("due", "Due date", input("due", { type: "date" })),
        field("status", "Status", select("status", R.STATUSES.map((s) => [s, R.STATUS_LABEL[s]])))),
      h("div", { class: "flags", id: id("flags") }));
  }

  $("risks").addEventListener("input", (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    const i = Number(e.target.closest(".risk").dataset.i);
    // Text keeps what was typed (spaces included) until the next rebuild.
    if (["likelihood", "impact", "response", "status", "due"].includes(f)) reg = R.updateRisk(reg, i, f, e.target.value);
    else reg.risks[i][f] = e.target.value;
    edited();
  });

  $("risks").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = R.label(reg.risks[i], i);
    if (act.dataset.act === "del") {
      reg = R.removeRisk(reg, i);
      renderRisks();
      edited();
      say(`Removed ${name}.`);
      const next = document.querySelectorAll(".risk-title")[Math.min(i, reg.risks.length - 1)];
      if (next) next.focus();
      else $("add-risk").focus();
      return;
    }
    const dir = act.dataset.act === "up" ? -1 : 1;
    reg = R.moveRisk(reg, i, dir);
    renderRisks();
    edited();
    const again = document.querySelector(`button[data-act="${act.dataset.act}"][data-i="${i + dir}"]`);
    if (again && !again.disabled) again.focus();
    else {
      const other = document.querySelector(`button[data-act="${dir < 0 ? "down" : "up"}"][data-i="${i + dir}"]`);
      if (other) other.focus();
    }
  });

  // ---------------------------------------------------------------------------
  // Heat map, ranked list, checks, export

  $("filter").addEventListener("change", () => {
    renderMap();
    renderRanked();
    renderExport();
  });

  function refresh() {
    result = R.check(reg, today());
    reg.risks.forEach((risk, i) => {
      const badge = $(`r${i}-score`);
      if (!badge) return;
      const b = R.riskBand(risk);
      badge.textContent = `Score ${R.score(risk)}, ${b.label}`;
      badge.className = `score-badge band--${b.id}`;
      const box = $(`r${i}-flags`);
      box.replaceChildren(...result.byRisk[i].filter((x) => x.level !== "info").map((x) => h("span", { class: `flag flag--${x.level}` }, shortFlag(x))));
      const card = box.closest(".risk");
      card.classList.toggle("is-closed", risk.status === "closed");
      card.classList.toggle("has-error", result.byRisk[i].some((x) => x.level === "error"));
    });
    renderMap();
    renderRanked();
    renderChecks();
    renderExport();
    const status = $("check-status");
    status.textContent = R.summaryLine(result);
    status.className = `check-status${result.counted ? (result.issues.some((x) => x.level !== "info") ? " check-status--warn" : " check-status--ok") : ""}`;
  }

  function shortFlag(x) {
    return { "no-owner-action": "Needs an owner or action", "accepted-high": "Accepted, but high", overdue: "Overdue" }[x.kind] || LEVEL[x.level];
  }

  function shown() {
    return R.filterRisks(reg.risks, $("filter").value);
  }

  function filterWord() {
    return { open: "open ", closed: "closed ", all: "" }[$("filter").value];
  }

  function renderMap() {
    const list = shown();
    const grid = R.heatCounts(list);
    const bc = R.bandCounts(list);
    $("band-line").textContent = `${R.plural(list.length, `${filterWord()}risk`)}: ${bc.critical} critical, ${bc.high} high, ${bc.medium} medium, ${bc.low} low`;

    // The SVG: impact across (1 to 5), likelihood up (5 at the top).
    const cell = 56;
    const left = 64;
    const top = 8;
    const size = cell * 5;
    const svg = s("svg", { viewBox: `0 0 ${left + size + 8} ${top + size + 52}`, role: "img", "aria-labelledby": "heat-svg-title heat-svg-desc", class: "heat-svg" });
    svg.append(s("title", { id: "heat-svg-title" }, "Risk heat map"),
      s("desc", { id: "heat-svg-desc" }, `Likelihood up the side, impact along the bottom. ${R.plural(list.length, "risk")} in total. The same counts are in the table next to it.`));
    for (let l = 5; l >= 1; l--) {
      const y = top + (5 - l) * cell;
      svg.append(s("text", { x: left - 8, y: y + cell / 2 + 5, "text-anchor": "end", class: "axis-num" }, String(l)));
      for (let i = 1; i <= 5; i++) {
        const x = left + (i - 1) * cell;
        const n = grid[l - 1][i - 1];
        const b = R.band(l * i);
        svg.append(s("rect", { x: x + 1, y: y + 1, width: cell - 2, height: cell - 2, rx: 4, class: `heat band--${b.id}` }));
        if (n) svg.append(s("text", { x: x + cell / 2, y: y + cell / 2 + 7, "text-anchor": "middle", class: `heat-count band-text--${b.id}` }, String(n)));
      }
    }
    for (let i = 1; i <= 5; i++) svg.append(s("text", { x: left + (i - 1) * cell + cell / 2, y: top + size + 18, "text-anchor": "middle", class: "axis-num" }, String(i)));
    svg.append(s("text", { x: left + size / 2, y: top + size + 44, "text-anchor": "middle", class: "axis-label" }, "Impact →"));
    svg.append(s("text", { x: 14, y: top + size / 2, "text-anchor": "middle", class: "axis-label", transform: `rotate(-90 14 ${top + size / 2})` }, "Likelihood →"));
    $("heatmap").replaceChildren(svg);

    // The table equivalent.
    const table = $("heat-table");
    table.replaceChildren(
      h("caption", null, "Number of risks by likelihood and impact"),
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "Likelihood"), ...[1, 2, 3, 4, 5].map((i) => h("th", { scope: "col", class: "num" }, `Impact ${i}`)))),
      h("tbody", null, ...[5, 4, 3, 2, 1].map((l) => h("tr", null,
        h("th", { scope: "row" }, `${l} ${R.LIKELIHOOD_WORDS[l]}`),
        ...[1, 2, 3, 4, 5].map((i) => {
          const n = grid[l - 1][i - 1];
          return h("td", { class: `num band-cell--${R.band(l * i).id}`, title: `Score ${l * i}, ${R.band(l * i).label}` }, n ? String(n) : h("span", { class: "muted" }, "–"));
        })))));
  }

  function renderRanked() {
    const list = R.ranked(shown());
    const box = $("ranked");
    if (!list.length) return box.replaceChildren(h("p", { class: "empty" }, `No ${filterWord()}risks to rank.`));
    box.replaceChildren(h("div", { class: "table-wrap" }, h("table", { class: "ranked-table" },
      h("caption", { class: "visually-hidden" }, "Risks ranked by score"),
      h("thead", null, h("tr", null, ...["#", "Risk", "Score", "Owner", "Response", "Due", "Status"].map((c) => h("th", { scope: "col", class: c === "#" || c === "Score" ? "num" : null }, c)))),
      h("tbody", null, ...list.map((x, n) => h("tr", null,
        h("td", { class: "num" }, String(n + 1)),
        h("th", { scope: "row" }, R.label(x.risk, x.index)),
        h("td", { class: "num" }, h("span", { class: `score-badge band--${x.band.id}` }, `${x.score} ${x.band.label}`)),
        h("td", null, x.risk.owner || h("span", { class: "muted" }, "None")),
        h("td", null, R.RESPONSE_LABEL[x.risk.response]),
        h("td", null, x.risk.due ? R.formatDate(x.risk.due) : h("span", { class: "muted" }, "None")),
        h("td", null, R.STATUS_LABEL[x.risk.status])))))));
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted) return box.replaceChildren(h("p", { class: "empty" }, "Add a risk to check the register."));
    if (!result.issues.length) return box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every high or critical risk has an owner and an action, nothing is overdue, and no big risk is simply accepted."));
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map((x) =>
      h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text),
        h("p", { class: "issue__actions" }, h("button", { type: "button", class: "link", "data-go": x.index, "aria-label": `Go to ${R.label(reg.risks[x.index], x.index)}` }, "Go to the risk"))))));
  }

  $("checks").addEventListener("click", (e) => {
    const go = e.target.closest("button[data-go]");
    if (!go) return;
    const target = $(`r${go.dataset.go}-title`);
    if (target) {
      target.scrollIntoView({ block: "center" });
      target.focus();
    }
  });

  function renderExport() {
    const f = $("filter").value;
    $("export").value = $("format").value === "md" ? R.toMarkdown(reg, f, today()) : R.toCSV(reg, f);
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
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(reg.name) || "risk-register"}.${md ? "md" : "csv"}` });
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
    reg = R.normalize(next);
    $("name").value = reg.name;
    renderRisks();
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
    R.saveWork(storage, reg);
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

  function today() {
    return R.todayString(new Date());
  }

  function slug(str) {
    return String(str).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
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
    for (const [k, val] of Object.entries(attrs || {})) el.setAttribute(k, val);
    if (text) el.textContent = text;
    return el;
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  hideNote();
  const start = R.startingPoint(location.hash, storage, R.SAMPLES, DEFAULT_SAMPLE);
  load(start.register);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
