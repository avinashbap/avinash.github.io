/*
 * The page: reads the two files, lets the user check the column pairs, the
 * key and the rules, runs the comparison and shows the differences. All
 * output is built with DOM methods and textContent, never innerHTML, because
 * the files are untrusted text.
 *
 * Nothing is saved. Undo keeps earlier states in memory only, for as long as
 * the tab is open: Clear, Start over, a sample, or a file that replaces one
 * side can all be undone.
 *
 * The project bar (../shared/workspace.js) works here too, for comments: a
 * comment can be about a kind of difference, a column, a rule or a row, and
 * Go to shows it. The files themselves still aren't saved, so there's
 * nothing to share and nothing in the project pack.
 *
 * Big files are read and compared in slices (see run and drive), so the page
 * stays responsive and can show progress. This happens on the page itself
 * rather than in a Web Worker on purpose: browsers refuse to start workers
 * for pages opened straight from disk, and a worker isn't covered by this
 * page's Content Security Policy, which is the privacy guarantee.
 */
(function () {
  "use strict";

  const X = window.CompareExports;
  const W = window.AvinashWorkspace || null;
  const TOOL = "compare-exports";
  const $ = (id) => document.getElementById(id);

  const PAGE_SIZE = 50;
  // A text box holding many megabytes makes the browser sluggish, so a big
  // file is kept in memory and only its name is shown.
  const SHOW_LIMIT = 1000000;
  // How long one slice of work may run before the page gets a chance to
  // repaint and handle clicks.
  const SLICE_MS = 40;
  const CANCELLED = new Error("Cancelled by newer input");

  const sides = ["before", "after"].map((id) => ({
    id,
    label: id === "before" ? "Before" : "After",
    text: "",
    fileName: "",
    note: "", // how the file was decoded, when that's worth knowing
    alert: "", // a file that couldn't be read, such as an Excel workbook
    example: null, // the sample text this side holds while it shows an example
    table: null, // the parsed file
    readText: null, // the text and delimiter choice the table was parsed from
    readChoice: null,
    panel: $(`panel-${id}`),
    box: $(`text-${id}`),
    file: $(`file-${id}`),
    delimiter: $(`delimiter-${id}`),
    badge: $(`badge-${id}`),
    badgeText: $(`badge-text-${id}`),
    remove: $(`remove-${id}`),
    clear: $(`clear-${id}`),
    status: $(`status-${id}`),
    issues: $(`issues-${id}`),
  }));
  const [before, after] = sides;

  const state = {
    signature: "", // both files' headers; when it changes, columns are paired again
    map: [], // for each Before column, the After column it's compared with, or -1
    ignored: new Set(), // Before columns the user chose not to compare
    keys: [], // Before columns that make up the key
    keysChosen: false, // true once the user picks the key themselves
    options: X.DEFAULT_OPTIONS,
    result: null,
    filtered: [], // indexes into result.diffs that pass the filters
    page: 0,
  };

  let runId = 0;
  let timer = null;
  let noticeTimer = null;
  const undoStack = [];
  const OPTION_CHECKS = ["opt-trim", "opt-case", "opt-numbers", "opt-thousands", "opt-empty"];
  // Counts Start over presses, so a file still being read when the user
  // starts over doesn't appear afterwards.
  let resets = 0;

  const EXAMPLE_NOTE = "This is an example, so you can see how it works. Start over to clear it and use your own.";
  const SHARED_LINK = "Compare Two Exports doesn't keep the exports you load, so a shared link has nothing in it for this page to show. Ask for the two files instead.";

  // ---------------------------------------------------------------------------
  // Setup

  for (const s of X.SAMPLES) $("sample").append(h("option", { value: s.id }, s.label));

  $("sample").addEventListener("change", (e) => {
    const s = X.SAMPLES.find((x) => x.id === e.target.value);
    e.target.value = "";
    if (!s) return;
    const had = hasWork();
    if (had) pushUndo(`loading the ${s.label.toLowerCase()} sample`);
    loadSample(s, "picker");
    say(`Loaded the sample “${s.label}”. It's made up.${had ? " Undo brings back what you had." : ""}`);
  });

  for (const side of sides) {
    side.delimiter.append(h("option", { value: "auto" }, "Detect"));
    for (const d of X.DELIMITERS) side.delimiter.append(h("option", { value: d.value }, capitalize(d.name)));

    side.box.addEventListener("input", () => {
      // A huge paste moves out of the text box at once, so the browser
      // doesn't keep laying out megabytes of text while the work runs.
      if (side.box.value.length > SHOW_LIMIT) setText(side, side.box.value, "");
      else {
        side.text = side.box.value;
        side.fileName = "";
        side.note = "";
      }
      side.alert = "";
      dropSampleLink();
      const cleared = takeOwnInput(side, false);
      if (cleared) say(`${cleared} Undo brings it back.`);
      schedule(300);
    });
    side.file.addEventListener("change", (e) => {
      if (e.target.files[0]) readFile(side, e.target.files[0]);
      e.target.value = "";
    });
    side.delimiter.addEventListener("change", () => schedule(0));
    side.clear.addEventListener("click", () => clearSide(side));
    side.remove.addEventListener("click", () => clearSide(side));

    // The whole panel takes a dropped file, not only the text box.
    side.panel.addEventListener("dragover", (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      side.panel.classList.add("dragging");
    });
    side.panel.addEventListener("dragleave", (e) => {
      if (!side.panel.contains(e.relatedTarget)) side.panel.classList.remove("dragging");
    });
    side.panel.addEventListener("drop", (e) => {
      side.panel.classList.remove("dragging");
      if (!hasFiles(e)) return;
      e.preventDefault();
      readFile(side, e.dataTransfer.files[0]);
    });
  }

  // A file dropped anywhere else would make the browser open it in place of
  // this page, losing everything loaded so far.
  document.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  document.addEventListener("drop", (e) => { if (hasFiles(e)) e.preventDefault(); });

  $("swap").addEventListener("click", () => {
    const [b, a] = sides.map((s) => ({ text: s.text, fileName: s.fileName, note: s.note, choice: s.delimiter.value, example: s.example, alert: s.alert }));
    setText(before, a.text, a.fileName, a.note);
    setText(after, b.text, b.fileName, b.note);
    before.delimiter.value = a.choice;
    after.delimiter.value = b.choice;
    [before.example, after.example] = [a.example, b.example];
    [before.alert, after.alert] = [a.alert, b.alert];
    schedule(0);
  });

  $("undo").addEventListener("click", () => {
    const last = undoStack.pop();
    if (!last) return;
    restore(last.state);
    $("undo").disabled = !undoStack.length;
    say(`Undid ${last.label}.`);
  });

  $("copy-summary").addEventListener("click", (e) => {
    const r = state.result;
    if (!r) return;
    const summary = X.buildSummary({
      beforeName: before.fileName,
      afterName: after.fileName,
      result: r,
      options: state.options,
      date: X.formatDate(new Date()),
      notCompared: notCompared(),
    });
    copyFormatted(e.currentTarget, X.summaryHTML(summary), X.summaryText(summary), "Copied the summary. Paste it into your report.");
  });

  $("start-over").addEventListener("click", startOver);
  $("state-note-reset").addEventListener("click", startOver);

  // Column pairs, key and Compare boxes share one listener; each control says
  // which Before column it belongs to.
  $("columns-body").addEventListener("change", (e) => {
    const t = e.target;
    const i = Number(t.dataset.column);
    if (t.dataset.role === "map") {
      const j = Number(t.value);
      // An After column can only be paired once, so take it from any other.
      if (j > -1) state.map.forEach((v, k) => { if (v === j) state.map[k] = -1; });
      state.map[i] = j;
    } else if (t.dataset.role === "key") {
      state.keysChosen = true;
      state.keys = t.checked ? state.keys.concat(i) : state.keys.filter((k) => k !== i);
    } else if (t.dataset.role === "compare") {
      if (t.checked) state.ignored.delete(i);
      else state.ignored.add(i);
    }
    schedule(0);
  });

  for (const id of OPTION_CHECKS.concat("opt-dates")) {
    $(id).addEventListener("change", () => {
      $("opt-thousands").disabled = !$("opt-numbers").checked;
      schedule(0);
    });
  }

  $("filter-kind").addEventListener("change", filtersChanged);
  $("filter-column").addEventListener("change", filtersChanged);
  $("filter-key").addEventListener("input", filtersChanged);
  $("show-all").addEventListener("change", renderTable);
  $("prev").addEventListener("click", () => turnPage(-1));
  $("next").addEventListener("click", () => turnPage(1));
  $("export").addEventListener("click", exportDifferences);

  // ---------------------------------------------------------------------------
  // Loading text

  // A sample the user picks or links to goes in the address, so the link can
  // be shared. The example on a first visit (how is "example") leaves the
  // address alone. Either way both sides remember they hold an example, so
  // the user's own file in one side clears the example from the other.
  function loadSample(s, how) {
    resets++;
    for (const side of sides) {
      setText(side, s[side.id].text, s[side.id].name);
      side.delimiter.value = "auto";
      side.example = s[side.id].text;
      side.alert = "";
    }
    if (how !== "example") {
      history.replaceState(null, "", `#sample=${s.id}`);
      X.forgetCleared(storage());
    }
    schedule(0);
  }

  // Back to the empty tool: no files, default rules, no results. Only the
  // fact that the user started over is remembered, never their data. Undo
  // brings back what was there, for as long as the tab is open.
  function startOver() {
    const had = hasWork();
    if (had) pushUndo("starting over");
    resets++;
    hideProgress();
    for (const side of sides) {
      setText(side, "", "");
      side.delimiter.value = "auto";
      side.example = null;
      side.alert = "";
    }
    for (const id of OPTION_CHECKS.concat("show-all")) $(id).checked = false;
    $("opt-thousands").disabled = true;
    $("opt-dates").value = "";
    $("filter-kind").value = "";
    $("filter-column").value = "";
    $("filter-key").value = "";
    $("columns-details").open = false;
    Object.assign(state, { signature: "", map: [], ignored: new Set(), keys: [], keysChosen: false, result: null, filtered: [], page: 0 });
    history.replaceState(null, "", location.pathname + location.search);
    X.rememberCleared(storage());
    schedule(0);
    if (had) say("Started over. Undo brings back what you had.");
    before.box.focus();
  }

  // Empties one side. The Clear button is always there; the Remove button on
  // a file too big to show does the same.
  function clearSide(side) {
    const had = Boolean(side.text);
    if (had) pushUndo(`clearing ${side.label}`);
    resets++;
    hideProgress();
    setText(side, "", "");
    side.example = null;
    side.alert = "";
    dropSampleLink();
    schedule(0);
    say(had ? `Cleared ${side.label}. Undo brings it back.` : `${side.label} is already empty.`);
    side.box.focus();
  }

  // The user put their own data in one side. If the other side still shows
  // the example, comparing with it would make every row look added or
  // removed, so it's cleared. Returns a sentence saying so, or "".
  // Typing or pasting counts once the example's lines are mostly gone (see
  // replacesExample); a file always counts. A file brings its own undo step,
  // so only typing adds one here.
  function takeOwnInput(side, fromFile) {
    const other = side === before ? after : before;
    if (side.example) {
      if (!fromFile && !X.replacesExample(side.text, side.example)) return "";
      side.example = null;
    } else if (!fromFile && !side.text.trim()) return "";
    if (!other.example) return "";
    if (!fromFile) pushUndo(`clearing the example from ${other.label}`);
    other.example = null;
    other.alert = "";
    setText(other, "", "");
    other.delimiter.value = "auto";
    hideNote();
    return `Cleared the example from ${other.label}, so you can add your own file there.`;
  }

  // The address no longer describes what's on screen once the user adds
  // their own data.
  function dropSampleLink() {
    if (/^#sample=/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  }

  // ---------------------------------------------------------------------------
  // Undo. Snapshots hold the texts themselves, not copies: strings can't
  // change, so a snapshot of a big file costs almost nothing.

  function snapshot() {
    return {
      sides: sides.map((s) => ({ text: s.text, fileName: s.fileName, note: s.note, delimiter: s.delimiter.value, example: s.example })),
      checks: OPTION_CHECKS.map((id) => $(id).checked),
      dates: $("opt-dates").value,
      columns: { signature: state.signature, map: state.map.slice(), ignored: [...state.ignored], keys: state.keys.slice(), keysChosen: state.keysChosen },
      note: !$("state-note").hidden,
    };
  }

  function pushUndo(label) {
    undoStack.push({ label, state: snapshot() });
    if (undoStack.length > 100) undoStack.shift();
    $("undo").disabled = false;
  }

  function restore(snap) {
    resets++;
    hideProgress();
    snap.sides.forEach((s, k) => {
      const side = sides[k];
      setText(side, s.text, s.fileName, s.note);
      side.delimiter.value = s.delimiter;
      side.example = s.example;
      side.alert = "";
    });
    OPTION_CHECKS.forEach((id, k) => { $(id).checked = snap.checks[k]; });
    $("opt-thousands").disabled = !$("opt-numbers").checked;
    $("opt-dates").value = snap.dates;
    const c = snap.columns;
    Object.assign(state, { signature: c.signature, map: c.map.slice(), ignored: new Set(c.ignored), keys: c.keys.slice(), keysChosen: c.keysChosen, page: 0 });
    schedule(0);
    if (snap.note) showNote(EXAMPLE_NOTE);
  }

  function hasWork() {
    return sides.some((s) => s.text.trim()) || OPTION_CHECKS.some((id) => $(id).checked) || Boolean($("opt-dates").value);
  }

  // localStorage itself can throw when the browser blocks storage.
  function storage() {
    try {
      return window.localStorage;
    } catch (e) {
      return null;
    }
  }

  function showNote(text) {
    $("state-note-text").textContent = text;
    $("state-note").hidden = false;
  }

  function hideNote() {
    $("state-note").hidden = true;
  }

  function setText(side, text, fileName, note) {
    side.text = text;
    side.fileName = fileName;
    side.note = note || "";
    const big = text.length > SHOW_LIMIT;
    side.box.value = big ? "" : text;
    side.box.hidden = big;
    side.badge.hidden = !big;
    if (big) {
      side.badgeText.textContent = `${fileName || "Pasted text"} (${formatSize(text.length)}) is loaded. It's too big to show here, but all of it is compared.`;
      side.remove.textContent = fileName ? "Remove this file" : "Remove this text";
    }
  }

  // An Excel workbook isn't text: read as text it's garbage. Its first bytes
  // give it away, so they're checked before anything is replaced.
  function readFile(side, file) {
    const generation = resets;
    const head = new FileReader();
    head.onload = () => {
      if (generation !== resets) return;
      if (X.isExcelFile(file.name, new Uint8Array(head.result))) {
        side.alert = X.EXCEL_MESSAGE;
        showSideStatus(side);
        say(X.EXCEL_MESSAGE, "warn");
        return;
      }
      readFileText(side, file);
    };
    head.onerror = () => { if (generation === resets) readFileText(side, file); };
    head.readAsArrayBuffer(file.slice(0, 8));
  }

  function readFileText(side, file, encoding) {
    const reader = new FileReader();
    const generation = resets;
    hideNote();
    showProgress(`Opening ${file.name}`, 0);
    reader.onprogress = (e) => { if (e.lengthComputable && generation === resets) showProgress(`Opening ${file.name}`, e.loaded / e.total); };
    reader.onload = () => {
      if (generation !== resets) return;
      const text = String(reader.result);
      // Older systems often export Windows-1252 rather than UTF-8. Read as
      // UTF-8, such a file has replacement characters where accented
      // letters should be, so read it again the older way.
      if (!encoding && text.includes("�")) {
        readFileText(side, file, "windows-1252");
        return;
      }
      hideProgress();
      const other = side === before ? after : before;
      const replacing = Boolean(side.text.trim()) || Boolean(other.example);
      if (replacing) pushUndo(`opening ${file.name}`);
      setText(side, text, file.name, encoding ? "This file isn't UTF-8, so it was read as Windows-1252 (Western European)." : "");
      side.alert = "";
      dropSampleLink();
      const cleared = takeOwnInput(side, true);
      if (cleared || replacing) {
        say(`Opened ${file.name}.${cleared ? ` ${cleared}` : ""}${replacing ? " Undo brings back what was there." : ""}`);
      }
      schedule(0);
    };
    reader.onerror = () => {
      if (generation !== resets) return;
      hideProgress();
      side.status.textContent = `${file.name} couldn't be read.`;
    };
    reader.readAsText(file, encoding || "utf-8");
  }

  function hasFiles(e) {
    return e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
  }

  // ---------------------------------------------------------------------------
  // Running

  // Every change to what's compared comes through here, so this is where the
  // example note goes away.
  function schedule(delay) {
    hideNote();
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }

  async function run() {
    const id = ++runId;
    try {
      for (const side of sides) {
        const choice = side.delimiter.value;
        if (side.readText !== side.text || side.readChoice !== choice) {
          side.table = side.text.trim() ? await drive(X.parseSteps(side.text, { delimiter: choice }), `Reading ${side.label}`, id) : null;
          side.readText = side.text;
          side.readChoice = choice;
        }
        showSideStatus(side);
      }

      const B = before.table;
      const A = after.table;
      if (!B || !A || !B.headers.length || !A.headers.length) {
        $("setup").hidden = true;
        $("results").hidden = true;
        state.result = null;
        const missing = !B || !B.headers.length ? before : after;
        const other = missing === before ? after : before;
        if (other.table && other.table.headers.length) {
          setStatus(`Now add the ${missing.label} export to compare.`, "", [`Go to ${missing.label}`, () => focusInto(missing.box.hidden ? missing.clear : missing.box)]);
        } else setStatus("");
        return;
      }

      pairColumns(B, A);
      const options = readOptions();
      const mapped = mappedPairs(B);
      const suggestion = X.suggestKeys(B, A, mapped, options);
      if (!state.keysChosen) state.keys = suggestion.keys.map((k) => mapped[k].before);
      state.keys = state.keys.filter((k) => state.map[k] > -1);
      $("setup").hidden = false;
      renderSetup(B, A, mapped, suggestion);

      const keys = mapped.filter((p) => state.keys.includes(p.before));
      if (!keys.length) {
        $("results").hidden = true;
        state.result = null;
        setStatus("Choose a key column under Columns and key to compare the rows.");
        return;
      }
      const pairs = mapped.filter((p) => !state.ignored.has(p.before));
      const result = await drive(X.compareSteps(B, A, { pairs, keys, options }), "Comparing", id);
      state.result = result;
      state.options = options;
      renderResults();
    } catch (e) {
      if (e !== CANCELLED) {
        setStatus(`Something went wrong: ${e.message}`, "warn");
        throw e;
      }
    } finally {
      if (id === runId) {
        hideProgress();
        refreshBar();
      }
    }
  }

  // Runs a generator from csv.js or compare.js in short slices, letting the
  // browser breathe in between. Newer input cancels older work.
  async function drive(steps, label, id) {
    const started = performance.now();
    for (;;) {
      const sliceEnd = performance.now() + SLICE_MS;
      let r;
      do r = steps.next(); while (!r.done && performance.now() < sliceEnd);
      if (r.done) return r.value;
      // Small files finish before the bar would even be seen, so it only
      // appears when the work takes a moment.
      if (performance.now() - started > 150) showProgress(label, r.value);
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (id !== runId) throw CANCELLED;
    }
  }

  function showProgress(label, fraction) {
    $("progress-box").hidden = false;
    $("progress-label").textContent = `${label}…`;
    $("progress").value = Math.round(Math.min(1, fraction) * 100);
  }

  function hideProgress() {
    $("progress-box").hidden = true;
  }

  function readOptions() {
    return {
      trim: $("opt-trim").checked,
      ignoreCase: $("opt-case").checked,
      numbers: $("opt-numbers").checked,
      thousands: $("opt-numbers").checked && $("opt-thousands").checked,
      emptyEqualsMissing: $("opt-empty").checked,
      dates: $("opt-dates").value,
    };
  }

  // ---------------------------------------------------------------------------
  // Step 1: file status

  function showSideStatus(side) {
    const t = side.table;
    side.issues.replaceChildren();
    if (side.alert) side.issues.append(issueItem(side, { level: "error", message: side.alert }));
    if (!t) {
      side.status.textContent = "";
      return;
    }
    if (!t.headers.length) {
      side.status.textContent = t.issues[0].message;
      return;
    }
    side.status.textContent = [
      side.fileName,
      count(t.rows.length, "row"),
      count(t.headers.length, "column"),
      `${X.delimiterName(t.delimiter)}-separated${t.detected ? " (detected)" : ""}`,
    ].filter(Boolean).join(" · ");
    const issues = (side.note ? [{ level: "info", message: side.note }] : []).concat(t.issues);
    for (const issue of issues) side.issues.append(issueItem(side, issue));
  }

  // An issue about one row gets a button that selects that row in the box.
  function issueItem(side, issue) {
    const label = issue.level === "error" ? "Problem:" : issue.level === "warning" ? "Warning:" : "Note:";
    const li = h("li", { class: `issue issue--${issue.level}` }, h("span", { class: "issue__level" }, label), " ", issue.message);
    const go = goToRowButton(side, issue.row, issue.offset);
    if (go) li.append(" ", go);
    return li;
  }

  // A "Go to row" button, when the row can be shown: a file too big for the
  // text box can't be.
  function goToRowButton(side, row, offset) {
    if (offset === undefined || side.box.hidden) return null;
    const go = h("button", { type: "button", class: "link", "aria-label": `Go to row ${row} in ${side.label}` }, `Go to row ${row}`);
    go.addEventListener("click", () => goToRow(side, offset));
    return go;
  }

  // Selects the line that starts at offset in a side's text box, and scrolls
  // the page and the box to it.
  function goToRow(side, offset) {
    const box = side.box;
    if (box.hidden) return;
    const text = box.value;
    const at = Math.min(offset, text.length);
    const eol = /[\r\n]/g;
    eol.lastIndex = at;
    const m = eol.exec(text);
    const end = m ? m.index : text.length;
    box.scrollIntoView({ block: "center" });
    box.focus({ preventScroll: true });
    box.setSelectionRange(at, end);
    const line = (text.slice(0, at).match(/\r\n|\n|\r/g) || []).length;
    const height = parseFloat(getComputedStyle(box).lineHeight) || 18;
    box.scrollTop = Math.max(0, (line - 2) * height);
  }

  // ---------------------------------------------------------------------------
  // Step 2: columns, key and rules

  function pairColumns(B, A) {
    const signature = JSON.stringify([B.headers, A.headers]);
    if (signature === state.signature) return;
    state.signature = signature;
    const m = X.matchColumns(B.headers, A.headers);
    state.map = B.headers.map(() => -1);
    for (const p of m.pairs) state.map[p.before] = p.after;
    state.ignored = new Set();
    state.keys = [];
    state.keysChosen = false;
    state.page = 0;
    $("filter-column").value = "";
  }

  function mappedPairs(B) {
    const pairs = [];
    state.map.forEach((j, i) => { if (j > -1) pairs.push({ before: i, after: j, name: B.headers[i] }); });
    return pairs;
  }

  function renderSetup(B, A, mapped, suggestion) {
    const names = state.keys.map((k) => B.headers[k]);
    const list = joinNames(names);
    const note = $("key-note");
    let tone = "ok";
    let text;
    if (!names.length) {
      tone = "bad";
      text = suggestion.status === "none" && !state.keysChosen
        ? "No column is unique in both files, so there's no safe way to pair the rows yet. Choose one or more key columns under Columns and key."
        : "Choose one or more key columns under Columns and key.";
      $("columns-details").open = true;
    } else if (state.keysChosen) {
      text = `Rows are paired on ${list}, which you chose.`;
    } else if (suggestion.status === "unique") {
      text = `Rows are paired on ${list}, which is unique in both files.`;
    } else if (suggestion.status === "combined") {
      text = `No single column is unique in both files, so rows are paired on ${list} together.`;
    } else {
      tone = "warn";
      text = `Rows are paired on ${list}. It's the closest thing to a key, but some values repeat or are blank, so those rows can't be paired. They're listed as key problems.`;
    }
    note.className = `note note--${tone}`;
    note.textContent = text;
    if (tone !== "ok") {
      const go = h("button", { type: "button", class: "link" }, "Go to the key columns");
      go.addEventListener("click", () => {
        $("columns-details").open = true;
        const first = $("columns-body").querySelector('input[data-role="key"]:not(:disabled)');
        if (first) focusInto(first);
      });
      note.append(" ", go);
    }

    const onlyAfter = A.headers.filter((_, j) => !state.map.includes(j));
    const compared = mapped.filter((p) => !state.ignored.has(p.before)).length;
    $("columns-summary").textContent = `Columns and key: ${count(mapped.length, "column")} paired` +
      (mapped.length - compared ? `, ${mapped.length - compared} left out` : "") +
      (onlyAfter.length ? `, ${onlyAfter.length} only in After` : "") +
      (B.headers.length - mapped.length ? `, ${B.headers.length - mapped.length} only in Before` : "");

    // Rebuilding the table would lose keyboard focus, so put it back on the
    // control that had it.
    const focused = document.activeElement && $("columns-body").contains(document.activeElement) ? document.activeElement.id : "";
    const info = new Map(mapped.map((p, k) => [p.before, suggestion.columns[k]]));
    const body = $("columns-body");
    body.replaceChildren();
    B.headers.forEach((name, i) => {
      const j = state.map[i];
      const select = h("select", { id: `map-${i}`, "data-role": "map", "data-column": String(i), "aria-label": `After column paired with ${name}` },
        h("option", { value: "-1" }, "(not in After)"),
        ...A.headers.map((a, k) => h("option", { value: String(k) }, a)));
      select.value = String(j);
      const isKey = state.keys.includes(i);
      const key = h("input", { type: "checkbox", id: `key-${i}`, "data-role": "key", "data-column": String(i), "aria-label": `Use ${name} as the key` });
      key.checked = isKey;
      key.disabled = j < 0;
      let use;
      if (isKey) use = h("span", { class: "small" }, "Pairs the rows");
      else {
        use = h("input", { type: "checkbox", id: `cmp-${i}`, "data-role": "compare", "data-column": String(i), "aria-label": `Compare ${name}` });
        use.checked = !state.ignored.has(i);
        use.disabled = j < 0;
      }
      body.append(h("tr", null,
        h("th", { scope: "row" }, name),
        h("td", null, select),
        h("td", { class: "center" }, key),
        h("td", { class: "center" }, use),
        h("td", { class: "small" }, j < 0 ? "Only in Before. Not compared." : uniquenessText(info.get(i)))));
    });
    for (const name of onlyAfter) {
      body.append(h("tr", null,
        h("th", { scope: "row", class: "muted" }, "(not in Before)"),
        h("td", null, name),
        h("td", { class: "center muted" }, "–"),
        h("td", { class: "center muted" }, "–"),
        h("td", { class: "small" }, "Only in After. Not compared.")));
    }
    if (focused && $(focused)) $(focused).focus();
  }

  function uniquenessText(c) {
    if (!c) return "";
    if (c.blank) return "Has blank values";
    if (c.uniqueBefore && c.uniqueAfter) return "Unique in both files";
    if (!c.uniqueBefore && !c.uniqueAfter) return "Repeats in both files";
    return c.uniqueBefore ? "Repeats in After" : "Repeats in Before";
  }

  // ---------------------------------------------------------------------------
  // Step 3: results

  function renderResults() {
    const r = state.result;
    const c = r.counts;
    $("results").hidden = false;

    const differences = c.changed + c.onlyBefore + c.onlyAfter;
    const problems = c.duplicateRows + c.blankKeys;
    const verdict = $("verdict");
    verdict.className = !differences && !problems ? "verdict verdict--ok" : "verdict";
    verdict.textContent = X.verdictText(c);
    // The verdict is already on screen, so the summary is only announced to
    // screen readers rather than shown a second time.
    setStatus("");
    $("announce").textContent = `Compared ${count(c.before, "row")} in Before with ${count(c.after, "row")} in After. ${verdict.textContent}`;

    $("counts").replaceChildren(...X.summaryTiles(c).map((t) =>
      h("div", { class: t.tone ? `count count--${t.tone}` : "count" }, h("dt", null, t.label), h("dd", null, t.value.toLocaleString()))));

    renderNotes();
    renderColumnChanges();
    renderFilterOptions();
    applyFilters();
    renderTable();
  }

  function renderNotes() {
    const r = state.result;
    const c = r.counts;
    const B = before.table;
    const A = after.table;
    const notes = $("notes");
    notes.replaceChildren();

    if (c.duplicateKeys || c.blankKeys) {
      const box = h("div", { class: "note note--bad", role: "note" });
      if (c.duplicateKeys) {
        const g = r.duplicates[0];
        const row = g.before.length ? B.rows[g.before[0]] : A.rows[g.after[0]];
        const side = g.before.length ? "before" : "after";
        const where = [];
        if (g.before.length) where.push(`Before ${rowList(g.before, B)}`);
        if (g.after.length) where.push(`After ${rowList(g.after, A)}`);
        box.append(h("p", null,
          h("strong", null, "Key problems. "),
          `${count(c.duplicateKeys, "key value")} ${c.duplicateKeys === 1 ? "appears" : "appear"} more than once. For example, ${X.keyText(row, r.keys, side)} is in ${where.join(" and ")}. `,
          "These rows weren't compared, because there's no safe way to tell which copy goes with which. Remove the extra copies, or add a second key column so each row is unique.",
          side === "before" ? rowButton(before, g.before[0]) : rowButton(after, g.after[0])));
      }
      if (c.blankKeys) {
        const d = r.diffs.find((x) => x.kind === "blank");
        box.append(h("p", null, c.duplicateKeys ? "" : h("strong", null, "Key problems. "),
          `${count(c.blankKeys, "row")} ${c.blankKeys === 1 ? "has" : "have"} an empty key, so ${c.blankKeys === 1 ? "it" : "they"} couldn't be paired.`,
          d ? (d.before > -1 ? rowButton(before, d.before) : rowButton(after, d.after)) : null));
      }
      const show = h("button", { type: "button" }, "Show the rows with key problems");
      show.addEventListener("click", () => {
        $("filter-kind").value = "keys";
        filtersChanged();
        $("differences-title").scrollIntoView({ block: "start" });
        $("filter-kind").focus();
      });
      box.append(show);
      notes.append(box);
    }

    if (c.formatOnlyRows) {
      const rules = formattingRules();
      const box = h("div", { class: "note note--warn", role: "note" },
        h("p", null,
          `${c.formatOnlyRows.toLocaleString()} of the ${count(c.changed, "changed row")} ${c.formatOnlyRows === 1 ? "differs" : "differ"} only in formatting, such as spaces, letter case, or the way a number or date is written. `,
          "These cells are tagged “formatting” in the table.",
          rules.length ? ` To hide them, turn on: ${joinNames(rules.map((x) => x.name))}.` : ""));
      if (rules.length) {
        const apply = h("button", { type: "button" }, rules.length === 1 ? "Turn on this rule" : "Turn on these rules");
        apply.addEventListener("click", () => {
          rules.forEach((x) => x.turnOn());
          $("opt-thousands").disabled = !$("opt-numbers").checked;
          // The button disappears with the note, so move focus somewhere sensible.
          $("results").focus();
          schedule(0);
        });
        box.append(apply);
      }
      notes.append(box);
    }

    const left = notCompared();
    if (left.length) notes.append(h("p", { class: "small" }, `Not compared: ${left.join(", ")}.`));
  }

  function notCompared() {
    const B = before.table;
    const A = after.table;
    const left = [];
    state.map.forEach((j, i) => {
      if (j < 0) left.push(`${B.headers[i]} (only in Before)`);
      else if (state.ignored.has(i)) left.push(`${B.headers[i]} (left out)`);
    });
    A.headers.forEach((name, j) => { if (!state.map.includes(j)) left.push(`${name} (only in After)`); });
    return left;
  }

  // " Go to row N" for a row of a parsed table, by its index in rows.
  function rowButton(side, index) {
    const t = side.table;
    if (!t || !t.offsets || t.offsets[index] === undefined) return null;
    const go = goToRowButton(side, t.rowNumbers[index], t.offsets[index]);
    if (!go) return null;
    const span = h("span", null, " ");
    span.append(go);
    return span;
  }

  // Names the rules that would hide the formatting-only changes, from a
  // sample of them so a huge file doesn't stall here.
  function formattingRules() {
    const r = state.result;
    const found = new Set();
    // For dates, count which way of reading 03/04/2026 explains the changes.
    const orders = { mdy: 0, dmy: 0 };
    let checked = 0;
    for (const d of r.diffs) {
      if (d.kind !== "changed" || !d.formatOnly.length) continue;
      for (const c of d.formatOnly) {
        const col = r.columns[c];
        const x = before.table.rows[d.before][col.before];
        const y = after.table.rows[d.after][col.after];
        const why = X.explainDifference(x, y, state.options) || [];
        why.forEach((w) => found.add(w));
        if (why.includes("date format")) {
          for (const order of ["mdy", "dmy"]) if (X.explainDifference(x, y, Object.assign({}, state.options, { dates: order }))) orders[order]++;
        }
      }
      if (++checked > 500) break;
    }
    const tick = (id) => () => { $(id).checked = true; };
    const rules = [
      { label: "spaces", name: "Trim spaces", turnOn: tick("opt-trim") },
      { label: "letter case", name: "Ignore upper and lower case", turnOn: tick("opt-case") },
      { label: "empty or missing", name: "Treat empty and missing as equal", turnOn: tick("opt-empty") },
      { label: "date format", name: `the date rule (${orders.dmy > orders.mdy ? "day" : "month"} first)`, turnOn: () => { $("opt-dates").value = orders.dmy > orders.mdy ? "dmy" : "mdy"; } },
      { label: "number format", name: "Compare numbers as numbers, with thousands separators", turnOn: () => { tick("opt-numbers")(); tick("opt-thousands")(); } },
      { label: "thousands separators", name: "Also allow thousands separators", turnOn: tick("opt-thousands") },
    ];
    // The numbers rule above already turns on thousands separators.
    if (found.has("number format")) found.delete("thousands separators");
    return rules.filter((x) => found.has(x.label));
  }

  function renderColumnChanges() {
    const r = state.result;
    const box = $("column-changes");
    box.replaceChildren();
    const changed = r.columns.map((col, i) => ({ col, i })).filter((x) => x.col.changed).sort((a, b) => b.col.changed - a.col.changed || a.i - b.i);
    if (!changed.length) {
      box.append(h("p", { class: "empty" }, r.counts.matched ? "No values changed in the matched rows." : "No rows were matched, so no values could be compared."));
      return;
    }
    const matched = r.counts.matched || 1;
    box.append(h("ul", { class: "bars" }, ...changed.map(({ col }) => {
      const pct = Math.round((col.changed / matched) * 100);
      const fill = h("span", { class: "bar__fill" });
      fill.style.width = `${Math.max(1, (col.changed / matched) * 100)}%`;
      const name = h("button", { type: "button", class: "link" }, col.name);
      name.addEventListener("click", () => {
        $("filter-column").value = String(col.before);
        filtersChanged();
      });
      return h("li", null,
        name,
        h("span", { class: "bar", "aria-hidden": "true" }, fill),
        h("span", { class: "bars__count" }, `${count(col.changed, "row")} (${pct}%)${col.formatOnly ? `, ${col.formatOnly.toLocaleString()} formatting only` : ""}`));
    })));
    const same = r.columns.filter((col) => !col.changed).map((col) => col.name);
    if (same.length) box.append(h("p", { class: "small" }, `No changes in ${joinNames(same)}.`));
    box.append(h("p", { class: "small" }, "Select a column name to see only its changes."));
  }

  function renderFilterOptions() {
    const r = state.result;
    const n = (kind) => r.diffs.filter((d) => d.kind === kind).length;
    const kind = $("filter-kind");
    const keep = kind.value;
    kind.replaceChildren(
      h("option", { value: "" }, `All differences (${r.diffs.length.toLocaleString()})`),
      h("option", { value: "changed" }, `Changed (${n("changed").toLocaleString()})`),
      h("option", { value: "removed" }, `Only in Before (${n("removed").toLocaleString()})`),
      h("option", { value: "added" }, `Only in After (${n("added").toLocaleString()})`),
      h("option", { value: "keys" }, `Key problems (${(n("duplicate") + n("blank")).toLocaleString()})`));
    kind.value = keep;

    const column = $("filter-column");
    const keepColumn = column.value;
    column.replaceChildren(h("option", { value: "" }, "Any column"),
      ...r.columns.filter((c) => c.changed).map((c) => h("option", { value: String(c.before) }, `${c.name} (${c.changed.toLocaleString()})`)));
    column.value = keepColumn;
    if (column.value !== keepColumn) column.value = "";
  }

  function filtersChanged() {
    state.page = 0;
    applyFilters();
    renderTable();
  }

  function applyFilters() {
    const r = state.result;
    const kind = $("filter-kind").value;
    const column = $("filter-column").value;
    const columnIndex = column === "" ? -1 : r.columns.findIndex((c) => String(c.before) === column);
    const query = $("filter-key").value.trim().toLowerCase();
    state.filtered = [];
    r.diffs.forEach((d, i) => {
      if (kind === "keys" ? d.kind !== "duplicate" && d.kind !== "blank" : kind && d.kind !== kind) return;
      if (columnIndex > -1 && !d.columns.includes(columnIndex)) return;
      if (query && !diffKey(d).toLowerCase().includes(query)) return;
      state.filtered.push(i);
    });
  }

  function diffKey(d) {
    const r = state.result;
    return d.before > -1 ? X.keyText(before.table.rows[d.before], r.keys, "before") : X.keyText(after.table.rows[d.after], r.keys, "after");
  }

  function turnPage(step) {
    state.page += step;
    renderTable();
    $("differences-title").scrollIntoView({ block: "start" });
  }

  function renderTable() {
    const r = state.result;
    if (!r) return;
    const B = before.table;
    const A = after.table;
    const list = state.filtered;
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    state.page = Math.min(Math.max(state.page, 0), pages - 1);
    const first = state.page * PAGE_SIZE;
    const shown = list.slice(first, first + PAGE_SIZE);

    // Show the columns that changed somewhere in this selection. When nothing
    // changed (only added or removed rows, say), show them all.
    let columns = r.columns.map((_, i) => i);
    if (!$("show-all").checked) {
      const changed = new Set();
      for (const i of list) for (const c of r.diffs[i].columns) changed.add(c);
      if (changed.size) columns = columns.filter((c) => changed.has(c));
    }

    $("diff-head").replaceChildren(h("tr", null,
      h("th", { scope: "col" }, "Difference"),
      h("th", { scope: "col", class: "num" }, "Before row"),
      h("th", { scope: "col", class: "num" }, "After row"),
      ...r.keys.map((k) => h("th", { scope: "col", class: "key" }, k.name)),
      ...columns.map((c) => h("th", { scope: "col" }, r.columns[c].name))));

    const body = $("diff-body");
    body.replaceChildren();
    if (!shown.length) {
      const message = r.diffs.length ? "No differences match these filters." : "There are no differences to show.";
      body.append(h("tr", null, h("td", { colspan: String(3 + r.keys.length + columns.length), class: "empty" }, message)));
    }
    for (const i of shown) {
      const d = r.diffs[i];
      const rowB = d.before > -1 ? B.rows[d.before] : null;
      const rowA = d.after > -1 ? A.rows[d.after] : null;
      const tr = h("tr", { class: `row--${d.kind}`, "data-diff": String(i) },
        h("td", { class: "kind" }, kindLabel(d)),
        h("td", { class: "num" }, rowB ? String(B.rowNumbers[d.before]) : "–"),
        h("td", { class: "num" }, rowA ? String(A.rowNumbers[d.after]) : "–"));
      for (const k of r.keys) tr.append(h("td", { class: "key" }, valueNode(rowB ? rowB[k.before] : rowA[k.after])));
      for (const c of columns) {
        const col = r.columns[c];
        if (d.kind === "changed" && d.columns.includes(c)) {
          tr.append(changedCell(rowB[col.before], rowA[col.after], d.formatOnly.includes(c)));
        } else {
          tr.append(h("td", { class: d.kind === "changed" ? "same" : "" }, valueNode(rowB ? rowB[col.before] : rowA[col.after])));
        }
      }
      body.append(tr);
    }

    $("page-info").textContent = list.length
      ? `Showing ${(first + 1).toLocaleString()}–${(first + shown.length).toLocaleString()} of ${count(list.length, "difference")}.`
      : "";
    $("pager").hidden = pages <= 1;
    $("page-number").textContent = `Page ${state.page + 1} of ${pages}`;
    $("prev").disabled = state.page === 0;
    $("next").disabled = state.page >= pages - 1;
    $("export").disabled = !list.length;
  }

  const MARKS = { changed: "~", removed: "−", added: "+", duplicate: "!", blank: "!" };

  function kindLabel(d) {
    let text = X.KIND_NAMES[d.kind];
    if (d.kind === "duplicate" || d.kind === "blank") text += d.before > -1 ? " in Before" : " in After";
    return h("span", { class: "kind-label" }, h("span", { class: "kind-label__mark", "aria-hidden": "true" }, MARKS[d.kind]), text);
  }

  // Old value struck through, then an arrow and the new value, so the change
  // reads without relying on colour.
  function changedCell(oldValue, newValue, formatting) {
    const td = h("td", { class: "cell--changed" },
      h("del", null, h("span", { class: "visually-hidden" }, "Before: "), valueNode(oldValue, "value-text")),
      h("ins", null, h("span", { class: "arrow", "aria-hidden": "true" }, "→ "), h("span", { class: "visually-hidden" }, "After: "), valueNode(newValue)));
    if (formatting) {
      const why = X.explainDifference(oldValue, newValue, state.options);
      if (why) td.append(h("span", { class: "tag" }, `formatting: ${why.join(", ")}`));
    }
    return td;
  }

  // Shows a value so that differences people can't normally see are visible:
  // empty and missing values are labelled, and spaces at either end are
  // drawn as dots.
  function valueNode(value, className) {
    if (value === undefined) return h("span", { class: "muted" }, "(missing)");
    if (value === "") return h("span", { class: "muted" }, "(empty)");
    let text = value;
    let more = "";
    if (text.length > 300) {
      more = ` … (${(text.length - 300).toLocaleString()} more characters)`;
      text = text.slice(0, 300);
    }
    const node = h("span", className ? { class: className } : null);
    if (!/\S/.test(text)) {
      node.append(spaces(text, "only"));
      return node;
    }
    const lead = /^\s+/.exec(text);
    const trail = /\s+$/.exec(text);
    if (lead) node.append(spaces(lead[0], "leading"));
    node.append(text.slice(lead ? lead[0].length : 0, trail ? trail.index : text.length));
    if (trail) node.append(spaces(trail[0], "trailing"));
    if (more) node.append(h("span", { class: "muted" }, more));
    return node;
  }

  function spaces(ws, where) {
    const shown = ws.replace(/ /g, "·").replace(/\t/g, "⇥").replace(/[\r\n]/g, "↵");
    const said = where === "only" ? `(${count(ws.length, "space")} only)` : `(${count(ws.length, `${where} space`)})`;
    return h("span", { class: "ws" }, h("span", { "aria-hidden": "true" }, shown), h("span", { class: "visually-hidden" }, ` ${said} `));
  }

  function rowList(rows, table) {
    const numbers = rows.map((r) => table.rowNumbers[r]);
    return `${numbers.length === 1 ? "row" : "rows"} ${joinNames(numbers.map(String))}`;
  }

  // ---------------------------------------------------------------------------
  // Export

  function exportDifferences() {
    const r = state.result;
    if (!r || !state.filtered.length) return;
    const rows = X.exportRows(r, before.table, after.table, state.filtered);
    const text = X.stringify(rows, { bom: true });
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const link = h("a", { href: url, download: "differences.csv" });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Saved ${count(state.filtered.length, "difference")} to differences.csv.`);
  }

  // ---------------------------------------------------------------------------
  // Small helpers

  // action, if given, is [button text, what it does]: a way to the field the
  // message is about.
  function setStatus(text, tone, action) {
    const status = $("status");
    status.className = `status status--main${tone ? ` status--${tone}` : ""}`;
    status.textContent = text;
    if (text && action) {
      const go = h("button", { type: "button", class: "link" }, action[0]);
      go.addEventListener("click", action[1]);
      status.append(" ", go);
    }
  }

  // Short messages about what a button did, floating at the bottom of the
  // window. They clear themselves after a while.
  function say(text, tone) {
    const el = $("notice");
    el.className = `notice${tone ? ` notice--${tone}` : ""}`;
    el.textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.textContent = ""; }, tone === "warn" ? 15000 : 8000);
  }

  function focusInto(el) {
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
  }

  // Puts formatted text (for Word, Outlook, Confluence, Jira and Teams) and
  // plain text on the clipboard together. Browsers that can't copy
  // formatting get the plain text.
  async function copyFormatted(button, html, plain, message) {
    if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        })]);
        flashCopied(button);
        say(message, "ok");
        return;
      } catch (e) {
        // Copying formatting was refused, so fall back to plain text.
      }
    }
    copyPlain(plain, () => {
      flashCopied(button);
      say("Copied as plain text; your browser can't copy formatting.", "ok");
    });
  }

  function copyPlain(text, done) {
    const fallback = () => {
      const area = h("textarea", { class: "visually-hidden", "aria-hidden": "true" });
      area.value = text;
      document.body.append(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      if (ok) done();
      else say("Couldn't copy. Your browser blocked it.", "warn");
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  // The button itself says "Copied" for two seconds.
  const copiedTimers = new WeakMap();
  function flashCopied(button) {
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.textContent = "Copied";
    clearTimeout(copiedTimers.get(button));
    copiedTimers.set(button, setTimeout(() => { button.textContent = button.dataset.label; }, 2000));
  }

  function count(n, word) {
    return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
  }

  function joinNames(names) {
    if (names.length <= 1) return names.join("");
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }

  function capitalize(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function formatSize(chars) {
    return chars >= 1e6 ? `${(chars / 1e6).toFixed(1)} million characters` : `${Math.round(chars / 1000)} thousand characters`;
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
  // The project bar (../shared/workspace.js): comments can be about a kind of
  // difference, a column, a rule or a row, and Go to shows it. An example on
  // screen counts as a sample. Nothing is saved, so there's nothing to flush.
  // The page works the same without the bar.

  function commentItems() {
    return X.commentItems(state.result, diffKey);
  }

  function focusItem(id) {
    const item = commentItems().find((x) => x.id === id);
    if (!item) return;
    if (item.type === "rule") {
      const el = $(item.target);
      focusInto(el.disabled ? $("opt-numbers") : el);
      return;
    }
    const d = item.type === "row" ? state.result.diffs[item.target] : null;
    $("filter-kind").value = item.type === "group" ? item.target : d ? d.kind : "";
    $("filter-column").value = item.type === "column" ? String(item.target) : "";
    $("filter-key").value = d ? diffKey(d) : "";
    filtersChanged();
    if (!d) {
      focusInto($(item.type === "column" ? "filter-column" : "filter-kind"));
      return;
    }
    const at = state.filtered.indexOf(item.target);
    if (at < 0) return;
    state.page = Math.floor(at / PAGE_SIZE);
    renderTable();
    const tr = $("diff-body").querySelector(`tr[data-diff="${item.target}"]`);
    if (!tr) return;
    tr.tabIndex = -1;
    focusInto(tr);
  }

  const bar = W ? W.register(TOOL, {
    items: () => commentItems().map(({ id, label }) => ({ id, label })),
    focusItem,
    isSample: () => Boolean(before.example || after.example),
    saves: false, // nothing you load is kept, so the bar offers comments only
  }) : null;

  function refreshBar() {
    if (bar) bar.refresh();
  }

  // ---------------------------------------------------------------------------
  // Start. This runs last, so everything above is defined first.
  // A sample can be linked to, for example from a guide: #sample=customers.
  // A first visit shows the example; after Start over the page opens empty.
  // The note starts visible in the page, so showing it doesn't push the tool
  // down after the first paint. Hide it first; the lines below show it again
  // when there is something to say. Nothing is painted in between.
  // A share link opens the page empty, with a message saying why.
  hideNote();
  if (W) X.moveOldFlag(storage());
  const start = X.startupChoice(location.hash, storage(), X.SAMPLES);
  if (start.show === "shared") {
    history.replaceState(null, "", location.pathname + location.search);
    say(SHARED_LINK, "warn");
    run();
  } else if (start.show === "sample") loadSample(start.sample, "link");
  else if (start.show === "example") {
    loadSample(start.sample, "example");
    showNote(EXAMPLE_NOTE);
  } else run();
})();
