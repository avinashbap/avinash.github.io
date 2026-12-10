/*
 * The page: holds the story being split, reruns the splitting patterns after
 * every change, draws the proposed stories and fills in the export.
 * Everything on screen is built with DOM methods and textContent, never
 * innerHTML, because the story is typed or pasted text.
 *
 * Typing in the story fields redraws the proposals. Typing in a proposal
 * updates it in place, so focus is never lost.
 *
 * Every change is saved in this browser's own storage shortly after it's
 * made. A first visit opens a sample as a worked example, which isn't saved
 * until it's changed.
 */
(function () {
  "use strict";

  const S = window.Splitter;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SAMPLE = "online-checkout";
  const SAVE_DELAY = 400;
  const NOTE = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    saved: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };
  const FIELDS = ["title", "story", "criteria", "notes"];

  let work = S.blankWork();
  let saveTimer = null;
  let statusTimer = null;
  const storage = S.openStorage(window);

  // ---------------------------------------------------------------------------
  // Toolbar

  for (const s of S.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = S.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    flushSave();
    hideNote();
    load(s.work);
    history.replaceState(null, "", `#sample=${s.id}`);
    say(`Loaded the sample “${s.label}”. It's made up. Your own work comes back if you reload without the sample link.`);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  function startOver() {
    load(S.blankWork());
    history.replaceState(null, "", location.pathname + location.search);
    hideNote();
    saveNow();
    say("Started over with an empty story.");
    $("story").focus();
  }

  // ---------------------------------------------------------------------------
  // Story fields

  for (const f of FIELDS) {
    $(f).addEventListener("input", (e) => {
      work.input[f] = e.target.value;
      renderSplits();
      changed();
    });
  }

  function renderParse(ctx) {
    const note = $("story-parse");
    if (!S.clean(work.input.story)) {
      note.textContent = "";
      return;
    }
    if (ctx.parsed.ok) {
      note.className = "parse-note parse-note--ok";
      note.textContent = `Read as: who is “${ctx.parsed.role}”, wants “${ctx.parsed.want}”${ctx.parsed.soThat ? `, so that “${ctx.parsed.soThat}”` : ", with no “so that”"}.`;
    } else {
      note.className = "parse-note";
      note.textContent = "This doesn't follow As a … I want … so that …, so the smaller stories will say “user”. Splits are still suggested.";
    }
  }

  // ---------------------------------------------------------------------------
  // Proposed stories

  function renderSplits() {
    const r = S.resolve(work);
    renderParse(r.ctx);
    $("patterns").replaceChildren(...S.ORDER.filter((p) => p !== "custom").map((p) => {
      const on = r.found.includes(p);
      return h("li", { class: `pattern-chip${on ? " pattern-chip--on" : ""}`, title: S.PATTERNS[p].hint },
        `${on ? "✓ " : ""}${S.PATTERNS[p].name}${on ? "" : " (not found)"}`);
    }));
    const list = $("splits");
    if (!r.items.length) {
      list.replaceChildren(h("li", { class: "empty" }, S.clean(work.input.story)
        ? "No split found. The story may already be small enough: check it fits in a few days of work. You can still add your own stories."
        : "Write or paste a story above to see ways to split it."));
    } else {
      list.replaceChildren(...r.items.map((x, i) => card(x, i)));
    }
    renderStatus(r);
    renderPrint(r);
    renderExport();
  }

  function card(x, i) {
    const n = i + 1;
    const taId = `split-${n}`;
    const area = h("textarea", { id: taId, rows: "3", spellcheck: "true", "data-id": x.id });
    area.value = x.text;
    const warn = h("p", { class: "split__warn", id: `warn-${n}` });
    paintWarn(warn, x.warning);
    area.setAttribute("aria-describedby", `why-${n} warn-${n}`);

    const keep = h("input", { type: "checkbox", id: `keep-${n}` });
    keep.checked = x.keep;
    keep.addEventListener("change", () => {
      work = S.setKeep(work, x.id, keep.checked);
      li.classList.toggle("split--dropped", !keep.checked);
      afterCardChange();
      say(keep.checked ? `Kept story ${n}.` : `Dropped story ${n}. It stays here, crossed out, in case you want it back.`);
    });

    const tools = h("div", { class: "split__tools" },
      h("label", { class: "choice", for: `keep-${n}` }, keep, "Keep this story"));
    if (x.custom) {
      tools.append(h("button", { type: "button", class: "delete", "aria-label": `Remove story ${n}` }, "Remove"));
      tools.lastChild.addEventListener("click", () => {
        work = S.removeCustom(work, x.id);
        renderSplits();
        changed();
        say(`Removed story ${n}.`);
        $("add-story").focus();
      });
    } else {
      const reset = h("button", { type: "button", "aria-label": `Undo my edits to story ${n}` }, "Undo my edits");
      reset.hidden = !x.edited;
      reset.addEventListener("click", () => {
        work = S.resetEdit(work, x.id);
        area.value = x.suggested;
        reset.hidden = true;
        paintWarn(warn, S.valueWarning(x.suggested));
        afterCardChange();
        area.focus();
        say(`Story ${n} is back to the suggestion.`);
      });
      tools.append(reset);
      area.addEventListener("input", () => {
        reset.hidden = area.value === x.suggested;
      });
    }

    area.addEventListener("input", () => {
      work = S.editText(work, x.id, area.value);
      paintWarn(warn, S.valueWarning(area.value));
      afterCardChange();
    });

    const li = h("li", { class: `split${x.keep ? "" : " split--dropped"}` },
      h("p", { class: "split__head" },
        h("label", { class: "split__no", for: taId }, `Story ${n}`),
        h("span", { class: "split__pattern" }, S.PATTERNS[x.pattern].name)),
      h("p", { class: "split__why", id: `why-${n}` }, x.why),
      area, warn, tools);
    return li;
  }

  function paintWarn(el, text) {
    el.textContent = text ? `Warning: ${text}` : "";
    el.hidden = !text;
  }

  // A change inside a card: no redraw, so focus stays put.
  function afterCardChange() {
    const r = S.resolve(work);
    renderStatus(r);
    renderPrint(r);
    renderExport();
    changed();
  }

  function renderStatus(r) {
    const status = $("split-status");
    status.textContent = S.summaryLine(r);
    const warn = r.items.some((x) => x.keep && x.warning);
    status.className = `check-status${r.items.length ? (warn ? " check-status--warn" : " check-status--ok") : ""}`;
    status.hidden = !r.items.length;
  }

  function renderPrint(r) {
    $("print-list").replaceChildren(...r.items.filter((x) => x.keep).map((x) => h("li", null, S.clean(x.text))));
  }

  $("add-story").addEventListener("click", () => {
    if (work.custom.length >= S.MAX_CUSTOM) return say(`You can add up to ${S.MAX_CUSTOM} stories of your own.`, "warn");
    const role = S.parseStory(work.input.story).role || "user";
    work = S.addCustom(work, `As ${S.article(role)} ${role}, I want `);
    renderSplits();
    changed();
    const areas = document.querySelectorAll("#splits textarea");
    const last = areas[areas.length - 1];
    if (last) {
      last.focus();
      last.setSelectionRange(last.value.length, last.value.length);
    }
  });

  // ---------------------------------------------------------------------------
  // Export

  function renderExport() {
    $("export").value = $("format").value === "csv" ? S.toCSV(work) : S.toMarkdown(work);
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
    const a = h("a", { href: URL.createObjectURL(blob), download: `${slug(work.input.title) || "story-split"}.${csv ? "csv" : "md"}` });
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
    work = S.normalize(next);
    for (const f of FIELDS) $(f).value = work.input[f];
    renderSplits();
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
    S.saveWork(storage, work);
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
  const start = S.startingPoint(location.hash, storage, S.SAMPLES, DEFAULT_SAMPLE);
  load(start.work);
  if (start.from === "example") showNote(NOTE.example);
  else if (start.from === "saved") showNote(NOTE.saved);
})();
