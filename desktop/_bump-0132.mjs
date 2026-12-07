import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FROM = "0.1.31";
const TO = "0.1.32";
const LOCAL = process.env.LOCALAPPDATA || "";

function bumpPkg(f) {
  if (!fs.existsSync(f)) return;
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  if (j.version === FROM || j.version === "0.1.30" || j.version === "0.1.31") {
    const before = j.version;
    j.version = TO;
    fs.writeFileSync(f, JSON.stringify(j, null, 2) + "\n");
    console.log("pkg", path.relative(ROOT, f), before, "->", TO);
  } else {
    console.log("pkg skip", path.relative(ROOT, f), j.version);
  }
}

function bumpRt(f) {
  if (!fs.existsSync(f)) return;
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  if (j.release && (j.release.version === FROM || j.release.version === "0.1.30" || j.release.version === "0.1.31")) {
    const before = j.release.version;
    j.release.version = TO;
    fs.writeFileSync(f, JSON.stringify(j) + "\n");
    console.log("rt", path.relative(ROOT, f), before, "->", TO);
  }
}

function bumpText(f, pairs) {
  if (!fs.existsSync(f)) return;
  let s = fs.readFileSync(f, "utf8");
  const before = s;
  for (const [a, b] of pairs) s = s.split(a).join(b);
  if (s !== before) {
    fs.writeFileSync(f, s);
    console.log("txt", path.relative(ROOT, f));
  } else {
    console.log("txt unchanged", path.relative(ROOT, f));
  }
}

for (const p of [
  "runtime/app/package.json",
  "runtime/app/beam/package.json",
  "dist/Beam-Agent/resources/app/package.json",
  "dist/Beam-Agent/resources/app/beam/package.json",
  path.join(LOCAL, "Programs/Beam-Agent/resources/app/package.json"),
]) {
  bumpPkg(path.isAbsolute(p) ? p : path.join(ROOT, p));
}

for (const p of [
  "runtime/app/beam/desktop-runtime.json",
  "dist/Beam-Agent/resources/app/beam/desktop-runtime.json",
  path.join(LOCAL, "Programs/Beam-Agent/resources/app/beam/desktop-runtime.json"),
]) {
  bumpRt(path.isAbsolute(p) ? p : path.join(ROOT, p));
}

bumpText(path.join(ROOT, "desktop/package-installer.mjs"), [
  ["IS_BETA ? '0.1.23-beta' : '0.1.31'", "IS_BETA ? '0.1.23-beta' : '0.1.32'"],
  ["IS_BETA ? '0.1.23.0' : '0.1.31.0'", "IS_BETA ? '0.1.23.0' : '0.1.32.0'"],
  ["const stamp = '0.1.31'", "const stamp = '0.1.32'"],
]);

bumpText(path.join(ROOT, "desktop/installer/beam-agent.iss"), [
  ['#define MyAppVersion "0.1.31"', '#define MyAppVersion "0.1.32"'],
  ['#define MyVersionInfo "0.1.31.0"', '#define MyVersionInfo "0.1.32.0"'],
  ["Beam-Agent-0.1.31-Setup", "Beam-Agent-0.1.32-Setup"],
]);

bumpText(path.join(ROOT, "desktop/installer/deploy-early-alpha.py"), [
  ['VERSION = "0.1.31"', 'VERSION = "0.1.32"'],
  ["Beam-Agent-0.1.31-Setup.exe", "Beam-Agent-0.1.32-Setup.exe"],
]);

bumpText(path.join(ROOT, "desktop/installer/write-update-feeds.mjs"), [
  ["process.env.BEAM_VERSION || '0.1.31'", "process.env.BEAM_VERSION || '0.1.32'"],
]);

bumpText(path.join(ROOT, "runtime/app/lib/main.js"), [
  ['return "0.1.31";', 'return "0.1.32";'],
]);

console.log("bump done");
