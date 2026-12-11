// Practice mode and "I can answer this" ticks on /ba-interview-prep/.
// The ticks are kept in this browser only: avinashba.interview.v1, a list of
// question ids. Nothing is sent anywhere.
(function () {
  "use strict";

  var dataEl = document.getElementById("interview-data");
  var box = document.querySelector("[data-practice]");
  if (!dataEl || !box) return;
  var data;
  try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var questions = data.questions || [];
  var labels = {};
  (data.categories || []).forEach(function (c) { labels[c.id] = c.label; });
  if (!questions.length) return;

  var KEY = "avinashba.interview.v1";
  function load() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : [];
    } catch (e) { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* storage off */ }
    document.dispatchEvent(new CustomEvent("avinashba:progress"));
  }

  var $ = function (sel) { return box.querySelector(sel); };
  var cat = $("[data-card-cat]");
  var q = $("[data-card-q]");
  var answer = $("[data-card-answer]");
  var reveal = $("[data-reveal]");
  var know = $("[data-know]");
  var timerEl = $("[data-timer]");
  var timerBtn = $("[data-timer-start]");
  var score = $("[data-score]");
  var topic = "all";
  var deck = [];
  var current = null;
  var timer = 0;
  var left = 120;

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  // Questions not yet ticked come first, so practice goes where it's needed
  function buildDeck() {
    var known = load();
    var pool = questions.filter(function (x) { return topic === "all" || x.cat === topic; });
    var open = shuffle(pool.filter(function (x) { return known.indexOf(x.id) < 0; }));
    var done = shuffle(pool.filter(function (x) { return known.indexOf(x.id) >= 0; }));
    deck = open.concat(done);
  }

  function clock() {
    var m = Math.floor(left / 60);
    var s = left % 60;
    timerEl.textContent = m + ":" + (s < 10 ? "0" : "") + s;
  }

  function stopTimer() {
    window.clearInterval(timer);
    timer = 0;
    timerBtn.textContent = "Start 2-minute timer";
    box.classList.remove("is-timing");
  }

  function show(item) {
    current = item;
    stopTimer();
    left = 120;
    clock();
    timerEl.classList.remove("is-up");
    cat.textContent = labels[item.cat] || "";
    q.textContent = item.q;
    $("[data-card-testing]").textContent = item.testing;
    $("[data-card-how]").textContent = item.how;
    $("[data-card-example]").textContent = item.example;
    answer.hidden = true;
    reveal.textContent = "Show how to answer";
    know.checked = load().indexOf(item.id) >= 0;
    var card = $("[data-card]");
    card.classList.remove("is-new");
    void card.offsetWidth;
    card.classList.add("is-new");
  }

  function next() {
    if (!deck.length) buildDeck();
    show(deck.shift());
  }

  function updateScore() {
    var known = load();
    var n = questions.filter(function (x) { return known.indexOf(x.id) >= 0; }).length;
    score.textContent = n ? "You can answer " + n + " of " + questions.length + " questions." + (n === questions.length ? " Ready when you are." : "") : "";
    Array.prototype.forEach.call(document.querySelectorAll("[data-q]"), function (d) {
      d.classList.toggle("is-known", known.indexOf(d.getAttribute("data-q")) >= 0);
    });
  }

  Array.prototype.forEach.call(box.querySelectorAll("[data-topic]"), function (b) {
    b.addEventListener("click", function () {
      topic = b.getAttribute("data-topic");
      Array.prototype.forEach.call(box.querySelectorAll("[data-topic]"), function (o) {
        o.setAttribute("aria-pressed", String(o === b));
      });
      buildDeck();
      next();
    });
  });

  reveal.addEventListener("click", function () {
    answer.hidden = !answer.hidden;
    reveal.textContent = answer.hidden ? "Show how to answer" : "Hide the answer";
    if (!answer.hidden) stopTimer();
  });

  $("[data-next]").addEventListener("click", next);

  know.addEventListener("change", function () {
    if (!current) return;
    var list = load();
    var at = list.indexOf(current.id);
    if (know.checked && at < 0) list.push(current.id);
    if (!know.checked && at >= 0) list.splice(at, 1);
    save(list);
    updateScore();
  });

  timerBtn.addEventListener("click", function () {
    if (timer) { stopTimer(); return; }
    if (left <= 0) { left = 120; timerEl.classList.remove("is-up"); }
    timerBtn.textContent = "Pause";
    box.classList.add("is-timing");
    timer = window.setInterval(function () {
      left--;
      clock();
      if (left <= 0) {
        stopTimer();
        timerEl.classList.add("is-up");
        timerEl.textContent = "Time";
        timerBtn.textContent = "Start again";
      }
    }, 1000);
  });

  box.hidden = false;
  // ?topic=role (from the BA path) starts practice on that topic
  var wanted = "";
  try { wanted = new URLSearchParams(location.search).get("topic") || ""; } catch (e) { wanted = ""; }
  var chip = wanted && box.querySelector('[data-topic="' + wanted.replace(/[^a-z-]/g, "") + '"]');
  if (chip) chip.click();
  else { buildDeck(); next(); }
  updateScore();
})();
