// The small activities: quizzes in articles (_includes/quiz.html), "Spot the
// vague words" (_includes/vague-hunt.html), the mini Story Checker
// (_includes/mini-checker.html) and the wait calculator
// (_includes/wait-calc.html). Each include adds this script, so it guards
// against running twice. Nothing is sent anywhere.
(function () {
  "use strict";
  if (window.__avinashPlay) return;
  window.__avinashPlay = true;

  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var each = function (sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); };

  // Sticky's reaction: "happy" (a hop and a few dots) or "think" (a tilt)
  function react(box, mood) {
    var m = box.querySelector(".mascot");
    if (!m) return;
    m.classList.remove("mascot--happy", "mascot--think", "mascot--wave", "mascot--hop", "mascot--shake");
    void m.getBoundingClientRect();
    m.classList.add(mood === "happy" ? "mascot--happy" : "mascot--think", mood === "happy" ? "mascot--hop" : "mascot--shake");
    if (mood !== "happy" || still) return;
    var burst = document.createElement("span");
    burst.className = "burst";
    burst.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 6; i++) {
      var dot = document.createElement("span");
      dot.style.setProperty("--a", i * 60 + 15 + "deg");
      burst.appendChild(dot);
    }
    var host = m.parentNode || box;
    var hr = host.getBoundingClientRect();
    var mr = m.getBoundingClientRect();
    burst.style.left = mr.left - hr.left + mr.width / 2 + "px";
    burst.style.top = mr.top - hr.top + mr.height / 3 + "px";
    host.appendChild(burst);
    window.setTimeout(function () { burst.remove(); }, 900);
  }

  // What the reader finished, for the BA path and the sticker book
  // (avinashba.play.v1). Other keys in it belong to assets/js/games.js.
  function remember(change) {
    try {
      var p = JSON.parse(localStorage.getItem("avinashba.play.v1") || "{}");
      if (!p || typeof p !== "object" || Array.isArray(p)) p = {};
      change(p);
      p.at = Date.now();
      localStorage.setItem("avinashba.play.v1", JSON.stringify(p));
    } catch (e) { /* storage off */ }
    document.dispatchEvent(new CustomEvent("avinashba:progress"));
  }

  // --- Quizzes ---------------------------------------------------------------
  each("[data-quiz]", function (quiz, n) {
    var answer = quiz.getAttribute("data-answer");
    var result = quiz.querySelector(".quiz__result");
    var why = quiz.querySelector(".quiz__why");
    var fallback = quiz.querySelector(".quiz__answer");
    if (fallback) fallback.hidden = true;
    var buttons = quiz.querySelectorAll(".quiz__option");
    Array.prototype.forEach.call(buttons, function (b) {
      b.disabled = false;
      b.addEventListener("click", function () {
        var right = b.getAttribute("data-letter") === answer;
        Array.prototype.forEach.call(buttons, function (o) {
          o.classList.remove("is-wrong");
          if (o.getAttribute("data-letter") === answer && right) o.classList.add("is-right");
        });
        if (right) {
          b.classList.add("is-right");
          Array.prototype.forEach.call(buttons, function (o) { o.disabled = true; });
          result.textContent = "Right.";
          react(quiz, "happy");
          remember(function (p) {
            var id = window.location.pathname + "#" + n;
            p.quizzes = Array.isArray(p.quizzes) ? p.quizzes : [];
            if (p.quizzes.indexOf(id) < 0) p.quizzes.push(id);
          });
        } else {
          b.classList.add("is-wrong");
          b.disabled = true;
          result.textContent = "Not quite. Have another look.";
          react(quiz, "think");
        }
        if (right && why) why.hidden = false;
      });
    });
  });

  // --- Spot the vague words ---------------------------------------------------
  each("[data-hunt]", function (box) {
    var rounds = [];
    try { rounds = JSON.parse(box.querySelector("[data-hunt-rounds]").textContent) || []; } catch (e) { rounds = []; }
    if (!rounds.length) return;
    var sentence = box.querySelector("[data-hunt-sentence]");
    var progress = box.querySelector("[data-hunt-progress]");
    var status = box.querySelector("[data-hunt-status]");
    var better = box.querySelector("[data-hunt-better]");
    var betterText = box.querySelector("[data-hunt-better-text]");
    var next = box.querySelector("[data-hunt-next]");
    var round = 0;
    var found = 0;
    var missed = 0;
    var totalFound = 0;
    var totalMissed = 0;

    // "Load [fast] and be [easy]" -> [{ text, vague }]
    function pieces(text) {
      var out = [];
      String(text).split(/(\[[^\]]+\])/).forEach(function (part) {
        if (!part) return;
        if (part.charAt(0) === "[") out.push({ text: part.slice(1, -1), vague: true });
        else part.split(/(\s+)/).forEach(function (w) { if (w) out.push({ text: w, vague: false, space: /^\s+$/.test(w) }); });
      });
      return out;
    }

    function play(n) {
      round = n;
      found = 0;
      missed = 0;
      var r = rounds[n];
      var parts = pieces(r.text);
      var need = parts.filter(function (p) { return p.vague; }).length;
      while (sentence.firstChild) sentence.removeChild(sentence.firstChild);
      parts.forEach(function (p) {
        if (p.space) { sentence.appendChild(document.createTextNode(" ")); return; }
        if (!p.vague && !/[A-Za-z0-9]/.test(p.text)) { sentence.appendChild(document.createTextNode(p.text)); return; }
        var m = /^(.*?)([.,;:!?]*)$/.exec(p.text);
        var b = document.createElement("button");
        b.type = "button";
        b.className = "play__word";
        b.textContent = m[1] || p.text;
        b.setAttribute("aria-pressed", "false");
        b.addEventListener("click", function () {
          if (b.getAttribute("aria-pressed") === "true" || box.classList.contains("is-done")) return;
          b.setAttribute("aria-pressed", "true");
          if (p.vague) {
            b.classList.add("is-vague");
            found++;
            if (found === need) done();
            else status.textContent = "Yes, “" + b.textContent + "” can't be tested. " + (need - found) + " more to find.";
          } else {
            b.classList.add("is-fine");
            missed++;
            status.textContent = "“" + b.textContent + "” is fine: a tester can check it.";
            react(box, "think");
          }
        });
        sentence.appendChild(b);
        if (m[2]) sentence.appendChild(document.createTextNode(m[2]));
      });
      box.classList.remove("is-done");
      progress.textContent = "Round " + (n + 1) + " of " + rounds.length + ": find " + need + (need === 1 ? " vague word" : " vague words");
      status.textContent = "";
      better.hidden = true;
      next.hidden = true;
    }

    function done() {
      box.classList.add("is-done");
      totalFound += found;
      totalMissed += missed;
      react(box, "happy");
      status.textContent = missed ? "All found, with " + missed + (missed === 1 ? " extra tap." : " extra taps.") : "All found, first try.";
      betterText.textContent = rounds[round].better;
      better.hidden = false;
      next.hidden = false;
      next.textContent = round + 1 < rounds.length ? "Next round" : "See your score";
      next.focus();
    }

    function finish() {
      while (sentence.firstChild) sentence.removeChild(sentence.firstChild);
      better.hidden = true;
      progress.textContent = "Done: " + rounds.length + " rounds";
      var line = totalMissed === 0
        ? "You found all " + totalFound + " vague words without a single extra tap. Your testers will thank you."
        : "You found all " + totalFound + " vague words, with " + totalMissed + (totalMissed === 1 ? " extra tap" : " extra taps") + " along the way.";
      sentence.textContent = line;
      status.textContent = "Next time you write a requirement, read it once looking only for words like these.";
      next.textContent = "Play again";
      next.hidden = false;
      round = rounds.length;
      // For the BA path's "Play" step (assets/js/path.js)
      remember(function (p) { p.hunt = true; });
    }

    next.addEventListener("click", function () {
      if (round + 1 < rounds.length) play(round + 1);
      else if (round < rounds.length) finish();
      else { totalFound = 0; totalMissed = 0; play(0); }
    });

    play(0);
  });

  // --- Mini Story Checker -----------------------------------------------------
  each("[data-mini-checker]", function (box) {
    var run = box.querySelector("[data-mini-run]");
    var text = box.querySelector("textarea");
    var out = box.querySelector("[data-mini-out]");
    run.disabled = false;
    run.addEventListener("click", function () {
      var S = window.StoryChecker;
      while (out.firstChild) out.removeChild(out.firstChild);
      if (!S || typeof S.checkText !== "function") {
        out.textContent = "The checker didn't load. Try the full Story Checker instead.";
        return;
      }
      var result;
      try { result = S.checkText(text.value); } catch (e) { result = null; }
      var story = result && result.stories && result.stories[0];
      if (!story) {
        out.textContent = "Nothing to check yet. Write a story such as “As a …, I want … so that …”, with criteria under it.";
        return;
      }
      var verdict = document.createElement("p");
      verdict.className = "mini-tool__verdict mini-tool__verdict--" + story.verdict.key;
      verdict.textContent = story.verdict.label;
      out.appendChild(verdict);
      var list = document.createElement("ul");
      list.className = "mini-tool__findings";
      story.findings.filter(function (f) { return f.severity !== "good"; }).slice(0, 3).forEach(function (f) {
        var li = document.createElement("li");
        var t = document.createElement("strong");
        t.textContent = f.title;
        li.appendChild(t);
        li.appendChild(document.createTextNode(" " + (f.suggestion || f.reason || "")));
        list.appendChild(li);
      });
      if (list.children.length) out.appendChild(list);
      else {
        var ok = document.createElement("p");
        ok.textContent = "Nothing to fix. Nice work.";
        out.appendChild(ok);
      }
    });
  });

  // --- Wait calculator (Little's Law) -------------------------------------------
  each("[data-wait-calc]", function (box) {
    var get = function (name) {
      var v = Number(box.querySelector('[data-wait="' + name + '"]').value);
      return isFinite(v) && v >= 0 ? v : 0;
    };
    var out = box.querySelector("[data-wait-out]");

    function weeks(n) {
      if (n < 1) return "under a week";
      var r = Math.round(n * 2) / 2;
      return "about " + String(r).replace(".5", "½") + (r === 1 ? " week" : " weeks");
    }

    function show() {
      var waiting = get("waiting");
      var inflow = get("in");
      var outflow = get("out");
      while (out.firstChild) out.removeChild(out.firstChild);
      var now = document.createElement("p");
      var later = document.createElement("p");
      if (outflow === 0) {
        now.textContent = "With nothing signed off, stories wait until something changes.";
        out.appendChild(now);
        return;
      }
      var after = Math.max(0, waiting + 4 * (inflow - outflow));
      now.appendChild(document.createTextNode("Average wait today: "));
      var b = document.createElement("strong");
      b.textContent = weeks(waiting / outflow);
      now.appendChild(b);
      later.appendChild(document.createTextNode("In 4 weeks: "));
      var c = document.createElement("strong");
      c.textContent = after + (after === 1 ? " story" : " stories") + " waiting, " + weeks(after / outflow);
      later.appendChild(c);
      later.appendChild(document.createTextNode(inflow > outflow ? ". The queue grows: sign-off is the place to look." : inflow < outflow ? ". The queue is shrinking." : ". The queue holds steady."));
      out.appendChild(now);
      out.appendChild(later);
      out.className = "mini-tool__out mini-tool__out--wait" + (inflow > outflow ? " is-growing" : "");
    }

    Array.prototype.forEach.call(box.querySelectorAll("input"), function (i) { i.addEventListener("input", show); });
    show();
  });
})();
