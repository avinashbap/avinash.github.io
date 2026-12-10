// A stand-in tool for bar.html: it saves a made-up story map under
// AvinashWorkspace.key("story-map") and registers the project bar, so the bar
// can be checked in a browser without changing a real tool. `node --test`
// runs every file in this folder; outside a browser this one does nothing.
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.AvinashWorkspace) return;
  const W = window.AvinashWorkspace;
  const H = window.AvinashHandoff;
  const TOOL = "story-map";
  const KEY = W.key(TOOL);
  const EXAMPLE = { name: "Example map", stories: ["Search for a product", "Add it to the basket", "Pay by card"] };
  let sample = false;
  let current = null;
  const $ = (id) => document.getElementById(id);

  function items() {
    return ((current && current.stories) || []).map((s, i) => ({ id: `s${i + 1}`, label: s }));
  }

  function render(note) {
    $("fx-key").textContent = KEY;
    $("fx-project").textContent = JSON.stringify(W.project());
    $("fx-sample").textContent = sample ? "yes" : "no";
    $("fx-items").replaceChildren(...items().map((it) => {
      const li = document.createElement("li");
      li.id = `item-${it.id}`;
      li.tabIndex = -1;
      li.textContent = it.label;
      return li;
    }));
    $("fx-data").textContent = current ? JSON.stringify(current) : "(nothing)";
    if (note) $("fx-note").textContent = note;
  }

  function loadSaved() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY));
      return v && Array.isArray(v.stories) ? v : null;
    } catch (e) {
      return null;
    }
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(current));
    W.saved(TOOL, { title: current.name, summary: `${current.stories.length} stories` });
  }

  W.register(TOOL, {
    items,
    focusItem(id) {
      const el = $(`item-${id}`);
      if (el) {
        el.scrollIntoView({ block: "center" });
        el.focus();
      }
    },
    openShared(data) {
      sample = true;
      current = data;
      render("This is a shared copy. It isn't saved until you change it.");
    },
    isSample: () => sample,
    flush() {},
  });

  $("fx-edit").addEventListener("click", () => {
    const base = current || { name: "My map", stories: [] };
    current = { name: base.name === EXAMPLE.name ? "My map" : base.name, stories: base.stories.concat(`Story ${base.stories.length + 1}`) };
    sample = false;
    save();
    render("Saved.");
  });
  $("fx-example").addEventListener("click", () => {
    sample = true;
    current = EXAMPLE;
    render("This is an example.");
  });
  $("fx-back").addEventListener("click", () => {
    sample = false;
    current = loadSaved();
    render("Back to your work.");
  });
  $("fx-handoff").addEventListener("click", () => {
    localStorage.setItem(H.KEY, JSON.stringify(H.make({ from: "notes-to-stories", to: TOOL, format: "lines", text: "Story from the notes" })));
    history.replaceState(null, "", "#from=notes-to-stories");
    location.reload();
  });

  (async function start() {
    if (W.hasShare()) {
      const s = await W.receiveShare(TOOL);
      if (s) {
        sample = true;
        current = s.data;
        render("This is a shared copy. It isn't saved until you change it.");
        return;
      }
    }
    const incoming = H.receive(TOOL);
    if (incoming) {
      const saved = loadSaved() || { name: "My map", stories: [] };
      current = { name: saved.name, stories: saved.stories.concat(incoming.text) };
      sample = false;
      save();
      render("Brought in 1 story from Notes to Stories.");
      return;
    }
    current = loadSaved();
    sample = !current;
    if (!current) current = EXAMPLE;
    render(sample ? "This is an example." : "Restored your work.");
  })();
})();
