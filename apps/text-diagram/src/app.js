/*
 * The page: reads the text as you type, draws the diagram, and handles the
 * samples, share links, saved work and downloads. All output is built with
 * DOM methods and textContent, never innerHTML, because the diagram text is
 * untrusted: it may have come from someone else's link.
 */
(function () {
  "use strict";

  const T = window.TextDiagram;
  const $ = (id) => document.getElementById(id);
  const input = $("source");
  const status = $("status");
  const problems = $("problems");
  const view = $("diagram");
  const direction = $("direction");
  const note = $("state-note");
  const sampleIds = T.SAMPLES.map((s) => s.id);

  const NOTES = {
    example: "This is an example, so you can see how it works. Start over to clear it and use your own.",
    restored: "Your work from last time is back. It's saved only in this browser, on this computer.",
  };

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

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of T.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  // Redraw shortly after typing stops, so fast typing stays smooth.
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(update, 250);
    edited();
  });

  // A sample isn't saved: the address holds it, and the work saved earlier
  // stays as it was until the sample is edited.
  $("sample").addEventListener("change", (e) => {
    const s = T.SAMPLES.find((x) => x.id === e.target.value);
    if (s) {
      flushSave();
      hideNote();
      input.value = s.text;
      update();
      lastHash = `sample=${s.id}`;
      history.replaceState(null, "", `#${lastHash}`);
    }
    e.target.value = "";
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);
  window.addEventListener("pagehide", flushSave);

  $("copy-text").addEventListener("click", (e) => {
    if (!input.value.trim()) return say("There is no text to copy yet.", "warn");
    copyText(input.value, e.target, "Copy text");
  });

  $("copy-link").addEventListener("click", async (e) => {
    if (!input.value.trim()) return say("Type a diagram first, then copy a link to it.", "warn");
    lastHash = await T.encodeShare(input.value);
    history.replaceState(null, "", `#${lastHash}`);
    copyText(location.href, e.target, "Copy link");
    const long = location.href.length > 8000 ? " It is very long, and some apps cut long links short." : "";
    say(`Link copied. The diagram text is inside the link, so anyone you send it to can open it, and it is never uploaded.${long}`, "ok");
  });

  // The direction lives in the text, so it travels with copies and links.
  // The menu rewrites the "direction" line, adding one if needed.
  direction.addEventListener("change", () => {
    const line = `direction ${direction.value === "TB" ? "top-to-bottom" : "left-to-right"}`;
    const lines = input.value.split("\n");
    const at = lines.findIndex((l) => /^\s*direction\b/i.test(l));
    if (at >= 0) lines[at] = line;
    else {
      const header = lines.findIndex((l) => /^\s*state\s*diagram/i.test(l));
      lines.splice(header + 1, 0, line);
    }
    input.value = lines.join("\n");
    update();
    edited();
  });

  $("download-svg").addEventListener("click", () => {
    if (!good) return;
    download(new Blob([T.toSvgString(good.tree)], { type: "image/svg+xml" }), fileName("svg"));
    say("SVG downloaded.", "ok");
  });

  $("download-png").addEventListener("click", downloadPng);

  for (const button of document.querySelectorAll(".copy-example")) {
    button.addEventListener("click", () => copyText($(button.dataset.copy).textContent, button, "Copy"));
  }

  window.addEventListener("hashchange", () => {
    const hash = location.hash.slice(1);
    if (hash !== lastHash && /^(sample|t|z)=/.test(hash)) {
      flushSave();
      hideNote();
      loadFromAddress();
    }
  });

  // ---------------------------------------------------------------------------
  // Saved work and the note above the text

  // The text is the person's own now: hide the note, and save it shortly
  // after the last change. A sample or share link in the address no longer
  // matches the text, so it comes out of the address, and a refresh brings
  // back these changes instead of the link.
  function edited() {
    hideNote();
    if (T.addressHasState(location.hash, sampleIds)) {
      lastHash = "";
      history.replaceState(null, "", location.pathname + location.search);
    }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSave, 400);
  }

  function flushSave() {
    if (saveTimer === null) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    T.writeWork(storage, input.value);
  }

  // Back to the empty tool. The empty text is saved too, so a refresh shows
  // the empty tool rather than the example again.
  function startOver() {
    clearTimeout(timer);
    clearTimeout(saveTimer);
    saveTimer = null;
    input.value = "";
    lastHash = "";
    history.replaceState(null, "", location.pathname + location.search);
    update();
    hideNote();
    T.writeWork(storage, "");
    input.focus();
  }

  function showNote(kind) {
    if (!NOTES[kind]) return hideNote();
    $("state-note-text").textContent = NOTES[kind];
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

    if (!text.trim()) {
      good = null;
      showProblems([]);
      placeholder("Your diagram appears here as you type.");
      return say("");
    }
    if (parsed.errors.length) {
      showProblems(parsed.errors);
      return say(`${count(parsed.errors.length, "problem")} found.${good ? " The diagram shows the last version without problems." : ""}`, "warn");
    }
    showProblems([]);
    if (isEmpty(parsed)) {
      good = null;
      placeholder(parsed.type === "state" ? "Add a transition, for example: [*] -> Draft" : "Add a message, for example: Customer -> Shop: Place order");
      return say("Nothing to draw yet.");
    }

    const layout = T.layout(parsed);
    const tree = T.render(layout, { title: parsed.title });
    good = { diagram: parsed, layout, tree };
    const svg = T.toDom(tree, document);
    svg.setAttribute("aria-label", describe(parsed));
    // Fit the width of the box, but don't shrink below 60% of full size,
    // where labels get hard to read; scroll inside the box instead.
    svg.style.minWidth = `${Math.min(layout.width, Math.max(280, Math.round(layout.width * 0.6)))}px`;
    view.replaceChildren(svg);
    view.classList.remove("diagram--stale");
    setDownloads(true);
    say(describe(parsed), "ok");
  }

  function isEmpty(d) {
    return d.type === "state" ? !d.states.length && !d.transitions.length : !d.participants.length;
  }

  // A sentence about the diagram, for the status line and screen readers.
  function describe(d) {
    const title = d.title ? `${d.title}. ` : "";
    if (d.type === "state") {
      return `${title}State diagram with ${count(d.states.length, "state")} and ${count(d.transitions.length, "transition")}.`;
    }
    let messages = 0;
    let notes = 0;
    let blocks = 0;
    const walk = (items) => {
      for (const it of items) {
        if (it.kind === "message") messages++;
        else if (it.kind === "note") notes++;
        else {
          blocks++;
          it.sections.forEach((s) => walk(s.items));
        }
      }
    };
    walk(d.items);
    const parts = [count(d.participants.length, "participant"), count(messages, "message")];
    if (notes) parts.push(count(notes, "note"));
    if (blocks) parts.push(count(blocks, "block"));
    return `${title}Sequence diagram with ${list(parts)}.`;
  }

  function placeholder(message) {
    view.replaceChildren(h("p", { class: "placeholder" }, message));
    view.classList.remove("diagram--stale");
    setDownloads(false);
  }

  function setDownloads(on) {
    $("download-svg").disabled = !on;
    $("download-png").disabled = !on;
  }

  function showDirection(d) {
    $("direction-wrap").hidden = d.type !== "state";
    if (d.type === "state") direction.value = d.direction;
  }

  // Problems are listed with their line numbers. The last good diagram stays
  // on screen, marked as out of date, so a typo doesn't make it vanish.
  function showProblems(errors) {
    const ul = problems.querySelector("ul");
    ul.replaceChildren();
    problems.hidden = !errors.length;
    if (!errors.length) return;
    const shown = errors.slice(0, 6);
    problems.querySelector("p").textContent = good
      ? "Fix this to update the diagram. The diagram below is from before the change."
      : "Fix this to draw the diagram.";
    for (const err of shown) {
      const go = h("button", { type: "button", class: "link", "aria-label": `Go to line ${err.line}` }, `Line ${err.line}`);
      go.addEventListener("click", () => goToLine(err.line));
      ul.append(h("li", null, go, `: ${err.message}`));
    }
    if (errors.length > shown.length) ul.append(h("li", null, `And ${count(errors.length - shown.length, "more problem")}.`));
    view.classList.toggle("diagram--stale", !!good);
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
    const base = (good.diagram.title || `${good.diagram.type} diagram`)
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

  // The PNG is drawn by the browser itself: the SVG goes into an image (as a
  // data: address, which the page's policy allows), the image onto a canvas,
  // and the canvas out as a PNG at twice the size, for sharp text.
  function downloadPng() {
    if (!good) return;
    const { width, height } = good.layout;
    const name = fileName("png");
    const img = new Image();
    img.onload = () => {
      // Browsers refuse very large canvases, so huge diagrams get scaled less.
      const scale = Math.max(0.25, Math.min(2, Math.sqrt(16e6 / (width * height))));
      const canvas = h("canvas", { width: Math.ceil(width * scale), height: Math.ceil(height * scale) });
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) return say("The PNG couldn't be made in this browser. Download the SVG instead.", "warn");
        download(blob, name);
        say("PNG downloaded.", "ok");
      }, "image/png");
    };
    img.onerror = () => say("The PNG couldn't be made in this browser. Download the SVG instead.", "warn");
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(T.toSvgString(good.tree))}`;
  }

  // ---------------------------------------------------------------------------
  // Helpers

  function say(message, kind) {
    status.className = kind ? `status status--${kind}` : "status";
    status.textContent = message;
  }

  function copyText(text, button, label) {
    const done = () => {
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = label), 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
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

  function list(parts) {
    return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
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
  // Start. This runs last, so everything above is defined first.
  // The address can hold a sample (#sample=online-order) or a shared
  // diagram (#t=... or #z=..., made by Copy link), and that always wins.
  // Otherwise the work saved last time comes back, and on a first visit an
  // example shows, so there is something to see straight away. Nothing is
  // saved until the text is edited.
  function start() {
    // The note starts visible in the page, so showing it doesn't push the tool
    // down after the first paint. Hide it first; the lines below show it again
    // when there is something to say. Nothing is painted in between.
    hideNote();
    const plan = T.startPlan(location.hash, storage, sampleIds);
    if (plan.from === "address") return loadFromAddress();
    const example = T.SAMPLES.find((s) => s.id === plan.sample);
    input.value = plan.from === "saved" ? plan.text : example ? example.text : "";
    update();
    showNote(plan.note);
  }

  async function loadFromAddress() {
    const hash = location.hash.slice(1);
    lastHash = hash;
    const sample = (hash.match(/^sample=([\w-]+)$/) || [])[1];
    const found = sample && T.SAMPLES.find((x) => x.id === sample);
    if (found) {
      input.value = found.text;
      return update();
    }
    try {
      const text = await T.decodeShare(hash);
      if (text !== null) input.value = text;
      update();
    } catch (e) {
      update();
      say(e.message, "warn");
    }
  }

  start();
})();
