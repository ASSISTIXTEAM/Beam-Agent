/* beam-cloud-ux-0207 — cloud page only. Desktop app does not load this. */
(function () {
  var PHONE_ENTER = "(max-width: 700px)";
  var PHONE_EXIT = "(min-width: 800px)";
  var phoneLatched = window.matchMedia("(max-width: 720px)").matches;
  var PRESET = /^(только просмотр|правки в проекте|полный доступ|умная проверка|read[- ]only|edit project|workspace[- ]write|full access|danger[- ]full[- ]access|smart review|auto review)$/i;
  var SECTION = /^(доступ|access|permissions?|sandbox|уровень доступа|permission presets?)$/i;
  var ABOUT = /^(о приложении|about)$/i;
  var MODEL = /^(auto|авто|tide|flare|pine)$/i;
  var busy = false;

  function textOf(el) {
    return String((el && (el.innerText || el.textContent)) || "").replace(/\s+/g, " ").trim();
  }

  function firstLine(el) {
    return String((el && (el.innerText || el.textContent)) || "").split("\n")[0].replace(/\s+/g, " ").trim();
  }

  function hide(el) {
    if (!el || !el.isConnected) return;
    if (el.closest && el.closest("#beam-side-limits, #beam-limits-modal, #beam-limits-panel, #beam-profile-modal")) return;
    el.setAttribute("data-beam-cloud-access", "hidden");
    el.classList.add("beam-cloud-access-hidden");
  }

  var TOOL_TITLE = /подключает поиск|uses search, editing|пакетн|batch tools|только терминал|terminal and image|плагин|plugin or custom|расширени[ея] beam|extend beam|режим, выбранный|mode chosen when|как beam agent будет|seatHint|advanced:/i;
  var TOOL_NAME = /^(авто|auto|пакетные инструменты|batch tools|минимальный|minimal|расширение beam|extend beam|standard mode|ptc mode|creator mode)$/i;
  var TOOL_MENU = /Пакетные инструменты|Batch tools|Расширение Beam|Extend Beam/;
  var ACCESS_MENU = /только просмотр|view only|edit project|правки в проекте|полный доступ|full access/i;

  function killToolMode() {
    document.querySelectorAll("[data-slot='conversation.hero.agentPreset']").forEach(function (el) {
      el.setAttribute("data-beam-cloud-toolmode", "1");
    });
    document.querySelectorAll("[data-slot='conversation.session.header.actions'] span").forEach(function (el) {
      var title = String(el.getAttribute("title") || "");
      var name = firstLine(el);
      if (TOOL_TITLE.test(title) || TOOL_NAME.test(name)) el.setAttribute("data-beam-cloud-toolmode", "1");
    });
    document.querySelectorAll("[role='menu'], [role='listbox']").forEach(function (menu) {
      if (menu.closest("#beam-side-limits, #beam-limits-modal, #beam-limits-panel, #beam-profile-modal")) return;
      var t = textOf(menu);
      if (t.length > 900 || !TOOL_MENU.test(t)) return;
      if (ACCESS_MENU.test(t) && !TOOL_MENU.test(t)) return;
      menu.setAttribute("data-beam-cloud-toolmode", "1");
    });
  }

  function killAccess() {
    var sel = [
      "[data-permission-preset]",
      "[data-beam-permission]",
      "[data-testid='permission-presets']",
      "[data-testid='permission-preset']",
      "[class*='PermissionSelect']",
      "[class*='PermissionRow']",
      "[class*='permissionPreset']",
      "[class*='permission-preset']",
      "[class*='SandboxSelect']",
      "[class*='sandboxSelect']"
    ].join(",");
    document.querySelectorAll(sel).forEach(hide);

    document.querySelectorAll("button, [role='menuitem'], [role='option'], [role='tab'], a, label").forEach(function (el) {
      if (!el.isConnected || el.getAttribute("data-beam-cloud-access") === "hidden") return;
      if (el.closest("#beam-side-limits, #beam-limits-modal, #beam-limits-panel, #beam-profile-modal, [contenteditable='true']")) return;
      var t = textOf(el);
      if (!t || t.length > 72) return;
      if (/недоступ/i.test(t)) return;
      var aria = String(el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
      var hit = PRESET.test(t) || SECTION.test(t) || ABOUT.test(t) || PRESET.test(aria) || SECTION.test(aria) || ABOUT.test(aria);
      if (!hit && t.length < 160) {
        var line = firstLine(el);
        hit = SECTION.test(line) || ABOUT.test(line);
      }
      if (!hit) return;
      var row = el.closest("button, [role='menuitem'], [role='option'], [role='tab'], li, a") || el;
      hide(row);
    });

    document.querySelectorAll("[role='menu'], [role='listbox'], [class*='popover'], [class*='Popover']").forEach(function (menu) {
      if (!menu.isConnected || menu.closest("#beam-side-limits")) return;
      var hits = 0;
      menu.querySelectorAll("button, [role='menuitem'], [role='option']").forEach(function (el) {
        if (PRESET.test(textOf(el))) hits += 1;
      });
      if (hits >= 2) hide(menu);
    });
  }

  function menuSvg() {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("data-beam-menu-fixed", "1");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("fill", "none");
    ["6", "11", "16"].forEach(function (y) {
      var r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      r.setAttribute("x", "3");
      r.setAttribute("y", y);
      r.setAttribute("width", "18");
      r.setAttribute("height", "2");
      r.setAttribute("rx", "1");
      r.setAttribute("fill", "currentColor");
      svg.appendChild(r);
    });
    return svg;
  }

  function paintMenu(btn) {
    if (!btn || !btn.isConnected) return;
    if (btn.querySelector("[data-beam-menu-fixed]")) return;
    if (btn.closest("#beam-side-limits, [data-sidebar-right-expand], [data-sidebar-right-toggle], [data-sidebar-right-open]")) return;
    var box = btn.getBoundingClientRect();
    if (box.width && box.left > 360) return;
    var svg = btn.querySelector("svg");
    var fresh = menuSvg();
    if (svg) svg.replaceWith(fresh);
    else btn.appendChild(fresh);
  }

  function fixMenu() {
    var labels = [
      "button.wtg9ga_toggle",
      "button[aria-label='Свернуть боковую панель']",
      "button[aria-label='Открыть боковую панель']",
      "button[aria-label='Collapse sidebar']",
      "button[aria-label='Expand sidebar']",
      "button[aria-label='Toggle sidebar']"
    ];
    document.querySelectorAll(labels.join(",")).forEach(paintMenu);
    document.querySelectorAll("#beam-mobile-open, [class*='header'] button, [class*='Header'] button, [class*='an3WzG_header'] button, [class*='titleRow'] button, [class*='topBar'] button").forEach(function (btn) {
      if (btn.closest("aside, [class*='wtg9ga_root'], #beam-side-limits")) return;
      var box = btn.getBoundingClientRect();
      if (!box.width || box.top > 72 || box.left > 220 || box.width > 52) return;
      var svg = btn.querySelector("svg");
      var name = svg ? (svg.getAttribute("data-cool-name") || "") : "";
      if (btn.id === "beam-mobile-open" || !svg || /window-sidebar|panel-left|menu|list/.test(name)) paintMenu(btn);
    });
  }

  function phoneNow() {
    if (!phoneLatched && window.matchMedia(PHONE_ENTER).matches) phoneLatched = true;
    else if (phoneLatched && window.matchMedia(PHONE_EXIT).matches) phoneLatched = false;
    return phoneLatched;
  }

  function layoutRail() {
    var frameEl = frame();
    var phone = phoneNow();
    document.documentElement.classList.toggle("beam-cloud-phone", phone);
    /* Width sampled during the host's grid transition passes through the
       rail/expanded gap and flips classes every frame. The collapsed
       attribute is the settled signal; skip the whole restyle while the
       frame is animating or being dragged. */
    if (frameEl && (frameEl.hasAttribute("data-animating") || frameEl.hasAttribute("data-dragging"))) return;
    var side = document.querySelector("[class*='wtg9ga_root']")
      || document.querySelector("aside")
      || document.querySelector("[class*='sidebar'][class*='root']");
    var narrow = !!(frameEl && frameEl.getAttribute("data-sidebar-collapsed") === "true");
    document.documentElement.classList.toggle("beam-rail-narrow", narrow);
    document.documentElement.classList.toggle("beam-cloud-phone-avatar", phone && narrow);

    if (side) {
      var marked = [];
      side.querySelectorAll("button").forEach(function (btn) {
        if (btn.closest("#beam-side-limits") || btn.closest("[class*='logoRow']") || btn.classList.contains("bsl-profile") || btn.classList.contains("bsl-rings") || btn.classList.contains("bsl-gear")) return;
        marked.push(btn);
      });
      marked.forEach(function (btn, i) {
        var iconish = btn.getBoundingClientRect().width > 0 && btn.getBoundingClientRect().width < 64;
        var on = phone && narrow && iconish;
        btn.classList.toggle("beam-phone-navbtn", on);
        btn.classList.toggle("beam-phone-nav-first", on && i === 0);
      });
    }

    if (!(phone && narrow) || !side) return;
    var logo = side.querySelector("[class*='logoRow']") || document.querySelector("[class*='logoRow']");
    if (!logo) return;
    var lr = logo.getBoundingClientRect();
    var sr = side.getBoundingClientRect();
    if (!sr.width) return;
    var top = Math.round(lr.bottom + 10) + "px";
    var left = Math.round(sr.left + (sr.width - 34) / 2) + "px";
    var rootStyle = document.documentElement.style;
    if (rootStyle.getPropertyValue("--beam-avatar-top").trim() !== top) rootStyle.setProperty("--beam-avatar-top", top);
    if (rootStyle.getPropertyValue("--beam-avatar-left").trim() !== left) rootStyle.setProperty("--beam-avatar-left", left);
  }

  function fixComposer() {
    if (!phoneNow()) return;
    var send = document.querySelector("button[aria-label*='Отправ' i], button[aria-label*='Send' i], [class*='sendButton']");
    if (!send) return;
    var row = send.parentElement;
    if (!row || row.id === "beam-side-limits") return;
    if (row.querySelector("[contenteditable='true'], textarea")) {
      row.style.display = "flex";
      row.style.flexWrap = "wrap";
      row.style.alignItems = "flex-end";
      row.style.alignContent = "flex-end";
      var editor = row.querySelector("[contenteditable='true'], textarea");
      var wrap = editor && editor.parentElement !== row ? editor.parentElement : editor;
      if (wrap && wrap.parentElement === row) {
        wrap.style.flex = "1 1 auto";
        wrap.style.minWidth = "0";
        wrap.style.maxHeight = "none";
      }
    }
    row.style.display = "flex";
    row.style.flexDirection = "row";
    row.style.flexWrap = row.querySelector("[contenteditable='true'], textarea") ? "wrap" : "nowrap";
    row.style.alignItems = "center";
    row.style.height = "auto";
    row.style.maxHeight = row.querySelector("[contenteditable='true'], textarea") ? "none" : "48px";
    row.style.marginTop = "auto";
    var model = null;
    var buttons = row.querySelectorAll(":scope > button, :scope > div > button");
    buttons.forEach(function (btn) {
      if (btn === send || btn.contains(send)) return;
      if (btn.id === "beam-speech-mic" || btn.getAttribute("data-beam-speech-mic")) {
        btn.style.alignSelf = "center";
        btn.style.flex = "0 0 auto";
        btn.style.marginLeft = "0";
        return;
      }
      btn.style.alignSelf = "center";
      btn.style.height = "auto";
      btn.style.maxHeight = "40px";
      btn.style.position = "relative";
      btn.style.top = "auto";
      btn.style.bottom = "auto";
      btn.style.flex = "0 0 auto";
      if (MODEL.test(textOf(btn))) model = btn;
    });
    send.style.alignSelf = "center";
    send.style.position = "relative";
    send.style.top = "auto";
    send.style.maxHeight = "40px";
    send.style.flex = "0 0 auto";
    if (!model) {
      var flat = Array.prototype.filter.call(row.querySelectorAll("button"), function (b) {
        return row.contains(b) && !b.closest("[contenteditable='true']") && b.id !== "beam-speech-mic";
      });
      var idx = flat.indexOf(send);
      if (idx > 0) model = flat[idx - 1];
    }
    if (model && model !== send) model.style.marginLeft = "auto";
    var plus = row.querySelector("svg[data-cool-name='plus'], svg[data-cool-name='plus-small']");
    var plusBtn = plus && plus.closest("button");
    if (plusBtn && row.contains(plusBtn)) {
      plusBtn.style.position = "relative";
      plusBtn.style.alignSelf = "center";
      plusBtn.style.marginLeft = "0";
      plusBtn.style.marginRight = "0";
      plusBtn.style.top = "auto";
      plusBtn.style.bottom = "auto";
      plusBtn.style.maxHeight = "40px";
    }
  }

  var RING_IDS = ["tide", "flare", "pine"];
  var RING_NAMES = { tide: "Tide", flare: "Flare", pine: "Pine" };
  var DASH_LABEL = /^[-–—−]$/;

  function quotaBag() {
    var st = window.__beamAssistixStatus || {};
    var seed = window.__beamCloudQuotaSeed || {};
    var q = st.quotas && typeof st.quotas === "object" ? st.quotas : null;
    if (!q || (!q.tide && !q.flare && !q.pine)) q = seed;
    return { st: st, q: q || {} };
  }

  function ringInfo(id, bag) {
    var q = bag.q || {};
    var row = q[id];
    if (!row || typeof row !== "object") row = {};
    var limit = Number(row.limit);
    var unlim = !!(row.unlimited || q.unlimited || bag.st.unlimited || row.label === "unlimited" || (isFinite(limit) && limit >= 2147483640));
    if (unlim) return { text: "\u221e", fill: 100 };
    var fill = row.gauge_fill != null ? Number(row.gauge_fill) : (row.remaining_pct != null ? Number(row.remaining_pct) : NaN);
    if (!isFinite(fill) && isFinite(limit) && limit > 1) {
      var used = Number(row.used) || 0;
      fill = Math.round(Math.min(100, Math.max(0, ((limit - used) / limit) * 100)));
    }
    if (!isFinite(fill)) return null;
    return { text: Math.round(fill) + "%", fill: Math.max(0, Math.min(100, fill)) };
  }

  function healRings() {
    var root = document.getElementById("beam-side-limits");
    if (!root) return;
    var signed = !!(window.__beamIronSignedIn || (window.__beamAssistixStatus && window.__beamAssistixStatus.signedIn && window.__beamAssistixStatus.user));
    if (!signed) return;
    var bag = quotaBag();
    var rings = root.querySelectorAll(".bsl-ring");
    rings.forEach(function (el, i) {
      var id = String(el.getAttribute("data-id") || "").toLowerCase();
      if (RING_IDS.indexOf(id) < 0) id = RING_IDS[i] || "";
      if (!id) return;
      var info = ringInfo(id, bag);
      var label = el.querySelector(".bsl-label");
      if (label && !String(label.textContent || "").trim()) label.textContent = RING_NAMES[id] || id;
      if (!info) return;
      var pct = el.querySelector(".bsl-pct");
      if (!pct) return;
      var cur = String(pct.textContent || "").replace(/\s+/g, "");
      if (!DASH_LABEL.test(cur) && cur !== "") return;
      pct.textContent = info.text;
      var arc = el.querySelector(".bsl-chart svg circle[stroke-dasharray], .bsl-chart svg circle + circle");
      if (!arc) return;
      var r = parseFloat(arc.getAttribute("r")) || 22;
      var c = 2 * Math.PI * r;
      var dash = (info.fill / 100) * c;
      arc.setAttribute("stroke-dasharray", dash.toFixed(2) + " " + Math.max(0, c - dash).toFixed(2));
    });
  }

  function tick() {
    if (busy) return;
    busy = true;
    try {
      layoutRail();
      fixMenu();
      fixComposer();
      killAccess();
      killToolMode();
      healRings();
      if (typeof syncDrawer === "function") syncDrawer();
    } catch (e) {}
    busy = false;
  }

  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(function () {
      queued = false;
      tick();
    }, 160);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tick);
  else tick();
  window.addEventListener("resize", schedule);
  try {
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(tick, 1500);

  /* Phone drawer: dimmed scrim + reopen button. Outside-tap close is phone-only. */
  function frame() {
    return document.querySelector("[class*='mP3x-q_frame']");
  }
  function isOpen(f) {
    return !!f && f.getAttribute("data-sidebar-collapsed") !== "true";
  }
  function toggleOf(f) {
    return f.querySelector("button.wtg9ga_toggle, button[aria-label='Свернуть боковую панель'], button[aria-label='Открыть боковую панель'], button[aria-label='Collapse sidebar'], button[aria-label='Expand sidebar'], [class*='mP3x-q_sidebarCol'] button[aria-label*='sidebar' i]");
  }
  function hasOpener(f) {
    var header = f.querySelector("[class*='an3WzG_header']");
    if (!header) return false;
    var buttons = header.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var label = (buttons[i].getAttribute("aria-label") || "").toLowerCase();
      if ((label.indexOf("sidebar") >= 0 || label.indexOf("боков") >= 0) && label.indexOf("right") < 0 && label.indexOf("прав") < 0) return true;
    }
    return false;
  }
  function ensureOpener() {
    if (!phoneNow()) return;
    var f = frame();
    if (!f || f.querySelector("#beam-mobile-open") || hasOpener(f)) return;
    var header = f.querySelector("[class*='an3WzG_header']");
    if (!header) return;
    var host = header.querySelector("[class*='an3WzG_headerLeading']") || header;
    var btn = document.createElement("button");
    btn.id = "beam-mobile-open";
    btn.type = "button";
    btn.setAttribute("aria-label", "Open sidebar");
    btn.appendChild(menuSvg());
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      var cur = frame();
      var t = cur && toggleOf(cur);
      if (t) t.click();
    });
    host.insertBefore(btn, host.firstChild);
  }
  var scrim = null;
  function syncDrawer() {
    var f = frame();
    if (!f) return;
    if (!phoneNow()) {
      if (scrim) scrim.classList.remove("on");
      return;
    }
    if (!scrim) {
      scrim = document.createElement("div");
      scrim.id = "beam-mobile-scrim";
      scrim.addEventListener("click", function () {
        var cur = frame();
        if (cur && phoneNow()) {
          var t = toggleOf(cur);
          if (t) t.click();
        }
      });
      document.body.appendChild(scrim);
    }
    scrim.classList.toggle("on", phoneNow() && isOpen(f));
    ensureOpener();
  }
  document.addEventListener("click", function (e) {
    if (!phoneNow()) return;
    var f = frame();
    if (!f || !isOpen(f)) return;
    if (e.target.closest && e.target.closest("[class*='mP3x-q_sidebarCol']")) {
      if (e.target.closest("[role='treeitem']")) setTimeout(syncDrawer, 60);
      return;
    }
    if (e.target.id === "beam-mobile-scrim") return;
    var t = toggleOf(f);
    if (t && !t.contains(e.target)) t.click();
    setTimeout(syncDrawer, 60);
  }, true);
  window.addEventListener("resize", syncDrawer);
  syncDrawer();

  /* Tasteful desktop download invite — does not touch auth/composer. */
  function ensureDesktopCta() {
    if (document.getElementById("beam-desktop-cta")) return;
    if (document.documentElement.classList.contains("beam-auth-locked")) return;
    if (document.documentElement.classList.contains("beam-cloud-preauth")) return;
    try {
      if (sessionStorage.getItem("beamDesktopCtaDismissed") === "1") return;
    } catch (e) {}
    var bar = document.createElement("div");
    bar.id = "beam-desktop-cta";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Скачать Beam Agent");
    bar.innerHTML =
      '<div class="bdc-copy"><strong>Beam на ПК удобнее</strong> — полный агент рядом с файлами</div>' +
      '<a class="bdc-go" href="/download/">Скачать</a>' +
      '<button type="button" class="bdc-x" aria-label="Скрыть">×</button>';
    bar.querySelector(".bdc-x").addEventListener("click", function () {
      try { sessionStorage.setItem("beamDesktopCtaDismissed", "1"); } catch (e) {}
      bar.remove();
    });
    document.body.appendChild(bar);
  }
  function maybeDesktopCta() {
    if (document.documentElement.classList.contains("beam-auth-locked")) return;
    if (document.documentElement.classList.contains("beam-cloud-preauth")) return;
    var root = document.getElementById("root");
    if (!root) return;
    var shell = root.querySelector("textarea,[contenteditable='true'],[role='textbox'],aside,[class*='sidebar']");
    if (!shell) return;
    ensureDesktopCta();
  }
  document.addEventListener("DOMContentLoaded", maybeDesktopCta);
  setInterval(maybeDesktopCta, 2500);
  setTimeout(maybeDesktopCta, 1200);
})();
