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
 * until it's changed. Opening a sample never overwrites saved work: the
 * first change to a sample keeps the earlier work in a backup and on the
 * Undo list. Undo brings back anything a button threw away.
 *
 * The personas are saved in the project this page is on
 * (../shared/workspace.js, which also draws the project bar). A share link
 * (#share=) opens as a shared copy, which behaves like a sample: shown, not
 * saved until it's changed.
 */
(function () {
  "use strict";

  const P = window.Persona;
  const W = window.AvinashWorkspace || null;
  const TOOL = "persona";
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "shopper-and-manager";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved personas couldn't be read, so the page starts with one empty persona. Anything you add is saved as usual.",
    badLink: "That link doesn't hold personas this page can open, so it shows your own work instead.",
  };
  const adoptedMessage = () => `This ${copyKind === "shared" ? "shared copy" : "example"} is now your work. Your earlier work is kept: Undo brings it back.`;
  const FIELDS = Array.from(document.querySelectorAll("#editor [data-key]"));

  let set = P.blankSet();
  let current = 0;
  let result = P.check(set);
  let saveTimer = null;
  let statusTimer = null;
  let sampleOnScreen = false;  // an unchanged sample is showing, not the user's work
  let copyKind = "example";    // what that sample is: "example" or "shared" (from a share link)
  let editStart = null;        // the personas when focus entered a field, for undoing typed edits
  const undoStack = [];
  const storage = P.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of P.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = P.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    flushSave();
    if (had) pushUndo(`loading the sample “${s.label}”`);
    load(s.set);
    sampleOnScreen = true;
    copyKind = "example";
    history.replaceState(null, "", `#sample=${s.id}`);
    showNote(NOTE.example);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back your work." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to one empty persona, saved at once, so a reload shows it and not
  // the example. Undo brings the old personas back while the tab is open.
  // The backup copy is removed too: on a shared computer Start over is how
  // you leave nothing behind. Undo still works while the tab is open.
  function startOver() {
    const blank = P.isBlankWork(set);
    const adopted = sampleOnScreen && adoptSample(false);
    if (!adopted && !blank) pushUndo("starting over");
    sampleOnScreen = false;
    load(P.blankSet());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    P.clearBackup(storage);
    say(`Started over with one empty persona.${adopted ? " Your earlier work is kept until you close this tab: Undo brings it back." : blank ? "" : " Undo brings back the old one."}`);
    $("f-label").focus();
  }

  // While a sample is showing, the note offers the work saved in this browser.
  $("state-note-back").addEventListener("click", () => {
    const saved = P.keepableWork(storage);
    if (!saved) return;
    sampleOnScreen = false;
    load(saved);
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    refreshBar();
    say("Back to your work.");
    $("f-label").focus();
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    sampleOnScreen = false;
    editStart = null;
    set = P.normalize(JSON.parse(last.json));
    if (!set.personas.length) set = P.addPersona(set);
    current = Math.max(0, Math.min(last.current, set.personas.length - 1));
    $("set-name").value = set.name;
    structural();
    $("undo").disabled = !undoStack.length;
    say(last.done || `Undid ${last.label}.`);
  });

  // ---------------------------------------------------------------------------
  // Persona tabs and editor

  $("set-name").addEventListener("input", (e) => {
    set.name = e.target.value;
    edited();
  });

  // Typing shouldn't add an undo step per key. The personas as they were
  // when a field got focus become one step when the field's change is
  // committed. The field handlers run first, because they sit deeper.
  const main = document.querySelector("main");
  main.addEventListener("focusin", (e) => {
    if (isField(e.target)) editStart = JSON.stringify(set);
  });
  main.addEventListener("change", (e) => {
    if (!isField(e.target)) return;
    const now = JSON.stringify(set);
    if (editStart !== null && now !== editStart) pushUndo("your last edit", editStart);
    editStart = now;
  });

  function isField(el) {
    return el.id === "set-name" || (el.matches("[data-key]") && Boolean(el.closest("#editor")));
  }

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
    renderHandoff();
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
    const adopted = record("adding a persona");
    set = P.addPersona(set);
    current = set.personas.length - 1;
    structural();
    $("f-label").focus();
    $("f-label").select();
    say(adopted ? adoptedMessage() : `Added ${P.personaName(set.personas[current], current)}.`);
  });

  $("dup-persona").addEventListener("click", () => {
    const adopted = record("making a copy");
    set = P.duplicatePersona(set, current);
    current += 1;
    structural();
    say(adopted ? adoptedMessage() : `Made a copy: ${P.personaName(set.personas[current], current)}.`);
  });

  $("up-persona").addEventListener("click", () => move(-1));
  $("down-persona").addEventListener("click", () => move(1));

  function move(by) {
    const adopted = record("moving a persona");
    set = P.movePersona(set, current, by);
    current += by;
    structural();
    const btn = by < 0 ? $("up-persona") : $("down-persona");
    if (btn.disabled) $(by < 0 ? "down-persona" : "up-persona").focus();
    say(adopted ? adoptedMessage() : `Moved ${P.personaName(set.personas[current], current)} to place ${current + 1}.`);
  }

  $("del-persona").addEventListener("click", () => {
    const name = P.personaName(set.personas[current], current);
    const adopted = record(`removing ${name}`);
    set = P.removePersona(set, current);
    if (!set.personas.length) set = P.addPersona(set);
    current = Math.min(current, set.personas.length - 1);
    structural();
    say(adopted ? adoptedMessage() : `Removed ${name}. Undo brings it back.`);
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
        h("p", { class: "issue__actions" }, h("button", { type: "button", class: "link", "data-go": x.persona, "data-field": x.field, "data-line": x.line },
          goLabel(x)))))));
  }

  // For example "Go to “Goals” for Busy store manager".
  function goLabel(x) {
    const name = P.personaName(set.personas[x.persona], x.persona);
    return `Go to “${P.TITLES[x.field]}” for ${name}`;
  }

  // Check buttons and the flags on the cards take you to the exact field,
  // and select the line at fault in a list.
  main.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-go]");
    if (!b) return;
    goTo(Number(b.dataset.go), b.dataset.field, Number(b.dataset.line));
  });

  function goTo(i, field, line) {
    select(i);
    const el = $(`f-${field}`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    if (line >= 0 && el.tagName === "TEXTAREA") {
      const [start, end] = P.lineRange(el.value, line);
      el.setSelectionRange(start, end);
    }
  }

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
    const profile = h("div", { class: "card__lists" }, ...P.PROFILE_LISTS.map((k) => listBlock(P.TITLES[k], p[k], "h4", k === "goals" ? { test: (g) => P.isFeatureGoal(g), persona: i } : null)));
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

  // A goal that sounds like a feature carries a flag that takes you to it.
  function listBody(title, items, tag, flag) {
    const list = items.length
      ? h("ul", null, ...items.map((x, n) => {
        const hit = flag && flag.test(x);
        return h("li", { class: hit ? "is-feature" : null }, x, hit
          ? h("button", { type: "button", class: "flag flag--warning flag--go", "data-go": flag.persona, "data-field": "goals", "data-line": n }, "sounds like a feature")
          : null);
      }))
      : h("p", { class: "none" }, "Nothing yet");
    return [h(tag, null, title), list];
  }

  function renderExport() {
    $("export").value = $("format").value === "csv" ? P.toCSV(set) : P.toMarkdown(set);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      copied(btn);
      say("Copied.", "ok");
    });
  });

  // HTML and plain text together, so Word, Outlook, Confluence, Jira and
  // Teams keep the headings, lists and table. Browsers that can't do that
  // get the plain text.
  $("copy-formatted").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    const html = P.toHTML(set);
    const plain = P.toPlainText(set);
    const plainOnly = () => copyText(plain, () => {
      copied(btn);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    });
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return plainOnly();
    const item = new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([plain], { type: "text/plain" }),
    });
    navigator.clipboard.write([item]).then(() => {
      copied(btn);
      say("Copied with formatting. Paste it into Word, Outlook, Confluence, Jira or Teams.", "ok");
    }, plainOnly);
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
    const ok = document.execCommand("copy");
    area.remove();
    if (ok) done();
    else {
      $("export").select();
      say("Couldn't copy. The export is selected: press Ctrl+C to copy it.", "warn");
    }
  }

  // The button itself says "Copied" for 2 seconds.
  function copied(btn) {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = "Copied";
    clearTimeout(Number(btn.dataset.timer));
    btn.dataset.timer = String(setTimeout(() => (btn.textContent = btn.dataset.label), 2000));
  }

  $("download").addEventListener("click", () => {
    const csv = $("format").value === "csv";
    // The byte order mark tells Excel the file is UTF-8, so “ ” and accents show properly.
    const blob = csv
      ? new Blob(["\uFEFF" + $("export").value], { type: "text/csv;charset=utf-8" })
      : new Blob([$("export").value], { type: "text/markdown;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(set.name) || "personas"}.${csv ? "csv" : "md"}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  });

  // The persona being edited, as a picture (../shared/image.js). Without
  // image.js the button is hidden.
  const downloadPng = $("download-png");
  if (!window.AvinashImage) downloadPng.hidden = true;
  downloadPng.addEventListener("click", () => {
    const name = P.personaName(set.personas[current], current);
    const markup = P.cardSvg(set, current);
    downloadPng.disabled = true;
    AvinashImage.toPng(markup, { scale: 2 }).then((blob) => {
      AvinashImage.download(blob, AvinashImage.fileName([name, set.name].filter(Boolean).join(" ")));
      say(`Downloaded the card for ${name} as a picture.`, "ok");
    }, () => say("Couldn't make the picture. Try Print instead.", "warn"))
      .then(() => (downloadPng.disabled = false));
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // Paste or open rows (../shared/import.js draws the panel; it saves nothing)

  // The personas the rows go into: the ones on screen, or, while an untouched
  // sample is showing, the ones saved in this browser (a sample isn't
  // anyone's work).
  function ownSet() {
    return sampleOnScreen ? (P.keepableWork(storage) || P.blankSet()) : P.normalize(set);
  }

  if (window.AvinashImport) {
    window.AvinashImport.panel($("import-box"), {
      idPrefix: "persona-imp",
      fields: P.IMPORT_FIELDS,
      hint: "One row per item, with Persona, Section and Item columns, as in this tool's CSV download. Sections such as Goals, Pain points, Quotes, Says, Thinks, Does, Feels, Tools or Context are matched loosely. A row with no persona goes to the persona above it, or to the one you're editing.",
      onImport({ records, mode }) {
        const before = ownSet();
        const at = sampleOnScreen ? 0 : current;
        const r = P.importRows(before, records, mode, { current: at });
        const skippedNote = [
          r.unknown.length ? ` Left out rows whose section isn't one this tool knows: ${r.unknown.slice(0, 5).join(", ")}${r.unknown.length > 5 ? " and more" : ""}.` : "",
          r.full ? ` Left out ${count(r.full, "row")}: a set holds up to ${P.MAX_PERSONAS} personas.` : "",
        ].join("");
        if (!r.items) {
          // Keep the rows in the box, so the columns can be changed.
          say(`Nothing new to add: every item is already there, or no section matched.${skippedNote}`, "warn");
          return false;
        }
        flushSave();
        if (mode === "replace" && sampleOnScreen) {
          const earlier = P.keepableWork(storage);
          if (earlier) P.saveBackup(storage, earlier);
        }
        pushUndo(mode === "replace" ? "replacing your personas" : "the rows you added", JSON.stringify(before), at);
        sampleOnScreen = false;
        editStart = null;
        set = r.set;
        current = Math.min(r.first, set.personas.length - 1);
        $("set-name").value = set.name;
        hideNote();
        if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
        $("editing-title").textContent = "";
        refresh();
        fillEditor();
        saveNow();
        const what = r.added ? `${count(r.added, "persona")} and ${count(r.items, "item")}` : count(r.items, "item");
        return mode === "replace"
          ? `Replaced your personas with ${what}. Undo brings back what you had.${skippedNote}`
          : `Added ${what}. Undo takes them out again.${skippedNote}`;
      },
    });
  } else {
    $("import-details").hidden = true;
  }

  // ---------------------------------------------------------------------------
  // Next step: stories for this persona, in Story Checker (../shared/handoff.js)

  // Without the shared files (a copy of this folder on its own) there is
  // nowhere to send to, so the box stays out of the way.
  $("handoff").hidden = !window.AvinashHandoff;

  $("to-story-checker").addEventListener("click", () => {
    const payload = P.handoffPayload(set, current);
    if (!payload) return;
    flushSave();
    if (!window.AvinashHandoff || !window.AvinashHandoff.send(payload)) {
      say("Couldn't open Story Checker from here, because this browser is blocking the page's storage.", "warn");
    }
  });

  function renderHandoff() {
    const p = set.personas[current];
    const payload = p ? P.handoffPayload(set, current) : null;
    $("to-story-checker").disabled = !payload;
    const name = p ? P.personaName(p, current) : "this persona";
    $("handoff-hint").textContent = payload
      ? `${payload.label.replace(/ for .*$/, "")} for ${name}, one per goal. Add the “so that” part in Story Checker.`
      : `Add a goal to ${name} first: each goal becomes a story.`;
  }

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

  // Called just before a change made with a button, so Undo can go back to
  // the personas as they are now. On a sample, the user's earlier work is
  // the step to go back to instead; then it returns true.
  function record(label) {
    if (sampleOnScreen && adoptSample()) return true;
    pushUndo(label);
    return false;
  }

  // The first change to a sample makes it the user's work. Work saved
  // earlier is put on the Undo list first and, unless this is Start over,
  // copied to a backup.
  function adoptSample(backup = true) {
    sampleOnScreen = false;
    const earlier = P.keepableWork(storage);
    if (!earlier) return false;
    if (backup) P.saveBackup(storage, earlier);
    const json = JSON.stringify(earlier);
    const top = undoStack[undoStack.length - 1];
    if (!top || JSON.stringify(P.normalize(JSON.parse(top.json))) !== json) pushUndo("your earlier work", json, 0, "Your earlier work is back.");
    return true;
  }

  // done is what Undo says, when "Undid <label>." doesn't fit.
  function pushUndo(label, json, at, done) {
    undoStack.push({ label, json: json === undefined ? JSON.stringify(set) : json, current: at === undefined ? current : at, done });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  // Work the user would miss: anything but an untouched sample or the empty set.
  function hasWork() {
    return !sampleOnScreen && !P.isBlankWork(set);
  }

  function changed() {
    if (sampleOnScreen && adoptSample()) {
      editStart = null;
      say(adoptedMessage());
    }
    sampleOnScreen = false;
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (P.saveWork(storage, set) && W) W.saved(TOOL, { title: set.name, summary: P.workSummary(set) });
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  window.addEventListener("pagehide", flushSave);

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note-back").hidden = !(sampleOnScreen && P.keepableWork(storage));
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

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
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
  // The project bar (../shared/workspace.js): comments can be about a persona
  // or one of its sections, and Go to opens that persona at that field. It
  // works the same without the bar.

  const bar = W ? W.register(TOOL, {
    items: () => P.commentItems(set).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const item = P.commentItems(set).find((x) => x.id === id);
      if (item) goTo(item.persona, item.field, -1);
    },
    isSample: () => sampleOnScreen,
    flush: flushSave,
  }) : null;

  function refreshBar() {
    if (bar) bar.refresh();
  }

  // ---------------------------------------------------------------------------
  // Start: a share link, then a sample link, then the saved work, then the
  // example. The note starts visible in the page; hide it first, then show
  // it again when there's something to say. Nothing is painted in between.
  hideNote();
  if (W && W.hasShare()) W.receiveShare(TOOL).then(begin, () => begin(null));
  else begin(null);

  function begin(shared) {
    const start = P.startingPoint(location.hash, storage, P.SAMPLES, DEFAULT_SAMPLE, shared ? shared.data : null);
    load(start.set);
    sampleOnScreen = start.from === "example" || start.from === "link" || start.from === "shared";
    copyKind = start.from === "shared" ? "shared" : "example";
    if (start.from === "shared") showNote(NOTE.shared);
    else if (sampleOnScreen) showNote(NOTE.example);
    else if (start.from === "saved") showNote(NOTE.saved);
    else if (start.from === "damaged") showNote(NOTE.damaged);
    if (shared && start.from !== "shared") say(NOTE.badLink, "warn");
    refreshBar();
  }
})();
