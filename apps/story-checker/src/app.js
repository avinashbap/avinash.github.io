/*
 * The page: reads the pasted stories, runs the checks and shows an overview
 * and one card per story. All output is built with DOM methods and
 * textContent, never innerHTML, because pasted text is untrusted.
 */
(function () {
  "use strict";

  const S = window.StoryChecker;
  const $ = (id) => document.getElementById(id);
  const input = $("stories");
  const status = $("status");
  const output = $("output");
  const note = $("state-note");
  // Your stories are kept in this browser only. null when storage is blocked.
  const store = S.storageOf(window);
  // Drawing hundreds of cards gets slow. The report always covers every story.
  const CARD_LIMIT = 200;

  const SEVERITIES = [
    { key: "problem", heading: "Problems", icon: "✕" },
    { key: "look", heading: "Worth a look", icon: "?" },
    { key: "good", heading: "Good", icon: "✓" },
  ];
  const VERDICT_ICONS = { ready: "✓", work: "!", rework: "✕" };
  // The legend names each underline style in words, so it works without color.
  const MARK_KINDS = [
    { kind: "vague", sample: "dashed underline", meaning: "vague or hard to test" },
    { kind: "split", sample: "double underline", meaning: "may join two goals" },
    { kind: "design", sample: "dotted underline", meaning: "describes a design" },
    { kind: "dependency", sample: "wavy underline", meaning: "depends on other work" },
  ];

  let checked = null;
  let timer = null;
  let sayTimer = null;
  let saveTimer = null;

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of S.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(update, 250);
    // The text no longer matches a linked sample, so the address stops
    // naming one. Otherwise a reload would bring the sample back over your work.
    if (S.linkedSample(location.hash, S.SAMPLES)) setAddress("");
    changed();
  });

  $("sample").addEventListener("change", (e) => {
    const s = S.SAMPLES.find((x) => x.id === e.target.value);
    if (s) {
      input.value = s.text;
      update();
      setAddress(`#sample=${s.id}`);
      changed();
    }
    e.target.value = "";
  });

  $("file").addEventListener("change", (e) => {
    if (e.target.files[0]) readFile(e.target.files[0]);
    e.target.value = "";
  });

  input.addEventListener("dragover", (e) => {
    e.preventDefault();
    input.classList.add("dragging");
  });
  input.addEventListener("dragleave", () => input.classList.remove("dragging"));
  input.addEventListener("drop", (e) => {
    e.preventDefault();
    input.classList.remove("dragging");
    if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]);
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // A change made less than 400 ms before leaving the page is saved too.
  window.addEventListener("pagehide", () => {
    if (saveTimer) saveNow();
  });

  $("copy").addEventListener("click", copyReport);
  $("download").addEventListener("click", downloadReport);

  // ---------------------------------------------------------------------------

  function readFile(file) {
    hideNote();
    const reader = new FileReader();
    reader.onload = () => {
      input.value = String(reader.result);
      update();
      if (S.linkedSample(location.hash, S.SAMPLES)) setAddress("");
      changed();
    };
    reader.onerror = () => {
      status.className = "status status--warn";
      status.textContent = "That file couldn't be read.";
    };
    reader.readAsText(file);
  }

  function update() {
    checked = S.checkText(input.value);
    const sum = checked.summary;
    if (!sum.stories) {
      output.hidden = true;
      status.className = "status";
      status.textContent = "";
      return;
    }
    status.className = "status status--summary";
    status.textContent = S.summaryLine(sum);
    output.hidden = false;
    $("report-status").textContent = "";
    renderOverview();
    renderCards();
  }

  // ---------------------------------------------------------------------------
  // Saving, the note above the input, and Start over

  // Something the user did changed the stories: hide the note and save the
  // work shortly after the last change. The untouched example is never saved.
  function changed() {
    hideNote();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    S.saveWork(store, input.value);
  }

  function showNote(kind) {
    if (!kind) return hideNote();
    $("state-note-text").textContent = S.NOTES[kind];
    note.hidden = false;
  }

  function hideNote() {
    note.hidden = true;
  }

  // Back to the empty tool. The empty state is saved straight away, so a
  // reload shows the empty tool rather than the example again.
  function startOver() {
    clearTimeout(timer);
    input.value = "";
    setAddress("");
    update();
    hideNote();
    saveNow();
    input.focus();
  }

  // Changing the address can fail on some pages opened from file://. The
  // tool works the same without it. An empty hash clears the address.
  function setAddress(hash) {
    try {
      history.replaceState(null, "", hash || location.pathname + location.search);
    } catch (e) {
      // Leave the address as it is.
    }
  }

  // ---------------------------------------------------------------------------
  // Overview table

  function renderOverview() {
    const shown = checked.stories.slice(0, CARD_LIMIT);
    const rows = shown.map((r) => {
      const go = h("button", { type: "button", class: "link" }, `${r.story.number}. ${S.displayTitle(r.story)}`);
      go.addEventListener("click", () => showStory(r.story.number));
      return h("tr", null,
        h("td", null, go),
        h("td", null, verdict(r.verdict)),
        h("td", { class: "num" }, String(r.counts.problem)),
        h("td", { class: "num" }, String(r.counts.look)));
    });
    $("overview").replaceChildren(h("table", null,
      h("caption", null, "Overview"),
      h("thead", null, h("tr", null,
        h("th", { scope: "col" }, "Story"),
        h("th", { scope: "col" }, "Verdict"),
        h("th", { scope: "col", class: "num" }, "Problems"),
        h("th", { scope: "col", class: "num" }, "Worth a look"))),
      h("tbody", null, ...rows)));
  }

  function showStory(number) {
    const title = $(`story-${number}-title`);
    if (title) title.focus();
  }

  // ---------------------------------------------------------------------------
  // Story cards

  function renderCards() {
    const cards = $("cards");
    const total = checked.stories.length;
    cards.replaceChildren(...checked.stories.slice(0, CARD_LIMIT).map((r) => card(r, total)));
    if (total > CARD_LIMIT) {
      cards.append(h("p", { class: "empty" }, `Showing the first ${CARD_LIMIT} of ${total} stories. The report covers all of them.`));
    }
  }

  function card(r, total) {
    const s = r.story;
    const id = `story-${s.number}`;
    return h("article", { class: "card story", id, "aria-labelledby": `${id}-title` },
      h("div", { class: "story__head" },
        h("div", null,
          h("p", { class: "card__kicker" }, `Story ${s.number} of ${total} · line ${s.line}`),
          h("h3", { class: "card__title", id: `${id}-title`, tabindex: "-1" }, S.displayTitle(s))),
        verdict(r.verdict, "verdict--big")),
      h("div", { class: "story__body" }, storyText(r), findings(r)),
      invest(r));
  }

  function storyText(r) {
    const s = r.story;
    const n = s.narrative;
    const box = h("div", { class: "story__text" }, h("h4", null, "The story"));
    box.append(n.text
      ? h("p", { class: "narrative" }, ...highlighted(n.text, r.marks.narrative))
      : h("p", { class: "empty" }, "No story sentence found."));
    box.append(h("dl", { class: "shape" }, ...part("Who", n.role), ...part("Wants", n.goal), ...part("So that", n.benefit)));

    box.append(h("h4", null, "Acceptance criteria"));
    box.append(s.criteria.length
      ? h("ol", { class: "criteria" }, ...s.criteria.map((c, i) => criterion(c, r.marks.criteria[i])))
      : h("p", { class: "empty" }, "None found."));

    if (s.notes.length) {
      box.append(h("h4", null, "Notes"));
      box.append(h("ul", { class: "notes" }, ...s.notes.map((note, i) =>
        h("li", null, note.heading ? h("strong", null, `${note.heading}: `) : "", ...highlighted(note.text, r.marks.notes[i])))));
    }

    const kinds = new Set([r.marks.narrative, ...r.marks.criteria.flat(), ...r.marks.notes].flat().map((m) => m.kind));
    if (kinds.size) {
      box.append(h("ul", { class: "legend", "aria-label": "Key to the marked words" },
        ...MARK_KINDS.filter((k) => kinds.has(k.kind)).map((k) =>
          h("li", null, h("mark", { class: `hl hl--${k.kind}` }, k.sample), ` ${k.meaning}`))));
    }
    return box;
  }

  function part(label, span) {
    return [
      h("dt", null, label),
      span ? h("dd", null, span.text) : h("dd", { class: "missing" }, h("span", { "aria-hidden": "true" }, "✕ "), "Missing"),
    ];
  }

  function criterion(c, marks) {
    if (c.style === "plain") return h("li", null, ...highlighted(c.lines[0].text, marks[0]));
    // Given/When/Then: one line per step, with the keyword in bold.
    return h("li", { class: "gwt" }, ...c.lines.map((line, j) =>
      h("span", { class: `gwt__line${j && c.lines[0].keyword.startsWith("Scenario") ? " gwt__line--step" : ""}` },
        ...highlighted(line.text, marks[j], line.keyword))));
  }

  // Text with its marked words wrapped in <mark>. The hidden text tells screen
  // reader users why a word is marked.
  function highlighted(text, marks, keyword) {
    return S.pieces(text, marks || []).flatMap((p, i) => {
      if (p.mark) {
        return [h("mark", { class: `hl hl--${p.mark.kind}`, title: p.mark.label },
          p.text, h("span", { class: "visually-hidden" }, ` (${p.mark.label})`))];
      }
      if (i === 0 && keyword && p.text.startsWith(keyword)) return [h("strong", null, keyword), p.text.slice(keyword.length)];
      return [p.text];
    });
  }

  function findings(r) {
    const box = h("div", { class: "findings" }, h("h4", null, "Findings"));
    for (const sev of SEVERITIES) {
      const list = r.findings.filter((f) => f.severity === sev.key);
      if (!list.length) continue;
      box.append(h("h5", { class: `findings__head findings__head--${sev.key}` }, `${sev.heading} (${list.length})`));
      box.append(h("ul", { class: "findings__list" }, ...list.map((f) =>
        h("li", { class: `finding finding--${f.severity}` },
          h("p", { class: "finding__title" }, h("span", { class: "finding__icon", "aria-hidden": "true" }, sev.icon), f.title),
          h("p", { class: "finding__reason" }, f.reason),
          f.suggestion ? h("p", { class: "finding__try" }, h("strong", null, "Try this: "), f.suggestion) : "",
          f.where.length ? h("p", { class: "finding__where" }, `Found in ${f.where.join(", ")}`) : ""))));
    }
    return box;
  }

  function invest(r) {
    return h("div", { class: "invest" },
      h("h4", null, "INVEST"),
      h("ul", { class: "invest__grid" }, ...r.invest.map((q) =>
        h("li", { class: `invest__item invest__item--${q.ok ? "ok" : "look"}` },
          h("span", { class: "invest__letter", "aria-hidden": "true" }, q.letter),
          h("span", { class: "invest__name" }, q.name),
          h("span", { class: "invest__status" }, h("span", { "aria-hidden": "true" }, q.ok ? "✓ " : "? "), q.ok ? "Looks fine" : "Worth a look"),
          h("span", { class: "invest__reason" }, q.reason)))),
      h("p", { class: "small" },
        "Text alone can't settle INVEST. Independent, Negotiable and Estimable especially depend on the team's conversation, so treat these marks as prompts."));
  }

  function verdict(v, extra) {
    return h("span", { class: `verdict verdict--${v.key}${extra ? ` ${extra}` : ""}` },
      h("span", { "aria-hidden": "true" }, `${VERDICT_ICONS[v.key]} `), v.label);
  }

  // ---------------------------------------------------------------------------
  // Report

  function report() {
    return S.toMarkdown(checked, { date: new Date() });
  }

  function copyReport() {
    if (!checked || !checked.stories.length) return;
    const text = report();
    const done = () => say("Report copied as Markdown.");
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }

  function fallbackCopy(text, done) {
    const area = h("textarea", { class: "visually-hidden" });
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    if (ok) done();
    else say("Your browser blocked copying. Use Download report instead.");
  }

  // The report is made in the page and saved through a Blob link, so it
  // never touches a network.
  function downloadReport() {
    if (!checked || !checked.stories.length) return;
    const url = URL.createObjectURL(new Blob([report()], { type: "text/markdown;charset=utf-8" }));
    const link = h("a", { href: url, download: "story-check.md" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say("Report saved as story-check.md.");
  }

  function say(message) {
    const box = $("report-status");
    box.textContent = message;
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => (box.textContent = ""), 4000);
  }

  // ---------------------------------------------------------------------------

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
  // A #sample=<id> link wins, then your saved work, then the worked example
  // for a first visit. See startState() in state.js.
  // The note starts visible in the page, so showing it doesn't push the tool
  // down after the first paint. Hide it first; the lines below show it again
  // when there is something to say. Nothing is painted in between.
  hideNote();
  const start = S.startState({ hash: location.hash, storage: store, samples: S.SAMPLES, defaultId: S.DEFAULT_SAMPLE });
  input.value = start.text;
  update();
  showNote(start.note);
})();
