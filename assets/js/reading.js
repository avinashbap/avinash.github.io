// "Read" ticks for the reading cards on Start here. Kept in this browser only
// (localStorage "avinashba.read.v1": a list of post addresses). Nothing is
// sent anywhere.
//
// On an article (an element with data-read-url), the article is marked read.
// On Start here, each card (data-read-card="<address>") shows its tick, and
// its "Read" button turns the tick on or off. Without JavaScript the cards are
// plain numbered cards and the buttons stay hidden.
(function () {
  "use strict";
  var KEY = "avinashba.read.v1";

  function load() {
    try {
      var list = JSON.parse(localStorage.getItem(KEY) || "[]");
      return Array.isArray(list) ? list.filter(function (u) { return typeof u === "string"; }) : [];
    } catch (e) {
      return [];
    }
  }

  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* storage off: ticks last for this page only */ }
  }

  var article = document.querySelector("[data-read-url]");
  if (article) {
    var url = article.getAttribute("data-read-url");
    var list = load();
    if (url && list.indexOf(url) < 0) {
      list.push(url);
      save(list);
    }
  }

  // How far through the article: a thin bar at the top of the screen, and
  // "avinashba.progress.v1" ({ address: { p: 0-100, at } }, the 20 most
  // recent) for "Continue reading" on the home page.
  if (article) trackProgress(article);

  function trackProgress(el) {
    var PKEY = "avinashba.progress.v1";
    var prose = el.querySelector(".prose") || el;
    var bar = document.createElement("div");
    bar.className = "read-progress";
    bar.setAttribute("aria-hidden", "true");
    document.body.appendChild(bar);
    var best = 0;
    var queued = false;
    var saveTimer = 0;

    function measure() {
      queued = false;
      var r = prose.getBoundingClientRect();
      var total = r.height - window.innerHeight * 0.6;
      var p = total > 0 ? (window.innerHeight * 0.4 - r.top) / total : 1;
      p = Math.max(0, Math.min(1, p));
      bar.style.transform = "scaleX(" + p.toFixed(4) + ")";
      var pct = Math.round(p * 100);
      if (pct > best + 2 || (pct >= 90 && best < 90)) {
        best = pct;
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(save, 400);
      }
    }

    function save() {
      var url = el.getAttribute("data-read-url");
      if (!url) return;
      try {
        var all = JSON.parse(localStorage.getItem(PKEY) || "{}");
        if (!all || typeof all !== "object" || Array.isArray(all)) all = {};
        var old = all[url] && typeof all[url].p === "number" ? all[url].p : 0;
        // A reader who finished keeps "finished" if they come back to skim
        all[url] = { p: old >= 90 && best < 90 ? old : best, at: Date.now() };
        var keys = Object.keys(all).sort(function (a, b) { return (all[b].at || 0) - (all[a].at || 0); });
        keys.slice(20).forEach(function (k) { delete all[k]; });
        localStorage.setItem(PKEY, JSON.stringify(all));
      } catch (e) { /* storage off: no "Continue reading" */ }
    }

    function queue() {
      if (queued) return;
      queued = true;
      window.requestAnimationFrame(measure);
    }

    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    measure();
  }

  var cards = document.querySelectorAll("[data-read-card]");
  if (!cards.length) return;
  var note = document.getElementById("reading-note");
  if (note) note.hidden = false;

  function show(card, button, read) {
    card.classList.toggle("is-read", read);
    button.setAttribute("aria-pressed", String(read));
  }

  Array.prototype.forEach.call(cards, function (card) {
    var url = card.getAttribute("data-read-card");
    var button = card.querySelector(".reading-card__toggle");
    if (!button) return;
    show(card, button, load().indexOf(url) >= 0);
    button.hidden = false;
    button.addEventListener("click", function () {
      var list = load();
      var at = list.indexOf(url);
      if (at >= 0) list.splice(at, 1);
      else list.push(url);
      save(list);
      show(card, button, at < 0);
    });
  });
})();
