// Light, Dark or Auto for the site's pages (not the tools in apps/, which stay
// light). Loaded in <head> without defer, so a saved choice applies before the
// page paints. The choice is kept in this browser only (localStorage).
//
//   Auto   no data-theme on <html>: CSS follows prefers-color-scheme
//   Light  <html data-theme="light">
//   Dark   <html data-theme="dark">
//
// It also adds class "js" to <html>, for styles that only apply when
// JavaScript runs (the task picker, the reading ticks).
(function () {
  "use strict";
  var KEY = "avinashba.theme.v1";
  var root = document.documentElement;
  root.classList.add("js");

  function read() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" ? v : "auto";
    } catch (e) {
      return "auto";
    }
  }

  function apply(mode) {
    if (mode === "light" || mode === "dark") root.setAttribute("data-theme", mode);
    else root.removeAttribute("data-theme");
  }

  apply(read());

  document.addEventListener("DOMContentLoaded", function () {
    var box = document.getElementById("theme-toggle");
    if (!box) return;
    var buttons = box.querySelectorAll("button[data-theme-set]");
    function sync(mode) {
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].setAttribute("aria-pressed", String(buttons[i].getAttribute("data-theme-set") === mode));
      }
    }
    sync(read());
    box.hidden = false;
    box.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-theme-set]");
      if (!button) return;
      var mode = button.getAttribute("data-theme-set");
      try {
        if (mode === "auto") localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, mode);
      } catch (e) { /* private mode: the choice lasts for this page only */ }
      apply(mode);
      sync(mode);
    });
  });
})();
