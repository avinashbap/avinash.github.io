/*
 * The page: reads the text as you type, draws the diagram, and handles the
 * samples, share links, saved work and downloads. All output is built with
 * DOM methods and textContent, never innerHTML, because the diagram text is
 * untrusted: it may have come from someone else's link.
 *
 * The project bar (../shared/workspace.js) does the sharing and comments:
 * this page tells it when the work is saved, what can be commented on, and
 * whether an example or a shared copy is on screen.
 */
(function () {
  "use strict";

  const T = window.TextDiagram;
  const W = window.AvinashWorkspace || null;
  // Draws the diagram on screen to a PNG (../shared/image.js).
  const Img = window.AvinashImage || null;
  const TOOL = "text-diagram";
  const $ = (id) => document.getElementById(id);
  const input = $("source");
  const status = $("status");
  const problems = $("problems");
  const view = $("diagram");
  const direction = $("direction");
  const note = $("state-note");
  const sampleIds = T.SAMPLES.map((s) => s.id);
  const skippedBox = $("skipped");

  const NOTES = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    link: "This diagram came from a link. It isn't saved in this browser until you change it.",
    shared: "This is a shared copy. It isn't saved until you change it.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
    unreadable: "The diagram saved in this browser couldn't be read, so the tool starts empty. Type a diagram, or pick a sample to see how it works.",
  };
  const COPIED_FOR = 2000; // how long a copy button says "Copied"
  const MESSAGE_FOR = 8000; // how long an action's message stays in the status line

  // Storage can be missing or blocked (private windows, some pages opened
  // from a file). Then nothing is saved and the tool works as before.
  let storage = null;
  try {
    storage = window.localStorage;
  } catch (e) {
    storage = null;
  }

  let parsed = null; // the latest parse, good or not
  let good = null; // the latest diagram without problems: { diagram, layout, tree }
  let timer = null;
  let saveTimer = null;
  // The address hash this page last loaded or wrote. Going back to it, for
  // example after following the "How this works" link, must not replace
  // what has been typed since.
  let lastHash = "";
  // What the box shows when it isn't the person's own saved work yet: an
  // example ("example"), a diagram from an older link ("link") or a shared
  // copy from the project bar's Share ("shared"). Nothing is saved until the
  // first change, which makes it their work.
  let showing = null;
  // The project bar, or null when storage is blocked or the shared script
  // isn't there. The tool works the same either way.
  let bar = null;
  // Undo steps for changes made with buttons: { label, text, showing, done }.
  // Typing has the browser's own undo (Ctrl+Z) inside the box.
  const undoStack = [];
  let messageUntil = 0;
  const copiedTimers = new Map();

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of T.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));
  // Templates are skeletons to start your own diagram from, so they sit in
  // their own group below the samples.
  const templateGroup = h("optgroup", { label: "Start from a template" });
  for (const t of T.TEMPLATES) templateGroup.append(h("option", { value: `template:${t.id}` }, t.label));
  $("sample").append(templateGroup);

  // Redraw shortly after typing stops, so fast typing stays smooth.
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(update, 250);
    edited();
  });

  // A sample isn't saved: the address holds it, and the work saved earlier
  // stays as it was until the sample is edited.
  $("sample").addEventListener("change", (e) => {
    const value = e.target.value;
    e.target.value = "";
    const template = value.startsWith("template:") && T.TEMPLATES.find((x) => `template:${x.id}` === value);
    if (template) return useTemplate(template);
    const s = T.SAMPLES.find((x) => x.id === value);
    if (!s) return;
    const had = showExample(s.text, `the sample “${s.label}”`, `sample=${s.id}`, "example");
    tell(`Loaded the sample “${s.label}”. It's made up, and it isn't saved until you change it.${had ? " Undo brings back what you had." : ""}`, "ok");
  });

  // The examples in the help put their text in the box, the same way.
  for (const button of document.querySelectorAll(".use-example")) {
    button.addEventListener("click", () => {
      const name = button.closest(".example").querySelector("h4").textContent;
      const had = showExample($(button.dataset.example).textContent, `the “${name}” example`, "", "example");
      input.focus();
      input.setSelectionRange(0, 0);
      input.scrollTop = 0;
      tell(`The “${name}” example is in the box.${had ? " Undo brings back what you had." : ""}`, "ok");
    });
  }

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  $("state-note-back").addEventListener("click", backToWork);
  $("undo").addEventListener("click", undo);
  window.addEventListener("pagehide", flushSave);

  $("copy-text").addEventListener("click", (e) => {
    if (!input.value.trim()) return tell("There is no text to copy yet.", "warn");
    copyText(input.value, e.currentTarget, "Copied the diagram text.");
  });

  // The direction lives in the text, so it travels with copies and links.
  // The menu rewrites the "direction" line, adding one if needed. In a
  // flowchart it goes after the "flowchart" line, which then says no
  // direction of its own.
  direction.addEventListener("change", () => {
    const line = `direction ${direction.value === "TB" ? "top-to-bottom" : "left-to-right"}`;
    const lines = input.value.split("\n");
    const at = lines.findIndex((l) => /^\s*direction\b/i.test(l));
    if (at >= 0) lines[at] = line;
    else if (parsed && parsed.type === "flowchart") {
      // Without a "flowchart" line, one goes at the top with the direction,
      // so the text still reads as a flowchart.
      const header = lines.findIndex((l) => /^\s*flowchart\b/i.test(l));
      if (header >= 0) lines.splice(header, 1, "flowchart", line);
      else lines.splice(0, 0, "flowchart", line);
    } else {
      const header = lines.findIndex((l) => /^\s*state\s*diagram/i.test(l));
      lines.splice(header + 1, 0, line);
    }
    record("changing the direction");
    input.value = lines.join("\n");
    update();
    edited();
  });

  $("download-svg").addEventListener("click", () => {
    if (!good) return;
    download(new Blob([T.toSvgString(good.tree)], { type: "image/svg+xml" }), fileName("svg"));
    tell("SVG downloaded.", "ok");
  });

  $("download-png").addEventListener("click", downloadPng);
  $("copy-image").addEventListener("click", copyImage);

  // The diagram on screen as Mermaid text, for wikis and other tools that
  // draw Mermaid. Plain text on the clipboard, with the same fallback as
  // Copy text.
  $("copy-mermaid").addEventListener("click", (e) => {
    if (!good) return tell("There is no diagram to copy yet.", "warn");
    copyText(T.toMermaid(good.diagram), e.currentTarget, "Copied the diagram as Mermaid text. Paste it wherever Mermaid diagrams are drawn.");
  });

  for (const button of document.querySelectorAll(".copy-example")) {
    button.addEventListener("click", () => copyText($(button.dataset.copy).textContent, button, "Copied the example."));
  }

  // A link pasted into this tab's address bar changes only the part after
  // the #, so the page doesn't reload: open it here.
  window.addEventListener("hashchange", () => {
    // A #share= link pasted into this tab: the project bar reloads the page,
    // and start() opens it.
    if (T.hasShareLink(location.hash)) return;
    const hash = location.hash.slice(1);
    if (hash !== lastHash && /^(sample|t|z)=/.test(hash)) loadFromAddress();
  });

  // ---------------------------------------------------------------------------
  // Saved work, examples, Undo and the note above the text

  // Puts an example (or a diagram from a link) in the box without saving it.
  // Returns true when what was in the box can come back with Undo.
  function showExample(text, label, hash, kind) {
    flushSave();
    clearTimeout(timer);
    const had = record(`loading ${label}`);
    input.value = text;
    showing = kind;
    lastHash = hash;
    history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
    update();
    showNote(kind);
    return had;
  }

  // The text is the person's own now: hide the note, and save it shortly
  // after the last change. A sample or share link in the address no longer
  // matches the text, so it comes out of the address, and a refresh brings
  // back these changes instead of the link.
  function edited() {
    if (showing) adopt();
    hideNote();
    if (T.addressHasState(location.hash, sampleIds)) {
      lastHash = "";
      history.replaceState(null, "", location.pathname + location.search);
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }

  // The first change to an example or a shared diagram makes it the
  // person's work, saved in place of what was saved before. That earlier
  // work is copied aside first, and Undo brings it back.
  function adopt() {
    const kind = showing;
    showing = null;
    const earlier = T.backupWork(storage);
    if (earlier === null) return;
    pushUndo("your change", earlier, null, "Your earlier work is back.");
    tell(`${kind === "example" ? "This example" : "This shared diagram"} is now your work. Your earlier work is kept: Undo brings it back.`, "ok");
  }

  // Every save also updates the project's note on this tool: the diagram's
  // title and a short count, shown on My workspace.
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (T.writeWork(storage, input.value) && W) W.saved(TOOL, T.describeWork(input.value));
  }

  function flushSave() {
    if (saveTimer !== null) saveNow();
  }

  // Back to the empty tool. The empty text is saved too, so a refresh shows
  // the empty tool rather than the example again. Undo brings back what was
  // there: the saved work, when an example was showing over it.
  function startOver() {
    clearTimeout(timer);
    let had = false;
    if (showing) {
      const earlier = T.backupWork(storage);
      if (earlier !== null) {
        pushUndo("starting over", earlier, null, "Your earlier work is back.");
        had = true;
      } else {
        had = record("starting over");
      }
    } else {
      had = record("starting over");
    }
    clearTimeout(saveTimer);
    saveTimer = null;
    input.value = "";
    showing = null;
    lastHash = "";
    history.replaceState(null, "", location.pathname + location.search);
    update();
    hideNote();
    if (T.writeWork(storage, "") && W) W.saved(TOOL, T.describeWork(""));
    input.focus();
    if (had) tell("Started over with an empty box. Undo brings back what you had.", "ok");
  }

  // A template is a start for your own diagram, unlike a sample: it becomes
  // your work at once and is saved. Undo brings back what was there: the
  // saved work, when an example was showing over it.
  function useTemplate(t) {
    clearTimeout(timer);
    const label = `starting from the template “${t.label}”`;
    let had = false;
    if (showing) {
      const earlier = T.backupWork(storage);
      if (earlier !== null) {
        pushUndo(label, earlier, null, "Your earlier work is back.");
        had = true;
      } else {
        had = record(label);
      }
    } else {
      flushSave();
      had = record(label);
    }
    clearTimeout(saveTimer);
    saveTimer = null;
    input.value = t.text;
    showing = null;
    lastHash = "";
    history.replaceState(null, "", location.pathname + location.search);
    update();
    hideNote();
    saveNow();
    input.focus();
    input.setSelectionRange(0, 0);
    input.scrollTop = 0;
    tell(`Started from the template “${t.label}”. It's your diagram now, saved in this browser.${had ? " Undo brings back what you had." : ""}`, "ok");
  }

  // Shown on an example or a link when work is saved in this browser.
  function backToWork() {
    const work = T.readWork(storage);
    const kind = showing;
    if (!work) return hideNote();
    clearTimeout(timer);
    const had = record("going back to your work");
    input.value = work.text;
    showing = null;
    lastHash = "";
    history.replaceState(null, "", location.pathname + location.search);
    update();
    hideNote();
    input.focus();
    tell(`Your work is back.${had ? ` Undo shows the ${kind === "example" ? "example" : "shared diagram"} again.` : ""}`, "ok");
  }

  // Keeps what's in the box as an Undo step, unless the box is empty.
  function record(label) {
    if (!input.value.trim()) return false;
    pushUndo(label, input.value, showing);
    return true;
  }

  function pushUndo(label, text, shown, done) {
    undoStack.push({ label, text, showing: shown || null, done: done || "" });
    if (undoStack.length > 50) undoStack.shift();
    $("undo").disabled = false;
  }

  // An example or a link comes back as it was, shown but not saved; the
  // person's own text comes back and is saved again.
  function undo() {
    const last = undoStack.pop();
    $("undo").disabled = !undoStack.length;
    if (!last) return;
    clearTimeout(timer);
    clearTimeout(saveTimer);
    saveTimer = null;
    input.value = last.text;
    showing = last.showing;
    lastHash = "";
    history.replaceState(null, "", location.pathname + location.search);
    update();
    if (showing) showNote(showing);
    else {
      hideNote();
      saveNow();
    }
    tell(last.done || `Undid ${last.label}.`, "ok");
  }

  function showNote(kind) {
    if (!NOTES[kind]) return hideNote();
    $("state-note-text").textContent = NOTES[kind];
    // "Back to my work" only when there is saved work to go back to.
    const work = kind === "restored" ? null : T.readWork(storage);
    $("state-note-back").hidden = !(work && work.text.trim() && work.text !== input.value);
    note.hidden = false;
  }

  function hideNote() {
    note.hidden = true;
  }

  // ---------------------------------------------------------------------------
  // Drawing

  function update() {
    const text = input.value;
    parsed = T.parse(text);
    showDirection(parsed);
    showSkipped(text.trim() ? parsed.skipped : []);

    if (!text.trim()) {
      good = null;
      showProblems([]);
      placeholder("Your diagram appears here as you type.");
      return say("");
    }
    if (parsed.errors.length) {
      showProblems(parsed.errors);
      // Problems matter more than the message about the last action.
      messageUntil = 0;
      return say(`${count(parsed.errors.length, "problem")} found.${good ? " The diagram shows the last version without problems." : ""}`, "warn");
    }
    showProblems([]);
    if (isEmpty(parsed)) {
      good = null;
      placeholder(parsed.type === "flowchart" ? "Add a shape, for example: step: Check the order date"
        : parsed.type === "state" ? "Add a transition, for example: [*] -> Draft" : "Add a message, for example: Customer -> Shop: Place order");
      return say("Nothing to draw yet.");
    }

    const layout = T.layout(parsed);
    const tree = T.render(layout, { title: parsed.title });
    good = { diagram: parsed, layout, tree };
    const svg = T.toDom(tree, document);
    svg.setAttribute("aria-label", T.describeDiagram(parsed));
    // Fit the width of the box, but don't shrink below 60% of full size,
    // where labels get hard to read; scroll inside the box instead.
    svg.style.minWidth = `${Math.min(layout.width, Math.max(280, Math.round(layout.width * 0.6)))}px`;
    view.replaceChildren(svg);
    view.classList.remove("diagram--stale");
    setDownloads(true);
    say(T.describeDiagram(parsed), "ok");
  }

  function isEmpty(d) {
    if (d.type === "flowchart") return !d.nodes.length;
    return d.type === "state" ? !d.states.length && !d.transitions.length : !d.participants.length;
  }

  function placeholder(message) {
    view.replaceChildren(h("p", { class: "placeholder" }, message));
    view.classList.remove("diagram--stale");
    setDownloads(false);
  }

  function setDownloads(on) {
    $("copy-image").disabled = !on;
    $("copy-mermaid").disabled = !on;
    $("download-svg").disabled = !on;
    $("download-png").disabled = !on;
  }

  function showDirection(d) {
    const has = d.type === "state" || d.type === "flowchart";
    $("direction-wrap").hidden = !has;
    if (has) direction.value = d.direction;
  }

  // Problems are listed with their line numbers. The last good diagram stays
  // on screen, marked as out of date, so a typo doesn't make it vanish.
  // Each problem is a button that puts the cursor on its line.
  function showProblems(errors) {
    const ul = problems.querySelector("ul");
    problems.hidden = !errors.length;
    if (!errors.length) return ul.replaceChildren();
    problems.querySelector("p").textContent = good
      ? "Fix this to update the diagram. The diagram below is from before the change. Press a problem to go to its line."
      : "Fix this to draw the diagram. Press a problem to go to its line.";
    lineList(ul, errors.map((err) => ({ line: err.line, text: err.message })), 6, "more problem");
    view.classList.toggle("diagram--stale", !!good);
  }

  // Lines that were read but not drawn, such as Mermaid's activate. They
  // don't stop the drawing; the note says what was left out.
  function showSkipped(list) {
    const items = list || [];
    skippedBox.hidden = !items.length;
    lineList(skippedBox.querySelector("ul"), items.map((s) => ({ line: s.line, text: s.text.length > 60 ? `${s.text.slice(0, 57)}...` : s.text })), 6, "more line");
  }

  function lineList(ul, items, max, more) {
    ul.replaceChildren(...items.slice(0, max).map((it) => {
      const go = h("button", { type: "button", class: "link" }, h("strong", null, `Line ${it.line}`), `: ${it.text}`);
      go.addEventListener("click", () => goToLine(it.line));
      return h("li", null, go);
    }));
    if (items.length > max) ul.append(h("li", null, `And ${count(items.length - max, more)}.`));
  }

  function goToLine(n) {
    const lines = input.value.split("\n");
    const start = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
    input.focus();
    input.setSelectionRange(start, start + (lines[n - 1] || "").length);
    // Bring the line into view; the selection alone doesn't always scroll.
    const lineHeight = parseFloat(getComputedStyle(input).lineHeight) || 20;
    input.scrollTop = Math.max(0, (n - 3) * lineHeight);
  }

  // ---------------------------------------------------------------------------
  // Downloads

  function fileName(ext) {
    const base = (good.diagram.title || (good.diagram.type === "flowchart" ? "flowchart" : `${good.diagram.type} diagram`))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "diagram";
    return `${base}.${ext}`;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // The PNG is the diagram on screen, drawn at twice the size for sharp
  // text by the shared picture script, on a white background.
  function makePng() {
    const svg = view.querySelector("svg");
    if (!Img || !svg) return Promise.reject(new Error("no PNG"));
    return Img.toPng(svg, { scale: 2 });
  }

  function downloadPng() {
    if (!good) return;
    const name = fileName("png");
    makePng().then((blob) => {
      Img.download(blob, name);
      tell("PNG downloaded.", "ok");
    }, () => tell("The PNG couldn't be made in this browser. Download the SVG instead.", "warn"));
  }

  // The same PNG, on the clipboard, for pasting into a document, slide or
  // chat. Some browsers won't copy images: then the download is offered.
  function copyImage(e) {
    if (!good) return;
    const button = e.currentTarget;
    const cant = "This browser didn't let the page copy the image. Use Download PNG instead.";
    if (!Img || !Img.canCopy()) return tell(cant, "warn");
    makePng().then((blob) => Img.copy(blob)).then((ok) => {
      if (!ok) return tell(cant, "warn");
      copied(button);
      tell("Image copied. Paste it into a document, a slide or a chat.", "ok");
    }, () => tell("The image couldn't be made in this browser. Download the SVG instead.", "warn"));
  }

  // ---------------------------------------------------------------------------
  // Helpers

  // The status line describes the diagram as it changes. After a button is
  // pressed, its message stays for a while instead, so it can be read.
  function say(message, kind) {
    if (Date.now() < messageUntil) return;
    show(message, kind);
  }

  function tell(message, kind) {
    messageUntil = Date.now() + MESSAGE_FOR;
    show(message, kind);
  }

  function show(message, kind) {
    status.className = kind ? `status status--${kind}` : "status";
    status.textContent = message;
  }

  function copyText(text, button, message) {
    const done = () => {
      copied(button);
      tell(message, "ok");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  // The button itself says "Copied" for a moment, where the eye already is.
  function copied(button) {
    if (!copiedTimers.has(button)) button.dataset.label = button.textContent;
    clearTimeout(copiedTimers.get(button));
    button.textContent = "Copied";
    copiedTimers.set(button, setTimeout(() => {
      button.textContent = button.dataset.label;
      copiedTimers.delete(button);
    }, COPIED_FOR));
  }

  // Older browsers, and pages opened from a file, may not allow the
  // clipboard API; a hidden text box and the copy command still work there.
  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    done();
  }

  function count(n, word) {
    return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
  }

  // Builds an element. Children may be strings (added as text) or nodes.
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, val] of Object.entries(attrs)) el.setAttribute(k, val);
    for (const c of children) {
      if (c === null || c === undefined || c === "") continue;
      el.append(typeof c === "string" ? document.createTextNode(c) : c);
    }
    return el;
  }

  // ---------------------------------------------------------------------------
  // The project bar

  // The things a comment can be about, from the text on screen now.
  function items() {
    return parsed ? T.diagramItems(parsed) : [];
  }

  // "Go to" in a comment puts the cursor on the item's line.
  function focusItem(id) {
    const it = items().find((x) => x.id === id);
    if (it) goToLine(it.line);
  }

  function refreshBar() {
    if (bar) bar.refresh();
  }

  // ---------------------------------------------------------------------------
  // Start. This runs last, so everything above is defined first.
  // A shared copy from the project bar's Share (#share=...) wins, then a
  // sample (#sample=online-order) or an older share link (#t=... or #z=...,
  // made by the Copy link button this page used to have). Otherwise the work
  // saved last time comes back, and on a first visit an example shows, so
  // there is something to see straight away. Nothing is saved until the text
  // is edited.
  async function start() {
    // The note starts visible in the page, so showing it doesn't push the tool
    // down after the first paint. Hide it first; the lines below show it again
    // when there is something to say. Nothing is painted in between.
    hideNote();
    bar = W ? W.register(TOOL, { items, focusItem, isSample: () => showing !== null, flush: flushSave }) : null;
    let plan = T.startPlan(location.hash, storage, sampleIds);
    if (plan.from === "share") {
      if (await openShareLink()) return;
      // The link couldn't be opened (the bar says why) and is out of the
      // address now: carry on as if there had been none.
      plan = T.startPlan("", storage, sampleIds);
    }
    if (plan.from === "address") {
      // The link wins, and the saved work stays saved: Back to my work, or
      // Undo, brings it back.
      keepSavedForUndo();
      return loadFromAddress();
    }
    const example = T.SAMPLES.find((s) => s.id === plan.sample);
    input.value = plan.from === "saved" ? plan.text : example ? example.text : "";
    showing = plan.from === "example" && example ? "example" : null;
    update();
    showNote(plan.note);
    refreshBar();
  }

  // The saved diagram as an Undo step, before a link is shown over it.
  function keepSavedForUndo() {
    const work = T.readWork(storage);
    if (work && work.text.trim() && work.text !== input.value) pushUndo("opening the link", work.text, null, "Your work is back.");
  }

  // A #share= link: the project bar reads it and takes it out of the
  // address. Its diagram shows like an example, unsaved, with the note; the
  // bar offers to save it as a new project. Resolves true when it showed.
  async function openShareLink() {
    if (!W) {
      history.replaceState(null, "", location.pathname + location.search);
      tell("This link can't be opened here. Open it on avinashba.com, or ask for the diagram text.", "warn");
      return false;
    }
    const shared = await W.receiveShare(TOOL);
    const text = shared ? T.workFrom(shared.data) : null;
    if (text === null) {
      if (shared) tell("This link doesn't hold a diagram this tool can open. Ask for the link again.", "warn");
      refreshBar();
      return false;
    }
    keepSavedForUndo();
    showExample(text, "the shared diagram", "", "shared");
    refreshBar();
    return true;
  }

  async function loadFromAddress() {
    const hash = location.hash.slice(1);
    lastHash = hash;
    const sample = (hash.match(/^sample=([\w-]+)$/) || [])[1];
    const found = sample && T.SAMPLES.find((x) => x.id === sample);
    if (found) {
      showExample(found.text, `the sample “${found.label}”`, hash, "example");
      refreshBar();
      return;
    }
    try {
      const text = await T.decodeShare(hash);
      if (text !== null) showExample(text, "the shared diagram", hash, "link");
      else update();
    } catch (e) {
      update();
      tell(e.message, "warn");
    }
    refreshBar();
  }

  start();
})();
