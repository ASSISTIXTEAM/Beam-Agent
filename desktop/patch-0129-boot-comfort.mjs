/**
 * Beam Agent 0.1.29 — comfortable cold start (boot comfort).
 *
 * User complaints (0.1.28): splash is always dark even in light theme, the
 * ASSISTIX ID sign-in screen flashes on launch despite a live session, and
 * the start feels slow/janky.
 *
 * Root causes found in the shipped tree:
 * 1) #beam-early-splash + framework [data-dsh-boot] CSS are hard-coded dark
 *    (#020807). Nothing resolved the app theme before first paint — the Web UI
 *    only writes html[data-ds-theme-source] after React mounts.
 * 2) The main injector's start() called
 *    ensureAuthGate({signedIn:false}) IMMEDIATELY ("Iron gate immediately"),
 *    and run()/MutationObserver/interval re-painted the gate before the first
 *    /assistix/status hydrate finished. Boot-settle then counted that gate as
 *    the first paint (kind:"auth") and released the splash onto it.
 *    Recorded baseline (light theme, live session): frame at ~970ms showed
 *    dark splash + visible oauth gate together; interactive shell at ~6.4s.
 * 3) Settle hold was 380ms and the native window had no backgroundColor, so
 *    the OS-white window frame flashed before the renderer painted.
 *
 * Fix (idempotent, NO version change — 0.1.29 is owned by the pack stamp):
 * - Head theme bootstrap (first <head> script): resolves the theme BEFORE
 *   first paint from localStorage mirror "beam-theme-choice" (kept fresh by
 *   observing html[data-ds-theme-source]), else prefers-color-scheme, and
 *   stamps html[data-beam-boot-theme]. Splash/framework-boot CSS gets light
 *   variants keyed on that attribute — no dark→light flip.
 * - Auth gate may only paint AFTER the first status hydrate confirms a real
 *   sign-out: start() no longer force-paints, run()/observer/interval are
 *   gated on authHydrated, window.__beamAuthHydrated is published, and
 *   boot-settle/watchdog no longer count a pre-hydrate gate as first paint.
 *   Iron-auth additionally needs TWO consecutive authoritative sign-out
 *   answers before locking a sticky/ever-confirmed session.
 * - Settle 380ms → 180ms; main window backgroundColor follows the theme
 *   (chromeFallbackFill) so there is no white/black native flash.
 *
 * Preserves: 0122 remount caps, 0124 settle, 0125 hard escape (≤10s),
 * 0127 blank watchdog (auth still never counts as blank — main-process
 * probe untouched), 0129 auto-resume, light-plaques CSS.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "beam-0129-boot-comfort";

const HTML_TARGETS = [
  path.join(ROOT, "desktop/_good-frontend-snapshot/index.html"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
  path.join(ROOT, "runtime/app/beam/node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@deepseek-ai/dsh-web-frontend/dist/index.html"),
];
const CSS_TARGETS = [
  path.join(ROOT, "desktop/_good-frontend-snapshot/beam-override.css"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-override.css"),
  path.join(ROOT, "runtime/app/beam/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/beam-override.css"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-override.css"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/beam-override.css"),
];
const IRON_TARGETS = [
  path.join(ROOT, "desktop/overlays/beam-iron-auth.js"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "runtime/app/beam/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/beam-iron-auth.js"),
];
const MAIN_TARGETS = [
  path.join(ROOT, "runtime/app/lib/main.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/lib/main.js"),
];

const THEME_BOOT = `<script id="beam-0129-theme-boot">
(() => {
  /* ${MARK}: resolve app theme BEFORE first paint (no dark splash flash in light theme) */
  if (window.__beam0129ThemeBoot) return;
  window.__beam0129ThemeBoot = true;
  var resolveTheme = function () {
    var t = null;
    try { t = localStorage.getItem("beam-theme-choice"); } catch (e) {}
    if (t !== "light" && t !== "dark") {
      try {
        var s = document.documentElement.getAttribute("data-ds-theme-source");
        if (s === "light" || s === "dark") t = s;
        else if (s === "system") t = (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
      } catch (e) {}
    }
    if (t !== "light" && t !== "dark") {
      t = (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
    }
    return t;
  };
  try {
    document.documentElement.setAttribute("data-beam-boot-theme", resolveTheme());
    document.documentElement.style.backgroundColor = document.documentElement.getAttribute("data-beam-boot-theme") === "light" ? "#eef5f4" : "#020807"; /* __beamThemeBg */
  } catch (e) {}
  var sync = function () {
    try {
      var s = document.documentElement.getAttribute("data-ds-theme-source");
      var v = null;
      if (s === "light" || s === "dark") v = s;
      else if (s === "system") v = (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
      if (!v) return;
      try { localStorage.setItem("beam-theme-choice", v); } catch (e) {}
      if (!window.__beamSplashLocked && document.documentElement.getAttribute("data-beam-boot-theme") !== v) {
        document.documentElement.setAttribute("data-beam-boot-theme", v);
        document.documentElement.style.backgroundColor = v === "light" ? "#eef5f4" : "#020807"; /* __beamThemeBg */
      }
    } catch (e) {}
  };
  window.__beamSyncThemeChoice = sync;
  try { new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ["data-ds-theme-source"] }); } catch (e) {}
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { sync(); setTimeout(sync, 800); setTimeout(sync, 2500); });
  else sync();
})();
</script>
<style id="beam-0129-boot-bg">html{background:#020807}html[data-beam-boot-theme="light"]{background:#eef5f4}html[data-beam-boot-theme="light"] body{background:#eef5f4}</style>`;

const SPLASH_LIGHT_CSS = `
html[data-beam-boot-theme="light"] #beam-early-splash{background:radial-gradient(640px 380px at 50% 42%,rgba(0,179,188,.13),transparent 62%),#eef5f4}
html[data-beam-boot-theme="light"] #beam-early-splash .bes-title{color:#0a2422}
html[data-beam-boot-theme="light"] #beam-early-splash .bes-spin{border-color:rgba(10,36,34,.14);border-top-color:#00B3BC;border-right-color:rgba(0,150,158,.8)}`;

const CSS_BLOCK = `
/* ${MARK}: splash + framework boot follow the app theme (html[data-beam-boot-theme] is set pre-paint) */
html[data-beam-boot-theme="light"] #beam-early-splash {
  background: radial-gradient(640px 380px at 50% 42%, rgba(0, 179, 188, 0.13), transparent 62%), #eef5f4 !important;
}
html[data-beam-boot-theme="light"] #beam-early-splash .bes-title { color: #0a2422 !important; }
html[data-beam-boot-theme="light"] #beam-early-splash .bes-spin {
  border-color: rgba(10, 36, 34, 0.14) !important;
  border-top-color: #00B3BC !important;
  border-right-color: rgba(0, 150, 158, 0.8) !important;
}
html[data-beam-boot-theme="light"] [data-dsh-boot],
html[data-beam-boot-theme="light"] [data-beam-boot],
html[data-beam-boot-theme="light"] [class*="_boot_u7vgf"] {
  --dsh-boot-label-primary: #0a2422 !important;
  --dsh-boot-label-secondary: #4a6562 !important;
  --dsh-boot-label-tertiary: #6a8380 !important;
  --dsh-boot-bg: #eef5f4 !important;
  --dsh-boot-border: rgba(10, 36, 34, 0.1) !important;
  --dsw-alias-bg-base: #eef5f4 !important;
  --dsw-alias-label-primary: #0a2422 !important;
  --dsw-alias-label-tertiary: #4a6562 !important;
  background: radial-gradient(640px 380px at 50% 42%, rgba(0, 179, 188, 0.13), transparent 62%), #eef5f4 !important;
  color: #0a2422 !important;
}
html[data-beam-boot-theme="light"] [data-dsh-boot] [class*="_wordmark_"],
html[data-beam-boot-theme="light"] [class*="_boot_u7vgf"] [class*="_wordmark_"] {
  color: #0a2422 !important;
}
`;

function rep(s, oldStr, newStr, label, { required = false } = {}) {
  if (newStr.includes(MARK) && (s.includes(newStr) || s.includes(newStr.replace(/\n/g, "\r\n")))) return { s, n: 0, already: true };
  const variants = [oldStr, oldStr.replace(/\n/g, "\r\n")];
  for (const v of variants) {
    if (s.includes(v)) {
      const out = newStr.includes("\r") || !v.includes("\r") ? newStr : newStr.replace(/\n/g, "\r\n");
      return { s: s.split(v).join(out), n: s.split(v).length - 1, already: false };
    }
  }
  if (required) throw new Error(`${MARK}: anchor missing (${label}): ${oldStr.slice(0, 90)}`);
  console.warn(`${MARK}: anchor not found (skipped):`, label);
  return { s, n: 0, already: false };
}

function scriptBlock(s, id) {
  const open = `<script id="${id}">`;
  const i = s.indexOf(open);
  if (i < 0) return null;
  const j = s.indexOf("</script>", i);
  if (j < 0) return null;
  return { i, j: j + "</script>".length, body: s.slice(i, j + "</script>".length) };
}

function patchHtml(file) {
  let s = fs.readFileSync(file, "utf8");
  const before = s;
  const edits = [];

  // 1) theme bootstrap as the first thing after charset (before any paint)
  if (!s.includes('id="beam-0129-theme-boot"')) {
    const anchor = '<meta charset="utf-8" />';
    if (!s.includes(anchor)) throw new Error(`${MARK}: charset anchor missing in ${file}`);
    s = s.replace(anchor, anchor + "\n" + THEME_BOOT);
    edits.push("theme-boot");
  } else {
    // upgrade earlier 0129 theme-boot scripts (no html background) in place
    const tb = scriptBlock(s, "beam-0129-theme-boot");
    if (tb && !tb.body.includes("__beamThemeBg")) {
      const scriptOnly = THEME_BOOT.slice(0, THEME_BOOT.indexOf("</script>") + "</script>".length);
      s = s.slice(0, tb.i) + scriptOnly + s.slice(tb.j);
      edits.push("theme-boot-bg-upgrade");
    }
  }

  // 2) light variants inside the inline early-splash stylesheet
  const splashCssAnchor = '@media (prefers-reduced-motion:reduce){#beam-early-splash .bes-mark,#beam-early-splash .bes-spin{animation:none}}';
  if (s.includes('id="beam-early-splash-css"') && !s.includes('html[data-beam-boot-theme="light"] #beam-early-splash{background')) {
    const r = rep(s, splashCssAnchor, splashCssAnchor + SPLASH_LIGHT_CSS, "splash-light-css", { required: true });
    s = r.s; edits.push("splash-light-css");
  }

  // 3) main injector: never paint the auth gate before the first hydrate
  let r = rep(s,
    `    // Iron gate immediately — app must not be usable without ASSISTIX ID.\n    ensureAuthGate({ signedIn: false, user: null }, { force: true });`,
    `    // ${MARK}: NO auth gate before the first status hydrate — a live session\n    // must never flash the sign-in screen; the splash covers until auth is known.\n    try { const g0 = gateEl(); if (g0) { g0.hidden = true; g0.setAttribute("hidden", ""); } } catch {}`,
    "start-no-gate", { required: true });
  s = r.s; if (r.n) edits.push("start-no-gate");

  // 0.1.31+ trees often already carry authHydrated guards via boot-comfort
  // and/or beam-loader-0131 (force:false observer). Treat those as applied.
  if (s.includes("authHydrated && !isSignedPayload(lastData)")) {
    edits.push("observer-no-gate:already");
  } else {
    r = rep(s,
      `    if (!isSignedPayload(lastData)) {\n      ensureAuthGate(lastData || { signedIn: false, user: null }, { force: true });\n    }`,
      `    if (authHydrated && !isSignedPayload(lastData)) { /* ${MARK}: no gate pre-hydrate */\n      ensureAuthGate(lastData || { signedIn: false, user: null }, { force: true });\n    }`,
      "observer-no-gate", { required: true });
    s = r.s; if (r.n) edits.push("observer-no-gate");
  }

  if (s.includes("authHydrated && !isSignedPayload(lastData)")) {
    edits.push("interval-no-gate:already");
  } else {
    r = rep(s,
      `      if (!isSignedPayload(lastData)) {\n        const g = gateEl();`,
      `      if (authHydrated && !isSignedPayload(lastData)) { /* ${MARK}: no gate pre-hydrate */\n        const g = gateEl();`,
      "interval-no-gate", { required: true });
    s = r.s; if (r.n) edits.push("interval-no-gate");
  }

  if (s.includes("authHydrated) ensureAuthGate(data") || s.includes("if (authHydrated) ensureAuthGate(data")) {
    edits.push("run-no-gate:already");
  } else {
    r = rep(s,
      `      ensureAuthGate(data, { force: !isSignedPayload(data) });`,
      `      if (authHydrated) ensureAuthGate(data, { force: !isSignedPayload(data) }); /* ${MARK}: no gate pre-hydrate */`,
      "run-no-gate", { required: true });
    s = r.s; if (r.n) edits.push("run-no-gate");
  }

  if (s.includes("window.__beamAuthHydrated = authHydrated")) {
    // already published (incl. BEAM_GLOBAL_AUTH_UX_0131 Object.assign form)
    edits.push("publish-hydrated:already");
  } else {
    r = rep(s,
      `      window.__beamAssistixStatus = lastData;`,
      `      window.__beamAssistixStatus = lastData;\n      try { window.__beamAuthHydrated = authHydrated; } catch {} /* ${MARK}: settle/watchdog read this */`,
      "publish-hydrated", { required: true });
    s = r.s; if (r.n) edits.push("publish-hydrated");
  }

  // 4) boot-settle: snappier handoff + auth is first paint only once hydrated
  const settle = scriptBlock(s, "beam-0124-boot-settle");
  if (!settle) throw new Error(`${MARK}: boot-settle script missing in ${file}`);
  let body = settle.body;
  let sr = rep(body, "const SETTLE_MS = 380;", `const SETTLE_MS = 180; /* ${MARK}: snappier handoff, still settle-gated */`, "settle-ms");
  body = sr.s; if (sr.n) edits.push("settle-ms");
  sr = rep(body,
    `    if (!gate || gate.hidden) return false;`,
    `    if (!gate || gate.hidden) return false;\n    if (window.__beamAuthHydrated === false) return false; /* ${MARK}: pre-hydrate gate is not a first paint */`,
    "settle-auth-guard");
  body = sr.s; if (sr.n) edits.push("settle-auth-guard");
  s = s.slice(0, settle.i) + body + s.slice(settle.j);

  // 5) splash watchdog: do not release the splash onto a pre-hydrate gate
  const wd = scriptBlock(s, "beam-splash-watchdog");
  if (!wd) throw new Error(`${MARK}: splash watchdog missing in ${file}`);
  body = wd.body;
  sr = rep(body,
    `    const gate = document.getElementById("beam-auth-gate");\n    if (gate && !gate.hidden) {`,
    `    if (window.__beamAuthHydrated === false) return false; /* ${MARK}: splash only until auth is known */\n    const gate = document.getElementById("beam-auth-gate");\n    if (gate && !gate.hidden) {`,
    "watchdog-auth-guard");
  body = sr.s; if (sr.n) edits.push("watchdog-auth-guard");
  s = s.slice(0, wd.i) + body + s.slice(wd.j);

  const need = ['id="beam-0129-theme-boot"', "__beamAuthHydrated = authHydrated", "SETTLE_MS = 180"];
  for (const n of need) if (!s.includes(n)) throw new Error(`${MARK}: post-check missing "${n}" in ${file}`);
  // "no gate pre-hydrate" comment OR equivalent authHydrated guard from loader-0131
  if (!s.includes("no gate pre-hydrate") && !s.includes("authHydrated && !isSignedPayload(lastData)")) {
    throw new Error(`${MARK}: post-check missing pre-hydrate gate guard in ${file}`);
  }

  if (s !== before) fs.writeFileSync(file, s);
  console.log("html", path.relative(ROOT, file), "edits:", edits.join(",") || "(already)");
  return edits.length;
}

function patchCss(file) {
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK + ": splash + framework boot follow")) { console.log("css ok", path.relative(ROOT, file)); return 0; }
  s = s.trimEnd() + "\n" + CSS_BLOCK;
  fs.writeFileSync(file, s);
  console.log("css", path.relative(ROOT, file), "+themed-splash");
  return 1;
}

