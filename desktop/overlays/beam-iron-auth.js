(() => {
  if (window.__beamIronGateInstalled) return;
  window.__beamIronGateInstalled = true;
  const BRIDGE = "http://127.0.0.1:17865";
  const GATE_ID = "beam-auth-gate";
  const STICKY_KEY = "beam-iron-signed";
  const STICKY_USER = "beam-iron-user";
  /* BEAM_GLOBAL_AUTH_UX_0131 */

  const beamLang = () => {
    try {
      const ds = document.documentElement.dataset.beamLang;
      if (ds === "ru" || ds === "en") return ds;
      const lang = String(document.documentElement.lang || "").toLowerCase();
      if (lang.startsWith("ru")) return "ru";
      if (lang.startsWith("en")) return "en";
      for (let i = 0; i < localStorage.length; i++) {
        const v = localStorage.getItem(localStorage.key(i) || "") || "";
        const m = v.match(/preference["']?\s*:\s*["'](ru|en)["']/);
        if (m) return m[1];
      }
      const langs = [];
      if (navigator.language) langs.push(navigator.language);
      for (const l of (navigator.languages || [])) langs.push(l);
      if (langs.some((l) => String(l || "").toLowerCase().startsWith("ru"))) return "ru";
    } catch {}
    return "en";
  };
  const isRu = () => beamLang() === "ru";

  const copy = () => {
    if (isRu()) {
      return {
        title: "ASSISTIX ID",
        body: "Войдите через ASSISTIX ID в браузере. После возврата Beam Agent продолжит работу.",
        btn: "Войти через ASSISTIX ID",
        busy: "Открываем браузер…",
        note: "Только вход через ASSISTIX ID в браузере. Сессия сохраняется на этом ПК.",
        errOpen: "Не удалось открыть вход: ",
        errBridge: "Нет связи с Beam Agent. Локальные проекты доступны; облачный ИИ — после восстановления связи.",
      };
    }
    return {
      title: "ASSISTIX ID",
      body: "Sign in with ASSISTIX ID in your browser. Beam Agent continues after you return.",
      btn: "Sign in with ASSISTIX ID",
      busy: "Opening browser…",
      note: "Only ASSISTIX ID browser sign-in. Session stays on this PC.",
      errOpen: "Could not open sign-in: ",
      errBridge: "No connection to Beam Agent. Local projects stay available; cloud AI resumes when online.",
    };
  };

  // Sticky is UX-only memory AFTER a live bridge confirm. Never unlock from
  // localStorage alone (forging beam-iron-signed must not grant AI/session).
  const readSticky = () => false;

  const writeSticky = (signed, user) => {
    try {
      // Always clear durable sticky — bridge/session is the only authority.
      sessionStorage.removeItem(STICKY_KEY);
      localStorage.removeItem(STICKY_KEY);
      localStorage.removeItem(STICKY_USER);
      if (signed && user) {
        // Ephemeral tab hint only (not trusted for unlock).
        sessionStorage.setItem(STICKY_KEY, "1");
      }
    } catch {}
  };

  const isOfflineLocal = () => {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
    } catch {}
    // Only trust bridgeDown AFTER we ourselves failed to reach the bridge.
    // Injector may briefly flag bridgeDown during boot — that must not hide the login gate.
    return consecutiveFails >= 2;
  };

  const paintGate = (gate, force) => {
    const tr = copy();
    const lang = beamLang();
    if (!force && gate.dataset.lang === lang && gate.querySelector('[data-act="browser-login"]')) {
      return;
    }
    gate.innerHTML =
      '<div class="bag-card bag-oauth">' +
      '<div class="bag-mark" aria-hidden="true"></div>' +
      "<h1>" + tr.title + "</h1>" +
      "<p>" + tr.body + "</p>" +
      '<div class="bag-error" data-act="err" hidden></div>' +
      '<button type="button" class="bag-primary" data-act="browser-login">' + tr.btn + "</button>" +
      '<div class="bag-note">' + tr.note + "</div>" +
      "</div>";
    gate.dataset.lang = lang;
    const btn = gate.querySelector('[data-act="browser-login"]');
    if (btn) btn.addEventListener("click", startLogin);
  };

  const ensureDom = () => {
    let gate = document.getElementById(GATE_ID);
    if (!gate) {
      gate = document.createElement("div");
      gate.id = GATE_ID;
      gate.setAttribute("role", "dialog");
      gate.setAttribute("aria-modal", "true");
      (document.documentElement || document.body).appendChild(gate);
    }
    paintGate(gate, gate.dataset.lang !== beamLang());
    gate.hidden = false;
    gate.removeAttribute("hidden");
    gate.dataset.mode = "oauth";
    document.documentElement.classList.add("beam-auth-locked");
    document.documentElement.style.overflow = "hidden";
    return gate;
  };

  const setErr = (msg) => {
    const gate = document.getElementById(GATE_ID);
    if (!gate) return;
    const err = gate.querySelector('[data-act="err"], .bag-error');
    if (!err) return;
    if (msg) {
      err.hidden = false;
      err.textContent = msg;
    } else {
      err.hidden = true;
      err.textContent = "";
    }
  };

  const unlock = (mode) => {
    const gate = document.getElementById(GATE_ID);
    if (gate) {
      gate.hidden = true;
      gate.setAttribute("hidden", "");
      gate.dataset.mode = mode || "signed";
    }
    document.documentElement.classList.remove("beam-auth-locked");
    document.documentElement.style.overflow = "";
    setErr("");
  };

  const lock = () => {
    window.__beamIronLocalOnly = false;
    window.__beamIronSignedIn = false;
    ensureDom();
  };

  let loginBusy = false;
  const startLogin = async () => {
    if (loginBusy) return;
    loginBusy = true;
    setErr("");
    const tr = copy();
    const btn = document.querySelector("#" + GATE_ID + ' [data-act="browser-login"]');
    if (btn) {
      btn.disabled = true;
      btn.textContent = tr.busy;
    }
    try {
      try { window.dispatchEvent(new CustomEvent("beam:assistix-login")); } catch {}
      const r = await fetch(BRIDGE + "/assistix/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Beam-Locale": beamLang(),
          "Accept-Language": beamLang() === "ru" ? "ru-RU,ru;q=0.9" : "en-US,en;q=0.9",
        },
        body: "{}",
      });
      const j = await r.json().catch(() => ({}));
      const url = j.authUrl || j.loginUrl;
      if (!r.ok || !url) throw new Error(j.error || ("http_" + r.status));
      const w = window.open(url, "_blank", "noopener,noreferrer");
      if (!w) {
        const a = document.createElement("a");
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        document.documentElement.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (e) {
      setErr(tr.errOpen + String((e && e.message) || e || "error"));
    } finally {
      loginBusy = false;
      const b = document.querySelector("#" + GATE_ID + ' [data-act="browser-login"]');
      if (b) {
        b.disabled = false;
        b.textContent = copy().btn;
      }
    }
  };

  let busy = false;
  let consecutiveFails = 0;
  let everConfirmed = false;
  let hydrateGrace = true;

  const applySigned = (user) => {
    consecutiveFails = 0;
    hydrateGrace = false;
    everConfirmed = true;
    window.__beamIronLocalOnly = false;
    window.__beamIronSignedIn = true;
    writeSticky(true, user || null);
    unlock("signed");
  };

  const forceSignOut = () => { /* BEAM_IRON_AUTH_STRICT_0130 */
    consecutiveFails = 0;
    hydrateGrace = false;
    everConfirmed = false;
    writeSticky(false);
    window.__beamIronSignedIn = false;
    if (isOfflineLocal()) {
      window.__beamIronLocalOnly = true;
      unlock("offline-local");
      return;
    }
    lock();
  };

  const applySignedOut = () => {
    forceSignOut();
  };

  /** Survive host/bridge blips: local features stay available when offline. */
  const keepAliveOnBlip = () => {
    consecutiveFails += 1;
    // Only keep UI unlocked if bridge previously confirmed a real session —
    // never from forged localStorage sticky alone.
    if (everConfirmed && window.__beamIronSignedIn) {
      unlock("signed");
      return true;
    }
    try {
      const st = window.__beamAssistixStatus;
      if (st && st.signedIn && st.user) {
        applySigned(st.user);
        return true;
      }
    } catch {}
    if (isOfflineLocal() || consecutiveFails >= 2) {
      // Offline: local projects only — never pretend cloud AI session is live.
      window.__beamIronLocalOnly = true;
      window.__beamIronSignedIn = false;
      writeSticky(false);
      unlock("offline-local");
      if (consecutiveFails >= 8) setErr(copy().errBridge);
      return true;
    }
    if (hydrateGrace && consecutiveFails < 3) return true;
    lock();
    return false;
  };

  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const gate = document.getElementById(GATE_ID);
      if (gate && !gate.hidden && gate.dataset.lang !== beamLang()) paintGate(gate, true);

      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) {
          applySigned(st.user);
          return;
        }
        if (st && st.__beamAuthHydrated !== false && st.signedIn === false && !st.authWaiting) {
          // Authoritative unsigned from injector — clear ghost sticky immediately.
          // Offline-local only when the browser/bridge is actually unreachable.
          if (isOfflineLocal()) {
            writeSticky(false);
            window.__beamIronSignedIn = false;
            window.__beamIronLocalOnly = true;
            unlock("offline-local");
          } else {
            forceSignOut();
          }
          return;
        }
        if (st && st.bridgeDown && (everConfirmed || (st.signedIn && st.user))) {
          unlock("signed");
          window.__beamIronSignedIn = true;
          return;
        }
      } catch {}

      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
      let r;
      try {
        r = await fetch(BRIDGE + "/assistix/me", {
          cache: "no-store",
          signal: ctrl ? ctrl.signal : undefined,
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (!r || !r.ok) {
        keepAliveOnBlip();
        return;
      }
      const j = await r.json().catch(() => null);
      if (!j) {
        keepAliveOnBlip();
        return;
      }
      hydrateGrace = false;
      if (j.signedIn && j.user) applySigned(j.user);
      else applySignedOut();
    } catch (e) {
      keepAliveOnBlip();
    } finally {
      busy = false;
    }
  };

  if (!document.getElementById("beam-iron-lock-style")) {
    const st = document.createElement("style");
    st.id = "beam-iron-lock-style";
    st.textContent =
      "html.beam-auth-locked #root{visibility:hidden!important;opacity:0!important;pointer-events:none!important}" +
      "html.beam-auth-locked #root *{pointer-events:none!important}" +
      "html.beam-auth-locked #" + GATE_ID + ",html.beam-auth-locked #" + GATE_ID + " *{visibility:visible!important;opacity:1!important;pointer-events:auto!important}";
    (document.head || document.documentElement).appendChild(st);
  }

  const arm = () => {
    // Fail closed: never unlock from sticky localStorage. Wait for /assistix/me.
    try {
      localStorage.removeItem(STICKY_KEY);
      localStorage.removeItem(STICKY_USER);
    } catch {}
    window.__beamIronSignedIn = false;
    lock();
    let firstPollDone = false;
    const safePoll = async () => {
      await poll();
      firstPollDone = true;
    };
    safePoll();
    setInterval(safePoll, 2500);
    window.addEventListener("focus", () => {
      if (firstPollDone) safePoll();
    });
    window.addEventListener("online", () => safePoll());
    window.addEventListener("offline", () => {
      window.__beamIronLocalOnly = true;
      window.__beamIronSignedIn = false;
      writeSticky(false);
      unlock("offline-local");
    });
    window.addEventListener("beam:assistix-updated", () => {
      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) applySigned(st.user);
        else if (st && st.signedIn === false && !st.authWaiting) {
          if (isOfflineLocal()) {
            writeSticky(false);
            window.__beamIronSignedIn = false;
            window.__beamIronLocalOnly = true;
            unlock("offline-local");
          } else forceSignOut();
        } else if (st && st.bridgeDown && everConfirmed) {
          // Blip after a confirmed session: keep UI, AI still blocked by bridge.
          unlock("signed");
          window.__beamIronSignedIn = true;
        }
      } catch {}
    });
    window.addEventListener("beam:assistix-logout", () => { try { forceSignOut(); } catch {} });
    window.addEventListener("beam:open-auth", () => { try { lock(); startLogin(); } catch {} });
    window.addEventListener("beam:sign-in-again", () => { try { lock(); startLogin(); } catch {} });
    new MutationObserver(() => {
      if (!firstPollDone) return;
      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) {
          unlock("signed");
          return;
        }
        if (st && st.signedIn === false && !st.authWaiting) {
          if (isOfflineLocal()) {
            unlock("offline-local");
          } else if (!document.documentElement.classList.contains("beam-auth-locked")) {
            lock();
          }
          return;
        }
      } catch {}
      if (window.__beamIronLocalOnly && isOfflineLocal()) {
        unlock("offline-local");
        return;
      }
      if (window.__beamIronSignedIn && everConfirmed) {
        const gate = document.getElementById(GATE_ID);
        if (gate && !gate.hidden) unlock("signed");
      }
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "lang", "data-beam-lang", "class"],
    });
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arm);
  else arm();
})();
