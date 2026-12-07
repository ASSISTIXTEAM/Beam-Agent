import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "BEAM_GLOBAL_AUTH_UX_0131";
const LOCAL = process.env.LOCALAPPDATA || "";

function cp(src, dests) {
  const buf = fs.readFileSync(src);
  for (const d of dests) {
    if (!d) continue;
    try {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.writeFileSync(d, buf);
      console.log("copied", path.relative(ROOT, d));
    } catch (e) {
      console.warn("skip", d, e.message);
    }
  }
}

cp(path.join(ROOT, "desktop/_good-frontend-snapshot/index.html"), [
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
  path.join(LOCAL, "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/index.html"),
]);

cp(path.join(ROOT, "desktop/overlays/beam-iron-auth.js"), [
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist/beam-iron-auth.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/beam-iron-auth.js"),
  path.join(LOCAL, "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/assets/beam-iron-auth.js"),
  path.join(LOCAL, "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist/beam-iron-auth.js"),
]);

function patchChat(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK)) {
    console.log("chat already", path.relative(ROOT, file));
    return;
  }
  const re =
    /onClick:\s*\(\)\s*=>\s*\{\s*try\s*\{\s*window\.dispatchEvent\(new CustomEvent\("beam:open-auth"\)\);\s*\}\s*catch\s*\{\}\s*try\s*\{\s*window\.dispatchEvent\(new CustomEvent\("beam:sign-in-again"\)\);\s*\}\s*catch\s*\{\}\s*\}/;
  if (!re.test(s)) {
    console.warn("chat pattern miss", path.relative(ROOT, file));
    return;
  }
  s = s.replace(
    re,
    `onClick: () => { /* ${MARK} */ try { window.dispatchEvent(new CustomEvent("beam:assistix-login")); } catch {} try { window.dispatchEvent(new CustomEvent("beam:open-auth")); } catch {} try { window.dispatchEvent(new CustomEvent("beam:sign-in-again")); } catch {} }`,
  );
  fs.writeFileSync(file, s);
  console.log("chat patched", path.relative(ROOT, file));
}

for (const f of [
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js"),
  path.join(LOCAL, "Programs/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-client-ui-chat/lib/client.js"),
]) {
  patchChat(f);
}

function patchBridge(file) {
  if (!fs.existsSync(file)) return;
  let s = fs.readFileSync(file, "utf8");
  if (s.includes(MARK + "_LOGO")) {
    console.log("bridge already", path.relative(ROOT, file));
    return;
  }
  const needle = "path.join(ROOT, 'Beam-Agent', 'logo-beam-agent.svg')";
  const idx = s.indexOf(needle);
  if (idx < 0) {
    console.warn("bridge logo miss", path.relative(ROOT, file));
    return;
  }
  const start = s.lastIndexOf("function serveLoginPage", idx);
  const tryStart = s.indexOf("let logo", start);
  const marker = 'font-weight="700">Beam Agent</text></svg>\'';
  const afterCatch = s.indexOf(marker, tryStart);
  if (tryStart < 0 || afterCatch < 0) {
    console.warn("bridge bounds miss", path.relative(ROOT, file));
    return;
  }
  const end = s.indexOf("\n", afterCatch);
  const neu = `let logo = ''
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
  s = s.slice(0, tryStart) + neu + s.slice(end);
  fs.writeFileSync(file, s);
  console.log("bridge patched", path.relative(ROOT, file));
}

for (const f of [
  path.join(ROOT, "dist/Beam-Agent/bridge/server.js"),
  path.join(ROOT, "desktop/bridge/server.js"),
  path.join(LOCAL, "Programs/Beam-Agent/bridge/server.js"),
]) {
  patchBridge(f);
}

const cloud = path.join(ROOT, "cloud/ship/index.php");
let c = fs.readFileSync(cloud, "utf8");
if (!c.includes(MARK)) {
  const old =
    `. 'window.addEventListener("beam:assistix-login",function(){'` +
    `\n    . 'fetch("/assistix/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:"{}",credentials:"same-origin"})'` +
    `\n    . '.then(function(r){return r.json();}).then(function(j){'` +
    `\n    . 'var url=(j&&(j.authUrl||j.loginUrl))||"/auth/login.php";'` +
    `\n    . 'if(url)location.href=url;'` +
    `\n    . '}).catch(function(){location.href="/auth/login.php";});'` +
    `\n    . '});'`;
  const neu =
    `. 'window.__beamCloudAuthRunLogin=function(){/* ${MARK} */'` +
    `\n    . 'fetch("/assistix/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:"{}",credentials:"same-origin"})'` +
    `\n    . '.then(function(r){return r.json();}).then(function(j){'` +
    `\n    . 'var url=(j&&(j.authUrl||j.loginUrl))||"/auth/login.php";'` +
    `\n    . 'if(url)location.href=url;'` +
    `\n    . '}).catch(function(){location.href="/auth/login.php";});'` +
    `\n    . '};'` +
    `\n    . '["beam:assistix-login","beam:open-auth","beam:sign-in-again"].forEach(function(ev){'` +
    `\n    . 'window.addEventListener(ev,function(){try{window.__beamCloudAuthRunLogin();}catch(e){}});'` +
    `\n    . '});'`;
  if (!c.includes(old)) {
    // try CRLF variant
    const oldCr = old.replaceAll("\n", "\r\n");
    if (c.includes(oldCr)) {
      c = c.replace(oldCr, neu.replaceAll("\n", "\r\n"));
      fs.writeFileSync(cloud, c);
      console.log("cloud patched (crlf)");
    } else {
      console.warn("cloud listener miss");
      const i = c.indexOf('beam:assistix-login');
      console.log("near", JSON.stringify(c.slice(i - 40, i + 200)));
    }
  } else {
    c = c.replace(old, neu);
    fs.writeFileSync(cloud, c);
    console.log("cloud patched");
  }
} else {
  console.log("cloud already");
}

console.log("sync done");
