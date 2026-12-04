(() => {
  if (window.__beamIronGateInstalled) return;
  window.__beamIronGateInstalled = true;
  const BRIDGE = "http://127.0.0.1:17865";
  const GATE_ID = "beam-auth-gate";
  const STICKY_KEY = "beam-iron-signed";
  const STICKY_USER = "beam-iron-user";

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
        errBridge: "Нет связи с Beam Agent. Подождите или перезапустите.",
      };
    }
    return {
      title: "ASSISTIX ID",
      body: "Sign in with ASSISTIX ID in your browser. Beam Agent continues after you return.",
      btn: "Sign in with ASSISTIX ID",
      busy: "Opening browser…",
      note: "Only ASSISTIX ID browser sign-in. Session stays on this PC.",
      errOpen: "Could not open sign-in: ",
      errBridge: "No connection to Beam Agent. Wait or relaunch.",
    };
  };

  const readSticky = () => {
    try {
      if (sessionStorage.getItem(STICKY_KEY) === "1") return true;
      if (localStorage.getItem(STICKY_KEY) === "1") return true;
    } catch {}
    return !!window.__beamIronSignedIn;
  };

  const writeSticky = (signed, user) => {
    try {
      if (signed) {
        sessionStorage.setItem(STICKY_KEY, "1");
        localStorage.setItem(STICKY_KEY, "1");
        if (user) localStorage.setItem(STICKY_USER, JSON.stringify({
          id: user.id_user_id || user.id || null,
          email: user.email || "",
          name: user.name || user.display_name || "",
        }));
      } else {
        sessionStorage.removeItem(STICKY_KEY);
        localStorage.removeItem(STICKY_KEY);
        localStorage.removeItem(STICKY_USER);
      }
    } catch {}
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

  const unlock = () => {
    const gate = document.getElementById(GATE_ID);
    if (gate) {
      gate.hidden = true;
      gate.setAttribute("hidden", "");
      gate.dataset.mode = "signed";
    }
    document.documentElement.classList.remove("beam-auth-locked");
    document.documentElement.style.overflow = "";
    window.__beamIronSignedIn = true;
    setErr("");
  };

  const lock = () => {
    ensureDom();
    window.__beamIronSignedIn = false;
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
  let everConfirmed = readSticky();
  let signedOutStreak = 0; /* beam-0129-boot-comfort */

  const applySigned = (user) => {
    signedOutStreak = 0; /* beam-0129-boot-comfort */
    consecutiveFails = 0;
    everConfirmed = true;
    writeSticky(true, user || null);
    unlock();
  };

  const applySignedOut = () => {
    /* beam-0129-boot-comfort: a sticky/ever-confirmed session needs TWO consecutive
       authoritative sign-out answers before the gate may appear — one
       startup-blip "signedIn:false" must never flash the login wall. */
    if (everConfirmed || readSticky()) {
      signedOutStreak += 1;
      if (signedOutStreak < 2) { unlock(); return; }
    }
    signedOutStreak = 0;
    consecutiveFails = 0;
    everConfirmed = false;
    writeSticky(false);
    lock();
  };

  /** Survive host/bridge blips: never force re-login while sticky or last known signed-in. */
  const keepAliveOnBlip = () => {
    consecutiveFails += 1;
    if (everConfirmed || readSticky() || window.__beamIronSignedIn) {
      unlock();
      return true;
    }
    // Prefer main injector sticky status when present
    try {
      const st = window.__beamAssistixStatus;
      if (st && st.signedIn && st.user) {
        applySigned(st.user);
        return true;
      }
      if (st && st.bridgeDown && (st.user || readSticky())) {
        unlock();
        return true;
      }
    } catch {}
    // First-boot / never signed: wait through a few misses before showing gate + soft error
    if (consecutiveFails < 4) return true;
    lock();
    if (consecutiveFails >= 8) setErr(copy().errBridge);
    return false;
  };

  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const gate = document.getElementById(GATE_ID);
      if (gate && !gate.hidden && gate.dataset.lang !== beamLang()) paintGate(gate, true);

      // Honor main injector status when it already restored a session (reload / reconnect).
      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) {
          applySigned(st.user);
          return;
        }
        if (st && st.bridgeDown && (everConfirmed || readSticky() || window.__beamIronSignedIn)) {
          unlock();
          return;
        }
        // Authoritative signed-out from hydrated injector — only if not mid-blip
        if (st && st.__beamAuthHydrated !== false && st.signedIn === false && !st.bridgeDown && !st.authWaiting) {
          // Don't trust empty status before first hydrate; iron polls bridge itself below.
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
    // Optimistic keep-alive: if we were signed in last session, don't flash the gate
    // before the first successful /assistix/me (bridge may still be starting).
    if (readSticky()) {
      window.__beamIronSignedIn = true;
      const gate = document.getElementById(GATE_ID);
      if (gate) {
        gate.hidden = true;
        gate.setAttribute("hidden", "");
      }
      document.documentElement.classList.remove("beam-auth-locked");
    }
    let firstPollDone = false;
    const safePoll = async () => {
      await poll();
      firstPollDone = true;
    };
    safePoll();
    setInterval(safePoll, 8000); /* beam-ui-perf-0120 */
    window.addEventListener("focus", () => {
      if (firstPollDone) safePoll();
    });
    window.addEventListener("online", () => safePoll());
    window.addEventListener("beam:assistix-updated", () => {
      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) applySigned(st.user);
        else if (st && st.bridgeDown && (everConfirmed || readSticky())) unlock();
      } catch {}
    });
    new MutationObserver(() => {
      if (!firstPollDone) return;
      if (window.__beamIronSignedIn || readSticky()) {
        const gate = document.getElementById(GATE_ID);
        if (gate && !gate.hidden) {
          // Main injector may have painted gate; if we believe signed-in, hide it again.
          unlock();
        }
        return;
      }
      const gate = document.getElementById(GATE_ID);
      if (!gate || gate.hidden) lock();
      else if (gate.dataset.lang !== beamLang()) paintGate(gate, true);
    }).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["hidden", "lang", "data-beam-lang"],
    });
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", arm);
  else arm();
})();
