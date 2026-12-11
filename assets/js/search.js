// Site search, in the browser. The search page holds a list of every article,
// glossary term, template, tool and page (written by Jekyll at build time, in
// <script id="search-data">). Nothing is sent anywhere: typing only filters
// that list.
//
// Every word you type must match the start of a word in an entry, so
// "refine" finds "refinement". Matches in the title count most, then tags,
// then the description, then the article text.
//
// The same matching also serves the quick search in the header (assets/js/
// site.js), which loads the list from /search.json: window.AvinashSearch.
(function () {
  "use strict";

  var STOP = ["a", "an", "and", "are", "as", "at", "be", "by", "do", "for", "from", "how", "i", "in", "is", "it", "my", "of", "on", "or", "the", "to", "what", "when", "why", "with", "you", "your"];
  var MAX = 30;
  var timer = 0;

  function fold(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[‘’]/g, "'");
  }

  // " word word " with punctuation turned into spaces, for word-start matching
  function words(s) {
    return " " + fold(s).replace(/[^a-z0-9']+/g, " ").replace(/'/g, "") + " ";
  }

  // Article text comes from HTML, so it can hold entities such as &rsquo;.
  // DOMParser decodes them without running anything.
  var parser = null;
  function decode(s) {
    s = String(s || "");
    if (s.indexOf("&") < 0 || typeof DOMParser !== "function") return s;
    parser = parser || new DOMParser();
    return parser.parseFromString("<!doctype html><body>" + s, "text/html").body.textContent || "";
  }

  function prepare(e) {
    e.title = decode(e.title);
    e.description = decode(e.description);
    e.text = decode(e.text);
    return {
      raw: e,
      title: words(e.title),
      tags: words((e.tags || []).join(" ")),
      description: words(e.description),
      text: words(e.text)
    };
  }

  function terms(query) {
    var all = fold(query).replace(/'/g, "").split(/[^a-z0-9]+/).filter(Boolean);
    var unique = all.filter(function (t, i) { return all.indexOf(t) === i; });
    var kept = unique.filter(function (t) { return STOP.indexOf(t) < 0; });
    return kept.length ? kept : unique;
  }

  function count(field, term) {
    var n = 0;
    var needle = " " + term;
    var at = field.indexOf(needle);
    while (at >= 0 && n < 5) {
      n++;
      at = field.indexOf(needle, at + needle.length);
    }
    return n;
  }

  function score(entry, ts, needAll) {
    var total = 0;
    var matched = 0;
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      var s = count(entry.title, t) * 12 + count(entry.tags, t) * 6 + count(entry.description, t) * 4 + count(entry.text, t);
      if (s > 0) matched++;
      else if (needAll) return 0;
      total += s;
    }
    if (!matched) return 0;
    // A title that starts with the whole query goes first
    if (entry.title.indexOf(" " + ts.join(" ")) === 0) total += 20;
    return total;
  }

  function search(query) {
    var ts = terms(query);
    if (!ts.length) return { ts: ts, results: [], partial: false };
    var results = rank(ts, true);
    var partial = false;
    if (!results.length && ts.length > 1) {
      results = rank(ts, false);
      partial = results.length > 0;
    }
    return { ts: ts, results: results, partial: partial };
  }

  var entries = [];

  function rank(ts, needAll) {
    return entries
      .map(function (e, i) { return { e: e, s: score(e, ts, needAll), i: i }; })
      .filter(function (r) { return r.s > 0; })
      .sort(function (a, b) { return b.s - a.s || a.i - b.i; })
      .map(function (r) { return r.e.raw; });
  }

  // The description, or a piece of the text around the first match
  function snippet(entry, ts) {
    var d = entry.description || "";
    var folded = fold(d);
    if (!entry.text || ts.some(function (t) { return folded.indexOf(t) >= 0; })) return d;
    var text = entry.text;
    var lower = fold(text);
    for (var i = 0; i < ts.length; i++) {
      var at = lower.indexOf(ts[i]);
      if (at >= 0) {
        var start = Math.max(0, lower.lastIndexOf(" ", Math.max(0, at - 70)));
        var end = text.indexOf(" ", Math.min(text.length, at + 110));
        return (start > 0 ? "…" : "") + text.slice(start, end < 0 ? text.length : end).trim() + "…";
      }
    }
    return d;
  }

  // Appends text to el, wrapping the words that match in <mark>
  function highlight(el, text, ts) {
    var folded = fold(text);
    var marks = [];
    ts.forEach(function (t) {
      var re = new RegExp("(^|[^a-z0-9])(" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "g");
      var m;
      while ((m = re.exec(folded))) {
        var from = m.index + m[1].length;
        marks.push([from, from + t.length]);
      }
    });
    marks.sort(function (a, b) { return a[0] - b[0]; });
    var pos = 0;
    marks.forEach(function (m) {
      if (m[0] < pos) return;
      if (m[0] > pos) el.appendChild(document.createTextNode(text.slice(pos, m[0])));
      var mark = document.createElement("mark");
      mark.textContent = text.slice(m[0], m[1]);
      el.appendChild(mark);
      pos = m[1];
    });
    if (pos < text.length) el.appendChild(document.createTextNode(text.slice(pos)));
  }

  // Loads a list once; later calls keep the first one
  function use(list) {
    if (!entries.length) entries = (list || []).filter(Boolean).map(prepare);
    return entries.length;
  }

  window.AvinashSearch = { use: use, search: search, snippet: snippet, highlight: highlight };

  var data = document.getElementById("search-data");
  var input = document.getElementById("search-input");
  var form = input && input.form;
  var status = document.getElementById("search-status");
  var list = document.getElementById("search-results");
  var ideas = document.getElementById("search-ideas");
  if (!data || !input || !status || !list) return;

  try {
    use(JSON.parse(data.textContent));
  } catch (e) {
    status.textContent = "Search isn't available right now. Try the topics page instead.";
    return;
  }

  function show(query) {
    var q = query.trim();
    while (list.firstChild) list.removeChild(list.firstChild);
    if (ideas) ideas.hidden = q !== "";
    if (!q) {
      status.textContent = "";
      return;
    }
    var found = search(q);
    var results = found.results;
    var quoted = "“" + q + "”";
    if (!results.length) {
      status.textContent = "Nothing found for " + quoted + ". Try fewer or shorter words, or browse the topics.";
      if (ideas) ideas.hidden = false;
      return;
    }
    var n = results.length;
    status.textContent = (found.partial ? "No page has every word. " + n + (n === 1 ? " result has" : " results have") + " some of them, for " : n + (n === 1 ? " result" : " results") + " for ") + quoted + (n > MAX ? ". Showing the first " + MAX + "." : ".");
    results.slice(0, MAX).forEach(function (e) {
      var li = document.createElement("li");
      li.className = "search-result";
      var type = document.createElement("span");
      type.className = "search-result__type";
      type.textContent = e.type;
      var a = document.createElement("a");
      a.className = "search-result__title";
      a.href = e.url;
      highlight(a, e.title, found.ts);
      var p = document.createElement("p");
      p.className = "search-result__text";
      highlight(p, snippet(e, found.ts), found.ts);
      li.appendChild(type);
      li.appendChild(a);
      li.appendChild(p);
      list.appendChild(li);
    });
  }

  function remember(q) {
    try {
      var url = new URL(window.location.href);
      if (q.trim()) url.searchParams.set("q", q.trim());
      else url.searchParams.delete("q");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (e) { /* an old browser: the address just doesn't update */ }
  }

  input.addEventListener("input", function () {
    window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      show(input.value);
      remember(input.value);
    }, 120);
  });

  if (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      show(input.value);
      remember(input.value);
    });
  }

  var start = "";
  try { start = new URLSearchParams(window.location.search).get("q") || ""; } catch (e) { start = ""; }
  input.value = start;
  show(start);
  if (!start) input.focus();
})();
