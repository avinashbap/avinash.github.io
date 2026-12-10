/*
 * The page: holds the roadmap being edited, draws the theme list, the item
 * rows and the three-column board, reruns the checks after every change and
 * fills in the export. Everything on screen is built with DOM methods and
 * textContent, never innerHTML.
 *
 * The theme list and item rows are rebuilt only after structural changes
 * (added, moved or removed, a sample loaded). Typing updates the roadmap in
 * place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A sample (a first visit, the picker or a #sample= link) is never
 * saved by itself: the first change makes it the person's work, and any
 * earlier saved work is copied to a backup key and kept as an Undo step.
 * Undo also brings back what Start over, Remove and loading a sample
 * replaced.
 */
(function () {
  "use strict";

  const R = window.Roadmap;
  const $ = (id) => document.getElementById(id);
  const LEVEL = { error: "Problem", warning: "Warning", info: "Note" };
  const DEFAULT_SAMPLE = "customer-portal";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
    damaged: "Your saved roadmap couldn't be read, so the page starts with an empty one.",
  };
  // Projects, share links and comments (../shared/workspace.js). The page
  // works without it.
  const W = window.AvinashWorkspace || null;
  const LETTERS = "ABCDEFGH";
  const ADOPT = "This example is now your work. Your earlier work is kept: Undo brings it back.";
  const FIELD_NAME = { outcome: "outcome", theme: "theme", confidence: "confidence" };

  let map = R.blankRoadmap();
  let result = R.check(map);
  let saveTimer = null;
  let statusTimer = null;
  let showingSample = false;   // an untouched sample or shared copy is on screen; it isn't saved until it's changed
  let sampleNote = NOTE.example; // what the note says about it
  let holdStatus = false;      // keeps the "This example is now your work" message for the rest of this event
  const undoStack = [];        // { label, json, sample, note }
  const storage = R.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of R.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // A sample is named in the address (#sample=<id>) and isn't saved, so the
  // work saved in this browser stays as it was until the sample is changed.
  $("sample").addEventListener("change", (e) => {
    const s = R.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    const had = hasWork();
    if (had) record(`loading the ${s.label.toLowerCase()} sample`);
    load(s.roadmap);
    showingSample = true;
    history.replaceState(null, "", `#sample=${s.id}`);
    showSampleNote(NOTE.example);
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Back to the empty roadmap, saved at once, so a reload shows the empty
  // roadmap and not the example. Undo brings back what was on screen, and
  // when that was a sample, the work saved before it too.
  function startOver() {
    const had = hasWork();
    if (had) record("starting over");
    adoptSample();
    load(R.blankRoadmap());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say(`Started over with one empty theme and one empty item.${had ? " Undo brings back the old one." : ""}`);
    const first = document.querySelector(".theme-input");
    if (first) first.focus();
  }

  // While a sample is showing, the note offers the work saved before it.
  $("state-note-back").addEventListener("click", () => {
    const saved = R.loadWork(storage);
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

  $("name").addEventListener("input", (e) => {
    map.name = e.target.value;
    edited();
  });

  // The choice is saved with the roadmap, because it changes the Markdown.
  $("grouped").addEventListener("change", () => {
    map.grouped = $("grouped").checked;
    renderBoard();
    renderExport();
    changed();
  });

  // ---------------------------------------------------------------------------
  // Themes

  $("add-theme").addEventListener("click", () => {
    if (map.themes.length >= R.MAX_THEMES) return say(`A roadmap can have up to ${R.MAX_THEMES} themes.`, "warn");
    map = R.addTheme(map);
    renderAll();
    edited();
    const inputs = document.querySelectorAll(".theme-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function renderThemes() {
    const list = $("themes");
    list.replaceChildren(...map.themes.map((t, i) => {
      const id = `theme-${i}`;
      const input = h("input", { type: "text", id, class: "theme-input", autocomplete: "off", placeholder: "For example: fewer support calls" });
      input.value = t.name;
      input.addEventListener("input", () => {
        map.themes[i].name = input.value;
        edited();
        refreshThemeNames();
      });
      const label = t.name || `Theme ${i + 1}`;
      return h("li", { class: "theme-row" },
        h("span", { class: `swatch theme-${R.themeSlot(map, t.id)}`, "aria-hidden": "true" }, LETTERS[i]),
        h("label", { for: id, class: "visually-hidden" }, `Theme ${LETTERS[i]} name`),
        input,
        h("div", { class: "row-actions" },
          button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "theme-up", "data-i": i }, i === 0),
          button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "theme-down", "data-i": i }, i === map.themes.length - 1),
          button("×", { "aria-label": `× Remove ${label}`, title: "Remove this theme", class: "delete", "data-act": "theme-del", "data-i": i })));
    }));
    $("add-theme").disabled = map.themes.length >= R.MAX_THEMES;
  }

  $("themes").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = map.themes[i].name || `Theme ${i + 1}`;
    const ops = {
      "theme-up": () => R.moveTheme(map, i, -1),
      "theme-down": () => R.moveTheme(map, i, 1),
      "theme-del": () => R.removeTheme(map, i),
    };
    if (act.dataset.act === "theme-del") record(`removing ${name}`);
    map = ops[act.dataset.act]();
    renderAll();
    edited();
    if (act.dataset.act === "theme-del") {
      say(`Removed ${name}. Its items are kept, with no theme. Undo brings it back.`);
      focusAfterRemove(".theme-input", i);
    } else refocus(act.dataset.act, i + (act.dataset.act === "theme-up" ? -1 : 1));
  });

  // Theme names show in every item's theme picker; update them in place.
  function refreshThemeNames() {
    document.querySelectorAll(".theme-select").forEach((sel) => {
      for (const opt of sel.options) if (opt.value) opt.textContent = themeOption(opt.value);
    });
  }

  function themeOption(id) {
    const i = map.themes.findIndex((t) => t.id === id);
    return `${LETTERS[i]}: ${R.themeLabel(map, id)}`;
  }

  // ---------------------------------------------------------------------------
  // Items

  $("add-item").addEventListener("click", () => addItemRow({ column: "next" }));

  // Adds an item at the end and puts the cursor in its name.
  function addItemRow(fields) {
    if (map.items.length >= R.MAX_ITEMS) return say(`A roadmap can have up to ${R.MAX_ITEMS} items.`, "warn");
    map = R.addItem(map, fields);
    renderAll();
    edited();
    const inputs = document.querySelectorAll(".item-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  }

  function renderItems() {
    const body = $("items-body");
    body.replaceChildren(...map.items.map((it, i) => {
      const label = it.title || `Item ${i + 1}`;
      const title = h("input", { type: "text", class: "item-input", id: `item-${i}`, autocomplete: "off", "aria-label": `Item ${i + 1} name`, placeholder: "Name this item" });
      title.value = it.title;
      title.addEventListener("input", () => field(i, "title", title.value));
      // Enter in the last name adds the next item, in the same column and
      // theme, so a list can be typed without the mouse.
      title.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
        if (i !== map.items.length - 1) return;
        e.preventDefault();
        addItemRow({ column: map.items[i].column, theme: map.items[i].theme });
      });

      const col = select(`Item ${i + 1} column`, R.COLUMNS.map((c) => [c, R.COLUMN_LABEL[c]]), it.column, "column-select", `item-${i}-column`);
      col.addEventListener("change", () => field(i, "column", col.value));

      const theme = select(`Item ${i + 1} theme`, [["", "No theme"], ...map.themes.map((t) => [t.id, themeOption(t.id)])], it.theme, "theme-select", `item-${i}-theme`);
      theme.addEventListener("change", () => field(i, "theme", theme.value));

      const outcome = h("input", { type: "text", class: "outcome-input", id: `item-${i}-outcome`, autocomplete: "off", "aria-label": `Item ${i + 1} outcome, so that`, placeholder: "customers can …" });
      outcome.value = it.outcome;
      outcome.addEventListener("input", () => field(i, "outcome", outcome.value));

      const conf = select(`Item ${i + 1} confidence`, R.CONFIDENCE.map((c) => [c, c[0].toUpperCase() + c.slice(1)]), it.confidence, "conf-select", `item-${i}-confidence`);
      conf.addEventListener("change", () => field(i, "confidence", conf.value));

      return h("tr", { "data-item": i },
        h("td", { class: "col-num" }, h("span", { class: "row-no" }, String(i + 1))),
        h("th", { scope: "row" }, title, h("div", { class: "flags", id: `flags-${i}` })),
        h("td", null, col),
        h("td", null, theme),
        h("td", null, outcome),
        h("td", null, conf),
        h("td", null, h("div", { class: "row-actions" },
          button("↑", { "aria-label": `↑ Move ${label} up`, title: "Move up", "data-act": "item-up", "data-i": i }, i === 0),
          button("↓", { "aria-label": `↓ Move ${label} down`, title: "Move down", "data-act": "item-down", "data-i": i }, i === map.items.length - 1),
          button("×", { "aria-label": `× Remove ${label}`, title: "Remove this item", class: "delete", "data-act": "item-del", "data-i": i }))));
    }));
    $("add-item").disabled = map.items.length >= R.MAX_ITEMS;
  }

  // Inputs keep their raw text while typing; the stored value is normalised.
  function field(i, name, value) {
    map.items[i][name] = value;
    edited();
  }

  $("items").addEventListener("click", (e) => {
    const act = e.target.closest("button[data-act]");
    if (!act) return;
    const i = Number(act.dataset.i);
    const name = map.items[i].title || `Item ${i + 1}`;
    const ops = {
      "item-up": () => R.moveItem(map, i, -1),
      "item-down": () => R.moveItem(map, i, 1),
      "item-del": () => R.removeItem(map, i),
    };
    if (act.dataset.act === "item-del") record(`removing ${name}`);
    map = ops[act.dataset.act]();
    renderAll();
    edited();
    if (act.dataset.act === "item-del") {
      say(`Removed ${name}. Undo brings it back.`);
      focusAfterRemove(".item-input", i);
    } else refocus(act.dataset.act, i + (act.dataset.act === "item-up" ? -1 : 1));
  });

  // ---------------------------------------------------------------------------
  // Paste or open rows (../shared/import.js draws the panel)

  // Add puts the rows after the items and never removes any; Replace swaps
  // the items for them and keeps the themes. An example on screen isn't the
  // person's roadmap, so the rows start one of their own instead of joining
  // it. Either way there's an Undo step and the roadmap is saved at once.
  if (window.AvinashImport) {
    window.AvinashImport.panel($("import-box"), {
      idPrefix: "rm-imp",
      fields: R.IMPORT_FIELDS,
      hint: "Put column names in the first row: Item, Column, Theme, Outcome and Confidence. A Jira or Azure DevOps status works as the column: In Progress or Active goes to Now, To Do, New or Ready to Next, Backlog or Open to Later, and done or closed items are left out. Themes are matched by name, and new names become new themes. Tabs, commas and semicolons all work, and a CSV downloaded from here reads back in.",
      onImport({ records, mode }) {
        flushSave();
        const wasSample = showingSample;
        const res = R.importRecords(wasSample ? R.blankRoadmap() : map, records, mode);
        const notes = R.importNotes(res);
        if (!res.added) {
          say(`Nothing was added. ${notes.join(" ")}`.trim(), "warn");
          return false;
        }
        record(mode === "replace" ? "replacing the items" : "adding the rows");
        const kept = adoptSample(true);
        load(res.roadmap);
        changed();
        saveNow();
        let message = mode === "replace" && !wasSample ? `Replaced the items with ${count(res.added, "item")}.` : `Added ${count(res.added, "item")}.`;
        if (notes.length) message += ` ${notes.join(" ")}`;
        message += kept ? " Your earlier work is kept: Undo brings it back."
          : mode === "replace" || wasSample ? " Undo brings back what you had." : " Undo takes them out again.";
        say(message, "ok");
        return message;
      },
    });
  }

  // After a row is removed its button is gone; the row that took its place,
  // or the one above, gets the focus instead.
  function focusAfterRemove(selector, i) {
    const inputs = document.querySelectorAll(selector);
    const next = inputs[Math.min(i, inputs.length - 1)];
    if (next) next.focus();
  }

  function refocus(act, i) {
    const again = document.querySelector(`button[data-act="${act}"][data-i="${i}"]`);
    if (again && !again.disabled) again.focus();
    else {
      const flip = act.endsWith("up") ? act.replace(/up$/, "down") : act.replace(/down$/, "up");
      const other = document.querySelector(`button[data-act="${flip}"][data-i="${i}"]`);
      if (other) other.focus();
    }
  }

  // ---------------------------------------------------------------------------
  // Board

  function renderBoard() {
    const m = R.normalize(map);
    const cols = R.board(m);
    const grouped = m.grouped;
    $("board-name").textContent = m.name || "Roadmap";

    $("legend").replaceChildren(...(m.themes.length ? [
      h("span", { class: "legend__title" }, "Themes:"),
      ...m.themes.map((t, i) => h("span", { class: "legend__item" },
        h("span", { class: `swatch theme-${R.themeSlot(m, t.id)}`, "aria-hidden": "true" }, LETTERS[i]),
        R.themeLabel(m, t.id))),
    ] : []));

    $("board").replaceChildren(...R.COLUMNS.map((c) => {
      const cards = cols[c];
      const headId = `col-${c}`;
      const over = c === "now" && cards.length > R.DEFAULTS.maxNow;
      const head = h("div", { class: "column__head" },
        h("h4", { id: headId, class: "column__title" }, R.COLUMN_LABEL[c], h("span", { class: `column__count${over ? " column__count--over" : ""}` }, ` ${cards.length}`)),
        h("p", { class: "column__hint" }, R.COLUMN_HINT[c]));
      let content;
      if (!cards.length) content = [h("p", { class: "empty" }, "Nothing here yet.")];
      else if (grouped) {
        content = R.groupByTheme(m, cards).map((g) => h("div", { class: "group" },
          h("p", { class: "group__title" }, groupBadge(m, g.theme), g.label),
          h("ul", { class: "cards", "aria-label": `${R.COLUMN_LABEL[c]}: ${g.label}` }, ...g.cards.map((it) => card(m, it, false)))));
      } else {
        content = [h("ul", { class: "cards", "aria-labelledby": headId }, ...cards.map((it) => card(m, it, true)))];
      }
      return h("section", { class: `column column--${c}`, "aria-labelledby": headId }, head, ...content);
    }));
  }

  function groupBadge(m, themeId) {
    if (!themeId) return h("span", { class: "swatch theme-0", "aria-hidden": "true" }, "–");
    const i = m.themes.findIndex((t) => t.id === themeId);
    return h("span", { class: `swatch theme-${R.themeSlot(m, themeId)}`, "aria-hidden": "true" }, LETTERS[i]);
  }

  function card(m, it, showTheme) {
    const slot = it.theme ? R.themeSlot(m, it.theme) : 0;
    const flagged = (result.byItem[it.index] || []).some((x) => x.level !== "info");
    return h("li", { class: `card theme-edge-${slot}${flagged ? " card--flagged" : ""}` },
      showTheme ? h("p", { class: "card__theme" }, groupBadge(m, it.theme), R.themeLabel(m, it.theme)) : null,
      h("p", { class: "card__title" }, it.title || `Item ${it.index + 1}`),
      it.outcome
        ? h("p", { class: "card__outcome" }, h("span", { class: "so-that" }, "so that "), it.outcome)
        : h("p", { class: "card__outcome card__outcome--missing" }, "No outcome yet"),
      h("p", { class: `card__conf conf--${it.confidence}` }, h("span", { class: "conf-dots", "aria-hidden": "true" }, { high: "●●●", medium: "●●○", low: "●○○" }[it.confidence]), ` ${R.CONFIDENCE_LABEL[it.confidence]}`));
  }

  // ---------------------------------------------------------------------------
  // Checks and export

  function refresh() {
    result = R.check(map);
    renderFlags();
    renderChecks();
    renderBoard();
    renderExport();
    const status = $("check-status");
    status.textContent = R.summaryLine(result);
    status.className = `check-status${result.counted ? (result.issues.some((x) => x.level !== "info") ? " check-status--warn" : " check-status--ok") : ""}`;
  }

  function renderFlags() {
    result.byItem.forEach((issues, i) => {
      const box = $(`flags-${i}`);
      if (!box) return;
      box.replaceChildren(...issues.map((x) => {
        const target = R.issueTarget(map, x);
        const text = shortFlag(x);
        if (!target || target === `item-${i}`) return h("span", { class: `flag flag--${x.level}` }, text);
        return button(text, { class: `flag flag--${x.level}`, "data-go": target, title: `Go to the ${goField(target)}` });
      }));
      const row = box.closest("tr");
      row.classList.toggle("has-warning", issues.some((x) => x.level !== "info"));
    });
  }

  function shortFlag(x) {
    return {
      "no-outcome": "No outcome", "output-outcome": "Outcome is the work", "feature-list": "Feature list",
      "no-theme": "No theme", "low-now": "Low confidence in Now", "no-title": "No name",
    }[x.kind] || LEVEL[x.level];
  }

  function renderChecks() {
    const box = $("checks");
    if (!result.counted) return box.replaceChildren(h("p", { class: "empty" }, "Add an item to check the roadmap."));
    if (!result.issues.length) return box.replaceChildren(h("p", { class: "check check--ok" }, h("span", { class: "check__mark", "aria-hidden": "true" }, "✓"), " Every item has an outcome, Now is focused and every theme has something moving."));
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map((x) => {
      const target = R.issueTarget(map, x);
      return h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text),
        target ? goButton(target, x) : null);
    })));
  }

  // "Go to the outcome", "Go to the theme" and so on: the field a check
  // is about, by the id issueTarget gives.
  function goField(target) {
    if (/^theme-\d+$/.test(target)) return "theme";
    const f = (target.match(/^item-\d+-(\w+)$/) || [])[1];
    return f ? FIELD_NAME[f] || f : "item name";
  }

  function goButton(target, issue) {
    const visible = `Go to the ${goField(target)}`;
    const themeAt = map.themes.findIndex((t) => t.id === issue.theme);
    const aria = typeof issue.item === "number" ? `${visible} of ${R.itemLabel(map, issue.item)}`
      : themeAt >= 0 ? `${visible} ${map.themes[themeAt].name || `Theme ${themeAt + 1}`}` : visible;
    return h("p", { class: "issue__go" }, button(visible, { "data-go": target, "aria-label": aria }));
  }

  // A check's button scrolls to the field it's about and puts the cursor there.
  document.addEventListener("click", (e) => {
    const go = e.target.closest("button[data-go]");
    if (!go) return;
    const el = $(go.dataset.go);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.focus();
  });

  function renderExport() {
    $("export").value = $("format").value === "md" ? R.toMarkdown(map) : R.toCSV(map);
  }

  $("format").addEventListener("change", renderExport);

  $("copy").addEventListener("click", (e) => {
    const btn = e.currentTarget;
    copyText($("export").value, () => {
      flash(btn);
      say("Copied.", "ok");
    });
  });

  // HTML for Word, Outlook, Confluence, Jira and Teams, and tab-separated
  // rows for Excel, on the clipboard together.
  $("copy-formatted").addEventListener("click", (e) => {
    copyFormatted(e.currentTarget, R.toHTML(map), R.toTSV(map));
  });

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
    // The byte order mark tells Excel the CSV is UTF-8, so accents and
    // dashes aren't garbled.
    const blob = md
      ? new Blob([$("export").value], { type: "text/markdown" })
      : new Blob(["\uFEFF" + $("export").value], { type: "text/csv;charset=utf-8" });
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(map.name) || "roadmap"}.${md ? "md" : "csv"}` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Downloaded.", "ok");
  });

  // The board as a picture for slides: drawn from the model as an SVG,
  // then turned into a PNG in the page.
  $("download-png").addEventListener("click", async () => {
    const btn = $("download-png");
    if (!window.AvinashImage) { say("Pictures can't be made in this browser.", "warn"); return; }
    btn.disabled = true;
    try {
      const blob = await AvinashImage.toPng(R.boardSvg(map), { scale: 2 });
      AvinashImage.download(blob, AvinashImage.fileName(map.name || "roadmap"));
      say("Downloaded the board as a picture.", "ok");
    } catch (e) {
      say("The picture couldn't be made in this browser. Try Print instead.", "warn");
    } finally {
      btn.disabled = false;
    }
  });

  $("print").addEventListener("click", () => window.print());

  // ---------------------------------------------------------------------------
  // State

  // Shows a roadmap. It never saves: changed() does that.
  function load(next) {
    map = R.normalize(next);
    $("name").value = map.name;
    $("grouped").checked = map.grouped;
    renderAll();
  }

  function renderAll() {
    renderThemes();
    renderItems();
    refresh();
  }

  function edited() {
    refresh();
    changed();
  }

  // The roadmap has been changed by the person: make a sample their work,
  // hide the note, drop a sample link from the address (it would win over
  // the saved roadmap on reload) and save shortly.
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
    if (R.saveWork(storage, map) && W) W.saved(R.TOOL_ID, R.workInfo(map));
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

  // The first change to a sample makes it the person's work: the work saved
  // before goes to the backup key and on top of the undo stack. quiet leaves
  // the message to the caller. Returns true when there was saved work.
  function adoptSample(quiet) {
    if (!showingSample) return false;
    showingSample = false;
    const earlier = R.backupWork(storage);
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
  // the roadmap as it is now.
  function record(label) {
    pushUndo(label, JSON.stringify(map), showingSample);
  }

  // The project bar looks again after clicks and edits; this is for changes
  // made from code, such as a sample or shared copy going away.
  function refreshBar() {
    if (bar) bar.refresh();
  }

  // Something on screen that Undo should be able to bring back.
  function hasWork() {
    return showingSample || !R.isBlankWork(map);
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
    const saved = R.loadWork(storage);
    $("state-note-back").hidden = !(saved && !R.isBlankWork(saved));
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

  function select(label, options, value, cls, id) {
    const s = h("select", { "aria-label": label, class: cls, id });
    for (const [v, t] of options) s.append(h("option", { value: v }, t));
    s.value = value;
    return s;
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
  // Another tool may have sent items here (#from=<tool>). They're added to
  // the saved roadmap, or become the roadmap when nothing is saved, with an
  // Undo step that takes them out again.
  //
  // The order: a share link (#share=), then a hand-off (#from=), then a
  // sample link (#sample=), then saved work, then the example.
  hideNote();
  const bar = W ? W.register(R.TOOL_ID, {
    items: () => R.commentItems(map).map(({ id, label }) => ({ id, label })),
    focusItem(id) {
      const it = R.commentItems(map).find((x) => x.id === id);
      const el = it && $(`${it.kind}-${it.index}`);
      if (!el) return;
      el.scrollIntoView({ block: "center" });
      el.focus();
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
      shared = await W.receiveShare(R.TOOL_ID);
    } catch (e) {
      shared = null;
    }
    const got = shared ? R.workFrom(shared.data) : null;
    if (!got) {
      begin();
      if (shared) say("That link doesn't hold a roadmap this tool can read, so your own work is showing.", "warn");
      return;
    }
    load(got);
    showingSample = true;
    showSampleNote(NOTE.shared);
    refreshBar();
  }

  function begin() {
    const incoming = window.AvinashHandoff ? window.AvinashHandoff.receive(R.TOOL_ID) : null;
    const start = R.startingPoint(location.hash, storage, R.SAMPLES, DEFAULT_SAMPLE);
    const got = incoming ? R.fromHandoff(start.from === "saved" ? start.roadmap : null, incoming) : null;
    if (got && got.added) {
      const before = start.from === "saved" ? start.roadmap : R.blankRoadmap();
      pushUndo(`bringing in the items from ${toolName(incoming.from)}`, JSON.stringify(before), false);
      load(got.roadmap);
      saveNow();
      const notes = R.importNotes(got);
      say(`Brought in ${count(got.added, "item")} from ${toolName(incoming.from)}.${notes.length ? ` ${notes.join(" ")}` : ""} Undo takes them out again.`, "ok");
    } else {
      load(start.roadmap);
      if (start.from === "example" || start.from === "link") {
        showingSample = true;
        showSampleNote(NOTE.example);
      } else if (start.from === "saved") showNote(NOTE.saved);
      else if (start.from === "damaged") showNote(NOTE.damaged);
      if (incoming) say(`Nothing came in from ${toolName(incoming.from)}: it sent no items this roadmap can use.`, "warn");
    }
    refreshBar();
  }

  function toolName(id) {
    const names = window.AvinashHandoff ? window.AvinashHandoff.TOOL_NAMES : {};
    return names[id] || "another tool";
  }

  function count(n, word) {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
  }
})();