function patchIron(file) {
  let s = fs.readFileSync(file, "utf8");
  // 0.1.31 global auth UX replaces streak soft-gate with explicit online hard-gate
  // + offline-local mode. Do not rewrite that iron overlay.
  if (s.includes("BEAM_GLOBAL_AUTH_UX_0131")) {
    console.log("iron", path.relative(ROOT, file), "edits: skip-0131-global-auth");
    return 0;
  }
  const before = s;
  const edits = [];
  let r = rep(s,
    `  let everConfirmed = readSticky();`,
    `  let everConfirmed = readSticky();\n  let signedOutStreak = 0; /* ${MARK} */`,
    "iron-streak-decl", { required: true });
  s = r.s; if (r.n) edits.push("streak-decl");
  r = rep(s,
    `  const applySigned = (user) => {\n    consecutiveFails = 0;`,
    `  const applySigned = (user) => {\n    signedOutStreak = 0; /* ${MARK} */\n    consecutiveFails = 0;`,
    "iron-signed-reset", { required: true });
  s = r.s; if (r.n) edits.push("signed-reset");
  r = rep(s,
    `  const applySignedOut = () => {\n    consecutiveFails = 0;`,
    `  const applySignedOut = () => {\n    /* ${MARK}: a sticky/ever-confirmed session needs TWO consecutive\n       authoritative sign-out answers before the gate may appear — one\n       startup-blip "signedIn:false" must never flash the login wall. */\n    if (everConfirmed || readSticky()) {\n      signedOutStreak += 1;\n      if (signedOutStreak < 2) { unlock(); return; }\n    }\n    signedOutStreak = 0;\n    consecutiveFails = 0;`,
    "iron-signedout-guard", { required: true });
  s = r.s; if (r.n) edits.push("signedout-guard");
  if (!s.includes("signedOutStreak < 2")) throw new Error(`${MARK}: iron post-check failed in ${file}`);
  if (s !== before) fs.writeFileSync(file, s);
  console.log("iron", path.relative(ROOT, file), "edits:", edits.join(",") || "(already)");
  return edits.length;
}

