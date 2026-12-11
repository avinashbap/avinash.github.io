// "Pick up where you left off" on the home page (_includes/continue.html).
// Reads only this browser's storage, written by the site itself:
//   avinashba.progress.v1   { "<article address>": { p: 0-100, at: ms } }  (reading.js)
//   avinashba.read.v1       [ "<article address>", ... ]                   (reading.js)
//   avinashba.workspace.v1  the tools' project list                        (apps/shared/workspace.js)
//   avinashba.<tool>.v1[.<project>].meta  { updated, title }               (each tool)
// Nothing is sent anywhere. The panel stays hidden when there's nothing to show.
(function () {
  "use strict";

  var panel = document.getElementById("continue");
  var list = document.getElementById("continue-list");
  var dataEl = document.getElementById("continue-data");
  if (!panel || !list || !dataEl) return;

  var data;
  try { data = JSON.parse(dataEl.textContent); } catch (e) { return; }

  function read(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || "null");
      return v === null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }

  function icon(id) {
    var own = document.querySelector('#continue-icons [data-icon="' + id + '"] svg');
    if (own) return own.cloneNode(true);
    var make = window.AvinashIcons && window.AvinashIcons.make;
    return make ? make(id, 22) : null;
  }

  function item(iconId, kicker, title, href, extra) {
    var li = document.createElement("li");
    li.className = "continue__item";
    var a = document.createElement("a");
    a.className = "continue__link";
    a.href = href;
    var ic = icon(iconId);
    if (ic) {
      var wrap = document.createElement("span");
      wrap.className = "continue__icon";
      wrap.appendChild(ic);
      a.appendChild(wrap);
    }
    var body = document.createElement("span");
    body.className = "continue__body";
    var k = document.createElement("span");
    k.className = "continue__kicker";
    k.textContent = kicker;
    var t = document.createElement("span");
    t.className = "continue__name";
    t.textContent = title;
    body.appendChild(k);
    body.appendChild(t);
    if (extra) body.appendChild(extra);
    a.appendChild(body);
    li.appendChild(a);
    list.appendChild(li);
  }

  var DAY = 24 * 60 * 60 * 1000;
  var now = Date.now();
  var posts = data.posts || [];
  var byUrl = {};
  posts.forEach(function (p) { byUrl[p.url] = p; });

  // 1. The article they were part-way through, in the last 30 days
  var progress = read("avinashba.progress.v1", {});
  var readList = read("avinashba.read.v1", []);
  if (!Array.isArray(readList)) readList = [];
  var partway = null;
  Object.keys(progress || {}).forEach(function (url) {
    var r = progress[url];
    if (!byUrl[url] || !r || typeof r.p !== "number" || typeof r.at !== "number") return;
    if (r.p < 8 || r.p >= 90 || now - r.at > 30 * DAY) return;
    if (!partway || r.at > partway.at) partway = { url: url, p: Math.round(r.p), at: r.at };
  });

  if (partway) {
    var bar = document.createElement("span");
    bar.className = "continue__bar";
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", partway.p + "% read");
    var fill = document.createElement("span");
    fill.style.width = partway.p + "%";
    bar.appendChild(fill);
    item("book", "Continue reading, " + partway.p + "% read", byUrl[partway.url].title, partway.url, bar);
  } else if (readList.length) {
    // 2. Otherwise the newest article they haven't read yet
    var next = posts.filter(function (p) {
      var r = progress && progress[p.url];
      return readList.indexOf(p.url) < 0 && !(r && r.p >= 90);
    })[0];
    if (next) item("book", "Read next", next.title, next.url);
  }

  // 3. The tools they used last, in their current project
  var index = read("avinashba.workspace.v1", null);
  var projectId = index && typeof index.active === "string" ? index.active : "default";
  var project = null;
  if (index && Array.isArray(index.projects)) {
    project = index.projects.filter(function (p) { return p && p.id === projectId; })[0] || null;
  }
  var suffix = projectId === "default" ? "" : "." + projectId;
  var used = [];
  (data.tools || []).forEach(function (t) {
    var base = "avinashba." + t.id + ".v1" + suffix;
    var raw = null;
    try { raw = localStorage.getItem(base); } catch (e) { raw = null; }
    if (raw === null || !raw.trim()) return;
    var meta = read(base + ".meta", {}) || {};
    used.push({ tool: t, updated: typeof meta.updated === "string" ? meta.updated : "", title: typeof meta.title === "string" ? meta.title : "" });
  });
  used.sort(function (a, b) { return b.updated.localeCompare(a.updated); });
  used.slice(0, 3).forEach(function (u) {
    item(u.tool.id, "Your work in", u.tool.name, u.tool.url);
  });

  if (used.length) {
    var name = project && typeof project.name === "string" ? project.name : "My work";
    item("plan", "My workspace", name + ": " + used.length + (used.length === 1 ? " tool" : " tools") + " with work", data.workspace);
  }

  // 4. The BA path (/ba-path/), once started
  var path = read("avinashba.path.v1", null);
  var pathUrl = data.path || "/ba-path/";
  if (path && typeof path.pct === "number" && path.next) {
    var pbar = document.createElement("span");
    pbar.className = "continue__bar";
    pbar.setAttribute("role", "img");
    pbar.setAttribute("aria-label", path.pct + "% of the BA path done");
    var pfill = document.createElement("span");
    pfill.style.width = path.pct + "%";
    pbar.appendChild(pfill);
    item("plan", "Your BA path, " + path.pct + "% done. Next:", path.next.title, pathUrl, pbar);
    var go = document.querySelector("[data-path-go]");
    if (go) go.textContent = "Continue the path (" + path.pct + "%)";
  }

  if (list.children.length) panel.hidden = false;
})();
