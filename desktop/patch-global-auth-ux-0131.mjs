/**
 * Beam 0.1.31 — global auth UX:
 *  - Wire dead Sign-in-again events (beam:open-auth / beam:sign-in-again) → real Assistix login
 *  - No sticky ghost profile when bridge says signed out
 *  - Online + no session → hard Assistix login gate (no main UI)
 *  - Offline / bridge down → local UI stays usable (no dead AUTH hard-lock)
 *  - Chat AUTH plaque "Sign in again" starts browser OAuth
 *  - Bridge login page logo path hardened
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "BEAM_GLOBAL_AUTH_UX_0131";
let changed = 0;

function writeIfChanged(file, next) {
  const prev = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (prev === next) {
    console.log("unchanged", path.relative(ROOT, file));
    return false;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  changed++;
  console.log("updated", path.relative(ROOT, file));
  return true;
}

function patchHtml(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK)) {
    console.log("already patched", path.relative(ROOT, file));
    return;
  }

  // 1) Expand assistix-login listener to also handle open-auth / sign-in-again
  const loginListenerOld = `  /* beam-assistix-login-event */
  if (!window.__beamAssistixLoginBound) {
    window.__beamAssistixLoginBound = true;
    window.addEventListener("beam:assistix-login", () => {
      try {
        const closeBtn = document.querySelector('[data-shortcut-modal="settings"] button[class*="close"], [data-shortcut-modal="settings"] [class*="Close"]');
        closeBtn?.click();
      } catch {}
      passwordErr = "";
      stickySigned = null;
      signOutLockUntil = Date.now() + 8000;
      lastData = { signedIn: false, user: null, pendingUser: null, authWaiting: false, lastAuthError: null, quotas: (lastData && lastData.quotas) || {}, models: (lastData && lastData.models) || [] };
      try { window.__beamAssistixStatus = lastData; } catch {}
      try { window.dispatchEvent(new CustomEvent("beam:assistix-updated")); } catch {}
      try { ensureAuthGate(lastData, { force: true }); } catch {}
      try { startBrowserLogin(); } catch {}
    });
  }`;

  const loginListenerNew = `  /* beam-assistix-login-event */
  /* ${MARK} */
  if (!window.__beamAssistixLoginBound) {
    window.__beamAssistixLoginBound = true;
    const runAssistixLogin = () => {
      try {
        const closeBtn = document.querySelector('[data-shortcut-modal="settings"] button[class*="close"], [data-shortcut-modal="settings"] [class*="Close"]');
        closeBtn?.click();
      } catch {}
      passwordErr = "";
      stickySigned = null;
      signOutLockUntil = Date.now() + 8000;
      lastData = { signedIn: false, user: null, pendingUser: null, authWaiting: false, lastAuthError: null, quotas: (lastData && lastData.quotas) || {}, models: (lastData && lastData.models) || [] };
      try { window.__beamAssistixStatus = Object.assign({}, lastData, { __beamAuthHydrated: true }); } catch {}
      try { window.__beamAuthHydrated = true; } catch {}
      try { window.dispatchEvent(new CustomEvent("beam:assistix-updated")); } catch {}
      try { ensureAuthGate(lastData, { force: true, forceLogin: true }); } catch {}
      try { startBrowserLogin(); } catch {}
    };
    window.addEventListener("beam:assistix-login", runAssistixLogin);
    window.addEventListener("beam:open-auth", runAssistixLogin);
    window.addEventListener("beam:sign-in-again", runAssistixLogin);
  }`;

  if (!s.includes(loginListenerOld)) {
    throw new Error("login listener block not found in " + file);
  }
  s = s.replace(loginListenerOld, loginListenerNew);

  // 2) ensureAuthGate: offline-local pass + hard lock class when online unsigned
  const ensureStart = `  const ensureAuthGate = (data, opts = {}) => {
    const force = !!opts.force;
    let gate = gateEl();
    // Mandatory ASSISTIX ID: never leave the app usable while unsigned.
    // During hydrate we still show the OAuth gate (no silent guest UI).
    const signed = !!data?.signedIn && !!data?.user;
    // Soft reconnect: if we believe we're signed in, never slam the login wall for bridgeDown
    if (signed && data?.bridgeDown) {
      if (gate) { gate.hidden = true; }
      document.documentElement.style.overflow = "";
      return true;
    }`;

  const ensureStartNew = `  const ensureAuthGate = (data, opts = {}) => {
    const force = !!opts.force;
    let gate = gateEl();
    // Mandatory ASSISTIX ID: never leave the app usable while unsigned.
    // During hydrate we still show the OAuth gate (no silent guest UI).
    const signed = !!data?.signedIn && !!data?.user;
    const offlineLocal = !opts.forceLogin && !!(data?.bridgeDown || window.__beamBridgeDown || (typeof navigator !== "undefined" && navigator.onLine === false));
    // Soft reconnect: if we believe we're signed in, never slam the login wall for bridgeDown
    if (signed && data?.bridgeDown) {
      if (gate) { gate.hidden = true; gate.dataset.mode = "signed"; }
      document.documentElement.classList.remove("beam-auth-locked");
      document.documentElement.style.overflow = "";
      return true;
    }
    /* ${MARK}: offline / bridge-down without session → local UI stays usable */
    if (!signed && offlineLocal) {
      if (gate) { gate.hidden = true; gate.dataset.mode = "offline-local"; }
      document.documentElement.classList.remove("beam-auth-locked");
      document.documentElement.style.overflow = "";
      return false;
    }`;

  if (!s.includes(ensureStart)) throw new Error("ensureAuthGate start not found");
  s = s.replace(ensureStart, ensureStartNew);

  // When signed: also clear beam-auth-locked
  s = s.replace(
    `    if (signed) {
      if (gate) {
        readFormValues(gate);
        gate.hidden = true;
        gate.innerHTML = "";
        gate.dataset.mode = "signed";
      signOutLockUntil = 0; // login ok
      }
      document.documentElement.style.overflow = "";`,
    `    if (signed) {
      if (gate) {
        readFormValues(gate);
        gate.hidden = true;
        gate.innerHTML = "";
        gate.dataset.mode = "signed";
      signOutLockUntil = 0; // login ok
      }
      document.documentElement.classList.remove("beam-auth-locked");
      document.documentElement.style.overflow = "";`,
  );

  // When mounting hard gate: add beam-auth-locked
  s = s.replace(
    `    if (!gate) {
      gate = document.createElement("div");
      gate.id = "beam-auth-gate";
      document.documentElement.appendChild(gate);
    }
    gate.hidden = false;
    document.documentElement.style.overflow = "hidden";`,
    `    if (!gate) {
      gate = document.createElement("div");
      gate.id = "beam-auth-gate";
      document.documentElement.appendChild(gate);
    }
    gate.hidden = false;
    document.documentElement.classList.add("beam-auth-locked");
    document.documentElement.style.overflow = "hidden";`,
  );

  // 3) Guest profile click must start browser login (not empty gate focus)
  s = s.replace(
    `    el.querySelector('[data-act="profile"]')?.addEventListener("click", () => {
      if (!signed) {
        passwordErr = "";
        ensureAuthGate(lastData || { signedIn: false }, { force: false });
        const g = gateEl();
        try { g?.querySelector('[name="email"]')?.focus(); } catch {}
        return;
      }
      openProfileModal();
    });`,
    `    el.querySelector('[data-act="profile"]')?.addEventListener("click", () => {
      if (!signed) {
        passwordErr = "";
        stickySigned = null;
        try { startBrowserLogin(); } catch {}
        try { ensureAuthGate(lastData || { signedIn: false }, { force: true, forceLogin: true }); } catch {}
        return;
      }
      openProfileModal();
    });`,
  );

  // 4) Publish __beamAuthHydrated on status object for iron gate
  s = s.replace(
    `      window.__beamAssistixStatus = lastData;
      try { window.__beamAuthHydrated = authHydrated; } catch {} /* beam-0129-boot-comfort: settle/watchdog read this */
      window.dispatchEvent(new CustomEvent("beam:assistix-updated"));`,
    `      window.__beamAssistixStatus = Object.assign({}, lastData || {}, { __beamAuthHydrated: authHydrated });
      try { window.__beamAuthHydrated = authHydrated; } catch {} /* beam-0129-boot-comfort: settle/watchdog read this */
      window.dispatchEvent(new CustomEvent("beam:assistix-updated"));`,
  );

  // 5) Authoritative signed-out: clear sticky storage so iron cannot ghost Alessandro
  s = s.replace(
    `      } else {
        // Bridge says signed out — trust it. Never keep ghost guest UI.
        stickySigned = null;
        lastData = next;
      }`,
    `      } else {
        // Bridge says signed out — trust it. Never keep ghost guest UI.
        stickySigned = null;
        lastData = next;
        try { /* ${MARK} */
          localStorage.removeItem("beam-iron-signed");
          sessionStorage.removeItem("beam-iron-signed");
          localStorage.removeItem("beam-iron-user");
          window.__beamIronSignedIn = false;
        } catch {}
      }`,
  );

  writeIfChanged(file, s);
}

function patchIron(file) {
  if (!fs.existsSync(file)) return;
  const next = `(() => {
  if (window.__beamIronGateInstalled) return;
  window.__beamIronGateInstalled = true;
  const BRIDGE = "http://127.0.0.1:17865";
  const GATE_ID = "beam-auth-gate";
  const STICKY_KEY = "beam-iron-signed";
  const STICKY_USER = "beam-iron-user";
  /* ${MARK} */

  const beamLang = () => {
    try {
      const ds = document.documentElement.dataset.beamLang;
      if (ds === "ru" || ds === "en") return ds;
      const lang = String(document.documentElement.lang || "").toLowerCase();
      if (lang.startsWith("ru")) return "ru";
      if (lang.startsWith("en")) return "en";
      for (let i = 0; i < localStorage.length; i++) {
        const v = localStorage.getItem(localStorage.key(i) || "") || "";
        const m = v.match(/preference["']?\\s*:\\s*["'](ru|en)["']/);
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

  const isOfflineLocal = () => {
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
      if (window.__beamBridgeDown) return true;
      const st = window.__beamAssistixStatus;
      if (st && st.bridgeDown) return true;
    } catch {}
    return false;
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

  const forceSignOut = () => {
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
    if (everConfirmed || readSticky() || window.__beamIronSignedIn) {
      // Known prior session + transient blip → stay unlocked (local usable)
      unlock("signed");
      window.__beamIronSignedIn = true;
      return true;
    }
    try {
      const st = window.__beamAssistixStatus;
      if (st && st.signedIn && st.user) {
        applySigned(st.user);
        return true;
      }
    } catch {}
    // No session + bridge unreachable → local-only mode (product: don't hard-lock)
    if (isOfflineLocal() || consecutiveFails >= 2) {
      window.__beamIronLocalOnly = true;
      unlock("offline-local");
      if (consecutiveFails >= 8) setErr(copy().errBridge);
      return true;
    }
    // First-boot grace: wait a couple of polls before locking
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
        if (st && st.bridgeDown) {
          if (everConfirmed || readSticky() || (st.signedIn && st.user)) {
            unlock("signed");
            window.__beamIronSignedIn = true;
          } else {
            window.__beamIronLocalOnly = true;
            unlock("offline-local");
          }
          return;
        }
        // Authoritative signed-out from hydrated injector — hard gate (online)
        if (st && st.__beamAuthHydrated !== false && st.signedIn === false && !st.bridgeDown && !st.authWaiting) {
          forceSignOut();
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
    // Optimistic keep-alive only for the first poll — never leave a ghost signed-in UI
    // if the bridge authoritatively says signed out.
    if (readSticky()) {
      window.__beamIronSignedIn = true;
      unlock("signed");
    }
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
      unlock("offline-local");
    });
    window.addEventListener("beam:assistix-updated", () => {
      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn && st.user) applySigned(st.user);
        else if (st && st.bridgeDown) {
          if (everConfirmed || readSticky()) {
            unlock("signed");
            window.__beamIronSignedIn = true;
          } else {
            window.__beamIronLocalOnly = true;
            unlock("offline-local");
          }
        } else if (st && st.signedIn === false && !st.bridgeDown) forceSignOut();
      } catch {}
    });
    window.addEventListener("beam:assistix-logout", () => { try { forceSignOut(); } catch {} });
    window.addEventListener("beam:open-auth", () => { try { lock(); startLogin(); } catch {} });
    window.addEventListener("beam:sign-in-again", () => { try { lock(); startLogin(); } catch {} });
    new MutationObserver(() => {
      if (!firstPollDone) return;
      try {
        const st = window.__beamAssistixStatus;
        if (st && st.signedIn === false && !st.bridgeDown && !st.authWaiting) {
          if (!document.documentElement.classList.contains("beam-auth-locked")) lock();
          return;
        }
        if (st && st.signedIn && st.user) {
          unlock("signed");
          return;
        }
        if (st && st.bridgeDown) {
          unlock(everConfirmed || readSticky() ? "signed" : "offline-local");
          return;
        }
      } catch {}
      if (window.__beamIronLocalOnly && isOfflineLocal()) {
        unlock("offline-local");
        return;
      }
      if (window.__beamIronSignedIn && readSticky()) {
        const gate = document.getElementById(GATE_ID);
        if (gate && !gate.hidden) unlock("signed");
        return;
      }
      const st2 = window.__beamAssistixStatus;
      if (st2 && st2.signedIn === false && !st2.bridgeDown) {
        lock();
        return;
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
`;
  writeIfChanged(file, next);
}

function patchChatClient(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK)) {
    console.log("already patched", path.relative(ROOT, file));
    return;
  }
  const oldBtn = `			if (isAuth) {
				actions.push((0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "beam-gen-error-btn is-primary",
					onClick: () => {
						try { window.dispatchEvent(new CustomEvent("beam:open-auth")); } catch {}
						try { window.dispatchEvent(new CustomEvent("beam:sign-in-again")); } catch {}
					},
					children: ru ? "Войти снова" : "Sign in again"
				}, "auth"));
			}`;
  const newBtn = `			if (isAuth) {
				actions.push((0, react_jsx_runtime.jsx)("button", {
					type: "button",
					className: "beam-gen-error-btn is-primary",
					onClick: () => { /* ${MARK} */
						try { window.dispatchEvent(new CustomEvent("beam:assistix-login")); } catch {}
						try { window.dispatchEvent(new CustomEvent("beam:open-auth")); } catch {}
						try { window.dispatchEvent(new CustomEvent("beam:sign-in-again")); } catch {}
					},
					children: ru ? "Войти снова" : "Sign in again"
				}, "auth"));
			}`;
  if (!s.includes(oldBtn)) {
    // installed copy may already differ slightly — try looser replace
    const loose = /if \(isAuth\) \{\s*actions\.push\(\(0, react_jsx_runtime\.jsx\)\("button", \{\s*type: "button",\s*className: "beam-gen-error-btn is-primary",\s*onClick: \(\) => \{[\s\S]*?children: ru \? "Войти снова" : "Sign in again"\s*\}, "auth"\)\);\s*\}/;
    if (!loose.test(s)) {
      console.warn("chat Sign-in-again block not found", path.relative(ROOT, file));
      return;
    }
    s = s.replace(loose, newBtn.trim());
  } else {
    s = s.replace(oldBtn, newBtn);
  }
  writeIfChanged(file, s);
}

function patchBridgeLogo(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK + "_LOGO")) {
    console.log("already patched", path.relative(ROOT, file));
    return;
  }
  const old = `function serveLoginPage(res, req) { /* BEAM_STRICT_LOGIN_I18N — OAuth browser only */
  let logo = ''
  try {
    logo = fs.readFileSync(path.join(ROOT, 'Beam-Agent', 'logo-beam-agent.svg'), 'utf8')
  } catch {
    logo = '<svg width="280" height="60" viewBox="0 0 280 60"><text x="140" y="40" text-anchor="middle" fill="#00B3BC" font-family="Segoe UI" font-size="28" font-weight="700">Beam Agent</text></svg>'
  }`;
  const neu = `function serveLoginPage(res, req) { /* BEAM_STRICT_LOGIN_I18N — OAuth browser only */
  let logo = ''
  try { /* ${MARK}_LOGO */
    const logoCandidates = [
      path.join(__dirname, '..', 'logo-beam-agent.svg'),
      path.join(ROOT, 'Beam-Agent', 'logo-beam-agent.svg'),
      path.join(ROOT, 'logo-beam-agent.svg'),
      path.join(__dirname, 'logo-beam-agent.svg'),
    ]
    for (const cand of logoCandidates) {
      try { if (fs.existsSync(cand)) { logo = fs.readFileSync(cand, 'utf8'); break } } catch {}
    }
  } catch {}
  if (!logo) {
    logo = '<svg width="280" height="60" viewBox="0 0 280 60"><text x="140" y="40" text-anchor="middle" fill="#00B3BC" font-family="Segoe UI" font-size="28" font-weight="700">Beam Agent</text></svg>'
  }`;
  if (!s.includes(old)) {
    console.warn("serveLoginPage logo block not found", path.relative(ROOT, file));
    return;
  }
  s = s.replace(old, neu);
  writeIfChanged(file, s);
}

function patchCloudIndex(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK)) {
    console.log("already patched", path.relative(ROOT, file));
    return;
  }
  const old = `. 'window.addEventListener("beam:assistix-login",function(){'
    . 'fetch("/assistix/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:"{}",credentials:"same-origin"})'
    . '.then(function(r){return r.json();}).then(function(j){'
    . 'var url=(j&&(j.authUrl||j.loginUrl))||"/auth/login.php";'
    . 'if(url)location.href=url;'
    . '}).catch(function(){location.href="/auth/login.php";});'
    . '});'`;
  const neu = `. 'window.__beamCloudAuthRunLogin=function(){/* ${MARK} */'
    . 'fetch("/assistix/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:"{}",credentials:"same-origin"})'
    . '.then(function(r){return r.json();}).then(function(j){'
    . 'var url=(j&&(j.authUrl||j.loginUrl))||"/auth/login.php";'
    . 'if(url)location.href=url;'
    . '}).catch(function(){location.href="/auth/login.php";});'
    . '};'
    . '["beam:assistix-login","beam:open-auth","beam:sign-in-again"].forEach(function(ev){'
    . 'window.addEventListener(ev,function(){try{window.__beamCloudAuthRunLogin();}catch(e){}});'
    . '});'`;
  if (!s.includes(old)) {
    console.warn("cloud auth bridge listener not found");
    return;
  }
  s = s.replace(old, neu);
  writeIfChanged(file, s);
}

// --- targets ---
const htmlTargets = [
  path.join(ROOT, "desktop/_good-frontend-snapshot/index.html"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
].filter(Boolean);

const ironTargets = [
  path.join(ROOT, "desktop/overlays/beam-iron-auth.js"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/beam-iron-auth.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/beam-iron-auth.js"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/beam-iron-auth.js"),
];

const chatTargets = [
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js"),
];

const bridgeTargets = [
  path.join(ROOT, "dist/Beam-Agent/bridge/server.js"),
  path.join(ROOT, "desktop/bridge/server.js"),
  path.join(process.env.LOCALAPPDATA || "", "Programs/Beam-Agent/bridge/server.js"),
];

for (const f of htmlTargets) patchHtml(f);
for (const f of ironTargets) patchIron(f);
for (const f of chatTargets) patchChatClient(f);
for (const f of bridgeTargets) patchBridgeLogo(f);
patchCloudIndex(path.join(ROOT, "cloud/ship/index.php"));

console.log("done, files changed:", changed);
