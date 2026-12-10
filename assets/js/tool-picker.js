// The task picker on the Tools page ("What are you trying to do?").
// Without JavaScript each task is a link to its short list of tools and every
// card shows. With it, each task becomes a toggle button that shows only its
// tools: the cards, the list by stage and, dimmed, the diagram. The address
// follows the choice (/tools/#task=plan-a-release), so it can be shared, and
// a status line tells screen readers what's showing.
(function () {
  "use strict";
  var picker = document.querySelector(".task-picker");
  if (!picker) return;
  var status = document.getElementById("task-status");
  var cards = document.querySelectorAll(".tool-card[id]");
  var stages = document.querySelectorAll(".tool-stage");
  var groups = document.querySelectorAll(".tool-stages__group");
  var marked = document.querySelectorAll("[data-tool]");
  var total = cards.length;

  // Links become toggle buttons
  var buttons = [];
  Array.prototype.forEach.call(picker.querySelectorAll("a.task-chip"), function (link) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = link.className;
    button.textContent = link.textContent;
    button.setAttribute("data-task", link.getAttribute("data-task"));
    button.setAttribute("data-label", link.getAttribute("data-label"));
    button.setAttribute("data-tools", link.getAttribute("data-tools") || "");
    button.setAttribute("aria-pressed", "false");
    link.parentNode.replaceChild(button, link);
    buttons.push(button);
  });

  function show(taskId, announce) {
    var chosen = null;
    buttons.forEach(function (b) {
      var on = b.getAttribute("data-task") === (taskId || "");
      b.setAttribute("aria-pressed", String(on));
      if (on && taskId) chosen = b;
    });
    var ids = chosen ? chosen.getAttribute("data-tools").split(" ") : null;
    function wanted(id) { return !ids || ids.indexOf(id) >= 0; }

    Array.prototype.forEach.call(cards, function (card) { card.hidden = !wanted(card.id); });
    Array.prototype.forEach.call(stages, function (stage) {
      stage.hidden = !stage.querySelector(".tool-card:not([hidden])");
    });
    Array.prototype.forEach.call(marked, function (el) {
      var on = wanted(el.getAttribute("data-tool"));
      if (el.closest(".tool-index")) el.hidden = !on;
      else el.classList.toggle("is-dim", !on);
    });
    Array.prototype.forEach.call(groups, function (group) {
      group.hidden = !group.querySelector("li:not([hidden])");
    });

    if (announce !== false) {
      status.textContent = chosen
        ? "Showing " + ids.length + " tools for " + chosen.getAttribute("data-label")
        : "Showing all " + total + " tools";
    }
  }

  function fromHash() {
    var m = /^#task=([\w-]+)$/.exec(location.hash);
    var known = m && buttons.some(function (b) { return b.getAttribute("data-task") === m[1]; });
    return known ? m[1] : "";
  }

  picker.addEventListener("click", function (event) {
    var button = event.target.closest("button.task-chip");
    if (!button) return;
    var id = button.getAttribute("data-task");
    // Pressing the task that's on turns the filter off
    if (id && button.getAttribute("aria-pressed") === "true") id = "";
    show(id);
    history.replaceState(null, "", id ? "#task=" + id : location.pathname + location.search);
  });

  window.addEventListener("hashchange", function () {
    if (/^#task=/.test(location.hash)) show(fromHash());
  });

  var start = fromHash();
  show(start, Boolean(start));
})();