function patchMain(file) {
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK + ": window matches theme")) { console.log("main ok", path.relative(ROOT, file)); return 0; }
  // Later white-boot / theme patches may already set backgroundColor.
  if (/backgroundColor:\s*(chromeFallbackFill\(\)|"[^"]+")/.test(s) && s.includes("width: 1280")) {
    console.log("main ok", path.relative(ROOT, file), "(bg already)");
    return 0;
  }
  const r = rep(s,
    `\t\twidth: 1280,\n\t\theight: 820,\n\t\tminWidth: 520,`,
    `\t\twidth: 1280,\n\t\theight: 820,\n\t\tbackgroundColor: chromeFallbackFill(), /* ${MARK}: window matches theme before first paint */\n\t\tminWidth: 520,`,
    "main-bg", { required: true });
  s = r.s;
  fs.writeFileSync(file, s);
  console.log("main", path.relative(ROOT, file), "+window-bg");
  return 1;
}

let total = 0;
for (const f of HTML_TARGETS) { if (!fs.existsSync(f)) { console.warn("missing html", f); continue; } total += patchHtml(f); }
for (const f of CSS_TARGETS) { if (!fs.existsSync(f)) { console.warn("missing css", f); continue; } total += patchCss(f); }
for (const f of IRON_TARGETS) { if (!fs.existsSync(f)) { console.warn("missing iron", f); continue; } total += patchIron(f); }
for (const f of MAIN_TARGETS) { if (!fs.existsSync(f)) { console.warn("missing main", f); continue; } total += patchMain(f); }
console.log("done", MARK, "touches", total, "(version untouched — stays 0.1.29)");
