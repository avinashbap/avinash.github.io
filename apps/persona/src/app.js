/*
 * The page: holds the personas being edited, fills the editor for the one
 * chosen, reruns the checks after every change, draws the persona cards and
 * empathy maps, and fills in the export. Everything on screen is built with
 * DOM methods and textContent, never innerHTML.
 *
 * The editor fields stay in the page; typing updates the persona in place so
 * focus is never lost. The tabs, cards and checks are redrawn after a change.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const P = window.Persona;
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "shopper-and-manager";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const FIELDS = Array.from(document.querySelectorAll("#editor [data-key]"));

  let set = P.blankSet();
  let current = 0;
  let result = P.check(set);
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
    load(s.set);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own work comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(P.blankSet());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with one empty persona.");
    $("f-label").focus();
  }

  // ---------------------------------------------------------------------------
  // Persona tabs and editor

  $("set-name").addEventListener("input", (e) => {
    set.name = e.target.value;
    edited();
  });

  for (const field of FIELDS) {
    field.addEventListener("input", () => {
      const p = set.personas[current];
      if (!p) return;
      const key = field.dataset.key;
      p[key] = P.LISTS.includes(key) ? P.toLines(field.value) : field.value;
      if (key === "label") renderTabs();
      edited();
    });
  }

  $("editor").addEventListener("submit", (e) => e.preventDefault());

  function renderTabs() {
    const box = $("persona-tabs");
    box.replaceChildren(...set.personas.map((p, i) => {
      const name = P.personaName(p, i);
      const flags = (result.byPersona[i] || []).filter((x) => x.level !== "info").length;
      const b = h("button", { type: "button", class: `persona-tab${i === current ? " is-current" : ""}`, "aria-pressed": String(i === current), "data-i": i,
        "aria-label": `${name}${flags ? `, ${flags} to fix` : ""}` },
      h("span", { class: "avatar avatar--small", "aria-hidden": "true" }, P.initials(name)),
      h("span", { class: "persona-tab__name" }, name),
      flags ? h("span", { class: "persona-tab__count", "aria-hidden": "true" }, String(flags)) : null);
      return b;
    }));
    $("dup-persona").disabled = !set.personas.length || set.personas.length >= P.MAX_PERSONAS;
    $("add-persona").disabled = set.personas.length >= P.MAX_PERSONAS;
    $("up-persona").disabled = current <= 0;
    $("down-persona").disabled = current >= set.personas.length - 1;
    $("del-persona").disabled = !set.personas.length;
  }

  $("persona-tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".persona-tab");
    if (!b) return;
    select(Number(b.dataset.i));
  });

  function select(i) {
    current = Math.max(0, Math.min(i, set.personas.length - 1));
    fillEditor();
    renderTabs();
  }

  function fillEditor() {
    const p = set.personas[current];
    $("editor").hidden = !p;
    if (!p) return;
    $("editing-title").textContent = `Editing: ${P.personaName(p, current)}`;
    for (const field of FIELDS) {
      const key = field.dataset.key;
      field.value = P.LISTS.includes(key) ? P.fromLines(p[key]) : p[key];
    }
  }

  $("add-persona").addEventListener("click", () => {
    set = P.addPersona(set);
    current = set.personas.length - 1;
    structural();
    $("f-label").focus();
    $("f-label").select();
    say(`Added ${P.personaName(set.personas[current], current)}.`);
  });

  $("dup-persona").addEventListener("click", () => {
    set = P.duplicatePersona(set, current);
    current += 1;
    structural();
    say(`Made a copy: ${P.personaName(set.personas[current], current)}.`);
  });

  $("up-persona").addEventListener("click", () => move(-1));
  $("down-persona").addEventListener("click", () => move(1));

  function move(by) {
    set = P.movePersona(set, current, by);
    current += by;
    structural();
    const btn = by < 0 ? $("up-persona") : $("down-persona");
    if (btn.disabled) $(by < 0 ? "down-persona" : "up-persona").focus();
    say(`Moved ${P.personaName(set.personas[current], current)} to place ${current + 1}.`);
  }

  $("del-persona").addEventListener("click", () => {
    const name = P.personaName(set.personas[current], current);
    set = P.removePersona(set, current);
    if (!set.personas.length) set = P.addPersona(set);
    current = Math.min(current, set.personas.length - 1);
    structural();
    say(`Removed ${name}.`);
  });

  function structural() {
    $("editing-title").textContent = "";
    refresh();
    fillEditor();
    changed();
  }

  // ---------------------------------------------------------------------------
  // Checks, cards, export

  function refresh() {
    result = P.check(set);
    renderTabs();
    const p = set.personas[current];
    if (p) $("editing-title").textContent = `Editing: ${P.personaName(p, current)}`;
    renderChecks();
    renderCards();
    renderExport();
    const status = $("check-status");
    status.textContent = P.summaryLine(result);
    status.className = `check-status${result.counted ? (result.issues.some((x) => x.level !== "info") ? " check-status--warn" : " check-status--ok") : ""}`;
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted) return box.replaceChildren(h("p", { class: "empty" }, "Add a persona to check it."));
    if (!result.issues.length) return box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every persona has research behind it, outcome goals and a full empathy map."));
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map((x) =>
      h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text),
        h("p", { class: "issue__actions" }, h("button", { type: "button", class: "link", "data-go": x.persona, "data-field": fieldFor(x.kind) },
          `Edit ${P.personaName(set.personas[x.persona], x.persona)}`))))));
  }

  function fieldFor(kind) {
    return { "no-name": "f-label", "duplicate-name": "f-label", "no-evidence": "f-basedOn", "no-goals": "f-goals", "feature-goal": "f-goals",
      "unmatched-frustration": "f-frustrations", "empty-quadrant": "f-says", "empty-extra": "f-pains", "no-quote": "f-quote" }[kind] || "f-label";
  }

  $("checks").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-go]");
    if (!b) return;
    select(Number(b.dataset.go));
    let target = $(b.dataset.field);
    // Point at the first empty quadrant rather than always Says.
    if (b.dataset.field === "f-says" || b.dataset.field === "f-pains") {
      const list = b.dataset.field === "f-says" ? P.QUADRANTS : P.EXTRA;
      const empty = list.find((q) => !set.personas[current][q].length);
      if (empty) target = $(`f-${empty}`);
    }
    target.focus();
  });

  function renderCards() {
    $("cards").replaceChildren(...set.personas.map((p, i) => card(p, i)));
  }

  function card(p, i) {
    const name = P.personaName(p, i);
    const id = `card-${i}`;
    const head = h("div", { class: "card__head" },
      h("span", { class: "avatar", "aria-hidden": "true" }, P.initials(name)),
      h("div", null,
        h("h3", { class: "card__name", id }, name),
        p.role ? h("p", { class: "card__role" }, p.role) : null,
        h("p", { class: `card__based${p.basedOn ? "" : " card__based--missing"}` }, h("strong", null, "Based on: "), p.basedOn || "not recorded yet")));
    const quote = p.quote ? h("blockquote", { class: "card__quote" }, h("p", null, `“${p.quote}”`)) : null;
    const context = p.context ? h("p", { class: "card__context" }, h("strong", null, "Context: "), p.context) : null;
    const profile = h("div", { class: "card__lists" }, ...P.PROFILE_LISTS.map((k) => listBlock(P.TITLES[k], p[k], "h4", k === "goals" ? (g) => P.isFeatureGoal(g) : null)));
    const map = h("div", { class: "empathy", role: "group", "aria-label": `Empathy map for ${name}` },
      ...P.QUADRANTS.map((q) => h("section", { class: `quad quad--${q}`, "aria-label": P.TITLES[q] }, ...listBody(P.TITLES[q], p[q], "h5"))));
    const extra = h("div", { class: "pains-gains" },
      ...P.EXTRA.map((q) => h("section", { class: `quad quad--${q}`, "aria-label": P.TITLES[q] }, ...listBody(P.TITLES[q], p[q], "h5"))));
    return h("article", { class: "card", "aria-labelledby": id }, head, quote, context, profile,
      h("h4", { class: "card__map-title" }, "Empathy map"), map, extra);
  }

  function listBlock(title, items, tag, flag) {
    return h("div", { class: "card__list" }, ...listBody(title, items, tag, flag));
  }

  function listBody(title, items, tag, flag) {
    const list = items.length
      ? h("ul", null, ...items.map((x) => h("li", { class: flag && flag(x) ? "is-feature" : null }, x, flag && flag(x) ? h("span", { class: "flag flag--warning" }, " sounds like a feature") : null)))
      : h("p", { class: "none" }, "Nothing yet");
    return [h(tag, null, title), list];
  }

  function renderExport() {
    $("export").value = $("format").value === "csv" ? P.toCSV(set) : P.toMarkdown(set);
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
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(set.name) || "personas"}.${csv ? "csv" : "md"}` });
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
    set = P.normalize(next);
    if (!set.personas.length) set = P.addPersona(set);
    current = 0;
    $("set-name").value = set.name;
    refresh();
    fillEditor();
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
    P.saveWork(storage, set);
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
  const start = P.startingPoint(location.hash, storage, P.SAMPLES, DEFAULT_SAMPLE);
  load(start.set);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
