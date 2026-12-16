// The games on /play/ and the daily challenge on the home page. Each part
// starts only when its box is on the page. Everything stays in this browser:
//   avinashba.play.v1    what's finished: { inbox, moscow, whys, detours, type, bingo, comic, ... }
//                        (moscow and detours keep the best score)
//   avinashba.daily.v1   { days: { "YYYY-MM-DD": { pick, right } }, last, streak, best }
//   avinashba.bingo.v1   today's bingo card
// assets/js/site.js turns these into stickers (avinashba:progress).
(function () {
  "use strict";
  if (window.__avinashGames) return;
  window.__avinashGames = true;

  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function readJSON(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return v === null || typeof v !== "object" ? fallback : v;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage off */ }
  }
  function remember(change) {
    var p = readJSON("avinashba.play.v1", {});
    if (Array.isArray(p)) p = {};
    change(p);
    p.at = Date.now();
    writeJSON("avinashba.play.v1", p);
    document.dispatchEvent(new CustomEvent("avinashba:progress"));
  }
  function data(box, sel) {
    try { return JSON.parse($(sel || "script[type='application/json']", box).textContent); } catch (e) { return null; }
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function dateKey(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // Sticky's reaction: "happy" (a hop and a few dots) or "think" (a tilt)
  function react(box, mood) {
    var m = $(".mascot", box);
    if (!m) return;
    m.classList.remove("mascot--happy", "mascot--think", "mascot--wave", "mascot--wow", "mascot--hop", "mascot--shake");
    void m.getBoundingClientRect();
    m.classList.add(mood === "happy" ? "mascot--happy" : "mascot--think", mood === "happy" ? "mascot--hop" : "mascot--shake");
    if (mood !== "happy" || still) return;
    var burst = el("span", "burst");
    burst.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 6; i++) {
      var dot = el("span");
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

  // --- Daily challenge (_includes/daily-card.html) -----------------------------
  var DAILY = "avinashba.daily.v1";
  var START = new Date(2026, 11, 1); // 1 December 2026, local time

  function dailyState() {
    var s = readJSON(DAILY, {});
    if (!s.days || typeof s.days !== "object") s.days = {};
    return s;
  }
  function liveStreak(s) {
    var t = new Date();
    var y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
    return s.last === dateKey(t) || s.last === dateKey(y) ? Number(s.streak) || 0 : 0;
  }

  $$("[data-daily]").forEach(function (box) {
    var list = data(box, "[data-daily-list]") || [];
    if (!list.length) return;
    var now = new Date();
    var todayKey = dateKey(now);
    var dayNo = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - START) / 86400000);
    var item = list[((dayNo % list.length) + list.length) % list.length];
    var noscript = $("[data-daily-fallback]", box);
    if (noscript) noscript.hidden = true;
    var game = $("[data-daily-game]", box);
    game.hidden = false;

    $("[data-daily-kind]", box).textContent = item.kind;
    $("[data-daily-q]", box).textContent = item.q;
    var opts = $("[data-daily-options]", box);
    var result = $("[data-daily-result]", box);
    var why = $("[data-daily-why]", box);
    var link = $("[data-daily-link]", box);
    var streakEl = $("[data-daily-streak]", box);
    var nextEl = $("[data-daily-next]", box);

    function showStreak() {
      var s = dailyState();
      var n = liveStreak(s);
      streakEl.textContent = n ? n + (n === 1 ? " day" : " days") + " in a row" : "Start a streak today";
      box.classList.toggle("is-hot", n >= 3);
    }

    function countdown() {
      var t = new Date();
      var mid = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
      var mins = Math.max(1, Math.round((mid - t) / 60000));
      var h = Math.floor(mins / 60);
      nextEl.textContent = "Next challenge in " + (h ? h + " h " : "") + (mins % 60) + " min";
    }

    function settle(pick, fresh) {
      var right = pick === item.answer;
      $$("button", opts).forEach(function (b, i) {
        b.disabled = true;
        b.classList.toggle("is-right", i === item.answer);
        b.classList.toggle("is-wrong", i === pick && !right);
      });
      result.textContent = right ? "Right!" : "Not this time. The answer: " + item.options[item.answer] + ".";
      why.textContent = item.why;
      why.hidden = false;
      if (item.link) {
        link.href = item.link.url;
        link.textContent = item.link.label;
        link.hidden = false;
      }
      nextEl.hidden = false;
      countdown();
      window.setInterval(countdown, 60000);
      if (fresh) react(box, right ? "happy" : "think");
    }

    item.options.forEach(function (text, i) {
      var b = el("button", "daily__option", text);
      b.type = "button";
      b.addEventListener("click", function () {
        var s = dailyState();
        if (s.days[todayKey]) return;
        var right = i === item.answer;
        s.days[todayKey] = { pick: i, right: right };
        var keys = Object.keys(s.days).sort();
        keys.slice(0, -90).forEach(function (k) { delete s.days[k]; });
        var y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        s.streak = s.last === dateKey(y) ? (Number(s.streak) || 0) + 1 : (s.last === todayKey ? Number(s.streak) || 1 : 1);
        s.last = todayKey;
        s.best = Math.max(Number(s.best) || 0, s.streak);
        writeJSON(DAILY, s);
        document.dispatchEvent(new CustomEvent("avinashba:progress"));
        settle(i, true);
        showStreak();
      });
      opts.appendChild(b);
    });

    var done = dailyState().days[todayKey];
    if (done && typeof done.pick === "number") settle(done.pick, false);
    showStreak();
  });

  // --- Stakeholder inbox ---------------------------------------------------------
  $$("[data-inbox]").forEach(function (box) {
    var d = data(box, "[data-inbox-data]");
    if (!d || !d.messages) return;
    var listEl = $("[data-inbox-list]", box);
    var pane = $("[data-inbox-pane]", box);
    var scoreEl = $("[data-inbox-score]", box);
    var at = 0;
    var score = 0;
    var answers = [];
    box.hidden = false;
    var fallback = $("[data-inbox-fallback]");
    if (fallback) fallback.hidden = true;

    function drawList() {
      clear(listEl);
      d.messages.forEach(function (m, i) {
        var li = el("li", "inbox__item" + (i === at ? " is-current" : "") + (i < answers.length ? " is-done" : "") + (i > at ? " is-waiting" : ""));
        li.appendChild(el("span", "inbox__from", m.from));
        li.appendChild(el("span", "inbox__subject", m.subject));
        if (i < answers.length) {
          var dot = el("span", "inbox__mark inbox__mark--" + answers[i], answers[i] === 2 ? "Great" : answers[i] === 1 ? "OK" : "Hmm");
          li.appendChild(dot);
        }
        listEl.appendChild(li);
      });
      scoreEl.textContent = answers.length + " of " + d.messages.length + " answered";
    }

    function drawMessage() {
      clear(pane);
      var m = d.messages[at];
      var head = el("div", "inbox__head");
      head.appendChild(el("p", "inbox__meta", "From: " + m.from));
      head.appendChild(el("h3", "inbox__title", m.subject));
      pane.appendChild(head);
      pane.appendChild(el("p", "inbox__text", m.text));
      pane.appendChild(el("p", "inbox__ask", "Your reply:"));
      var replies = el("div", "inbox__replies");
      var feedback = el("div", "inbox__feedback");
      feedback.hidden = true;
      feedback.setAttribute("role", "status");
      m.replies.forEach(function (r) {
        var b = el("button", "inbox__reply", r.text);
        b.type = "button";
        b.addEventListener("click", function () {
          $$("button", replies).forEach(function (o) { o.disabled = true; });
          b.classList.add("is-picked", "is-score-" + r.score);
          score += r.score;
          answers.push(r.score);
          feedback.hidden = false;
          feedback.className = "inbox__feedback inbox__feedback--" + r.score;
          clear(feedback);
          feedback.appendChild(el("p", "inbox__verdict", r.score === 2 ? "Great reply." : r.score === 1 ? "Not bad." : "Hmm."));
          feedback.appendChild(el("p", "", r.feedback));
          var next = el("button", "play__button", at + 1 < d.messages.length ? "Next message" : "See how you did");
          next.type = "button";
          next.addEventListener("click", function () {
            at++;
            if (at < d.messages.length) { drawList(); drawMessage(); pane.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" }); }
            else finish();
          });
          feedback.appendChild(next);
          react(box, r.score === 2 ? "happy" : "think");
          drawList();
          next.focus({ preventScroll: true });
        });
        replies.appendChild(b);
      });
      pane.appendChild(replies);
      pane.appendChild(feedback);
    }

    function finish() {
      var max = d.messages.length * 2;
      remember(function (p) { p.inbox = Math.max(Number(p.inbox) || 0, score) || true; });
      drawList();
      clear(pane);
      var title = score >= max - 2 ? "A natural BA" : score >= max / 2 + 1 ? "Getting there" : "Lots to learn, and that’s fine";
      pane.appendChild(el("p", "inbox__meta", "You scored " + score + " of " + max));
      pane.appendChild(el("h3", "inbox__title", title));
      pane.appendChild(el("p", "inbox__text", "What a good BA does in these moments:"));
      var ul = el("ul", "inbox__lessons");
      (d.lessons || []).forEach(function (l) { ul.appendChild(el("li", "", l)); });
      pane.appendChild(ul);
      var again = el("button", "play__button", "Play again");
      again.type = "button";
      again.addEventListener("click", function () { at = 0; score = 0; answers = []; drawList(); drawMessage(); });
      pane.appendChild(again);
      react(box, score >= max / 2 + 1 ? "happy" : "think");
    }

    drawList();
    drawMessage();
  });

  // --- Prioritise under pressure (MoSCoW) ------------------------------------------
  $$("[data-moscow]").forEach(function (box) {
    var d = data(box, "[data-moscow-data]");
    if (!d || !d.requests) return;
    var NAMES = { M: "Must", S: "Should", C: "Could", W: "Won’t" };
    var ORDER = "MSCW";
    var picks = {};
    var cards = $$("[data-request]", box);
    var bar = $("[data-moscow-bar]", box);
    var totalsEl = $("[data-moscow-totals]", box);
    var check = $("[data-moscow-check]", box);
    var out = $("[data-moscow-out]", box);
    var mustCap = Math.round(d.budget * d.must_share / 100);
    box.classList.add("is-live");
    $$("[data-pick]", box).forEach(function (b) { b.disabled = false; });

    function totals() {
      var t = { M: 0, S: 0, C: 0, W: 0 };
      d.requests.forEach(function (r) { if (picks[r.id]) t[picks[r.id]] += r.effort; });
      return t;
    }

    function update() {
      var t = totals();
      ["M", "S", "C"].forEach(function (k) {
        var seg = $("[data-seg='" + k + "']", bar);
        seg.style.width = Math.min(100, (100 * t[k]) / d.budget) + "%";
      });
      // Coulds are only built if there's time, so only Musts and Shoulds must fit
      var used = t.M + t.S;
      totalsEl.textContent = "Musts and Shoulds: " + used + " of " + d.budget + " points" + (t.C ? " (plus " + t.C + " of Coulds, if there’s time)" : "") + (used > d.budget ? ". Over budget: something has to give." : "");
      bar.classList.toggle("is-over", used > d.budget);
      bar.classList.toggle("is-must-heavy", t.M > mustCap);
      var placed = Object.keys(picks).length;
      check.disabled = placed < d.requests.length;
      check.textContent = placed < d.requests.length ? "Place all " + d.requests.length + " requests (" + placed + " done)" : "Show the reactions";
    }

    cards.forEach(function (card) {
      var id = card.getAttribute("data-request");
      $$("[data-pick]", card).forEach(function (b) {
        b.addEventListener("click", function () {
          picks[id] = b.getAttribute("data-pick");
          $$("[data-pick]", card).forEach(function (o) { o.setAttribute("aria-pressed", String(o === b)); });
          card.setAttribute("data-placed", picks[id]);
          out.hidden = true;
          update();
        });
      });
    });

    check.addEventListener("click", function () {
      var t = totals();
      var points = 0;
      var notes = [];
      var reactions = [];
      d.requests.forEach(function (r) {
        var gap = ORDER.indexOf(picks[r.id]) - ORDER.indexOf(r.best);
        points += gap === 0 ? 10 : Math.abs(gap) === 1 ? 5 : 0;
        if (gap > 0 && r.low) reactions.push({ who: r.who, say: r.low, title: r.title, tone: r.best === "M" ? "bad" : "meh" });
        if (gap < 0 && r.high) reactions.push({ who: r.who, say: r.high, title: r.title, tone: "meh" });
      });
      if (t.M > mustCap) notes.push("Your Musts take " + t.M + " of " + d.budget + " points. Keep them to about " + mustCap + ", so one bad week doesn’t sink the launch.");
      if (t.M + t.S > d.budget) notes.push("Your Musts and Shoulds don’t fit in " + d.budget + " points. Something you’ve promised won’t make it.");
      if (!notes.length) notes.push("Your Musts fit with room to spare, so the launch can survive a surprise.");
      var blocked = reactions.some(function (r) { return r.tone === "bad"; });
      var good = points >= 80 && t.M <= mustCap && !blocked;
      clear(out);
      out.hidden = false;
      out.appendChild(el("p", "moscow__score", points + " of 100"));
      out.appendChild(el("h3", "moscow__verdict", good ? "That’s a release plan." : blocked ? "Close, but the launch has a blocker." : points >= 55 ? "Close. Look at the reactions." : "The stakeholders have a few words to say."));
      notes.forEach(function (n) { out.appendChild(el("p", "moscow__note", n)); });
      if (reactions.length) {
        var ul = el("ul", "moscow__reactions");
        reactions.forEach(function (r) {
          var li = el("li", "moscow__reaction moscow__reaction--" + r.tone);
          li.appendChild(el("span", "moscow__who", r.who + " on “" + r.title + "”"));
          li.appendChild(el("span", "moscow__say", r.say));
          ul.appendChild(li);
        });
        out.appendChild(ul);
      } else {
        out.appendChild(el("p", "moscow__note", "No complaints. Every stakeholder can live with this."));
      }
      var again = el("button", "prep-card__ghost", "Try again");
      again.type = "button";
      again.addEventListener("click", function () {
        picks = {};
        cards.forEach(function (c) { c.removeAttribute("data-placed"); $$("[data-pick]", c).forEach(function (o) { o.setAttribute("aria-pressed", "false"); }); });
        out.hidden = true;
        update();
        box.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
      });
      out.appendChild(again);
      react(box, good ? "happy" : "think");
      remember(function (p) { p.moscow = Math.max(Number(p.moscow) || 0, points) || true; });
      out.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    });

    update();
  });

  // --- Five whys -------------------------------------------------------------------
  $$("[data-whys]").forEach(function (box) {
    var scenarios = data(box, "[data-whys-data]") || [];
    if (!scenarios.length) return;
    var tabs = $("[data-whys-tabs]", box);
    var chain = $("[data-whys-chain]", box);
    var choices = $("[data-whys-choices]", box);
    var status = $("[data-whys-status]", box);
    var current = null;
    box.hidden = false;
    var fallback = $("[data-whys-fallback]");
    if (fallback) fallback.hidden = true;

    function start(s) {
      current = s;
      $$("button", tabs).forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-id") === s.id)); });
      clear(chain);
      var li = el("li", "whys__link whys__link--symptom");
      li.appendChild(el("span", "whys__label", "The problem"));
      li.appendChild(el("span", "whys__finding", s.symptom));
      chain.appendChild(li);
      status.textContent = "";
      ask("start", 1);
    }

    function ask(nodeId, n) {
      var node = current.nodes[nodeId];
      clear(choices);
      if (node.root) {
        var li = el("li", "whys__link whys__link--root");
        li.appendChild(el("span", "whys__label", "Root cause"));
        li.appendChild(el("span", "whys__finding", node.finding));
        li.appendChild(el("span", "whys__fix", "What to do: " + node.fix));
        chain.appendChild(li);
        status.textContent = "Found it in " + (n - 1) + " whys. That’s something you can fix, not just a symptom.";
        react(box, "happy");
        remember(function (p) {
          p.whys = Array.isArray(p.whys) ? p.whys : [];
          if (p.whys.indexOf(current.id) < 0) p.whys.push(current.id);
        });
        var other = scenarios.filter(function (s) { return s.id !== current.id; })[0];
        if (other) {
          var b = el("button", "play__button", "Try another problem: " + other.title);
          b.type = "button";
          b.addEventListener("click", function () { start(other); });
          choices.appendChild(b);
        }
        return;
      }
      choices.appendChild(el("p", "whys__ask", "Why " + n + ": why does this happen?"));
      node.choices.forEach(function (c) {
        var b = el("button", "whys__choice", c.text);
        b.type = "button";
        b.addEventListener("click", function () {
          if (c.dead) {
            b.disabled = true;
            b.classList.add("is-dead");
            status.textContent = c.dead;
            react(box, "think");
            return;
          }
          var next = current.nodes[c.next];
          var li = el("li", "whys__link");
          li.appendChild(el("span", "whys__label", "Why " + n));
          li.appendChild(el("span", "whys__finding", next.root ? c.text : next.finding));
          if (!next.root) chain.appendChild(li);
          status.textContent = "";
          ask(c.next, n + 1);
          if (!next.root) react(box, "happy");
        });
        choices.appendChild(b);
      });
    }

    scenarios.forEach(function (s) {
      var b = el("button", "prep-chip", s.title);
      b.type = "button";
      b.setAttribute("data-id", s.id);
      b.addEventListener("click", function () { start(s); });
      tabs.appendChild(b);
    });
    start(scenarios[0]);
  });

  // --- What kind of BA are you? ------------------------------------------------------
  $$("[data-batype]").forEach(function (box) {
    var d = data(box, "[data-batype-data]");
    if (!d || !d.questions) return;
    var stage = $("[data-batype-stage]", box);
    var dots = $("[data-batype-dots]", box);
    var picks = [];
    box.hidden = false;
    var fallback = $("[data-batype-fallback]");
    if (fallback) fallback.hidden = true;
    var types = {};
    d.types.forEach(function (t) { types[t.id] = t; });

    function drawDots() {
      clear(dots);
      d.questions.forEach(function (_, i) {
        dots.appendChild(el("span", "batype__dot" + (i < picks.length ? " is-done" : "") + (i === picks.length ? " is-current" : "")));
      });
    }

    function question() {
      drawDots();
      clear(stage);
      var i = picks.length;
      var q = d.questions[i];
      stage.appendChild(el("p", "batype__count", "Question " + (i + 1) + " of " + d.questions.length));
      stage.appendChild(el("h3", "batype__q", q.q));
      var wrap = el("div", "batype__answers");
      q.answers.forEach(function (a) {
        var b = el("button", "batype__answer", a.text);
        b.type = "button";
        b.addEventListener("click", function () {
          picks.push(a.type);
          if (picks.length < d.questions.length) question();
          else result();
        });
        wrap.appendChild(b);
      });
      stage.appendChild(wrap);
      if (i > 0) {
        var back = el("button", "batype__back", "Back");
        back.type = "button";
        back.addEventListener("click", function () { picks.pop(); question(); });
        stage.appendChild(back);
      }
      var first = $(".batype__answer", stage);
      if (first && i > 0) first.focus({ preventScroll: true });
    }

    function result() {
      drawDots();
      var count = {};
      picks.forEach(function (p) { count[p] = (count[p] || 0) + 1; });
      var ranked = d.types.slice().sort(function (a, b) { return (count[b.id] || 0) - (count[a.id] || 0); });
      var t = ranked[0];
      var second = (count[ranked[1].id] || 0) > 0 ? ranked[1] : null;
      remember(function (p) { p.type = t.id; });
      clear(stage);
      var card = el("div", "batype__result");
      card.style.setProperty("--type", t.colour);
      card.appendChild(el("p", "batype__count", "You are"));
      card.appendChild(el("h3", "batype__name", t.name));
      if (second) card.appendChild(el("p", "batype__dash", "with a dash of " + second.name.replace(/^The /, "the ")));
      card.appendChild(el("p", "batype__line", t.line));
      var dl = el("dl", "batype__facts");
      [["Strengths", t.strengths], ["Watch out for", t.watch]].forEach(function (r) {
        dl.appendChild(el("dt", "", r[0]));
        dl.appendChild(el("dd", "", r[1]));
      });
      card.appendChild(dl);
      var grow = el("p", "batype__grow", "Try next: ");
      (t.grow || []).forEach(function (g, i) {
        var a = el("a", "", g.label);
        a.href = g.url;
        if (i) grow.appendChild(document.createTextNode(" · "));
        grow.appendChild(a);
      });
      card.appendChild(grow);
      stage.appendChild(card);

      var actions = el("div", "batype__actions");
      var dl1 = el("button", "play__button", "Download your card");
      dl1.type = "button";
      dl1.addEventListener("click", function () { drawCard(t, second); });
      var copy = el("button", "prep-card__ghost", "Copy a line to share");
      copy.type = "button";
      var copied = el("span", "batype__copied");
      copied.setAttribute("role", "status");
      copy.addEventListener("click", function () {
        var text = "I’m " + t.name + " BA: " + t.line + " Find your BA type: " + location.origin + location.pathname;
        if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { copied.textContent = "Copied. Paste it wherever you like."; }, function () { copied.textContent = text; });
        else copied.textContent = text;
      });
      var again = el("button", "prep-card__ghost", "Take it again");
      again.type = "button";
      again.addEventListener("click", function () { picks = []; question(); });
      actions.appendChild(dl1);
      actions.appendChild(copy);
      actions.appendChild(again);
      actions.appendChild(copied);
      stage.appendChild(actions);
      react(box, "happy");
    }

    // A 1200 × 630 picture of the result, drawn on a canvas
    function drawCard(t, second) {
      var c = document.createElement("canvas");
      c.width = 1200;
      c.height = 630;
      var g = c.getContext("2d");
      g.fillStyle = "#F5F7FB";
      g.fillRect(0, 0, 1200, 630);
      var grad = g.createLinearGradient(0, 0, 1200, 0);
      grad.addColorStop(0, "#E0574B");
      grad.addColorStop(0.5, "#B44A9A");
      grad.addColorStop(1, "#3567B8");
      g.fillStyle = grad;
      g.fillRect(0, 0, 1200, 16);
      g.fillStyle = t.colour;
      g.beginPath();
      g.arc(1010, 330, 190, 0, Math.PI * 2);
      g.globalAlpha = 0.14;
      g.fill();
      g.globalAlpha = 1;
      // Sticky
      g.save();
      g.translate(870, 170);
      g.scale(2.4, 2.4);
      g.lineJoin = "round";
      g.lineCap = "round";
      g.strokeStyle = "#1D2433";
      g.lineWidth = 2.5;
      g.fillStyle = "#FFD86B";
      var note = new Path2D("M26 22 H86 a6 6 0 0 1 6 6 V78 L74 96 H32 a6 6 0 0 1 -6 -6 V28 a6 6 0 0 1 6 -6 Z");
      g.fill(note); g.stroke(note);
      g.fillStyle = "#F2BC3A";
      var fold = new Path2D("M92 78 H78 a4 4 0 0 0 -4 4 V96 Z");
      g.fill(fold); g.stroke(fold);
      g.lineWidth = 3;
      g.stroke(new Path2D("M24 66 C14 68 10 76 12 84"));
      g.stroke(new Path2D("M96 62 C106 56 110 46 108 36"));
      g.stroke(new Path2D("M46 96 V106 M66 96 V106"));
      g.fillStyle = "#1D2433";
      g.beginPath(); g.ellipse(46, 54, 4.2, 5.4, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(72, 54, 4.2, 5.4, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = "rgba(242,139,126,0.55)";
      g.beginPath(); g.arc(38, 66, 4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(80, 66, 4, 0, Math.PI * 2); g.fill();
      g.lineWidth = 2.6;
      g.stroke(new Path2D("M51 66 Q59 75 67 66"));
      g.restore();
      // Text
      g.fillStyle = "#B23A30";
      g.font = "700 30px 'Segoe UI', system-ui, sans-serif";
      g.fillText("MY BA TYPE", 80, 130);
      g.fillStyle = "#1D2433";
      g.font = "700 84px Georgia, 'Times New Roman', serif";
      g.fillText(t.name, 80, 230);
      g.font = "400 34px 'Segoe UI', system-ui, sans-serif";
      g.fillStyle = "#596173";
      var y = 300;
      if (second) { g.fillText("with a dash of " + second.name.replace(/^The /, "the "), 80, y); y += 70; }
      g.fillStyle = "#1D2433";
      wrap(g, t.line, 80, y, 680, 46);
      g.fillStyle = "#23508A";
      g.font = "700 28px 'Segoe UI', system-ui, sans-serif";
      g.fillText(location.host + location.pathname, 80, 580);
      c.toBlob(function (blob) {
        if (!blob) return;
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "my-ba-type.png";
        document.body.appendChild(a);
        a.click();
        window.setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      }, "image/png");
    }

    function wrap(g, text, x, y, width, lh) {
      var line = "";
      text.split(" ").forEach(function (w) {
        var test = line ? line + " " + w : w;
        if (g.measureText(test).width > width && line) {
          g.fillText(line, x, y);
          line = w;
          y += lh;
        } else line = test;
      });
      if (line) g.fillText(line, x, y);
    }

    question();
  });

  // --- Meeting bingo -----------------------------------------------------------------
  $$("[data-bingo]").forEach(function (box) {
    var d = data(box, "[data-bingo-data]");
    if (!d || !d.phrases || d.phrases.length < 24) return;
    var KEY = "avinashba.bingo.v1";
    var grid = $("[data-bingo-grid]", box);
    var banner = $("[data-bingo-banner]", box);
    var LINES = [];
    for (var r = 0; r < 5; r++) LINES.push([0, 1, 2, 3, 4].map(function (c) { return r * 5 + c; }));
    for (var c = 0; c < 5; c++) LINES.push([0, 1, 2, 3, 4].map(function (rr) { return rr * 5 + c; }));
    LINES.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
    var card = readJSON(KEY, null);
    var todayKey = dateKey(new Date());
    box.hidden = false;
    var fallback = $("[data-bingo-fallback]");
    if (fallback) fallback.hidden = true;

    function fresh() {
      var picks = shuffle(d.phrases.map(function (_, i) { return i; })).slice(0, 24);
      card = { date: todayKey, cells: picks, marked: [12], won: false };
      writeJSON(KEY, card);
    }
    if (!card || card.date !== todayKey || !Array.isArray(card.cells) || card.cells.length !== 24) fresh();

    function phrase(i) {
      if (i === 12) return d.free;
      return d.phrases[card.cells[i < 12 ? i : i - 1]];
    }

    function lines() {
      return LINES.filter(function (l) { return l.every(function (i) { return card.marked.indexOf(i) >= 0; }); });
    }

    function draw() {
      clear(grid);
      var won = lines();
      var inLine = {};
      won.forEach(function (l) { l.forEach(function (i) { inLine[i] = true; }); });
      for (var i = 0; i < 25; i++) {
        var b = el("button", "bingo__cell" + (i === 12 ? " bingo__cell--free" : "") + (inLine[i] ? " is-line" : ""), phrase(i));
        b.type = "button";
        var on = card.marked.indexOf(i) >= 0;
        b.setAttribute("aria-pressed", String(on));
        if (i === 12) b.disabled = true;
        (function (n) {
          b.addEventListener("click", function () {
            var at = card.marked.indexOf(n);
            if (at >= 0) card.marked.splice(at, 1);
            else card.marked.push(n);
            var before = card.won;
            card.won = lines().length > 0;
            writeJSON(KEY, card);
            draw();
            if (card.won && !before) {
              banner.hidden = false;
              react(box, "happy");
              remember(function (p) { p.bingo = true; });
            }
            if (!card.won) banner.hidden = true;
          });
        })(i);
        grid.appendChild(b);
      }
      banner.hidden = !won.length;
    }

    $("[data-bingo-new]", box).addEventListener("click", function () { fresh(); banner.hidden = true; draw(); });
    $("[data-bingo-print]", box).addEventListener("click", function () { window.print(); });
    draw();
  });

  // --- Sticky's comic: read to the last strip --------------------------------------------
  $$("[data-comic]").forEach(function (box) {
    var strips = $$("[data-strip]", box);
    if (!strips.length || !("IntersectionObserver" in window)) return;
    var seen = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        seen[e.target.getAttribute("data-strip")] = true;
        io.unobserve(e.target);
        if (Object.keys(seen).length === strips.length) remember(function (p) { p.comic = true; });
      });
    }, { threshold: 0.6 });
    strips.forEach(function (s) { io.observe(s); });
  });

  // --- Find the detours (_includes/detour-hunt.html) ---------------------------------
  // Each round is one order from a made-up event log. Everything shown is
  // worked out here from the steps: a step that isn't on the documented
  // route, a step that runs again, a step that's missing, a hand-over that
  // took far longer than it usually does, and on the end screen, how many
  // orders followed the route and how many different routes they took.
  $$("[data-detours]").forEach(function (box) {
    var d = data(box, "[data-detours-data]");
    if (!d || !d.route || !d.orders || !d.orders.length) return;
    var route = d.route;
    var orders = d.orders;
    var kinds = {};
    (d.kinds || []).forEach(function (k) { kinds[k.id] = k; });
    var board = $("[data-detours-board]", box);
    var progress = $("[data-detours-progress]", box);
    var idEl = $("[data-detours-id]", box);
    var line = $("[data-detours-line]", box);
    var picks = $$("[data-detours-pick]", box);
    var status = $("[data-detours-status]", box);
    var explain = $("[data-detours-explain]", box);
    var next = $("[data-detours-next]", box);
    var end = $("[data-detours-end]", box);
    var result = $("[data-detours-result]", box);
    var again = $("[data-detours-again]", box);
    var best = $("[data-detours-best]", box);
    var at = 0;
    var score = 0;
    var answered = false;
    box.hidden = false;
    var fallback = $("[data-detours-fallback]");
    if (fallback) fallback.hidden = true;

    function label(id) { return (kinds[id] && kinds[id].label) || id; }
    function flag(id, fallbackText) { return (kinds[id] && kinds[id].flag) || fallbackText; }
    function hours(t) {
      var m = /Day\s+(\d+)\s+(\d{1,2}):(\d{2})/.exec(t || "");
      return m ? (Number(m[1]) - 1) * 24 + Number(m[2]) + Number(m[3]) / 60 : NaN;
    }
    function days(h) { var n = Math.round(h / 24); return n + (n === 1 ? " day" : " days"); }
    function arrow(a, b) { return a + "→" + b; }

    // How long each hand-over (one step to the next) usually takes
    var spans = {};
    var usual = {};
    orders.forEach(function (o) {
      for (var i = 1; i < o.steps.length; i++) {
        var k = arrow(o.steps[i - 1][0], o.steps[i][0]);
        (spans[k] = spans[k] || []).push(hours(o.steps[i][1]) - hours(o.steps[i - 1][1]));
      }
    });
    Object.keys(spans).forEach(function (k) {
      var a = spans[k].slice().sort(function (x, y) { return x - y; });
      usual[k] = { median: a[Math.floor((a.length - 1) / 2)], n: a.length };
    });

    // What's off the documented route in one order
    function read(o) {
      var seq = o.steps.map(function (s) { return s[0]; });
      var seen = {};
      var marks = seq.map(function (n) {
        var m = route.indexOf(n) < 0 ? "unmapped" : seen[n] ? "rework" : "";
        seen[n] = true;
        return m;
      });
      // a long wait: at least two days, and three times what most orders take
      var waits = seq.map(function (n, i) {
        if (!i) return 0;
        var h = hours(o.steps[i][1]) - hours(o.steps[i - 1][1]);
        var u = usual[arrow(seq[i - 1], n)];
        return u && u.n >= 3 && h >= 48 && h >= 3 * u.median ? h : 0;
      });
      var missing = route.filter(function (n) { return seq.indexOf(n) < 0; });
      return { seq: seq, marks: marks, waits: waits, missing: missing };
    }

    // The stops to draw: the order's steps, with any missing step put back
    // (as a ghost) where the documented route expects it
    function stopsOf(o, r) {
      var ghosts = {};
      r.missing.forEach(function (n) {
        var want = route.indexOf(n);
        var i = 0;
        while (i < r.seq.length && route.indexOf(r.seq[i]) < want) i++;
        (ghosts[i] = ghosts[i] || []).push(n);
      });
      var list = [];
      for (var i = 0; i <= r.seq.length; i++) {
        (ghosts[i] || []).forEach(function (n) { list.push({ name: n, kind: "skip" }); });
        if (i < r.seq.length) list.push({ name: r.seq[i], step: o.steps[i], kind: r.marks[i], wait: r.waits[i], waitNext: r.waits[i + 1] });
      }
      return list;
    }

    function stop(name, time, note, cls, flagText) {
      var li = el("li", "detours__stop" + (cls ? " " + cls : ""));
      var dot = el("span", "detours__dot");
      dot.setAttribute("aria-hidden", "true");
      li.appendChild(dot);
      var lab = el("span", "detours__label");
      lab.appendChild(el("span", "detours__name", name));
      if (time) lab.appendChild(el("span", "detours__time", time));
      if (note) lab.appendChild(el("span", "detours__note", note));
      if (flagText) lab.appendChild(el("span", "detours__flag", flagText));
      li.appendChild(lab);
      return li;
    }

    function draw(o, reveal) {
      var r = read(o);
      var list = reveal ? stopsOf(o, r) : o.steps.map(function (s) { return { name: s[0], step: s }; });
      clear(line);
      list.forEach(function (s, i) {
        var cls = [];
        var text = "";
        if (reveal) {
          if (s.kind === "skip") { cls.push("is-skip"); text = flag("skip", "Skipped"); }
          if (s.kind === "rework") { cls.push("is-rework"); text = flag("rework", "Repeat"); }
          if (s.kind === "unmapped") { cls.push("is-unmapped"); text = flag("unmapped", "Not on the map"); }
          if (s.wait) { cls.push("is-wait"); text = text || flag("wait", "Waited") + " " + days(s.wait); }
          if (s.waitNext) cls.push("is-wait-next");
        }
        var li = stop(s.name, s.step ? s.step[1] : "", s.step ? s.step[2] : "", cls.join(" "), text);
        li.style.setProperty("--i", i);
        line.appendChild(li);
      });
      line.style.setProperty("--n", list.length);
      line.classList.toggle("is-revealed", !!reveal);
      line.setAttribute("aria-label", "Order " + o.id + " in the event log: " + list.map(function (s) {
        return s.kind === "skip" ? s.name + " (missing)" : s.name + (s.step ? ", " + s.step[1] : "");
      }).join("; "));
    }

    function round(i) {
      at = i;
      answered = false;
      var o = orders[at];
      progress.textContent = "Order " + (at + 1) + " of " + orders.length;
      idEl.textContent = o.id;
      draw(o, false);
      picks.forEach(function (b) {
        b.disabled = false;
        b.classList.remove("is-right", "is-wrong");
        var v = $(".detours__verdict", b);
        if (v) v.remove();
      });
      status.textContent = "";
      explain.hidden = true;
      next.hidden = true;
    }

    function answer(id) {
      if (answered) return;
      answered = true;
      var o = orders[at];
      var right = id === o.answer;
      if (right) score++;
      draw(o, true);
      picks.forEach(function (b) {
        var k = b.getAttribute("data-detours-pick");
        b.disabled = true;
        if (k === o.answer) {
          b.classList.add("is-right");
          b.appendChild(el("span", "detours__verdict", right ? "✓ Your answer" : "✓ Answer"));
        } else if (k === id) {
          b.classList.add("is-wrong");
          b.appendChild(el("span", "detours__verdict", "✕ Your pick"));
        }
      });
      status.textContent = (right ? "Right: " : "Not quite. The answer is ") + label(o.answer) + ". " + o.shows;
      $("[data-detours-shows]", explain).textContent = o.shows;
      $("[data-detours-means]", explain).textContent = o.means;
      $("[data-detours-write]", explain).textContent = o.write;
      explain.hidden = false;
      next.textContent = at + 1 < orders.length ? "Next order" : "See how you did";
      next.hidden = false;
      next.focus({ preventScroll: true });
      react(box, right ? "happy" : "think");
      explain.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    }

    // The end: the score, and what the whole log says
    function describe(r) {
      var parts = [];
      var count = {};
      r.seq.forEach(function (n) { count[n] = (count[n] || 0) + 1; });
      route.forEach(function (n) {
        if (count[n] > 1) parts.push(n + " ran " + (count[n] === 2 ? "twice" : count[n] + " times"));
        if (!count[n]) parts.push(n + " skipped");
      });
      var extra = r.marks.filter(function (m) { return m === "unmapped"; }).length;
      if (extra) parts.push(extra + (extra === 1 ? " step" : " steps") + " not on the map");
      return parts.length ? parts.join(", ") : "The documented route";
    }

    function stat(num, text) {
      var s = el("p", "detours__stat");
      s.appendChild(el("span", "detours__stat-num", num));
      s.appendChild(el("span", "detours__stat-text", text));
      return s;
    }

    function finish() {
      var variants = [];
      var byRoute = {};
      orders.forEach(function (o) {
        var r = read(o);
        var key = r.seq.join("›");
        if (!byRoute[key]) { byRoute[key] = { o: o, r: r, n: 0 }; variants.push(byRoute[key]); }
        byRoute[key].n++;
      });
      var onRoute = (byRoute[route.join("›")] || { n: 0 }).n;
      variants.sort(function (a, b) { return b.n - a.n; });
      var total = orders.length;
      clear(result);
      var head = el("p", "detours__score", score + " of " + total);
      head.tabIndex = -1;
      result.appendChild(head);
      result.appendChild(el("p", "detours__verdict-line",
        score === total ? "Every detour found. You read an event log like a process miner." :
        score >= total - 2 ? "Sharp eyes. Only a detour or two slipped past." :
        score >= total / 2 ? "A good start. Look again at the ones you missed." :
        "Event logs take practice. Try another round."));
      var stats = el("div", "detours__stats");
      stats.appendChild(stat(onRoute + " of " + total, "orders followed the documented route"));
      stats.appendChild(stat(String(variants.length), "different routes for one process"));
      result.appendChild(stats);
      result.appendChild(el("p", "detours__variants-title", "The routes these orders really took"));
      var list = el("ol", "detours__variants");
      variants.forEach(function (v) {
        var li = el("li", "detours__variant");
        var mini = el("span", "detours__mini");
        mini.setAttribute("aria-hidden", "true");
        stopsOf(v.o, v.r).forEach(function (s) { mini.appendChild(el("span", "detours__mini-dot" + (s.kind ? " is-" + s.kind : ""))); });
        li.appendChild(mini);
        li.appendChild(el("span", "detours__variant-name", describe(v.r)));
        li.appendChild(el("span", "detours__variant-count", v.n + (v.n === 1 ? " order" : " orders")));
        list.appendChild(li);
      });
      result.appendChild(list);
      result.appendChild(el("p", "detours__variants-note", "A route is the order of the steps. A long wait slows an order down, but doesn’t change its route."));
      board.hidden = true;
      end.hidden = false;
      remember(function (p) { p.detours = Math.max(typeof p.detours === "number" ? p.detours : 0, score) || true; });
      showBest();
      react(box, score >= total - 2 ? "happy" : "think");
      head.focus({ preventScroll: true });
      end.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    }

    function showBest() {
      var p = readJSON("avinashba.play.v1", {});
      if (typeof p.detours !== "number") return;
      best.textContent = "Your best so far: " + p.detours + " of " + orders.length + ".";
      best.hidden = false;
    }

    picks.forEach(function (b) {
      b.addEventListener("click", function () { answer(b.getAttribute("data-detours-pick")); });
    });

    next.addEventListener("click", function () {
      if (at + 1 >= orders.length) { finish(); return; }
      round(at + 1);
      progress.focus({ preventScroll: true });
      progress.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    });

    again.addEventListener("click", function () {
      score = 0;
      end.hidden = true;
      board.hidden = false;
      round(0);
      progress.focus({ preventScroll: true });
      progress.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "nearest" });
    });

    // Keyboard: 1 to 5 answer, while the game has focus
    box.addEventListener("keydown", function (e) {
      if (answered || board.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
      var n = Number(e.key);
      if (!(n >= 1 && n <= picks.length)) return;
      e.preventDefault();
      answer(picks[n - 1].getAttribute("data-detours-pick"));
    });

    round(0);
    showBest();
  });

  // --- Sticker book and the /play/ hub -----------------------------------------------------
  function months(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
    if (!m) return "";
    return Number(m[3]) + " " + ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  }

  function drawBook() {
    var earned = readJSON("avinashba.stickers.v1", {});
    var count = 0;
    $$("[data-sticker]").forEach(function (s) {
      var on = !!earned[s.getAttribute("data-sticker")];
      if (on) count++;
      s.classList.toggle("is-earned", on);
      var when = $("[data-sticker-when]", s);
      if (when) when.textContent = on ? "Earned " + months(earned[s.getAttribute("data-sticker")]) : "";
      var how = $("[data-sticker-how]", s);
      if (how && s.hasAttribute("data-hint")) how.textContent = on ? s.getAttribute("data-how") : s.getAttribute("data-hint");
    });
    $$("[data-sticker-count]").forEach(function (n) { n.textContent = String(Object.keys(earned).length); });
    var bar = $("[data-sticker-bar]");
    var total = $$("[data-sticker]").length;
    if (bar && total) bar.style.width = Math.round((100 * count) / total) + "%";
  }

  function drawHub() {
    var play = readJSON("avinashba.play.v1", {});
    var earned = Object.keys(readJSON("avinashba.stickers.v1", {})).length;
    var streak = liveStreak(dailyState());
    var today = dailyState().days[dateKey(new Date())];
    $$("[data-game-key]").forEach(function (card) {
      var key = card.getAttribute("data-game-key");
      var badge = $("[data-game-status]", card);
      if (!badge) return;
      var text = "";
      if (key === "daily") text = today ? "Done today" + (streak > 1 ? " · " + streak + "-day streak" : "") : (streak ? streak + "-day streak: keep it going" : "");
      else if (key === "stickers") text = earned ? earned + " collected" : "";
      else if (play[key]) text = "Played";
      badge.textContent = text;
      badge.hidden = !text;
      card.classList.toggle("is-played", !!text && key !== "stickers");
    });
  }

  if ($("[data-sticker]") || $("[data-game-key]")) {
    var refresh = function () { drawBook(); drawHub(); };
    refresh();
    document.addEventListener("avinashba:stickers", refresh);
    window.addEventListener("storage", refresh);
  }
})();
