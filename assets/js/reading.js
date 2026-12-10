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
