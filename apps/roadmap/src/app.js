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
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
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
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const LETTERS = "ABCDEFGH";

  let map = R.blankRoadmap();
  let result = R.check(map);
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
    load(s.roadmap);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own roadmap comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(R.blankRoadmap());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with one empty theme and one empty item.");
    const first = document.querySelector(".theme-input");
    if (first) first.focus();
  }

  $("name").addEventListener("input", (e) => {
    map.name = e.target.value;
    edited();
  });

  $("grouped").addEventListener("change", () => {
    renderBoard();
    renderExport();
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
    map = ops[act.dataset.act]();
    renderAll();
    edited();
    if (act.dataset.act === "theme-del") say(`Removed ${name}. Its items are kept, with no theme.`);
    else refocus(act.dataset.act, i + (act.dataset.act === "theme-up" ? -1 : 1));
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

  $("add-item").addEventListener("click", () => {
    if (map.items.length >= R.MAX_ITEMS) return say(`A roadmap can have up to ${R.MAX_ITEMS} items.`, "warn");
    map = R.addItem(map, { column: "next" });
    renderAll();
    edited();
    const inputs = document.querySelectorAll(".item-input");
    if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function renderItems() {
    const body = $("items-body");
    body.replaceChildren(...map.items.map((it, i) => {
      const label = it.title || `Item ${i + 1}`;
      const title = h("input", { type: "text", class: "item-input", id: `item-${i}`, autocomplete: "off", "aria-label": `Item ${i + 1} name`, placeholder: "Name this item" });
      title.value = it.title;
      title.addEventListener("input", () => field(i, "title", title.value));

      const col = select(`Item ${i + 1} column`, R.COLUMNS.map((c) => [c, R.COLUMN_LABEL[c]]), it.column, "column-select");
      col.addEventListener("change", () => field(i, "column", col.value));

      const theme = select(`Item ${i + 1} theme`, [["", "No theme"], ...map.themes.map((t) => [t.id, themeOption(t.id)])], it.theme, "theme-select");
      theme.addEventListener("change", () => field(i, "theme", theme.value));

      const outcome = h("input", { type: "text", class: "outcome-input", autocomplete: "off", "aria-label": `Item ${i + 1} outcome, so that`, placeholder: "customers can …" });
      outcome.value = it.outcome;
      outcome.addEventListener("input", () => field(i, "outcome", outcome.value));

      const conf = select(`Item ${i + 1} confidence`, R.CONFIDENCE.map((c) => [c, c[0].toUpperCase() + c.slice(1)]), it.confidence, "conf-select");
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
    map = ops[act.dataset.act]();
    renderAll();
    edited();
    if (act.dataset.act === "item-del") say(`Removed ${name}.`);
    else refocus(act.dataset.act, i + (act.dataset.act === "item-up" ? -1 : 1));
  });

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
    const grouped = $("grouped").checked;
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
      box.replaceChildren(...issues.map((x) => h("span", { class: `flag flag--${x.level}` }, shortFlag(x))));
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
    box.replaceChildren(h("ul", { class: "issues" }, ...result.issues.map((x) =>
      h("li", { class: `issue issue--${x.level}` },
        h("p", { class: "issue__title" }, h("span", { class: "issue__level" }, `${LEVEL[x.level]}: `), x.title),
        h("p", { class: "issue__text" }, x.text)))));
  }

  function renderExport() {
    $("export").value = $("format").value === "md" ? R.toMarkdown(map, { grouped: $("grouped").checked }) : R.toCSV(map);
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
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(map.name) || "roadmap"}.${md ? "md" : "csv"}` });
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
    map = R.normalize(next);
    $("name").value = map.name;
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

  function changed() {
    hideNote();
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    R.saveWork(storage, map);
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

  function select(label, options, value, cls) {
    const s = h("select", { "aria-label": label, class: cls });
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
  hideNote();
  const start = R.startingPoint(location.hash, storage, R.SAMPLES, DEFAULT_SAMPLE);
  load(start.roadmap);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
