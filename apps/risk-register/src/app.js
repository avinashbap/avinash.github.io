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
 * made. A sample, whether picked, linked to or shown on a first visit, is
 * never saved by itself: the saved register stays as it was until the
 * sample is changed, and then it's kept as a backup and on the Undo list.
 * A template and imported rows are the user's own work from the start, so
 * they're saved at once. Anything that throws risks away can be undone
 * with the Undo button.
 *
 * The register belongs to the project chosen in the project bar
 * (../shared/workspace.js). A copy opened from a share link is shown the
 * way a sample is: on screen, not saved until it's changed.
 */
(function () {
  "use strict";

  const R = window.Risk;
  const W = window.AvinashWorkspace || null;
  const $ = (id) => document.getElementById(id);
  const SVG = "http://www.w3.org/2000/svg";
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "system-migration";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    exampleSaved: "This is an example, so you can see how it works. Your own register is still saved in this browser.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "The risk register saved in this project couldn't be read, so this starts with an empty register.",
  };

  let reg = R.blankRegister();
  let result = R.check(reg, today());
  let saveTimer = null;
  let statusTimer = null;
  let sampleShowing = false;   // a sample is on screen and hasn't been changed
  let sharedCopy = false;      // that sample is a copy opened from a share link
  let keptNote = false;        // the next message should say the earlier register was kept
  let bar = null;              // the project bar, when this browser lets the page save
  const storage = R.openStorage(window);
  const undoStack = [];

  // ---------------------------------------------------------------------------
  // Toolbar

  $("sample").append(
    h("optgroup", { label: "Examples" }, ...R.SAMPLES.map((s) => h("option", { value: s.id }, s.label))),
    h("optgroup", { label: "Start from a template" }, ...R.TEMPLATES.map((t) => h("option", { value: `template:${t.id}` }, t.label))));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // register saved in this browser stays as it was until the sample is changed.
  // A template is different: it becomes the user's own register.
  $("sample").addEventListener("change", (e) => {
    const value = e.target.value;
    e.target.value = "";
    if (value.startsWith("template:")) return loadTemplate(R.TEMPLATES.find((x) => `template:${x.id}` === value));
    const s = R.SAMPLES.find((x) => x.id === value);
    if (!s) return;
    flushSave();
    const had = !R.isBlankWork(reg);
    if (had) pushUndo(`loading the sample “${s.label}”`, sampleShowing);
    showSample(s);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up.${R.savedWork(storage) ? " Your own register is still saved: Back to my work brings it back." : had ? " Undo brings back what you had." : ""}`);
    syncBar();
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToMyWork);

  // Back to one empty risk, saved at once, so a reload shows the empty
  // register and not the example. Undo brings the old one back while the
  // tab is open.
  function startOver() {
    const had = !R.isBlankWork(reg);
    if (had) record("starting over");
    load(R.blankRegister());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with one empty risk.${had ? " Undo brings back the old register." : ""}`);
    const first = document.querySelector(".risk-title");
    if (first) first.focus();
  }

  // A template replaces what's on screen as the user's own register, saved at
  // once. Undo brings back what was there: the user's register, or the
  // example that was showing.
  function loadTemplate(t) {
    if (!t) return;
    const next = R.templateRegister(t);
    bringIn(next, `loading the template “${t.label}”`, true);
    say(`Loaded the template “${t.label}” as your own register. Rate each risk's likelihood and impact, and give it an owner. Undo brings back what you had.`, "ok");
    $("risks-title").focus();
  }

  // Puts a new register in place as the user's own work, saved at once, with
  // an Undo step back to what the user had. When an example is showing, the
  // user's own register is their saved one (kept as a backup when it's
  // replaced); with nothing saved, Undo brings the example back.
  function bringIn(next, label, replacing) {
    flushSave();
    const mine = sampleShowing ? R.savedWork(storage) : reg;
    if (sampleShowing && mine && replacing) R.backupWork(storage);
    pushUndo(label, sampleShowing && !mine, mine ? JSON.stringify(mine) : undefined);
    if (sampleShowing && !mine) undoStack[undoStack.length - 1].clearSaved = true;
    sampleShowing = false;
    sharedCopy = false;
    load(next);
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    saveNow();
  }

  // The register imported rows go into: the user's own (the saved one when
  // an example is showing), or an empty one.
  function ownRegister() {
    if (!sampleShowing) return reg;
    return R.savedWork(storage) || { name: "", risks: [] };
  }

  // ---------------------------------------------------------------------------
  // Import panel (../shared/import.js): rows from a spreadsheet, Jira, Azure
  // DevOps or this tool's own CSV.

  if (window.AvinashImport) {
    window.AvinashImport.panel($("import-box"), {
      idPrefix: "rr-imp",
      fields: R.IMPORT_FIELDS,
      hint: "Put column names in the first row, such as Risk, Cause, Likelihood, Impact, Owner, Response, Action, Due and Status. Likelihood and impact can be 1 to 5, High, Medium or Low, or a percentage. Probability, Severity, Mitigation and Assigned to work too, as do CSV exports from Jira and Azure DevOps and this tool's own CSV download.",
      onImport({ records, skipped, mode }) {
        const read = R.importRisks(records, window.AvinashImport.readLevel);
        const res = R.mergeImport(ownRegister(), read.risks, mode);
        if (!res.added) {
          say(`There's no room for more risks: a register can have up to ${R.MAX_RISKS}.`, "warn");
          return false;
        }
        bringIn(res.register, mode === "replace" ? "replacing the register" : `adding ${R.plural(res.added, "risk")}`, mode === "replace");
        return R.importMessage({ ...read, added: res.added, over: res.over }, mode, skipped.length);
      },
    });
  } else {
    $("import-details").hidden = true;
  }

  function backToMyWork() {
    const saved = R.savedWork(storage);
    if (!saved) return hideNote();
    sampleShowing = false;
    sharedCopy = false;
    load(saved);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    say("Your own register is back.", "ok");
    syncBar();
    $("risks-title").focus();
  }

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    if (last.sample) {
      // The sample that was showing comes back as a sample, unsaved.
      clearTimeout(saveTimer);
      saveTimer = null;
      load(JSON.parse(last.json));
      sampleShowing = true;
      sharedCopy = Boolean(last.shared);
      // Nothing was saved before the import or template: forget its save too.
      if (last.clearSaved) forgetSaved();
      history.replaceState(null, "", location.pathname + location.search);
      showSampleNote();
    } else {
      sampleShowing = false;
      load(JSON.parse(last.json));
      changed();
    }
    say(last.done || `Undid ${last.label}.`);
    syncBar();
  });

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
      el.value = risk[f] === null ? "" : String(risk[f]);
      return el;
    };
    const ratings = (words) => [["", "Not rated"], ...[1, 2, 3, 4, 5].map((n) => [n, `${n} ${words[n]}`])];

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
      record(`removing ${name}`);
      reg = R.removeRisk(reg, i);
      renderRisks();
      edited();
      say(`Removed ${name}. Undo brings it back.`);
      const next = document.querySelectorAll(".risk-title")[Math.min(i, reg.risks.length - 1)];
      if (next) next.focus();
      else $("add-risk").focus();
      return;
    }
    const dir = act.dataset.act === "up" ? -1 : 1;
    record(`moving ${name}`);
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
  });

  function refresh() {
    result = R.check(reg, today());
    reg.risks.forEach((risk, i) => {
      const badge = $(`r${i}-score`);
      if (!badge) return;
      const b = R.riskBand(risk);
      badge.textContent = R.isRated(risk) ? `Score ${R.score(risk)}, ${b.label}` : "Not rated yet";
      badge.className = `score-badge band--${b.id}`;
      const box = $(`r${i}-flags`);
      box.replaceChildren(...result.byRisk[i].filter((x) => x.level !== "info").map((x) => {
        const field = R.fixField(x, risk);
        return h("button", { type: "button", class: `flag flag--${x.level}`, "data-go": i, "data-field": field, "aria-label": `${shortFlag(x)}: go to ${R.FIELD_NAME[field]} of ${R.label(risk, i)}` }, shortFlag(x));
      }));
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
    return { "no-owner-action": "Needs an owner or action", "accepted-high": "Accepted, but high", overdue: "Overdue", "not-rated": "Not rated" }[x.kind] || LEVEL[x.level];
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
    const unrated = R.unratedCount(list);
    $("band-line").textContent = `${R.plural(list.length, `${filterWord()}risk`)}: ${R.bandSummary(list)}${unrated ? ` (not on the map until ${unrated === 1 ? "it's" : "they're"} rated)` : ""}`;

    // The SVG: impact across (1 to 5), likelihood up (5 at the top).
    const cell = 56;
    const left = 64;
    const top = 8;
    const size = cell * 5;
    const svg = s("svg", { viewBox: `0 0 ${left + size + 8} ${top + size + 52}`, role: "img", "aria-labelledby": "heat-svg-title heat-svg-desc", class: "heat-svg" });
    svg.append(s("title", { id: "heat-svg-title" }, "Risk heat map"),
      s("desc", { id: "heat-svg-desc" }, `Likelihood up the side, impact along the bottom. ${R.plural(list.length - unrated, "rated risk")} in total. The same counts are in the table next to it.`));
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
    box.replaceChildren(h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-label": "Risks ranked by score, scrolls sideways" }, h("table", { class: "ranked-table" },
      h("caption", { class: "visually-hidden" }, "Risks ranked by score"),
      h("thead", null, h("tr", null, ...["#", "Risk", "Cause", "Score", "Owner", "Response", "Action", "Due", "Status"].map((c) => h("th", { scope: "col", class: c === "#" || c === "Score" ? "num" : c === "Cause" ? "print-only" : null }, c)))),
      h("tbody", null, ...list.map((x, n) => h("tr", null,
        h("td", { class: "num" }, String(n + 1)),
        h("th", { scope: "row" }, R.label(x.risk, x.index)),
        h("td", { class: "print-only long-text" }, x.risk.cause),
        h("td", { class: "num" }, h("span", { class: `score-badge band--${x.band.id}` }, x.score === null ? x.band.label : `${x.score} ${x.band.label}`)),
        h("td", null, x.risk.owner || h("span", { class: "muted" }, "None")),
        h("td", null, R.RESPONSE_LABEL[x.risk.response]),
        h("td", { class: "long-text" }, x.risk.action || h("span", { class: "muted" }, "None")),
        h("td", null, x.risk.due ? R.formatDate(x.risk.due) : h("span", { class: "muted" }, "None")),
        h("td", null, R.STATUS_LABEL[x.risk.status])))))));
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted) return box.replaceChildren(h("p", { class: "empty" }, "Add a risk to check the register."));
    if (!result.issues.length) return box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every risk is rated, every high or critical risk has an owner and an action, nothing is overdue, and no big risk is simply accepted."));
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map((x) =>
      h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text),
        h("p", { class: "issue__actions" }, goButton(x))))));
  }

  // "Go to the owner", "Go to the due date" and so on: the field that fixes it.
  function goButton(x) {
    const risk = reg.risks[x.index];
    const field = R.fixField(x, risk);
    const text = `Go to ${R.FIELD_NAME[field]}`;
    return h("button", { type: "button", class: "link", "data-go": x.index, "data-field": field, "aria-label": `${text} of ${R.label(risk, x.index)}` }, text);
  }

  // Check buttons and the flags on the cards both go to the field at fault.
  function goToField(e) {
    const go = e.target.closest("button[data-go]");
    if (!go) return;
    const target = $(`r${go.dataset.go}-${go.dataset.field || "title"}`);
    if (target) {
      target.scrollIntoView({ block: "center" });
      target.focus();
    }
  }

  $("checks").addEventListener("click", goToField);
  $("risks").addEventListener("click", goToField);

  // The export has its own choice of risks (every risk by default), so it
  // never drops closed risks just because the heat map shows open ones.
  function renderExport() {
    const f = $("include").value;
    $("export").value = $("format").value === "md" ? R.toMarkdown(reg, f, today()) : R.toCSV(reg, f);
    $("include-note").textContent = R.includeNote(reg, f);
  }

  $("format").addEventListener("change", renderExport);
  $("include").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flash(btn);
      say("Copied.", "ok");
    });
  });

  // A table with borders, a header row and band colours for Word, Outlook,
  // Confluence, Jira and Teams, and tab-separated rows for Excel.
  $("copy-formatted").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const f = $("include").value;
    const html = R.toHTMLTable(reg, f);
    const text = R.toTSV(reg, f);
    const plain = () => copyText(text, () => {
      flash(btn);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return plain();
    const item = new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) });
    navigator.clipboard.write([item]).then(() => {
      flash(btn);
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira, Teams or Excel.", "ok");
    }, plain);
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

  // The button says "Copied" for two seconds.
  function flash(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(btn.flashTimer);
    btn.flashTimer = setTimeout(() => (btn.textContent = btn.dataset.label), 2000);
  }

  // The CSV download starts with a byte order mark, so Excel reads it as UTF-8.
  $("download").addEventListener("click", () => {
    const f = R.exportFile(reg, $("format").value, $("include").value, today());
    const blob = new Blob([f.text], { type: f.type });
    const a = h("a", { href: URL.createObjectURL(blob), download: f.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`Downloaded ${f.name}. ${R.includeNote(reg, $("include").value)}`, "ok");
  });

  // Download PNG: the heat map as it's drawn, at its own size, with a line
  // on top saying whose risks and which ones (the Show choice) it counts.
  $("download-png").addEventListener("click", async () => {
    const map = $("heatmap").querySelector("svg");
    const IMG = window.AvinashImage;
    if (!map || !IMG) return say("Couldn't make a picture in this browser. Use Print instead.", "warn");
    const button = $("download-png");
    button.disabled = true;
    try {
      const pic = IMG.inlineStyles(map);
      const [, , w, mapH] = map.getAttribute("viewBox").split(" ").map(Number);
      const shown = $("filter").selectedOptions[0].textContent;
      const title = reg.name.trim();
      // The register's name (cut to fit), then which risks are counted.
      const lines = [];
      if (title) lines.push([title.length > 40 ? `${title.slice(0, 39).trimEnd()}…` : title, 14, 700]);
      lines.push([shown, 13, title ? 400 : 700]);
      const top = 12 + lines.length * 19;
      const body = document.createElementNS(SVG, "g");
      body.setAttribute("transform", `translate(0 ${top})`);
      body.append(...[...pic.childNodes].filter((n) => !/^(title|desc)$/i.test(n.nodeName)));
      const ink = getComputedStyle(document.body).color;
      lines.forEach(([text, size, weight], i) => {
        const line = document.createElementNS(SVG, "text");
        line.setAttribute("x", "8");
        line.setAttribute("y", String(20 + i * 19));
        line.setAttribute("fill", ink);
        line.setAttribute("font-size", String(size));
        line.setAttribute("font-weight", String(weight));
        line.textContent = text;
        pic.append(line);
      });
      pic.append(body);
      pic.setAttribute("viewBox", `0 0 ${w} ${mapH + top}`);
      pic.setAttribute("width", String(w));
      pic.setAttribute("height", String(mapH + top));
      const blob = await IMG.toPng(new XMLSerializer().serializeToString(pic), { scale: 2 });
      const name = IMG.fileName(`${reg.name.trim() || "risk register"} heat map`);
      IMG.download(blob, name);
      say(`Downloaded ${name}, a picture of the heat map of ${shown.toLowerCase()}.`, "ok");
    } catch (e) {
      say("Couldn't make the picture in this browser. Use Print instead.", "warn");
    } finally {
      button.disabled = false;
    }
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  function load(next) {
    reg = R.normalize(next);
    $("name").value = reg.name;
    renderRisks();
  }

  // Shows a sample, with today's due dates, without saving it.
  function showSample(s) {
    load(R.sampleRegister(s, today()));
    sampleShowing = true;
    sharedCopy = false;
    showSampleNote();
  }

  // Shows a register from a share link the way a sample is shown: not
  // saved until it's changed. The project bar offers to save it.
  function showShared(next) {
    load(next);
    sampleShowing = true;
    sharedCopy = true;
    showSampleNote();
  }

  function showSampleNote() {
    const mine = Boolean(R.savedWork(storage));
    showNote(sharedCopy ? NOTE.shared : mine ? NOTE.exampleSaved : NOTE.example);
    $("state-note-back").hidden = !mine;
  }

  function edited() {
    refresh();
    changed();
  }

  // The register has been changed by the user: hide the note, drop a
  // sample link from the address (so a reload shows this register, not the
  // sample) and save shortly. A changed sample becomes the user's register;
  // the one saved before is kept as a backup and on the Undo list.
  function changed() {
    const wasShared = sampleShowing && sharedCopy;
    const kept = adopt();
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
    if (kept) {
      keptNote = false;
      say(`${wasShared ? "This shared copy" : "This example"} is now your work. Your earlier work is kept: Undo brings it back.`);
    }
  }

  function adopt() {
    if (!sampleShowing) return false;
    sampleShowing = false;
    sharedCopy = false;
    syncBar();
    const earlier = R.backupWork(storage);
    if (!earlier) return false;
    pushUndo("turning the example into your work", false, JSON.stringify(earlier), "Your earlier register is back.");
    keptNote = true;
    return true;
  }

  // Called just before a change made with a button, so Undo can go back to
  // the register as it is now.
  function record(label) {
    adopt();
    pushUndo(label, false);
  }

  function pushUndo(label, sample, json, done) {
    const snap = json || JSON.stringify(reg);
    const top = undoStack[undoStack.length - 1];
    // A sample step remembers whether it was a shared copy, so Undo says so.
    const shared = Boolean(sample) && sharedCopy;
    // The same register twice in a row is one step, with the newer wording.
    if (top && top.json === snap) return Object.assign(top, { label, sample: Boolean(sample), shared, done });
    undoStack.push({ label, json: snap, sample: Boolean(sample), shared, done });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Saves, and tells My workspace the register's name and a short count.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (R.saveWork(storage, reg) && W) W.saved(R.TOOL_ID, R.workInfo(reg));
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  function forgetSaved() {
    try {
      if (storage) storage.removeItem(R.STORAGE_KEY);
    } catch (e) {
      // Blocked storage has nothing saved to forget.
    }
  }

  window.addEventListener("pagehide", flushSave);

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = true;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function say(message, tone) {
    const status = $("status");
    status.className = `status${tone === "warn" ? " status--warn" : tone === "ok" ? " status--ok" : ""}`;
    status.textContent = keptNote ? `${message} Your earlier work is kept as well.` : message;
    keptNote = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => (status.textContent = ""), tone === "warn" ? 15000 : 8000);
  }

  function today() {
    return R.todayString(new Date());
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
  // Project bar (../shared/workspace.js): the project, Share and Comments.
  // A comment can be about a risk; Go to puts the cursor in its title.

  function focusItem(id) {
    const it = R.commentItems(reg).find((x) => x.id === id);
    const el = it && $(`r${it.index}-title`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  }

  // The bar looks again after clicks and edits; this is for changes made in code.
  function syncBar() {
    if (bar) bar.refresh();
  }

  if (W) {
    bar = W.register(R.TOOL_ID, {
      items: () => R.commentItems(reg),
      focusItem,
      isSample: () => sampleShowing,
      flush: flushSave,
    });
  }

  // ---------------------------------------------------------------------------
  // Start. The note starts visible in the page; hide it first, then show it
  // again when there's something to say. Nothing is painted in between.
  // A share link (#share=) comes first, then a sample link, saved work and
  // the example.
  function begin(link) {
    const start = R.startingPoint(location.hash, storage, R.SAMPLES, DEFAULT_SAMPLE, today(), link ? link.data : null);
    const sample = start.sampleId && R.SAMPLES.find((x) => x.id === start.sampleId);
    if (start.from === "shared") showShared(start.register);
    else if (sample) showSample(sample);
    else load(start.register);
    if (start.from === "saved") showNote(NOTE.saved);
    if (start.from === "damaged") showNote(NOTE.damaged);
    if (link && start.from !== "shared") say("That share link doesn't hold a risk register this page can read, so it wasn't opened.", "warn");
    syncBar();
  }

  hideNote();
  if (W && W.hasShare()) W.receiveShare(R.TOOL_ID).then(begin, () => begin(null));
  else begin(null);
})();
