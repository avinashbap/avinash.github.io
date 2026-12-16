// Small touches on every page. Everything stays in this browser; nothing is
// sent anywhere.
//
//  0. The menu on phones, tablets and small laptops: below 72rem the
//     header's links fold into a Menu button.
//  1. "New" and "Updated" badges: elements with data-new="YYYY-MM-DD" get a
//     badge when that date is after the visitor's previous visit
//     (avinashba.visit.v1 { prev, last }; a visit ends after 30 minutes away).
//     First-time visitors see none.
//  2. data-until="YYYY-MM-DD": hidden from that day on ("Coming" items).
//  3. Sticky's tips (_includes/sticky-tips.html): turn every few seconds.
//  4. Cards fade up as they scroll into view.
//  5. Quick search from the header's search button: results as you type,
//     from /search.json, matched by assets/js/search.js (loaded on first use).
//  6. Stickers: earned from what the site keeps in this browser, with a
//     short message from Sticky when a new one is earned.
//  7. Three easter eggs, for the curious.
// Motion (3, 4 and the diagrams in 4b) stays off when the device asks for
// reduced motion.
(function () {
  "use strict";

  var doc = document.documentElement;
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function today() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  // --- 0. The menu on phones and tablets (_includes/header.html) -----------
  // Escape, a click outside the header or a wider window closes it. Without
  // JavaScript every link shows, as before.
  (function () {
    var header = document.querySelector("[data-site-header]");
    var button = header && header.querySelector("[data-menu-button]");
    var panel = document.getElementById("site-menu");
    if (!button || !panel || !window.matchMedia) return;
    var label = button.querySelector("[data-menu-label]");
    var small = window.matchMedia("(max-width: 71.99rem)");
    header.classList.add("has-menu");
    button.hidden = false;

    function setOpen(open, focusButton) {
      header.classList.toggle("is-open", open);
      button.setAttribute("aria-expanded", open ? "true" : "false");
      if (label) label.textContent = open ? "Close" : "Menu";
      if (open) {
        var first = panel.querySelector("a");
        if (first) first.focus();
      } else if (focusButton) {
        button.focus();
      }
    }

    button.addEventListener("click", function () {
      setOpen(!header.classList.contains("is-open"), false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && header.classList.contains("is-open")) setOpen(false, true);
    });
    document.addEventListener("click", function (e) {
      if (header.classList.contains("is-open") && !header.contains(e.target)) setOpen(false, false);
    });
    var wider = function () { if (!small.matches && header.classList.contains("is-open")) setOpen(false, false); };
    if (small.addEventListener) small.addEventListener("change", wider);
    else if (small.addListener) small.addListener(wider);
  })();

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

  // --- 4b. Diagrams that build as you scroll (_includes/scroll-diagram.html)
  // Each step appears, and its bar grows, as it reaches the middle of the
  // screen. Without JavaScript, or with reduced motion, the whole diagram
  // simply shows.
  if (!still && "IntersectionObserver" in window) {
    Array.prototype.forEach.call(document.querySelectorAll("[data-flow]"), function (flow) {
      var steps = flow.querySelectorAll(".flow__step, .flow__end");
      flow.classList.add("flow--build");
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        });
      }, { rootMargin: "0px 0px -35% 0px" });
      Array.prototype.forEach.call(steps, function (s) { io.observe(s); });
    });
  }

  // --- 6. Stickers (/play/stickers/) -----------------------------------------
  // Earned from what the site already keeps in this browser. The names come
  // from _data/stickers.yml, through the footer (#fun-data).
  var FUN = "avinashba.fun.v1";       // { paths: [...], eggs: { poke, name, konami } }
  var STICKERS = "avinashba.stickers.v1"; // { id: "YYYY-MM-DD" }
  var funData = {};
  try { funData = JSON.parse(document.getElementById("fun-data").textContent) || {}; } catch (e) { funData = {}; }

  function readJSON(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return v === null || typeof v !== "object" ? fallback : v;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage off */ }
  }

  var fun = readJSON(FUN, {});
  if (!Array.isArray(fun.paths)) fun.paths = [];
  if (!fun.eggs || typeof fun.eggs !== "object") fun.eggs = {};
  var here = window.location.pathname.replace(/index\.html$/, "");
  if (fun.paths.indexOf(here) < 0) {
    fun.paths.push(here);
    if (fun.paths.length > 200) fun.paths = fun.paths.slice(-200);
    writeJSON(FUN, fun);
  }

  function facts() {
    var f = {};
    var progress = readJSON("avinashba.progress.v1", {});
    f.finished = Object.keys(progress).filter(function (k) { return progress[k] && progress[k].p >= 90; }).length;
    var play = readJSON("avinashba.play.v1", {});
    f.play = play;
    f.quizzes = Array.isArray(play.quizzes) ? play.quizzes.length : 0;
    var daily = readJSON("avinashba.daily.v1", {});
    f.dailyDays = daily.days ? Object.keys(daily.days).length : 0;
    f.dailyBest = Number(daily.best) || 0;
    var charter = readJSON("avinashba.charter.v1", {});
    f.charter = ["now", "why", "goal", "pitch", "project", "success"].some(function (k) { return charter[k] && String(charter[k]).trim(); });
    var path = readJSON("avinashba.path.v1", {});
    f.missions = Number(path.missions) || 0;
    var known = [];
    try { known = JSON.parse(localStorage.getItem("avinashba.interview.v1") || "[]"); } catch (e) { known = []; }
    f.interview = Array.isArray(known) ? known.length : 0;
    var tools = Array.isArray(funData.tools) ? funData.tools : [];
    var used = {};
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var m = /^avinashba\.([a-z0-9-]+)\.v1/.exec(localStorage.key(i) || "");
        if (m && tools.indexOf(m[1]) >= 0) used[m[1]] = true;
      }
    } catch (e) { /* storage off */ }
    f.tools = Object.keys(used).length;
    return f;
  }

  var RULES = {
    "first-steps": function (f) { return fun.paths.length >= 3; },
    "explorer": function (f) { return fun.paths.length >= 15; },
    "bookworm": function (f) { return f.finished >= 1; },
    "scholar": function (f) { return f.finished >= 3; },
    "quiz-whiz": function (f) { return f.quizzes >= 3; },
    "vague-hunter": function (f) { return !!f.play.hunt; },
    "day-one": function (f) { return f.dailyDays >= 1; },
    "on-a-roll": function (f) { return f.dailyBest >= 3; },
    "week-of-wins": function (f) { return f.dailyBest >= 7; },
    "inbox-zero": function (f) { return !!f.play.inbox; },
    "prioritiser": function (f) { return !!f.play.moscow; },
    "root-finder": function (f) { return !!f.play.whys; },
    "detour-spotter": function (f) { return !!f.play.detours; },
    "bingo": function (f) { return !!f.play.bingo; },
    "know-yourself": function (f) { return !!f.play.type; },
    "comic-fan": function (f) { return !!f.play.comic; },
    "toolsmith": function (f) { return f.tools >= 3; },
    "chartered": function (f) { return f.charter; },
    "mission-done": function (f) { return f.missions >= 1; },
    "interview-ready": function (f) { return f.interview >= 10; },
    "secret-handshake": function () { return !!fun.eggs.poke; },
    "peekaboo": function () { return !!fun.eggs.name; },
    "approved": function () { return !!fun.eggs.konami; }
  };

  function checkStickers() {
    var names = funData.stickers || {};
    var earned = readJSON(STICKERS, {});
    var f = facts();
    var fresh = [];
    Object.keys(RULES).forEach(function (id) {
      if (earned[id] || !names[id]) return;
      var ok = false;
      try { ok = RULES[id](f); } catch (e) { ok = false; }
      if (ok) {
        earned[id] = today();
        fresh.push(names[id]);
      }
    });
    if (!fresh.length) return;
    writeJSON(STICKERS, earned);
    var bang = function (t) { return /!$/.test(t) ? t : t + "!"; };
    var text = fresh.length === 1
      ? "New sticker: " + bang(fresh[0])
      : fresh.length + " new stickers: " + fresh.slice(0, -1).join(", ") + " and " + bang(fresh[fresh.length - 1]);
    toast(text, { href: funData.book, label: "Open your sticker book" });
    document.dispatchEvent(new CustomEvent("avinashba:stickers"));
  }

  // A small message from Sticky at the bottom of the screen
  var toastBox = null;
  var toastTimer = 0;
  function sticky(size, mood) {
    var tpl = document.getElementById("sticky-template");
    if (!tpl || !tpl.content) return null;
    var svg = tpl.content.firstElementChild.cloneNode(true);
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("class", "mascot mascot--" + (mood || "wave"));
    return svg;
  }
  function toast(text, link) {
    if (!toastBox) {
      toastBox = document.createElement("div");
      toastBox.className = "fun-toast";
      toastBox.setAttribute("role", "status");
      toastBox.setAttribute("aria-live", "polite");
      document.body.appendChild(toastBox);
    }
    while (toastBox.firstChild) toastBox.removeChild(toastBox.firstChild);
    var buddy = sticky(52, "happy");
    if (buddy) {
      if (!still) buddy.classList.add("mascot--hop");
      toastBox.appendChild(buddy);
    }
    var body = document.createElement("div");
    body.className = "fun-toast__body";
    var p = document.createElement("p");
    p.className = "fun-toast__text";
    p.textContent = text;
    body.appendChild(p);
    if (link && link.href) {
      var a = document.createElement("a");
      a.className = "fun-toast__link";
      a.href = link.href;
      a.textContent = link.label;
      body.appendChild(a);
    }
    toastBox.appendChild(body);
    var close = document.createElement("button");
    close.type = "button";
    close.className = "fun-toast__close";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    close.addEventListener("click", function () { toastBox.hidden = true; });
    toastBox.appendChild(close);
    toastBox.hidden = false;
    toastBox.classList.remove("is-in");
    void toastBox.offsetWidth;
    toastBox.classList.add("is-in");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastBox.hidden = true; }, 8000);
  }

  // Games, the path, interview prep and the articles say when something changes
  document.addEventListener("avinashba:progress", function () { window.setTimeout(checkStickers, 300); });
  window.setTimeout(checkStickers, 1200);

  // --- 7. Easter eggs ----------------------------------------------------------
  function found(egg) {
    if (fun.eggs[egg]) return false;
    fun.eggs[egg] = true;
    writeJSON(FUN, fun);
    return true;
  }

  // a. Poke Sticky five times
  var SECRETS = [
    "When a meeting goes in circles, ask: “What would we need to know to decide today?”",
    "Write the acceptance criteria before you polish the story title. The title gets easier.",
    "If two people use the same word differently, start a glossary. Today.",
    "One of the best requirement questions: “What happens if it doesn’t?”",
    "Read your story out loud to someone outside the team. Wherever they frown, add an example."
  ];
  var pokes = [];
  document.addEventListener("click", function (e) {
    var m = e.target && e.target.closest ? e.target.closest(".mascot") : null;
    if (!m) return;
    var now = Date.now();
    pokes = pokes.filter(function (t) { return now - t < 3000; });
    pokes.push(now);
    if (pokes.length < 5) return;
    pokes = [];
    if (!still) {
      m.classList.remove("mascot--spin");
      void m.getBoundingClientRect();
      m.classList.add("mascot--spin");
    }
    var first = found("poke");
    toast((first ? "Secret handshake! " : "") + "Sticky’s secret tip: " + SECRETS[Math.floor(Math.random() * SECRETS.length)], first ? { href: funData.book, label: "See your sticker book" } : null);
    if (first) window.setTimeout(checkStickers, 2500);
  });

  // b. Type "sticky", and Sticky peeks in from the corner
  var JOKES = [
    "Why did the BA bring a ladder? To reach the higher-level requirements.",
    "I’m not just a sticky note. I’m a requirement with feelings.",
    "How many BAs does it take to change a light bulb? Depends. What does “change” mean to you?",
    "My favourite exercise? Running workshops.",
    "I asked “why” five times. Now I know far too much."
  ];
  var typed = "";
  var peeking = false;
  function peek() {
    if (peeking) return;
    peeking = true;
    var box = document.createElement("div");
    box.className = "peek";
    box.setAttribute("role", "status");
    var bubble = document.createElement("p");
    bubble.className = "peek__bubble";
    bubble.textContent = "You called? " + JOKES[Math.floor(Math.random() * JOKES.length)];
    box.appendChild(bubble);
    var buddy = sticky(110, "wave");
    if (buddy) box.appendChild(buddy);
    document.body.appendChild(box);
    void box.offsetWidth;
    box.classList.add("is-in");
    window.setTimeout(function () {
      box.classList.remove("is-in");
      window.setTimeout(function () { box.remove(); peeking = false; }, still ? 0 : 500);
    }, 6500);
    if (found("name")) window.setTimeout(checkStickers, 7000);
  }

  // c. The old cheat code, which happens to end in B, A
  var CODE = ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a"];
  var codeAt = 0;
  function approved() {
    var stamp = document.createElement("div");
    stamp.className = "stamp";
    stamp.setAttribute("role", "status");
    stamp.textContent = "Approved";
    document.body.appendChild(stamp);
    if (!still) {
      var rain = document.createElement("div");
      rain.className = "confetti";
      rain.setAttribute("aria-hidden", "true");
      for (var i = 0; i < 40; i++) {
        var bit = document.createElement("span");
        bit.style.left = Math.random() * 100 + "%";
        bit.style.setProperty("--d", (0.6 + Math.random() * 1.4).toFixed(2) + "s");
        bit.style.setProperty("--r", Math.round(Math.random() * 720 - 360) + "deg");
        rain.appendChild(bit);
      }
      document.body.appendChild(rain);
      window.setTimeout(function () { rain.remove(); }, 2600);
    }
    window.setTimeout(function () { stamp.classList.add("is-out"); }, 1800);
    window.setTimeout(function () { stamp.remove(); }, 2400);
    if (found("konami")) window.setTimeout(checkStickers, 2500);
  }

  document.addEventListener("keydown", function (e) {
    var t = e.target;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
    var key = (e.key || "").toLowerCase();
    codeAt = key === CODE[codeAt] ? codeAt + 1 : (key === CODE[0] ? 1 : 0);
    if (codeAt === CODE.length) {
      codeAt = 0;
      approved();
    }
    if (key.length === 1) {
      typed = (typed + key).slice(-6);
      if (typed === "sticky") {
        typed = "";
        peek();
      }
    }
  });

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
