// The BA path (/ba-path/): the four stages as a step-by-step workflow, the
// reader's charter, the ticks and the next step. All of it stays in this
// browser:
//   avinashba.charter.v1  the charter fields
//   avinashba.path.v1     { done: [step ids], exp: [ids], pct, next, updated }
// Some steps tick themselves, from what the rest of the site already keeps:
//   read      avinashba.progress.v1, the article read to the end (reading.js)
//   practise  avinashba.interview.v1, every question in the topic ticked (interview.js)
//   play      avinashba.play.v1, the vague-words game finished (play.js)
// Nothing is sent anywhere.
(function () {
  "use strict";

  var dataEl = document.getElementById("path-data");
  var form = document.querySelector("[data-charter-form]");
  if (!dataEl || !form) return;
  var data;
  try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }

  var CHARTER = "avinashba.charter.v1";
  var PATH = "avinashba.path.v1";
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function read(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return v === null || typeof v !== "object" ? fallback : v;
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function list(v) { return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : []; }

  var state = read(PATH, {});
  state.done = list(state.done);
  state.exp = list(state.exp);
  var charter = read(CHARTER, {});

  var missionTitle = {};
  (data.missions || []).forEach(function (m) { missionTitle[m.id] = m.title; });

  // --- Stages ------------------------------------------------------------------
  var stages = $$("[data-stage]");
  var stageIds = stages.map(function (s) { return s.getAttribute("data-stage"); });
  document.body.classList.add("path-js");

  // The stage bar sticks just under the header, whose height changes with the width
  var header = document.querySelector(".site-header");
  function headerHeight() {
    if (!header) return;
    var pos = window.getComputedStyle(header).position;
    var h = pos === "sticky" || pos === "fixed" ? header.offsetHeight : 0;
    document.documentElement.style.setProperty("--header-h", h + "px");
  }
  headerHeight();
  window.addEventListener("resize", headerHeight);

  function showStage(id, focus) {
    if (stageIds.indexOf(id) < 0) id = stageIds[0];
    stages.forEach(function (s) { s.hidden = s.getAttribute("data-stage") !== id; });
    $$("[data-stage-link]").forEach(function (a) {
      if (a.getAttribute("data-stage-link") === id) a.setAttribute("aria-current", "step");
      else a.removeAttribute("aria-current");
    });
    if (focus) {
      var h = $("#" + id + " h2");
      if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
      $(".path-stages").scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    }
  }

  function fromHash(focus) {
    var h = (location.hash || "").slice(1);
    if (/^mission-/.test(h)) {
      showStage("missions", false);
      openMission(h.slice(8), focus);
      return;
    }
    showStage(stageIds.indexOf(h) >= 0 ? h : (charterFilled() ? "missions" : "charter"), focus && !!h);
  }

  $$("[data-stage-link], [data-stage-go]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      var id = a.getAttribute("data-stage-link") || a.getAttribute("data-stage-go");
      history.replaceState(null, "", "#" + id);
      showStage(id, true);
    });
  });
  window.addEventListener("hashchange", function () { fromHash(true); });

  function openMission(id, scroll) {
    var li = document.getElementById("mission-" + id);
    if (!li) return null;
    var box = $("[data-mission-box]", li);
    box.open = true;
    if (scroll) li.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    return li;
  }

  // --- Charter -----------------------------------------------------------------
  var card = $("[data-charter-card]");
  var saved = $("[data-saved]");
  var FIELDS = ["name", "by", "now", "why", "goal", "pitch", "strengths", "focus", "project", "hours", "support", "success"];

  function charterFilled() {
    return ["now", "why", "goal", "pitch", "project", "success"].some(function (k) { return charter[k] && String(charter[k]).trim(); });
  }

  function fillForm() {
    FIELDS.forEach(function (k) {
      var els = form.elements[k];
      if (!els) return;
      var v = charter[k];
      if (els.length !== undefined && !els.tagName) {
        Array.prototype.forEach.call(els, function (el) {
          el.checked = Array.isArray(v) ? v.indexOf(el.value) >= 0 : el.value === v;
        });
      } else if (v !== undefined && v !== null) {
        els.value = v;
      }
    });
  }

  function readForm() {
    var out = {};
    FIELDS.forEach(function (k) {
      var els = form.elements[k];
      if (!els) return;
      if (els.length !== undefined && !els.tagName) {
        var picked = Array.prototype.filter.call(els, function (el) { return el.checked; }).map(function (el) { return el.value; });
        out[k] = els[0] && els[0].type === "radio" ? (picked[0] || "") : picked;
      } else {
        out[k] = els.type === "number" ? Math.max(1, Math.min(40, Number(els.value) || 4)) : els.value.trim();
      }
    });
    return out;
  }

  var saveTimer = 0;
  function saveCharter() {
    charter = readForm();
    var ok = write(CHARTER, charter);
    saved.textContent = ok ? "Saved in this browser." : "Couldn't save: storage is off in this browser.";
    renderAll();
  }

  form.addEventListener("input", function () {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveCharter, 500);
  });
  form.addEventListener("change", function () {
    window.clearTimeout(saveTimer);
    saveCharter();
  });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    saveCharter();
    showCard(true);
  });

  $$("[data-idea]").forEach(function (b) {
    b.addEventListener("click", function () {
      form.elements.project.value = b.getAttribute("data-idea");
      saveCharter();
    });
  });

  function monthLabel(v) {
    var m = /^(\d{4})-(\d{2})$/.exec(v || "");
    if (!m) return "";
    var names = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    return names[Number(m[2]) - 1] + " " + m[1];
  }

  // [label, text] rows for the card and the download
  function charterRows() {
    var c = charter;
    var focus = list(c.focus).map(function (id) { return missionTitle[id]; }).filter(Boolean);
    var goal = [c.goal, c.by ? "by " + monthLabel(c.by) : ""].filter(Boolean).join(", ");
    var est = estimate();
    return [
      ["Purpose", c.why],
      ["Starting point", c.now],
      ["Objective", goal],
      ["The role, in my words", c.pitch],
      ["Focus areas", focus.join("; ")],
      ["Practice project", c.project],
      ["Strengths I bring", list(c.strengths).join("; ")],
      ["Support", c.support],
      ["Success measures", c.success],
      ["Commitment", (c.hours || 4) + " hours a week" + (est ? ". " + est : "")]
    ].filter(function (r) { return r[1] && String(r[1]).trim(); });
  }

  function renderCard() {
    $("[data-c='title']", card).textContent = charter.name ? charter.name + "'s move into business analysis" : "My move into business analysis";
    var dl = $("[data-c='list']", card);
    while (dl.firstChild) dl.removeChild(dl.firstChild);
    charterRows().forEach(function (r) {
      var dt = document.createElement("dt");
      dt.textContent = r[0];
      var dd = document.createElement("dd");
      dd.textContent = r[1];
      dl.appendChild(dt);
      dl.appendChild(dd);
    });
  }

  function showCard(scroll) {
    renderCard();
    form.hidden = true;
    card.hidden = false;
    if (scroll) card.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }

  $("[data-charter-edit]").addEventListener("click", function () {
    card.hidden = true;
    form.hidden = false;
    var first = form.querySelector("input, textarea");
    if (first) first.focus();
  });

  $("[data-charter-print]").addEventListener("click", function () {
    document.body.classList.add("print-charter");
    window.print();
    window.setTimeout(function () { document.body.classList.remove("print-charter"); }, 500);
  });

  function download(name, text) {
    var blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  function charterMarkdown() {
    var md = "# " + (charter.name ? charter.name + "'s move into business analysis" : "My move into business analysis") + "\n\nBusiness analyst charter\n";
    charterRows().forEach(function (r) { md += "\n## " + r[0] + "\n\n" + r[1] + "\n"; });
    return md;
  }

  $("[data-charter-download]").addEventListener("click", function () {
    download("ba-charter.md", charterMarkdown() + "\n---\nMade with the BA path at " + location.origin + location.pathname + "\n");
  });

  // --- Steps ---------------------------------------------------------------------
  var steps = $$("[data-step]");
  var lastComplete = null;

  function autoDone() {
    var progress = read("avinashba.progress.v1", {});
    var known = [];
    try { known = list(JSON.parse(localStorage.getItem("avinashba.interview.v1") || "[]")); } catch (e) { known = []; }
    var play = read("avinashba.play.v1", {});
    var added = false;
    steps.forEach(function (li) {
      var id = li.getAttribute("data-step");
      var auto = li.getAttribute("data-auto");
      if (!auto || state.done.indexOf(id) >= 0) return;
      var kind = li.getAttribute("data-kind");
      var yes = false;
      if (kind === "read") yes = !!(progress[auto] && progress[auto].p >= 90);
      else if (kind === "practise") {
        var ids = (data.topics || {})[auto] || [];
        yes = ids.length > 0 && ids.every(function (q) { return known.indexOf(q) >= 0; });
      } else if (kind === "play") yes = !!play.hunt;
      if (yes) { state.done.push(id); added = true; }
    });
    return added;
  }

  function counted(li) { return !li.hasAttribute("data-optional"); }

  function missionStats(mli) {
    var own = $$("[data-step]", mli).filter(counted);
    var done = own.filter(function (li) { return state.done.indexOf(li.getAttribute("data-step")) >= 0; });
    return { total: own.length, done: done.length };
  }

  function estimate() {
    var hours = Number(charter.hours) || 0;
    if (!hours) return "";
    var left = 0;
    $$("[data-mission]").forEach(function (mli) {
      var s = missionStats(mli);
      if (s.total) left += Number(mli.getAttribute("data-hours")) * (1 - s.done / s.total);
    });
    if (left < 0.5) return "Every mission done";
    var weeks = Math.max(1, Math.round(left / hours));
    return "About " + Math.round(left) + " hours of missions left: roughly " + weeks + (weeks === 1 ? " week" : " weeks") + " at this pace";
  }

  function nextStep() {
    var focus = list(charter.focus);
    var missions = $$("[data-mission]");
    // Focus missions first, then the rest in order
    var ordered = missions.filter(function (m) { return focus.indexOf(m.getAttribute("data-mission")) >= 0; })
      .concat(missions.filter(function (m) { return focus.indexOf(m.getAttribute("data-mission")) < 0; }));
    for (var i = 0; i < ordered.length; i++) {
      var open = $$("[data-step]", ordered[i]).filter(counted).filter(function (li) { return state.done.indexOf(li.getAttribute("data-step")) < 0; });
      if (open.length) return { mission: ordered[i].getAttribute("data-mission"), step: open[0] };
    }
    return null;
  }

  function levelNow() {
    var levels = $$("[data-level-id]");
    var complete = $$("[data-mission]").filter(function (m) { var s = missionStats(m); return s.total && s.done === s.total; })
      .map(function (m) { return m.getAttribute("data-mission"); });
    var reached = null;
    var working = null;
    levels.forEach(function (lv) {
      var needs = (lv.getAttribute("data-needs") || "").split(" ").filter(Boolean);
      var expNeeded = Number(lv.getAttribute("data-exp-needed")) || 0;
      if (!needs.length) return;
      var ok = needs.every(function (n) { return complete.indexOf(n) >= 0; }) && state.exp.length >= expNeeded;
      if (ok) reached = lv;
      else if (!working) working = lv;
    });
    return { reached: reached, working: working, levels: levels };
  }

  function renderAll() {
    var total = 0;
    var done = 0;
    var focus = list(charter.focus);

    $$("[data-mission]").forEach(function (mli) {
      var id = mli.getAttribute("data-mission");
      $$("[data-step]", mli).forEach(function (li) {
        var on = state.done.indexOf(li.getAttribute("data-step")) >= 0;
        li.classList.toggle("is-done", on);
        var box = $("[data-step-check]", li);
        box.disabled = false;
        box.checked = on;
      });
      var s = missionStats(mli);
      total += s.total;
      done += s.done;
      var complete = s.total > 0 && s.done === s.total;
      mli.classList.toggle("is-complete", complete);
      $("[data-done]", mli).hidden = !complete;
      $("[data-focus]", mli).hidden = focus.indexOf(id) < 0 || complete;
      $("[data-mission-count]", mli).textContent = " · " + s.done + " of " + s.total + " steps";
      $("[data-mission-bar]", mli).style.width = (s.total ? Math.round(100 * s.done / s.total) : 0) + "%";
    });

    $$("[data-exp]").forEach(function (li) {
      var on = state.exp.indexOf(li.getAttribute("data-exp")) >= 0;
      li.classList.toggle("is-done", on);
      var box = $("[data-exp-check]", li);
      box.disabled = false;
      box.checked = on;
    });

    var pct = total ? Math.round(100 * done / total) : 0;
    var dash = $("[data-path-dash]");
    dash.hidden = false;
    $("[data-ring]").style.setProperty("--pct", pct);
    $("[data-pct]").textContent = pct + "%";
    var missionsDone = $$(".mission.is-complete").length;
    $("[data-count]").textContent = done + " of " + total + " steps · " + missionsDone + " of " + $$("[data-mission]").length + " missions" + (state.exp.length ? " · " + state.exp.length + " experience" : "");

    var lv = levelNow();
    lv.levels.forEach(function (el) {
      var badge = $("[data-level-badge]", el);
      el.classList.remove("is-reached", "is-current");
      badge.hidden = true;
      if (lv.reached === el || (lv.reached && lv.levels.indexOf(el) < lv.levels.indexOf(lv.reached))) {
        el.classList.add("is-reached");
        badge.hidden = false;
        badge.textContent = "Reached";
      } else if (lv.working === el) {
        el.classList.add("is-current");
        badge.hidden = false;
        badge.textContent = "You're working towards this";
      }
    });
    var levelText = lv.reached ? "Level reached: " + $(".level__title", lv.reached).textContent.replace(/^\d+\.\s*/, "") : "";
    if (lv.working) levelText += (levelText ? ". " : "") + "Working towards: " + $(".level__title", lv.working).textContent.replace(/^\d+\.\s*/, "");
    $("[data-level]").textContent = levelText;

    var next = nextStep();
    var btn = $("[data-next-step]");
    if (!charterFilled()) {
      btn.textContent = "Start with your charter";
      btn.onclick = function () { history.replaceState(null, "", "#charter"); showStage("charter", true); };
    } else if (next) {
      var title = $(".step__title", next.step).firstChild.textContent.trim();
      btn.textContent = "Next: " + title;
      btn.onclick = function () {
        history.replaceState(null, "", "#mission-" + next.mission);
        showStage("missions", false);
        openMission(next.mission, false);
        next.step.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
        next.step.classList.remove("is-flash");
        void next.step.offsetWidth;
        next.step.classList.add("is-flash");
      };
    } else {
      btn.textContent = "Every mission done: see how to grow";
      btn.onclick = function () { history.replaceState(null, "", "#grow"); showStage("grow", true); };
    }

    if (!card.hidden) renderCard();

    // For "Welcome back" on the home page
    state.pct = pct;
    state.next = charterFilled() ? (next ? { title: $(".step__title", next.step).firstChild.textContent.trim(), mission: missionTitle[next.mission] || "" } : null) : { title: "Write your charter", mission: "" };
    state.missions = missionsDone;
    state.updated = new Date().toISOString();
    write(PATH, state);
    document.dispatchEvent(new CustomEvent("avinashba:progress"));
  }

  function celebrate(text) {
    var toast = $("[data-toast]");
    $("[data-toast-text]", toast).textContent = text;
    toast.hidden = false;
    var m = $(".mascot", toast);
    if (m && !still) {
      m.classList.remove("mascot--hop");
      void m.getBoundingClientRect();
      m.classList.add("mascot--hop");
    }
    window.clearTimeout(celebrate.t);
    celebrate.t = window.setTimeout(function () { toast.hidden = true; }, 4000);
  }

  steps.forEach(function (li) {
    var box = $("[data-step-check]", li);
    box.addEventListener("change", function () {
      var id = li.getAttribute("data-step");
      var at = state.done.indexOf(id);
      if (box.checked && at < 0) state.done.push(id);
      if (!box.checked && at >= 0) state.done.splice(at, 1);
      var mli = li.closest("[data-mission]");
      var before = mli.classList.contains("is-complete");
      renderAll();
      if (!before && mli.classList.contains("is-complete")) {
        celebrate("Mission complete: " + missionTitle[mli.getAttribute("data-mission")] + ". Nice work.");
      }
    });
  });

  $$("[data-exp]").forEach(function (li) {
    $("[data-exp-check]", li).addEventListener("change", function (e) {
      var id = li.getAttribute("data-exp");
      var at = state.exp.indexOf(id);
      if (e.target.checked && at < 0) state.exp.push(id);
      if (!e.target.checked && at >= 0) state.exp.splice(at, 1);
      renderAll();
    });
  });

  // --- Summary download ----------------------------------------------------------
  var summaryBtn = $("[data-summary-download]");
  summaryBtn.disabled = false;
  summaryBtn.addEventListener("click", function () {
    var md = charterMarkdown() + "\n# My progress\n";
    $$("[data-mission]").forEach(function (mli, i) {
      var s = missionStats(mli);
      md += "\n## Mission " + (i + 1) + ": " + missionTitle[mli.getAttribute("data-mission")] + " (" + s.done + " of " + s.total + ")\n\n";
      $$("[data-step]", mli).forEach(function (li) {
        var on = state.done.indexOf(li.getAttribute("data-step")) >= 0;
        md += "- [" + (on ? "x" : " ") + "] " + $(".step__title", li).firstChild.textContent.trim() + ": " + $(".step__text", li).textContent.trim() + "\n";
      });
    });
    md += "\n## Experience\n\n";
    $$("[data-exp]").forEach(function (li) {
      var on = state.exp.indexOf(li.getAttribute("data-exp")) >= 0;
      md += "- [" + (on ? "x" : " ") + "] " + $(".exp__title", li).textContent.trim() + "\n";
    });
    download("my-ba-path.md", md + "\n---\nMade with the BA path at " + location.origin + location.pathname + "\n");
  });

  // Coming back from a tool or an article in another tab
  function refresh() {
    if (autoDone()) renderAll();
  }
  window.addEventListener("storage", refresh);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });

  // --- Start ---------------------------------------------------------------------
  fillForm();
  $("[data-charter-actions]").hidden = false;
  var ideas = $("[data-project-ideas]");
  if (ideas) ideas.hidden = false;
  autoDone();
  renderAll();
  if (charterFilled()) showCard(false);
  fromHash(false);
})();
