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

  // The side panel on laptops (_layouts/post.html): contents from the
  // article's headings, the section you're in, and time left. It follows the
  // same progress as the bar below, through onRead.
  var onRead = null;
  var rail = document.querySelector("[data-post-rail]");
  if (article && rail) buildRail(rail, article);

  function buildRail(panel, el) {
    var prose = el.querySelector(".prose");
    var heads = prose ? Array.prototype.slice.call(prose.querySelectorAll("h2")) : [];
    if (!heads.length) return;
    var toc = panel.querySelector("[data-rail-toc]");
    var bar = panel.querySelector("[data-rail-bar]");
    var left = panel.querySelector("[data-rail-left]");
    var say = panel.querySelector("[data-rail-say]");
    var buddy = panel.querySelector(".mascot");
    var minutes = parseInt(panel.getAttribute("data-minutes"), 10) || 1;

    // Headings get an id if they have none (kramdown adds them; other
    // renderers may not)
    var links = heads.map(function (h, i) {
      if (!h.id) {
        var base = h.textContent.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "section-" + (i + 1);
        var id = base;
        var n = 2;
        while (document.getElementById(id)) id = base + "-" + n++;
        h.id = id;
      }
      var li = document.createElement("li");
      var a = document.createElement("a");
      a.href = "#" + h.id;
      a.textContent = h.textContent.trim();
      li.appendChild(a);
      toc.appendChild(li);
      return a;
    });

    Array.prototype.forEach.call(panel.querySelectorAll("[data-rail-jump]"), function (a) {
      if (!document.getElementById(a.getAttribute("href").slice(1))) a.parentNode.hidden = true;
    });

    var mood = "";
    function setMood(next, text) {
      if (mood === next) return;
      mood = next;
      if (buddy) buddy.setAttribute("class", "mascot mascot--" + next);
      if (say) say.textContent = text;
    }

    onRead = function (p) {
      var line = window.innerHeight * 0.3;
      var current = -1;
      heads.forEach(function (h, i) { if (h.getBoundingClientRect().top <= line) current = i; });
      links.forEach(function (a, i) {
        a.classList.toggle("is-past", i < current);
        if (i === current) a.setAttribute("aria-current", "location");
        else a.removeAttribute("aria-current");
      });
      if (bar) bar.style.transform = "scaleX(" + p.toFixed(4) + ")";
      var rest = Math.ceil(minutes * (1 - p));
      if (left) left.textContent = p >= 0.98 ? "Finished" : p <= 0.02 ? minutes + " min read" : rest + " min left";
      if (p >= 0.9) setMood("happy", "You made it to the end. Nice work!");
      else if (p >= 0.5) setMood("wave", "Past halfway. Keep going!");
      else setMood("think", "Reading along with you.");
    };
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
    var finished = false;
    var queued = false;
    var saveTimer = 0;

    function measure() {
      queued = false;
      var r = prose.getBoundingClientRect();
      var total = r.height - window.innerHeight * 0.6;
      var p = total > 0 ? (window.innerHeight * 0.4 - r.top) / total : 1;
      p = Math.max(0, Math.min(1, p));
      bar.style.transform = "scaleX(" + p.toFixed(4) + ")";
      if (onRead) onRead(p);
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
      if (best >= 90 && !finished) {
        finished = true;
        document.dispatchEvent(new CustomEvent("avinashba:progress"));
        nudge();
      }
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

  // "Up next" (_includes/up-next.html): articles the reader hasn't finished
  // come first, and Sticky suggests one when the reader reaches the end.
  var upNext = document.querySelector("[data-up-next]");
  var nextRead = null;
  if (upNext) {
    var progress = {};
    try { progress = JSON.parse(localStorage.getItem("avinashba.progress.v1") || "{}") || {}; } catch (e) { progress = {}; }
    var items = Array.prototype.slice.call(upNext.querySelectorAll("[data-up-url]"));
    var done = function (li) { var p = progress[li.getAttribute("data-up-url")]; return !!(p && p.p >= 90); };
    var ordered = items.filter(function (li) { return !done(li); }).concat(items.filter(done));
    ordered.forEach(function (li, i) {
      li.hidden = i >= 2;
      li.querySelector(".up-next__done").hidden = !done(li);
      li.parentNode.appendChild(li);
    });
    if (ordered.length && !done(ordered[0])) nextRead = ordered[0];
  }

  function nudge() {
    var box = document.querySelector("[data-nudge]");
    if (!box || !upNext) return;
    var key = "avinashba.nudged." + (article && article.getAttribute("data-read-url"));
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch (e) { /* no session storage */ }
    var link = box.querySelector("[data-nudge-link]");
    var target = nextRead ? nextRead.querySelector(".up-next__link") : upNext.querySelector("[data-up-game]");
    if (target) {
      link.href = target.getAttribute("href");
      link.textContent = "Up next: " + (nextRead ? target.textContent : upNext.querySelector(".up-next__game-title").textContent);
    }
    box.hidden = false;
    box.classList.add("is-in");
    var hide = function () { box.hidden = true; };
    box.querySelector("[data-nudge-close]").addEventListener("click", hide);
    window.setTimeout(hide, 12000);
    // No need for the note once the "Up next" section itself is on screen
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) { hide(); io.disconnect(); }
      });
      window.setTimeout(function () { io.observe(upNext); }, 1500);
    }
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
