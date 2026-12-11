// Small touches on every page. Everything stays in this browser; nothing is
// sent anywhere.
//
//  1. "New" and "Updated" badges: elements with data-new="YYYY-MM-DD" get a
//     badge when that date is after the visitor's previous visit
//     (avinashba.visit.v1 { prev, last }; a visit ends after 30 minutes away).
//     First-time visitors see none.
//  2. data-until="YYYY-MM-DD": hidden from that day on ("Coming" items).
//  3. Sticky's tips (_includes/sticky-tips.html): turn every few seconds.
//  4. Cards fade up as they scroll into view.
//  5. Quick search from the header's search button: results as you type,
//     from /search.json, matched by assets/js/search.js (loaded on first use).
// Motion (3 and 4) stays off when the device asks for reduced motion.
(function () {
  "use strict";

  var doc = document.documentElement;
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // --- 1. Badges ---------------------------------------------------------
  var VISIT = "avinashba.visit.v1";
  var prev = null;
  try {
    var now = Date.now();
    var v = JSON.parse(localStorage.getItem(VISIT) || "null");
    if (v && typeof v.last === "number") {
      prev = now - v.last > 30 * 60 * 1000 ? v.last : (typeof v.prev === "number" ? v.prev : null);
    }
    localStorage.setItem(VISIT, JSON.stringify({ prev: prev, last: now }));
  } catch (e) { prev = null; }

  if (prev) {
    Array.prototype.forEach.call(document.querySelectorAll("[data-new]"), function (el) {
      var t = Date.parse(el.getAttribute("data-new") + "T23:59:59");
      if (!(t > prev)) return;
      var badge = document.createElement("span");
      badge.className = "new-badge";
      badge.textContent = el.getAttribute("data-new-label") || "New";
      el.appendChild(document.createTextNode(" "));
      el.appendChild(badge);
    });
  }

  // --- 2. Coming items -----------------------------------------------------
  var day = today();
  Array.prototype.forEach.call(document.querySelectorAll("[data-until]"), function (el) {
    if (el.getAttribute("data-until") <= day) el.hidden = true;
  });

  // --- 3. Sticky's tips ----------------------------------------------------
  Array.prototype.forEach.call(document.querySelectorAll(".sticky-tips"), function (box) {
    var text = box.querySelector("[data-tip-text]");
    var dataEl = box.querySelector("[data-tips]");
    var tips = [];
    try { tips = JSON.parse(dataEl.textContent) || []; } catch (e) { tips = []; }
    if (!text || tips.length < 2) return;
    var at = Math.floor(Math.random() * tips.length);
    var timer = 0;
    var buddy = box.querySelector(".mascot");
    text.textContent = tips[at];

    function next(byHand) {
      at = (at + 1) % tips.length;
      text.classList.remove("is-new");
      void text.offsetWidth;
      text.textContent = tips[at];
      text.classList.add("is-new");
      if (byHand && buddy) {
        buddy.classList.remove("mascot--hop");
        void buddy.getBoundingClientRect();
        buddy.classList.add("mascot--hop");
      }
    }

    function start() {
      if (still) return;
      window.clearInterval(timer);
      timer = window.setInterval(function () { next(false); }, 9000);
    }

    Array.prototype.forEach.call(box.querySelectorAll("[data-tip-next]"), function (b) {
      b.hidden = false;
      b.addEventListener("click", function () { next(true); start(); });
    });
    box.addEventListener("mouseenter", function () { window.clearInterval(timer); });
    box.addEventListener("mouseleave", start);
    box.addEventListener("focusin", function () { window.clearInterval(timer); });
    start();
  });

  // --- 3b. Quotes (_includes/quote-card.html): a random one, then the next
  Array.prototype.forEach.call(document.querySelectorAll("[data-quotes]"), function (box) {
    var list = [];
    try { list = JSON.parse(box.querySelector("[data-quote-list]").textContent) || []; } catch (e) { list = []; }
    if (!list.length) return;
    var text = box.querySelector("[data-quote-text]");
    var name = box.querySelector("[data-quote-name]");
    var role = box.querySelector("[data-quote-role]");
    var link = box.querySelector("[data-quote-link]");
    var button = box.querySelector("[data-quote-next]");
    // A shuffled order, so every quote shows once before any repeats
    var order = list.map(function (_, i) { return i; });
    for (var i = order.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = order[i]; order[i] = order[j]; order[j] = t;
    }
    var at = 0;
    function put(q, animate) {
      text.textContent = q.text;
      text.setAttribute("cite", q.url);
      name.textContent = q.name;
      role.textContent = q.role || "";
      link.textContent = q.source + (q.year ? ", " + q.year : "");
      link.href = q.url;
      if (animate && !still) {
        box.classList.remove("is-new");
        void box.offsetWidth;
        box.classList.add("is-new");
      }
    }
    put(list[order[0]], false);
    if (list.length < 2 || !button) return;
    button.hidden = false;
    button.addEventListener("click", function () {
      at = (at + 1) % order.length;
      put(list[order[at]], true);
    });
  });

  // --- 4. Fade up on scroll ------------------------------------------------
  var REVEAL = ".quote-card, .entry-tile, .home-tool, .post-list > li, .tool-card, .before-after, .next-step__item, .reading-card, .whats-new__item, .flow-strip, .play, .quiz, .mini-tool, .continue__item, .task-list, .tool-stage__title";
  if (!still && "IntersectionObserver" in window) {
    var fold = window.innerHeight;
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        e.target.classList.add("is-shown");
        seen.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    var stagger = 0;
    Array.prototype.forEach.call(document.querySelectorAll(REVEAL), function (el) {
      // Only what starts below the screen, so nothing visible blinks out
      if (el.getBoundingClientRect().top < fold) return;
      el.classList.add("reveal");
      el.style.setProperty("--reveal-delay", (stagger++ % 3) * 70 + "ms");
      seen.observe(el);
    });
  }

  // --- 5. Quick search -----------------------------------------------------
  var link = document.querySelector(".site-nav__search");
  if (!link || !window.fetch) return;
  var searchUrl = link.getAttribute("href");
  if (window.location.pathname === searchUrl) return;
  var scriptSrc = link.getAttribute("data-search-script");
  var indexUrl = link.getAttribute("data-search-index");
  if (!scriptSrc || !indexUrl) return;

  var panel = null;
  var input = null;
  var results = null;
  var status = null;
  var ready = null;
  var timer = 0;

  function load() {
    if (ready) return ready;
    ready = new Promise(function (resolve, reject) {
      if (window.AvinashSearch) return resolve();
      var s = document.createElement("script");
      s.src = scriptSrc;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    }).then(function () {
      return fetch(indexUrl).then(function (r) { return r.json(); });
    }).then(function (list) {
      window.AvinashSearch.use(list);
    });
    ready.catch(function () { ready = null; });
    return ready;
  }

  function build() {
    panel = document.createElement("div");
    panel.className = "quick-search";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Search");
    panel.hidden = true;
    var form = document.createElement("form");
    form.className = "quick-search__form";
    form.setAttribute("role", "search");
    form.action = searchUrl;
    form.method = "get";
    input = document.createElement("input");
    input.type = "search";
    input.name = "q";
    input.className = "quick-search__input";
    input.placeholder = "Search articles, terms and tools";
    input.setAttribute("aria-label", "Search articles, the glossary, templates and tools");
    input.autocomplete = "off";
    input.spellcheck = false;
    var close = document.createElement("button");
    close.type = "button";
    close.className = "quick-search__close";
    close.textContent = "Close";
    form.appendChild(input);
    form.appendChild(close);
    status = document.createElement("p");
    status.className = "quick-search__status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    results = document.createElement("ol");
    results.className = "quick-search__results";
    panel.appendChild(form);
    panel.appendChild(status);
    panel.appendChild(results);
    link.parentNode.parentNode.appendChild(panel);

    close.addEventListener("click", hide);
    input.addEventListener("input", function () {
      window.clearTimeout(timer);
      timer = window.setTimeout(render, 90);
    });
    panel.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); hide(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        var links = Array.prototype.slice.call(results.querySelectorAll("a"));
        if (!links.length) return;
        e.preventDefault();
        var i = links.indexOf(document.activeElement);
        i = e.key === "ArrowDown" ? Math.min(links.length - 1, i + 1) : i - 1;
        (i < 0 ? input : links[i]).focus();
      }
    });
    document.addEventListener("click", function (e) {
      if (!panel.hidden && !panel.contains(e.target) && !link.contains(e.target)) hide();
    });
  }

  function render() {
    var q = input.value.trim();
    while (results.firstChild) results.removeChild(results.firstChild);
    if (!q) { status.textContent = ""; return; }
    load().then(function () {
      if (input.value.trim() !== q) return;
      var found = window.AvinashSearch.search(q);
      var list = found.results.slice(0, 6);
      status.textContent = list.length ? "" : "Nothing found. Try fewer or shorter words.";
      list.forEach(function (e) {
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.className = "quick-search__result";
        a.href = e.url;
        var type = document.createElement("span");
        type.className = "quick-search__type";
        type.textContent = e.type;
        var title = document.createElement("span");
        title.className = "quick-search__title";
        window.AvinashSearch.highlight(title, e.title, found.ts);
        a.appendChild(type);
        a.appendChild(title);
        li.appendChild(a);
        results.appendChild(li);
      });
      if (found.results.length) {
        var li = document.createElement("li");
        var all = document.createElement("a");
        all.className = "quick-search__all";
        all.href = searchUrl + "?q=" + encodeURIComponent(q);
        all.textContent = "See all " + found.results.length + (found.results.length === 1 ? " result" : " results");
        li.appendChild(all);
        results.appendChild(li);
      }
    }, function () {
      status.textContent = "Quick search isn't available. Press Enter to open the search page.";
    });
  }

  function show() {
    if (!panel) build();
    panel.hidden = false;
    link.setAttribute("aria-expanded", "true");
    input.focus();
    load();
  }

  function hide() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    link.setAttribute("aria-expanded", "false");
    link.focus();
  }

  link.setAttribute("aria-expanded", "false");
  link.addEventListener("click", function (e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    if (panel && !panel.hidden) hide();
    else show();
  });

  // "/" opens search, unless someone is typing
  document.addEventListener("keydown", function (e) {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    e.preventDefault();
    show();
  });
})();
