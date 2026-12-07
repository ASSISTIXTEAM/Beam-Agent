/**
 * Beam 0.1.31 auth UX proof harness.
 * Static markers + live bridge behavior. Writes desktop/_prove-auth-0131-out.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOME = process.env.USERPROFILE || process.env.HOME || "";
const LOCAL = process.env.LOCALAPPDATA || "";
const outPath = path.join(ROOT, "desktop/_prove-auth-0131-out.json");
const proof = { at: new Date().toISOString(), version: "0.1.31", checks: [], ok: true };

function check(name, pass, detail) {
  proof.checks.push({ name, pass: !!pass, detail: detail || null });
  if (!pass) proof.ok = false;
  console.log(pass ? "PASS" : "FAIL", name, detail || "");
}

const appHtml = path.join(
  LOCAL,
  "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html",
);
const iron = path.join(
  LOCAL,
  "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js",
);
const chat = path.join(
  LOCAL,
  "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js",
);
const pkg = path.join(LOCAL, "Programs/Beam-Agent/resources/app/package.json");
const snap = path.join(ROOT, "desktop/_good-frontend-snapshot/index.html");
const cloud = path.join(ROOT, "cloud/ship/index.php");

const html = fs.existsSync(appHtml) ? fs.readFileSync(appHtml, "utf8") : "";
const ironJs = fs.existsSync(iron) ? fs.readFileSync(iron, "utf8") : "";
const chatJs = fs.existsSync(chat) ? fs.readFileSync(chat, "utf8") : "";
const snapHtml = fs.existsSync(snap) ? fs.readFileSync(snap, "utf8") : "";
const cloudPhp = fs.existsSync(cloud) ? fs.readFileSync(cloud, "utf8") : "";
const pkgJ = fs.existsSync(pkg) ? JSON.parse(fs.readFileSync(pkg, "utf8")) : {};

check("installed-version-0.1.31", pkgJ.version === "0.1.31", pkgJ.version);
check("html-global-auth-mark", html.includes("BEAM_GLOBAL_AUTH_UX_0131"));
check("html-sign-in-again-wired", html.includes('beam:sign-in-again') && html.includes("runAssistixLogin"));
check("html-offline-local", html.includes("offline-local") && html.includes("forceLogin"));
check("html-clears-iron-sticky", html.includes('localStorage.removeItem("beam-iron-signed")'));
check("snap-matches-mark", snapHtml.includes("BEAM_GLOBAL_AUTH_UX_0131"));
check("iron-global-auth", ironJs.includes("BEAM_GLOBAL_AUTH_UX_0131") && ironJs.includes("offline-local"));
check("iron-no-ghost-unlock-on-signedout", ironJs.includes("forceSignOut") && ironJs.includes("isOfflineLocal"));
check("chat-sign-in-dispatches-assistix-login", /BEAM_GLOBAL_AUTH_UX_0131[\s\S]{0,200}beam:assistix-login/.test(chatJs));
check("cloud-wires-sign-in-again", cloudPhp.includes("BEAM_GLOBAL_AUTH_UX_0131") && cloudPhp.includes("beam:sign-in-again"));
check("cloud-no-localhost-bridge-left", !cloudPhp.includes("127.0.0.1:17865") || cloudPhp.includes("str_replace('http://127.0.0.1:17865'"));

const BRIDGE = "http://127.0.0.1:17865";
async function bridgeJson(pathname, opts) {
  const r = await fetch(BRIDGE + pathname, { ...opts, cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

try {
  const health = await fetch(BRIDGE + "/health", { cache: "no-store" });
  check("bridge-health", health.ok, String(health.status));
} catch (e) {
  check("bridge-health", false, String(e.message || e));
}

try {
  const st = await bridgeJson("/assistix/status");
  check("status-reachable", st.status === 200, JSON.stringify({ signedIn: st.j.signedIn }));
  const authUrl = String(st.j.authUrl || st.j.loginUrl || "");
  check("status-authurl-id", /^https:\/\/id\.assistix\.org\//.test(authUrl), authUrl.slice(0, 120));
  // When unsigned, bridge must not invent a user
  if (st.j.signedIn === false) {
    check("unsigned-no-user", st.j.user == null, JSON.stringify(st.j.user));
  } else {
    check("signed-has-user", !!(st.j.user && (st.j.user.email || st.j.user.display_name || st.j.user.name)), "signed");
  }
} catch (e) {
  check("status-reachable", false, String(e.message || e));
}

try {
  const login = await bridgeJson("/assistix/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const url = String(login.j.authUrl || login.j.loginUrl || "");
  check("login-post-ok", login.status === 200 && url.startsWith("https://id.assistix.org/"), url.slice(0, 140));
} catch (e) {
  check("login-post-ok", false, String(e.message || e));
}

try {
  await bridgeJson("/assistix/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: true }),
  });
  const a = await bridgeJson("/assistix/me");
  await new Promise((r) => setTimeout(r, 1000));
  const b = await bridgeJson("/assistix/me");
  check("logout-sticky", a.j.signedIn === false && b.j.signedIn === false, JSON.stringify({ a: a.j.signedIn, b: b.j.signedIn }));
} catch (e) {
  check("logout-sticky", false, String(e.message || e));
}

try {
  const r = await fetch(BRIDGE + "/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: "tide", messages: [{ role: "user", content: "hi" }], max_tokens: 16 }),
  });
  const body = await r.text();
  check(
    "unsigned-ai-blocked",
    r.status === 401 || /not_signed_in|AUTH|sign.?in/i.test(body),
    `status=${r.status} body=${body.slice(0, 120)}`,
  );
} catch (e) {
  check("unsigned-ai-blocked", false, String(e.message || e));
}

// Login page should not 500
try {
  const r = await fetch(BRIDGE + "/assistix/login", { cache: "no-store" });
  const t = await r.text();
  check("login-page-ok", r.ok && /ASSISTIX|Beam Agent|id\.assistix/i.test(t), `status=${r.status} len=${t.length}`);
} catch (e) {
  check("login-page-ok", false, String(e.message || e));
}

fs.writeFileSync(outPath, JSON.stringify(proof, null, 2));
console.log(proof.ok ? "ALL PASS" : "SOME FAILED", outPath);
process.exit(proof.ok ? 0 : 1);
