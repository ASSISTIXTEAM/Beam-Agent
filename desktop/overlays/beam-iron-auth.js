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
      if (err.hidden) err.hidden = false;
      if (err.textContent !== msg) err.textContent = msg;
    } else if (!err.hidden || err.textContent) {
      err.hidden = true;
      if (err.textContent) err.textContent = "";
    }
  };

  const unlock = (mode) => {
    const gate = document.getElementById(GATE_ID);
    const next = mode || "signed";
    if (gate) {
      if (!gate.hidden) gate.hidden = true;
      if (!gate.hasAttribute("hidden")) gate.setAttribute("hidden", "");
      if (gate.dataset.mode !== next) gate.dataset.mode = next;
    }
    const html = document.documentElement;
    if (html.classList.contains("beam-auth-locked")) html.classList.remove("beam-auth-locked");
    if (html.style.overflow) html.style.overflow = "";
    setErr("");
  };

  const localModeOn = () => {
    try {
      if (window.__beamLocalMode === true || window.__BEAM_LOCAL_MODE === true) return true;
      return localStorage.getItem("beam-local-mode") === "1";
    } catch { return false; }
  };
  const unlockLocal = () => {
    window.__beamLocalMode = true;
    window.__BEAM_LOCAL_MODE = true;
    window.__beamIronLocalOnly = true;
    window.__beamIronSignedIn = false;
    const gate = document.getElementById(GATE_ID);
    if (gate) {
      if (!gate.hidden) gate.hidden = true;
      if (!gate.hasAttribute("hidden")) gate.setAttribute("hidden", "");
      if (gate.dataset.mode !== "local-mode") gate.dataset.mode = "local-mode";
    }
    const html = document.documentElement;
    if (html.classList.contains("beam-auth-locked")) html.classList.remove("beam-auth-locked");
    if (html.style.overflow) html.style.overflow = "";
    setErr("");
  };

  const lock = () => {
    if (localModeOn()) { unlockLocal(); return; }
    window.__beamIronLocalOnly = false;
    window.__beamIronSignedIn = false;
    ensureDom();
  };

  /* beam-auth-no-flicker-0132: calm restore — hide app chrome, NEVER paint Assistix login
     until bridge confirms signed-out. Splash covers; empty hold avoids login→hide flash. */
  const holdPreauth = () => {
    if (localModeOn()) { unlockLocal(); return; }
    window.__beamIronLocalOnly = false;
    window.__beamIronSignedIn = false;
    let gate = document.getElementById(GATE_ID);
    if (!gate) {
      gate = document.createElement("div");
      gate.id = GATE_ID;
      gate.setAttribute("role", "presentation");
      gate.setAttribute("aria-hidden", "true");
      (document.documentElement || document.body).appendChild(gate);
    }
    // No login card — keep gate present but hidden (splash / boot theme covers).
    if (gate.dataset.mode !== "hold") {
      gate.innerHTML = "";
      gate.dataset.mode = "hold";
    }
    gate.hidden = true;
    gate.setAttribute("hidden", "");
    document.documentElement.classList.add("beam-auth-locked");
    document.documentElement.style.overflow = "hidden";
  };

  let loginFlight = null;
  const openAuthUrl = (url) => {
    const href = String(url || "");
    try { window.__beamLastAuthUrl = href; } catch {}
    if (!/^https:\/\/id\.assistix\.org\//i.test(href)) return false;
    try { window.open(href, "_blank", "noopener,noreferrer"); } catch {}
    return true;
  };
  const startLogin = () => {
    if (loginFlight) return loginFlight;
    window.__beamLoginHoldUntil = Date.now() + 20000;
    loginFlight = (async () => {
      setErr("");
      try { ensureDom(); } catch {}
      const tr = copy();
      const btn = document.querySelector("#" + GATE_ID + ' [data-act="browser-login"]');
      if (btn) {
        btn.disabled = true;
        btn.textContent = tr.busy;
      }
      try {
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
        const url = j.authUrl || j.loginUrl || "";
        try { window.__beamLastAuthUrl = url; } catch {}
        if (!r.ok || !url) throw new Error(j.error || ("http_" + r.status));
        if (!j.opened) openAuthUrl(url);
        return { ok: true, authUrl: url };
      } catch (e) {
        setErr(tr.errOpen + String((e && e.message) || e || "error"));
        try { ensureDom(); } catch {}
        return { ok: false, error: String((e && e.message) || e || "error") };
      } finally {
        const b = document.querySelector("#" + GATE_ID + ' [data-act="browser-login"]');
        if (b) {
          b.disabled = false;
          b.textContent = copy().btn;
        }
      }
    })();
    loginFlight.finally(() => { loginFlight = null; });
    return loginFlight;
  };
  window.__beamStartAssistixLogin = startLogin;

  const loginControlLabel = (el) => {
    const raw = String(el.innerText || el.getAttribute("aria-label") || el.getAttribute("title") || "")
      .trim()
      .replace(/\s+/g, " ");
    return /^(sign in|sign in again|sign in with assistix id|войти|войти снова|войти через assistix id)$/i.test(raw);
  };
  document.addEventListener("click", (ev) => {
    const node = ev.target;
    if (!node || !node.closest) return;
    const btn = node.closest("button, a, [role='button']");
    if (!btn) return;
    let signed = false;
    try {
      const st = window.__beamAssistixStatus;
      signed = !!(st && st.signedIn && st.user);
    } catch {}
    const guestFoot = btn.matches(".bsl-profile.is-guest, .bsl-profile.is-signin, [data-act='browser-login']");
    const authRetry = btn.classList.contains("beam-gen-error-btn") && /войти|sign in/i.test(String(btn.innerText || ""));
    const labeled = loginControlLabel(btn);
    if (!guestFoot && !authRetry && !labeled) return;
    if (signed && btn.matches(".bsl-profile") && !btn.classList.contains("is-guest") && !btn.classList.contains("is-signin")) return;
    ev.preventDefault();
    ev.stopPropagation();
    try { startLogin(); } catch {}
  }, true);

  const stripGhostAccount = () => {
    let signed = false;
    try {
      const st = window.__beamAssistixStatus;
      signed = !!(st && st.signedIn && st.user && (st.user.id || st.user.id_user_id || st.user.email || st.user.display_name || st.user.name));
    } catch {}
    if (signed) return;
    document.querySelectorAll(".bsl-avatar, .bpm-av, .bag-avatar").forEach((el) => {
      const text = String(el.textContent || "").replace(/\s+/g, "");
      if (text === "AX") el.remove();
    });
  };

  let busy = false;
  let consecutiveFails = 0;
  let everConfirmed = false;
  let hydrateGrace = true;
  let signedOutStreak = 0;
  let authResolved = false;

  const applySigned = (user) => {
    consecutiveFails = 0;
    hydrateGrace = false;
    signedOutStreak = 0;
    authResolved = true;
    everConfirmed = true;
    window.__beamIronLocalOnly = false;
    window.__beamIronSignedIn = true;
    writeSticky(true, user || null);
    unlock("signed");
  };

  const forceSignOut = () => { /* BEAM_IRON_AUTH_STRICT_0130 */
    if (localModeOn()) { unlockLocal(); return; }
    consecutiveFails = 0;
    hydrateGrace = false;
    authResolved = true;
    everConfirmed = false;
    signedOutStreak = 0;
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
    /* beam-auth-no-flicker-0132: one startup/blip signedIn:false must not flash login
       when we already had a confirmed session this process. */
    if (everConfirmed) {
      signedOutStreak += 1;
      if (signedOutStreak < 2) {
        unlock("signed");
        window.__beamIronSignedIn = true;
        return;
      }
    }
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
    if (hydrateGrace && consecutiveFails < 3) {
      holdPreauth();
      return true;
    }
    // Still unknown after grace: stay calm (no login flash); offline path above
    // already unlocked local. Only paint login once auth is resolved unsigned.
    if (!authResolved) {
      holdPreauth();
      return true;
    }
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
        if (Date.now() < (Number(window.__beamLoginHoldUntil) || 0)) {
          try { ensureDom(); } catch {}
          return;
        }
        if (st && st.__beamAuthHydrated === true && st.signedIn === false && !st.authWaiting) {
          // Authoritative unsigned from injector — only after hydrate completes.
          // Offline-local only when the browser/bridge is actually unreachable.
          if (isOfflineLocal()) {
            writeSticky(false);
            window.__beamIronSignedIn = false;
            window.__beamIronLocalOnly = true;
            unlock("offline-local");
            authResolved = true;
          } else {
            applySignedOut();
          }
          return;
        }
        // Still hydrating / unknown: keep calm hold — never flash login.
        if (!authResolved && (!st || st.__beamAuthHydrated !== true)) {
          holdPreauth();
          // Fall through to /assistix/me for an authoritative answer.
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
      if ((j.localMode === true || localModeOn()) && Date.now() >= (Number(window.__beamLoginHoldUntil) || 0)) { unlockLocal(); return; }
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
    // beam-auth-no-flicker-0132: do NOT lock()/paint login here — that was the
    // Assistix ID flicker (login mounts → /me says signed → hide). Hold calm
    // preauth until bridge confirms signed-in OR authoritative signed-out.
    try {
      localStorage.removeItem(STICKY_KEY);
      localStorage.removeItem(STICKY_USER);
    } catch {}
    window.__beamIronSignedIn = false;
    holdPreauth();
    let firstPollDone = false;
    const safePoll = async () => {
      await poll();
      firstPollDone = true;
    };
    safePoll();
    setInterval(safePoll, 2500);
    // Absolute fail-closed UX: if auth never resolves, show login (not blank).
    setTimeout(() => {
      try {
        if (authResolved || window.__beamIronSignedIn || localModeOn()) return;
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) { applySigned(st.user); return; }
        if (isOfflineLocal()) {
          window.__beamIronLocalOnly = true;
          unlock("offline-local");
          return;
        }
        forceSignOut();
      } catch {}
    }, 12000);
    window.addEventListener("focus", () => {
      if (firstPollDone) safePoll();
    });
    window.addEventListener("online", () => safePoll());
    window.addEventListener("offline", () => {
      if (Date.now() < (Number(window.__beamLoginHoldUntil) || 0)) return;
      window.__beamIronLocalOnly = true;
      window.__beamIronSignedIn = false;
      writeSticky(false);
      unlock("offline-local");
    });
    window.addEventListener("beam:assistix-updated", () => {
      try {
        const st = window.__beamAssistixStatus;
        if ((localModeOn() || (st && st.localMode === true)) && Date.now() >= (Number(window.__beamLoginHoldUntil) || 0)) { unlockLocal(); return; }
        if (st && st.signedIn && st.user) applySigned(st.user);
        else if (Date.now() < (Number(window.__beamLoginHoldUntil) || 0)) { try { ensureDom(); } catch {} }
        else if (st && st.__beamAuthHydrated === true && st.signedIn === false && !st.authWaiting) {
          if (isOfflineLocal()) {
            writeSticky(false);
            window.__beamIronSignedIn = false;
            window.__beamIronLocalOnly = true;
            unlock("offline-local");
            authResolved = true;
          } else applySignedOut();
        } else if (!authResolved && (!st || st.__beamAuthHydrated !== true)) {
          holdPreauth();
        } else if (st && st.bridgeDown && everConfirmed) {
          // Blip after a confirmed session: keep UI, AI still blocked by bridge.
          unlock("signed");
          window.__beamIronSignedIn = true;
        }
      } catch {}
    });
    window.addEventListener("beam:assistix-logout", () => { try { forceSignOut(); } catch {} });
    window.addEventListener("beam:local-mode", (ev) => {
      try {
        if (ev && ev.detail && ev.detail.enabled) unlockLocal();
        else poll();
      } catch {}
    });
    window.addEventListener("beam:assistix-login", () => { try { startLogin(); } catch {} });
    window.addEventListener("beam:open-auth", () => { try { lock(); startLogin(); } catch {} });
    window.addEventListener("beam:sign-in-again", () => { try { lock(); startLogin(); } catch {} });
    /* beam-loader-0131: interval, not a subtree observer (that loop froze the splash). */
    const syncGate = () => {
      if (!firstPollDone) return;
      try {
        const st = window.__beamAssistixStatus;
        if ((localModeOn() || (st && st.localMode === true)) && Date.now() >= (Number(window.__beamLoginHoldUntil) || 0)) { unlockLocal(); return; }
        const html = document.documentElement;
        const gate = document.getElementById(GATE_ID);
        if (st && st.signedIn && st.user) {
          if (!window.__beamIronSignedIn || (gate && !gate.hidden)) applySigned(st.user);
          return;
        }
        if (Date.now() < (Number(window.__beamLoginHoldUntil) || 0)) {
          if (!gate || gate.hidden) { try { ensureDom(); } catch {} }
          return;
        }
        stripGhostAccount();
        if (st && st.__beamAuthHydrated === true && st.signedIn === false && !st.authWaiting) {
          if (isOfflineLocal() || st.bridgeDown) {
            if (!window.__beamIronLocalOnly || (gate && !gate.hidden)) {
              writeSticky(false);
              window.__beamIronSignedIn = false;
              window.__beamIronLocalOnly = true;
              unlock("offline-local");
              authResolved = true;
            }
          } else if (!html.classList.contains("beam-auth-locked") || !gate || gate.hidden || gate.dataset.mode === "hold") {
            lock(); /* beam-white-boot: after hydrate, unsigned must show login (not blank hold) */
          }
          return;
        }
        if (!authResolved) {
          holdPreauth();
          return;
        }
        if (window.__beamIronLocalOnly && (isOfflineLocal() || (st && st.bridgeDown))) {
          if (gate && !gate.hidden) unlock("offline-local");
          return;
        }
        if (window.__beamIronSignedIn && everConfirmed && gate && !gate.hidden) unlock("signed");
      } catch {}
    };
    setInterval(syncGate, 1200);
    setInterval(stripGhostAccount, 800);
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arm);
  else arm();
})();
