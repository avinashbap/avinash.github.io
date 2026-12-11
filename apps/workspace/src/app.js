/*
 * The page: My workspace. Draws the safety strip, the project cards and the
 * project pack (#pack=<id>) from what src/page.js works out, and does what
 * the buttons say through AvinashWorkspace. Everything on screen is built
 * with DOM methods and textContent, never innerHTML. The pack's Markdown is
 * turned into HTML by ../shared/markdown.js (which escapes everything) and
 * then rebuilt element by element from a short list of allowed tags.
 *
 * The cards are drawn again after every change, and when another tab saves
 * something, except while a name is being edited or a delete is being
 * confirmed (they're drawn when that's done).
 */
(function () {
  "use strict";

  const W = window.AvinashWorkspace;
  const P = window.WorkspacePage;
  const MD = window.AvinashMarkdown;
  const $ = (id) => document.getElementById(id);
  const storage = W.storage();
  const protocol = window.location.protocol;
  const pageTitle = document.title;

  let editing = null;        // { id, kind: "rename" | "remove" } while a card has a form open
  let pendingRender = false; // another tab changed something while a form was open
  let renderTimer = null;
  let statusTimer = null;
  let opened = null;         // { name, parsed } the file chosen with Open a file
  let pack = null;           // the pack on screen
  let packToken = 0;
  let lastPackId = "";
  const scripts = new Map(); // src -> Promise<boolean>

  // ---------------------------------------------------------------------------
  // Helpers

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "hidden") el.hidden = true;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const c of kids.flat()) {
      if (c === null || c === undefined || c === false || c === "") continue;
      el.append(c);
    }
    return el;
  }

  // Button text with the project's name after it for screen readers, so a
  // list of buttons says which project each one is for.
  function named(text, more) {
    return [text, h("span", { class: "visually-hidden" }, more)];
  }

  function button(text, attrs) {
    return h("button", { type: "button", ...attrs }, text);
  }

  function say(text, tone) {
    const el = $("status");
    clearTimeout(statusTimer);
    el.textContent = "";
    el.className = `status${tone ? ` status--${tone}` : ""}`;
    // A moment later, so screen readers announce a message that replaced another.
    setTimeout(() => {
      el.textContent = text;
    }, 30);
    statusTimer = setTimeout(() => {
      el.textContent = "";
      el.className = "status";
    }, tone === "warn" ? 12000 : 8000);
  }

  function focusId(id) {
    const el = id && $(id);
    if (el) el.focus();
    return Boolean(el);
  }

  function download(name, text, type) {
    const blob = new Blob([text], { type });
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function toolLink(toolId, projectId, text, cls) {
    return h("a", { href: P.toolHref(toolId, projectId, protocol), class: cls || null }, text);
  }

  // A tool or stage icon from ../shared/icons.js, or nothing if it didn't load.
  function icon(id, size) {
    return (window.AvinashIcons && window.AvinashIcons.make(id, size)) || null;
  }

  // ---------------------------------------------------------------------------
  // Start

  if (!storage) {
    $("blocked").hidden = false;
    $("home").hidden = true;
    $("pack").hidden = true;
    return;
  }

  route();
  window.addEventListener("hashchange", route);
  window.addEventListener("storage", (e) => {
    if (!e || e.key === null || String(e.key).startsWith("avinashba.")) scheduleRender();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) scheduleRender();
  });

  function route() {
    const r = P.parseHash(window.location.hash);
    if (r.view === "pack") {
      showPack(r.id);
      return;
    }
    const wasPack = !$("pack").hidden;
    if (window.location.href.includes("#")) history.replaceState(null, "", window.location.pathname + window.location.search);
    $("pack").hidden = true;
    $("home").hidden = false;
    $("page-header").hidden = false;
    document.title = pageTitle;
    pack = null;
    packToken++;
    render();
    if (wasPack && !focusId(lastPackId ? `pack-link-${lastPackId}` : "")) focusId("projects-title");
  }

  function scheduleRender() {
    if (!$("pack").hidden) return;
    if (editing) {
      pendingRender = true;
      return;
    }
    clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      const active = document.activeElement && document.activeElement.id;
      render();
      if (active) focusId(active);
    }, 150);
  }

  // ---------------------------------------------------------------------------
  // The safety strip

  function renderSafety() {
    const u = P.usageLine(W.usage(storage).bytes);
    $("usage-text").textContent = u.text;
    $("usage-meter").value = u.share;
    const warn = $("usage-warn");
    warn.hidden = u.level === "ok";
    warn.textContent = u.level === "full"
      ? "Almost full. Download everything, then delete projects you've finished with, or the tools may not be able to save."
      : "Getting full. Download everything now and then, and delete projects you've finished with.";
    const index = W.readIndex(storage);
    $("backup-text").textContent = index.backupAt ? W.shortDate(index.backupAt) : "never";
    renderPersist();
  }

  function renderPersist() {
    const st = navigator.storage;
    const text = $("persist-text");
    const btn = $("persist");
    if (!st || typeof st.persisted !== "function") {
      text.textContent = "This browser doesn't say. Download everything now and then to be safe.";
      btn.hidden = true;
      return;
    }
    st.persisted().then((yes) => {
      text.textContent = yes
        ? "Yes. This browser has agreed not to clear your work to free up space."
        : "Not promised. A browser can clear saved work when it's short of space, or after a long time without a visit.";
      btn.hidden = Boolean(yes) || typeof st.persist !== "function";
    }, () => {
      text.textContent = "This browser doesn't say. Download everything now and then to be safe.";
      btn.hidden = true;
    });
  }

  $("persist").addEventListener("click", () => {
    const st = navigator.storage;
    if (!st || typeof st.persist !== "function") return;
    st.persist().then((ok) => {
      if (ok) say("This browser agreed to keep your work.", "ok");
      else say("The browser didn't agree this time. Browsers often agree once a site is bookmarked or visited often. Download everything to be safe.", "warn");
      renderPersist();
    }, () => say("The browser didn't answer. Download everything to be safe.", "warn"));
  });

  $("download-all").addEventListener("click", () => {
    let file;
    try {
      file = W.toWorkspaceFile(storage);
    } catch (e) {
      say(e.message, "warn");
      return;
    }
    download(`my-workspace-${P.fileDate()}.json`, JSON.stringify(file), "application/json");
    renderSafety();
    say(`Downloaded ${P.plural(file.projects.length, "project")} in one file. Keep it somewhere safe: Open a file brings it back, in this browser or another.`, "ok");
  });

  // --- Open a file

  $("open-file").addEventListener("click", () => $("open-file-input").click());

  $("open-file-input").addEventListener("change", (e) => {
    const input = e.target;
    const f = input.files && input.files[0];
    input.value = "";
    if (!f) return;
    if (f.size > W.LIMITS.file) {
      showFileError(f.name, "That file is too big to open here (over 10 MB).");
      return;
    }
    f.text().then((text) => {
      let parsed;
      try {
        parsed = W.parseFile(text);
      } catch (err) {
        showFileError(f.name, err.message);
        return;
      }
      opened = { name: f.name, parsed };
      showFile();
    }, () => showFileError(f.name, "That file couldn't be read."));
  });

  function showFileError(name, message) {
    opened = null;
    $("file-title").textContent = `Open “${name}”`;
    $("file-lines").replaceChildren();
    $("file-choices").replaceChildren();
    const reason = $("file-reason");
    reason.textContent = message;
    reason.hidden = false;
    $("file-cancel").textContent = "Close";
    $("file-panel").hidden = false;
    $("file-title").focus();
  }

  function showFile() {
    const d = P.describeFile(storage, opened.parsed);
    $("file-title").textContent = `Open “${opened.name}”`;
    $("file-lines").replaceChildren(...d.lines.map((l) => h("p", null, l)));
    const reason = $("file-reason");
    reason.textContent = d.reason;
    reason.hidden = !d.reason;
    $("file-choices").replaceChildren(...d.choices.map((c, i) => h("li", { class: "choice" },
      button(c.label, { class: i === 0 ? "primary" : null, onclick: () => chooseFile(c.id), "aria-describedby": `file-choice-${i}` }),
      h("p", { class: "choice__help", id: `file-choice-${i}` }, c.help))));
    $("file-cancel").textContent = d.choices.length ? "Cancel" : "Close";
    $("file-panel").hidden = false;
    $("file-title").focus();
  }

  function closeFile(focusBack) {
    opened = null;
    $("file-panel").hidden = true;
    if (focusBack) $("open-file").focus();
  }

  function chooseFile(choice) {
    if (!opened) return;
    let r;
    try {
      r = P.openFile(storage, opened.parsed, choice);
    } catch (e) {
      say(e.message, "warn");
      return;
    }
    closeFile(false);
    render();
    say(r.message, "ok");
    if (!(r.projectIds.length === 1 && focusId(`card-${r.projectIds[0]}-name`))) focusId("projects-title");
  }

  $("file-cancel").addEventListener("click", () => closeFile(true));
  $("file-panel").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeFile(true);
    }
  });

  // ---------------------------------------------------------------------------
  // Projects

  $("new-project").addEventListener("submit", (e) => {
    e.preventDefault();
    const field = $("new-name");
    let p;
    try {
      p = W.createProject(storage, field.value);
      W.setActive(storage, p.id);
    } catch (err) {
      say(err.message, "warn");
      field.focus();
      return;
    }
    W.requestPersist();
    field.value = "";
    editing = null;
    render();
    say(`Created “${p.name}” and made it the active project. Open a tool from its card to start.`, "ok");
    focusId(`card-${p.id}-name`);
  });

  function render() {
    renderSafety();
    pendingRender = false;
    const list = P.cards(storage);
    const any = P.hasAnyWork(storage);
    const emptyOnly = !any && list.length <= 1;
    const empty = $("empty");
    empty.hidden = any;
    if (!any) empty.replaceChildren(renderEmpty(list.length ? list[0].id : W.DEFAULT_ID, emptyOnly));
    $("cards").hidden = emptyOnly;
    $("cards").replaceChildren(...(emptyOnly ? [] : list.map(renderCard)));
  }

  // Nothing saved anywhere: the four stages with their tools, and where to start.
  function renderEmpty(projectId, alone) {
    return h("div", { class: "empty-state" },
      h("h3", null, "Nothing saved yet"),
      h("p", null, alone
        ? "Your work shows up here as soon as you use a tool: each one saves as you go, in this browser. "
        : "None of your projects has any work in it yet. Each tool saves as you go, in this browser. ",
      "Not sure where to start? Begin with Discover: map who's involved with ",
      toolLink("stakeholder-map", projectId, "Stakeholder Map"),
      ", or turn meeting notes into stories with ",
      toolLink("notes-to-stories", projectId, "Notes to Stories"),
      ". If you already have stories, check them with ",
      toolLink("story-checker", projectId, "Story Checker"),
      "."),
      h("div", { class: "stages" }, ...W.STAGES.map((s) => h("section", { class: "stage", "aria-labelledby": `empty-${s.id}` },
        h("h4", { id: `empty-${s.id}`, class: "stage__title" }, icon(s.id, 20), s.label),
        h("p", { class: "stage__hint" }, s.hint),
        h("ul", { class: "stage__tools" }, ...W.TOOLS.filter((t) => t.stage === s.id).map((t) => h("li", null, withIcon(toolLink(t.id, projectId, t.name), t.id, 18))))))));
  }

  function renderCard(c) {
    const base = `card-${c.id}`;
    const isEditing = editing && editing.id === c.id;
    const head = isEditing && editing.kind === "rename" ? renameForm(c) : h("div", { class: "project__title" },
      h("h3", { id: `${base}-name`, class: "project__name", tabindex: "-1" }, c.name),
      c.active ? h("span", { class: "badge" }, "Active") : null,
      button(named("Rename", ` “${c.name}”`), { class: "link-button", id: `${base}-rename`, onclick: () => openEdit(c.id, "rename") }),
      c.active ? null : button(named("Make active", `: “${c.name}”`), { class: "small", id: `${base}-activate`, onclick: () => makeActive(c) }));

    const stages = h("div", { class: "stages" }, ...c.stages.map((s) => renderStage(c, s)));

    const suggested = c.suggested ? h("p", { class: "suggested" },
      h("strong", null, "Suggested next: "),
      `${c.suggested.label}. ${c.suggested.hint}.`,
      c.suggested.tool ? [" Try ", toolLink(c.suggested.tool.id, c.id, c.suggested.tool.name), "."] : null) : null;

    const actions = h("div", { class: "toolbar project__actions" },
      button(named("Download project file", ` for “${c.name}”`), { id: `${base}-download`, onclick: () => downloadProject(c) }),
      h("a", { class: "button", href: `#pack=${c.id}`, id: `pack-link-${c.id}` }, named("Project pack", ` for “${c.name}”`)),
      button(c.isDefault ? `Clear “${c.name}”` : named("Delete project", ` “${c.name}”`), {
        class: "danger",
        id: `${base}-remove`,
        onclick: () => openEdit(c.id, "remove"),
      }));

    const confirm = isEditing && editing.kind === "remove" ? h("div", {
      class: "confirm",
      role: "group",
      "aria-labelledby": `${base}-confirm-text`,
      onkeydown: (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          closeEdit(`${base}-remove`);
        }
      },
    },
      h("p", { id: `${base}-confirm-text`, tabindex: "-1" }, P.removeText(c)),
      h("div", { class: "toolbar" },
        button(c.isDefault ? `Clear “${c.name}”` : `Delete “${c.name}”`, { class: "danger-solid", id: `${base}-confirm`, onclick: () => remove(c) }),
        button("Cancel", { id: `${base}-cancel`, onclick: () => closeEdit(`${base}-remove`) }))) : null;

    return h("article", { class: `project${c.active ? " project--active" : ""}`, id: base, "aria-labelledby": `${base}-name` },
      head,
      h("p", { class: "project__meta" }, P.cardMeta(c)),
      stages,
      suggested,
      actions,
      confirm);
  }

  function renderStage(c, s) {
    const id = `card-${c.id}-${s.id}`;
    return h("section", { class: `stage${s.hasWork ? " stage--work" : ""}`, "aria-labelledby": id },
      h("h4", { id, class: "stage__title" }, icon(s.id, 20), s.label),
      h("p", { class: "stage__hint" }, s.hint),
      s.work.length ? h("ul", { class: "stage__work" }, ...s.work.map((w) => renderWork(c, w))) : null,
      s.notStarted.length ? h("p", { class: "stage__todo" },
        s.work.length ? "Not started: " : "Not started yet: ",
        ...s.notStarted.flatMap((t, i) => [i ? ", " : "", toolLink(t.id, c.id, t.name)])) : null);
  }

  function workToolLink(w, c) {
    return withIcon(toolLink(w.id, c.id, w.name, "work__tool"), w.id, 18);
  }

  function withIcon(link, id, size) {
    const svg = icon(id, size);
    if (svg) link.prepend(svg);
    return link;
  }

  function renderWork(c, w) {
    const meta = [];
    if (!w.hasWork) meta.push("No work saved");
    else if (w.updated) meta.push(`Updated ${W.shortDate(w.updated)}`);
    if (w.openComments) meta.push(P.plural(w.openComments, "open comment"));
    else if (w.comments) meta.push(`${P.plural(w.comments, "comment")}, all resolved`);
    if (w.from) meta.push(`Came from ${w.from.name}`);
    return h("li", { class: "work" },
      workToolLink(w, c),
      w.title ? h("span", { class: "work__title" }, w.title) : null,
      w.summary ? h("span", { class: "work__summary" }, w.summary) : null,
      meta.length ? h("span", { class: "work__meta" }, meta.join(" · ")) : null);
  }

  function renameForm(c) {
    const base = `card-${c.id}`;
    const input = h("input", { type: "text", id: `${base}-rename-input`, maxlength: "80", autocomplete: "off", value: c.name });
    return h("form", {
      class: "rename",
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        rename(c, input.value);
      },
      onkeydown: (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          closeEdit(`${base}-rename`);
        }
      },
    },
    h("label", { for: `${base}-rename-input` }, "Project name"),
    input,
    h("button", { type: "submit", class: "primary" }, "Save name"),
    button("Cancel", { onclick: () => closeEdit(`${base}-rename`) }));
  }

  function openEdit(id, kind) {
    editing = { id, kind };
    render();
    if (kind === "rename") {
      const input = $(`card-${id}-rename-input`);
      if (input) {
        input.focus();
        input.select();
      }
    } else {
      focusId(`card-${id}-confirm-text`);
    }
  }

  function closeEdit(focusTo) {
    editing = null;
    render();
    focusId(focusTo);
  }

  function rename(c, value) {
    let p;
    try {
      p = W.renameProject(storage, c.id, value);
    } catch (e) {
      say(e.message, "warn");
      focusId(`card-${c.id}-rename-input`);
      return;
    }
    editing = null;
    render();
    say(p.name === c.name ? "The name stays the same." : `Renamed to “${p.name}”.`, "ok");
    focusId(`card-${c.id}-rename`);
  }

  function makeActive(c) {
    if (!W.setActive(storage, c.id)) {
      say("That project isn't in this browser any more.", "warn");
      render();
      return;
    }
    render();
    say(`“${c.name}” is the active project now. Tools you open from anywhere else start in it. Pages already open stay where they are.`, "ok");
    focusId(`card-${c.id}-name`);
  }

  function remove(c) {
    try {
      if (c.isDefault) W.clearProject(storage, c.id);
      else W.deleteProject(storage, c.id);
    } catch (e) {
      say(e.message, "warn");
      return;
    }
    editing = null;
    render();
    if (c.isDefault) {
      say(`Cleared “${c.name}”. It's empty now.`, "ok");
      if (!focusId(`card-${c.id}-name`)) focusId("projects-title");
    } else {
      say(`Deleted “${c.name}”.`, "ok");
      focusId("projects-title");
    }
  }

  function downloadProject(c) {
    let file;
    try {
      file = W.toProjectFile(storage, c.id);
    } catch (e) {
      say(e.message, "warn");
      return;
    }
    if (!Object.keys(file.tools).length) {
      say(`There's nothing saved in “${c.name}” yet.`, "warn");
      return;
    }
    download(`${P.slug(c.name) || "project"}-project.json`, JSON.stringify(file), "application/json");
    say("Downloaded the project file. Anyone you send it to can open it on My workspace.", "ok");
  }

  // ---------------------------------------------------------------------------
  // The project pack

  function loadScript(src) {
    if (scripts.has(src)) return scripts.get(src);
    const done = new Promise((resolve) => {
      const el = document.createElement("script");
      const timer = setTimeout(() => resolve(false), 15000);
      el.async = false;
      el.onload = () => {
        clearTimeout(timer);
        resolve(true);
      };
      el.onerror = () => {
        clearTimeout(timer);
        resolve(false);
      };
      el.src = src;
      document.body.append(el);
    });
    scripts.set(src, done);
    return done;
  }

  function showPack(id) {
    const token = ++packToken;
    lastPackId = id;
    editing = null;
    closeFile(false);
    $("home").hidden = true;
    $("page-header").hidden = true;
    $("pack").hidden = false;
    const doc = $("pack-doc");
    const project = W.readIndex(storage).projects.find((p) => p.id === id);
    if (!project) {
      pack = null;
      document.title = `Project pack – ${pageTitle}`;
      doc.replaceChildren(h("h1", { id: "pack-title", tabindex: "-1" }, "Project pack"),
        h("p", null, "That project isn't in this browser. It may have been deleted, or the link is from another computer."));
      setPackTools(false);
      $("pack-title").focus();
      return;
    }
    document.title = `Project pack: ${project.name} – My workspace`;
    doc.replaceChildren(h("h1", { id: "pack-title", tabindex: "-1" }, project.name), h("p", { class: "pack__loading" }, "Putting the pack together…"));
    setPackTools(false);
    $("pack-title").focus();
    const entries = P.packEntries(storage, id);
    Promise.all(P.packScripts(entries).map(loadScript)).then(() => {
      if (token !== packToken) return;
      pack = P.buildPack(project, entries, (name) => window[name]);
      renderPack(pack);
      setPackTools(true);
      $("pack-title").focus();
    });
  }

  function setPackTools(on) {
    for (const id of ["pack-print", "pack-copy", "pack-download"]) $(id).disabled = !on;
  }

  function renderPack(p) {
    const doc = $("pack-doc");
    const missing = p.sections.filter((s) => !s.ok).length;
    const intro = p.sections.length
      ? `${P.plural(p.sections.length, "tool")} with work${missing ? `, ${missing} without a summary yet` : ""}.`
      : "";
    const parts = [
      h("header", { class: "pack__head" },
        h("p", { class: "pack__kicker" }, "Project pack"),
        h("h1", { id: "pack-title", tabindex: "-1" }, p.name),
        h("p", { class: "pack__date" }, `${p.date}. ${intro}`.trim())),
    ];
    if (!p.sections.length) {
      parts.push(h("p", null, `Nothing is saved in “${p.name}” yet, so there's nothing to put in the pack. Open a tool from the project's card and its work will show here.`));
    } else {
      parts.push(h("nav", { class: "pack__contents", "aria-labelledby": "pack-contents-title" },
        h("h2", { id: "pack-contents-title" }, "In this pack"),
        h("ol", null, ...p.sections.map((s) => h("li", null, P.sectionHeading(s), s.ok ? null : h("span", { class: "pack__muted" }, " (no summary yet)"))))));
      for (const s of p.sections) parts.push(renderSection(p, s));
    }
    doc.replaceChildren(...parts);
  }

  function renderSection(p, s) {
    const id = `pack-${s.id}`;
    const body = [];
    if (s.ok) {
      if (s.markdown.trim()) body.push(h("div", { class: "md" }, markdownNodes(s.markdown)));
      if (s.svg) body.push(h("figure", { class: "pack__figure" }, h("img", { src: P.svgDataUrl(s.svg), alt: `Diagram from ${s.name}` })));
    } else {
      body.push(h("p", { class: "pack__none" }, "No summary yet. ", toolLink(s.id, p.id, `Open ${s.name}`), " to see this work."));
    }
    return h("section", { class: "pack__section", "aria-labelledby": id },
      h("p", { class: "pack__stage" }, s.stageLabel),
      h("h2", { id }, P.sectionHeading(s)),
      ...body);
  }

  // The tools' Markdown as page elements. toHtml escapes everything; the
  // result is then rebuilt from a short list of tags (anything else keeps
  // only its text) so nothing but plain formatting reaches the page.
  const ALLOWED = new Set(["H3", "H4", "H5", "H6", "P", "BR", "HR", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "STRONG", "EM", "CODE", "PRE", "BLOCKQUOTE"]);

  function markdownNodes(md) {
    const frag = document.createDocumentFragment();
    let parsed;
    try {
      parsed = new DOMParser().parseFromString(`<!doctype html><body>${MD.toHtml(md)}`, "text/html");
    } catch (e) {
      frag.append(h("pre", null, md));
      return frag;
    }
    copyChildren(parsed.body, frag);
    return frag;
  }

  function copyChildren(from, to) {
    for (const n of Array.from(from.childNodes)) {
      if (n.nodeType === 3) {
        to.append(document.createTextNode(n.data));
      } else if (n.nodeType === 1 && ALLOWED.has(n.tagName)) {
        const el = document.createElement(n.tagName.toLowerCase());
        const start = n.getAttribute("start");
        if (n.tagName === "OL" && start && /^\d{1,9}$/.test(start)) el.setAttribute("start", start);
        const align = n.getAttribute("align");
        if ((n.tagName === "TH" || n.tagName === "TD") && align && /^(left|right|center)$/.test(align)) el.className = `md-${align}`;
        copyChildren(n, el);
        // Wide tables scroll sideways on a phone instead of widening the page.
        to.append(n.tagName === "TABLE" ? h("div", { class: "table-wrap" }, el) : el);
      } else if (n.nodeType === 1) {
        copyChildren(n, to);
      }
    }
  }

  $("pack-print").addEventListener("click", () => window.print());

  $("pack-download").addEventListener("click", () => {
    if (!pack) return;
    download(`${P.slug(pack.name) || "project"}-pack-${pack.dateIso}.md`, P.packMarkdown(pack), "text/markdown;charset=utf-8");
    say("Downloaded the pack as Markdown.", "ok");
  });

  $("pack-copy").addEventListener("click", () => {
    if (!pack) return;
    const html = P.clipboardHtml(pack, MD.toHtml, MD.escapeHtml);
    const text = P.packMarkdown(pack);
    const fallback = () => {
      // Copy the pack as it's shown: the browser copies the formatting of a selection.
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents($("pack-doc"));
      sel.removeAllRanges();
      sel.addRange(range);
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch (e) {
        ok = false;
      }
      sel.removeAllRanges();
      if (ok) say("Copied. Paste it into Word, Outlook, Confluence or Teams.", "ok");
      else say("This browser didn't allow copying. Use Download Markdown, or select the pack and copy it yourself.", "warn");
    };
    if (!window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) return fallback();
    let item;
    try {
      item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      });
    } catch (e) {
      return fallback();
    }
    navigator.clipboard.write([item]).then(
      () => say("Copied with its headings and tables. Paste it into Word, Outlook, Confluence or Teams.", "ok"),
      fallback);
  });
})();
