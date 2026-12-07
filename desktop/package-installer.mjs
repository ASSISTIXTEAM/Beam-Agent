/**
 * Package Beam Agent Early Alpha Windows installer (Inno Setup).
 * Syncs current shippable runtime + bridge into dist, then compiles Setup.exe.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist', 'Beam-Agent')
const RUNTIME_APP = path.join(ROOT, 'runtime', 'app')
const BRIDGE_SRC = path.join(ROOT, 'desktop', 'bridge')
const ISS = path.join(ROOT, 'desktop', 'installer', 'beam-agent.iss')
const OUT_DIR = path.join(ROOT, 'dist', 'installers')
const README_OUT = path.join(OUT_DIR, 'EARLY-ALPHA-TESTERS.md')

const ISCC_CANDIDATES = [
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 7', 'ISCC.exe'),
  'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe',
  'C:\\Program Files\\Inno Setup 6\\ISCC.exe',
  'C:\\Program Files\\Inno Setup 7\\ISCC.exe',
]

function mustExist(p, label = p) {
  if (!fs.existsSync(p)) throw new Error(`Missing: ${label}`)
}

function copyRecursive(src, dest, { excludes = [] } = {}) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (excludes.includes(entry.name)) continue
    if (entry.name === '.env' || entry.name.endsWith('.env') || entry.name.startsWith('.env.')) continue
    if (entry.name.endsWith('.log')) continue
    const s = path.join(src, entry.name)
    const d = path.join(dest, entry.name)
    if (entry.isDirectory()) copyRecursive(s, d, { excludes })
    else fs.copyFileSync(s, d)
  }
}

function robocopy(src, dest) {
  // Mirror app tree efficiently on Windows; /MIR keeps dist app coherent with runtime.
  // Higher retries: AV / indexer can briefly lock coolicons assets during pack.
  const r = spawnSync(
    'robocopy',
    [src, dest, '/MIR', '/R:8', '/W:2', '/NFL', '/NDL', '/NJH', '/NJS', '/NP', '/XD', 'node_modules\\.cache'],
    { encoding: 'utf8', windowsHide: true },
  )
  // robocopy exit codes 0–7 are success
  if (r.status != null && r.status >= 8) {
    throw new Error(`robocopy failed (${r.status}): ${r.stderr || r.stdout || ''}`)
  }
}

function findIscc() {
  for (const p of ISCC_CANDIDATES) {
    if (p && fs.existsSync(p)) return p
  }
  const which = spawnSync('where.exe', ['ISCC.exe'], { encoding: 'utf8', windowsHide: true })
  const line = (which.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean)
  if (line && fs.existsSync(line)) return line
  return null
}

/** Windows AV/indexer can briefly lock package.json / main.js mid-pack. */
function runNodePatch(scriptPath, { required = true, retries = 4, label } = {}) {
  const name = label || path.basename(scriptPath)
  let last = null
  for (let i = 0; i < retries; i++) {
    const r = spawnSync(process.execPath, [scriptPath], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status === 0) return r
    last = r
    const errText = `${r.stderr || ''}\n${r.stdout || ''}`
    const lockish = /UNKNOWN: unknown error, open|EBUSY|EPERM|EACCES|resource busy|locked/i.test(errText)
    if (!lockish || i === retries - 1) break
    const waitMs = 700 * (i + 1)
    console.warn(`→ ${name} hit file lock; retry ${i + 1}/${retries - 1} in ${waitMs}ms`)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs)
  }
  if (required) throw new Error(`${name} failed (${last && last.status})`)
  console.warn(`→ ${name} exited`, last && last.status)
  return last
}

function stripEnvFiles(dir) {
  if (!fs.existsSync(dir)) return 0
  let n = 0
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) n += stripEnvFiles(full)
    else if (entry.name === '.env' || entry.name.endsWith('.env') || /^\.env\./.test(entry.name)) {
      fs.unlinkSync(full)
      n++
      console.log('  removed secret/env file:', path.relative(DIST, full))
    }
  }
  return n
}

const IS_BETA = process.env.BEAM_BETA === '1'
const INSTALLER_VERSION = IS_BETA ? '0.1.23-beta' : '0.1.32'
const INSTALLER_VERSION_INFO = IS_BETA ? '0.1.23.0' : '0.1.32.0'
const INSTALLER_EXE = `Beam-Agent-${INSTALLER_VERSION}-Setup.exe`
const UPDATE_FEED_URL = 'https://agent.assistix.org/download/'
const APP_UPDATE_YML_SRC = path.join(ROOT, 'desktop', 'installer', 'app-update.yml')
if (IS_BETA) console.log('→ BETA pack mode:', INSTALLER_VERSION)

function sha512Base64(filePath) {
  const hash = crypto.createHash('sha512')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('base64')
}

function writeUpdateFeeds(artifactPath) {
  const size = fs.statSync(artifactPath).size
  const digest = sha512Base64(artifactPath)
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(artifactPath)).digest('hex')
  const releaseDate = new Date().toISOString()
  const ghUrl = `https://github.com/ASSISTIXTEAM/Beam-Agent/releases/download/v${INSTALLER_VERSION}/${INSTALLER_EXE}`
  const body =
    `version: ${INSTALLER_VERSION}\n` +
    `files:\n` +
    `  - url: ${ghUrl}\n` +
    `    sha512: ${digest}\n` +
    `    size: ${size}\n` +
    `path: ${ghUrl}\n` +
    `sha512: ${digest}\n` +
    `releaseDate: '${releaseDate}'\n`
  // BETA must never overwrite stable latest/nightly feeds.
  const feedNames = IS_BETA ? ['beta.yml'] : ['nightly.yml', 'latest.yml']
  for (const name of feedNames) {
    const out = path.join(OUT_DIR, name)
    fs.writeFileSync(out, body)
    console.log('→ Wrote update feed', out)
  }
  fs.writeFileSync(
    path.join(OUT_DIR, IS_BETA ? 'update-feed-meta-beta.json' : 'update-feed-meta.json'),
    JSON.stringify(
      {
        version: INSTALLER_VERSION,
        beta: IS_BETA,
        file: INSTALLER_EXE,
        size,
        sha512: digest,
        sha256,
        feedUrl: UPDATE_FEED_URL,
        urls: {
          page: UPDATE_FEED_URL,
          exe: ghUrl,
          github: `https://github.com/ASSISTIXTEAM/Beam-Agent/releases/tag/v${INSTALLER_VERSION}`,
          beta: `${UPDATE_FEED_URL}beta.yml`,
          nightly: `${UPDATE_FEED_URL}nightly.yml`,
          latest: `${UPDATE_FEED_URL}latest.yml`,
        },
      },
      null,
      2,
    ) + '\n',
  )
}

function findSignTool() {
  const which = spawnSync('where.exe', ['signtool.exe'], { encoding: 'utf8', windowsHide: true })
  const line = (which.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean)
  if (line && fs.existsSync(line)) return line
  const pf = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  const roots = [
    path.join(pf, 'Windows Kits', '10', 'bin'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Windows Kits', '10', 'bin'),
  ]
  for (const root of roots) {
    if (!fs.existsSync(root)) continue
    const versions = fs.readdirSync(root).sort().reverse()
    for (const ver of versions) {
      for (const arch of ['x64', 'x86']) {
        const candidate = path.join(root, ver, arch, 'signtool.exe')
        if (fs.existsSync(candidate)) return candidate
      }
    }
  }
  return null
}

/**
 * Sign Setup.exe when BEAM_SIGN_* / WIN_CSC_* material is available.
 * Returns { signed: boolean, reason: string }.
 */
function maybeSignInstaller(artifactPath) {
  const pfx = process.env.BEAM_SIGN_PFX || process.env.WIN_CSC_LINK || ''
  const password = process.env.BEAM_SIGN_PFX_PASSWORD || process.env.BEAM_SIGN_PASSWORD || process.env.WIN_CSC_KEY_PASSWORD || ''
  const thumbprint = (process.env.BEAM_SIGN_THUMBPRINT || '').replace(/\s+/g, '')
  const timestamp = process.env.BEAM_SIGN_TIMESTAMP || 'http://timestamp.digicert.com'
  const description = process.env.BEAM_SIGN_DESC || 'Beam Agent Setup'

  if (!pfx && !thumbprint) {
    return {
      signed: false,
      reason: 'no cert env (set BEAM_SIGN_PFX + BEAM_SIGN_PFX_PASSWORD, or BEAM_SIGN_THUMBPRINT) — see desktop/installer/CODE-SIGNING.md',
    }
  }
  const signtool = findSignTool()
  if (!signtool) {
    return { signed: false, reason: 'signtool.exe not found (install Windows SDK)' }
  }

  const args = ['sign', '/fd', 'SHA256', '/td', 'SHA256', '/tr', timestamp, '/d', description]
  if (thumbprint) {
    args.push('/sha1', thumbprint)
  } else {
    if (!fs.existsSync(pfx)) return { signed: false, reason: `PFX not found: ${pfx}` }
    args.push('/f', pfx)
    if (password) args.push('/p', password)
  }
  args.push(artifactPath)

  console.log('→ Signing installer with', signtool)
  const r = spawnSync(signtool, args, { encoding: 'utf8', windowsHide: true })
  if (r.status !== 0) {
    const err = (r.stderr || r.stdout || '').trim().slice(0, 500)
    return { signed: false, reason: `signtool failed (${r.status}): ${err}` }
  }
  return { signed: true, reason: 'signed' }
}

function writeTesterReadme() {
  const text = `# Beam Agent — Early Alpha (Windows)

**Version:** \`${INSTALLER_VERSION}\`  
Installer: \`${INSTALLER_EXE}\`  
Publisher: **ASSISTIX** · Authorized testers only

## Install

1. Run \`${INSTALLER_EXE}\` (no admin required).
2. Accept the license agreement (use-only; no redistribution or reverse engineering).
3. Optional: create a desktop shortcut.
4. Finish, then launch **Beam Agent** from the Start menu.

## First launch

1. Sign in with **ASSISTIX ID** when prompted.
2. Create a project and start chatting.
3. No API secrets are bundled — access is via ASSISTIX ID at runtime.

App data is stored locally on this computer.

## Notes

- **LibreOffice** (optional, system install) may improve document preview (\`.docx\`). The app works without it.
- In-app updates: **Check for Updates…** / **Проверить обновления…**
- Public download page: \`${UPDATE_FEED_URL}\`

## Uninstall

Use **Удалить Beam Agent** in the Start menu, or Windows Apps & features. Local app data is kept unless you delete it manually.

## License

By installing you agree to the EULA shown by the installer: use only; no redistribution, reverse engineering, or disclosure of confidential/technical product details. ASSISTIX retains all rights.
`
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(README_OUT, text)
  console.log('→ Wrote', README_OUT)
}

console.log('=== Beam Agent Early Alpha packager ===')
mustExist(DIST, 'dist/Beam-Agent')
mustExist(path.join(DIST, 'Beam Agent.exe'))
mustExist(ISS)

if (fs.existsSync(RUNTIME_APP)) {
  console.log('→ Syncing runtime/app → dist/.../resources/app')
  const appDest = path.join(DIST, 'resources', 'app')
  fs.mkdirSync(appDest, { recursive: true })
  robocopy(RUNTIME_APP, appDest)
} else {
  console.warn('→ runtime/app missing — packaging existing dist app as-is')
}

if (fs.existsSync(BRIDGE_SRC)) {
  console.log('→ Syncing desktop/bridge → dist/bridge')
  const bridgeDest = path.join(DIST, 'bridge')
  fs.rmSync(bridgeDest, { recursive: true, force: true })
  copyRecursive(BRIDGE_SRC, bridgeDest)
}

// Refresh silent launchers / beam-home env wiring into dist.
{
  const silent = path.join(ROOT, 'desktop', 'fix-silent-launch.mjs')
  if (fs.existsSync(silent)) {
    console.log('→ Applying fix-silent-launch.mjs')
    const r = spawnSync(process.execPath, [silent], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  fix-silent-launch exited', r.status)
  }
}
{
  const ship = path.join(ROOT, 'desktop', 'ship-stability-tray.mjs')
  if (fs.existsSync(ship)) {
    console.log('→ Applying ship-stability-tray.mjs')
    const r = spawnSync(process.execPath, [ship], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  ship-stability-tray exited', r.status)
  }
}
{
  const fixBundles = path.join(ROOT, 'desktop', 'fix-profile-dsh-bundles.mjs')
  if (fs.existsSync(fixBundles)) {
    console.log('→ Applying fix-profile-dsh-bundles.mjs (dsh.profile.bundles boot fix)')
    const r = spawnSync(process.execPath, [fixBundles], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  fix-profile-dsh-bundles exited', r.status)
  }
}
{
  const fix = path.join(ROOT, 'desktop', 'fix-missing-credential.mjs')
  if (fs.existsSync(fix)) {
    console.log('→ Applying fix-missing-credential.mjs')
    const r = spawnSync(process.execPath, [fix], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  fix-missing-credential exited', r.status)
  }
}

{
  const enable = path.join(ROOT, 'desktop', 'enable-beam-updates.mjs')
  if (fs.existsSync(enable)) {
    console.log('→ Enabling Beam auto-update (feed + Inno install hook + RU copy)')
    const r = spawnSync(process.execPath, [enable], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  enable-beam-updates exited', r.status)
  }
}

// Critical boot/runtime + product UX patches — must survive runtime→dist sync.
// NOTE: Do NOT re-run foot/icon "harden" / failsafe / guide-fill rewriters here —
// they smash coolicons + blank the sidebar. Foot blanking is handled by a minimal
// :has(#beam-side-limits .bsl-profile) CSS gate already in the canonical frontend.
for (const name of [
  'patch-runtime-version-soft.mjs',
  'patch-boot-ipc-host-only.mjs',
  'patch-boot-ready-cap.mjs',
  'patch-boot-rev-recover.mjs',
  'patch-black-never-forever.mjs',
  '_inject-black-v2-interval.mjs',
  'patch-host-inactive-0121.mjs',
  'beam-splash-redesign.mjs',
  // 0.1.11 product surface (idempotent) — durable session + non-foot UX
  'patch-settings-profile-limits.mjs',
  'patch-quotas-ux-clarity.mjs',
  'patch-settings-nav-extras.mjs',
  'patch-015-limits-about-errors.mjs',
  'patch-locale-updates.mjs',
  'patch-logout-sticky.mjs',
  'patch-locale-strict.mjs',
  'patch-session-persist.mjs',
  'patch-iron-auth-gate.mjs',
  'patch-sidebar-profile-foot.mjs',
]) {
  const script = path.join(ROOT, 'desktop', name)
  if (!fs.existsSync(script)) continue
  console.log('→ Applying', name)
  const r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) console.warn(' ', name, 'exited', r.status)
}

// 0.1.15 Limits rings + TurnError actions (Python heal handles destructured-param replace).
{
  const fixLimits = path.join(ROOT, 'desktop', '_fix015_limits_turnerror.mjs')
  if (fs.existsSync(fixLimits)) {
    console.log('→ Applying _fix015_limits_turnerror.mjs')
    const r = spawnSync(process.execPath, [fixLimits], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
  }
  const heal = path.join(ROOT, 'desktop', '_heal015_turnerror.py')
  if (fs.existsSync(heal)) {
    console.log('→ Applying _heal015_turnerror.py')
    const r = spawnSync('python', [heal], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  _heal015_turnerror.py exited', r.status)
  }
}

// 0.1.25: splash hard-escape (≤10s) — 0.1.24 settle could hold forever + block remount via data-beam-boot.
// 0.1.24: cold-start settle (one first paint) + composer UX (attach/folder/stop/retry) + quiet update chip (top logo row) + beta channel opt-in.
// 0.1.22: HARD remount-loop stop — session cap/cooldown, auth/splash never blank, Host restart only for real plugin-rev; pack cannot reintroduce 4s blank remount.
// 0.1.21: host INACTIVE_EFFECT — ready-before-office; soft-recover host-stopped; no remount host-kill before backendReady; narrow boot-rev staleRev.
// 0.1.20: UI perf — kill characterData brand-scrub (typing jank), stop splash/boot observers after paint, throttle composer/foot/net polls, GPU raster switches, cheap blank probes.
// 0.1.20: black-never-forever v2 — stuck splash/empty root always Host restart; plugin batch 404 hook; blank-watch 15s + skip while busy; sidebar-foot polling slowed; idle + on-quit Chromium cache purge.
// 0.1.19: durable boot — stale plugin rev → Desktop Host restart; blank-watch requires real UI; guide-fill selector.
// 0.1.18: bridgeSystemPrefix harden + Pine connect/retry; ghost Sign-in a11y hide; e2e model prefs.
// 0.1.17: Assistix web-search proxy + OpenAlex/Wikipedia fallbacks; research/materials → DOCX/PDF/PPTX (write_document).
{
  const fixSearch = path.join(ROOT, 'desktop', '_fix_web_search_proxy.mjs')
  if (fs.existsSync(fixSearch)) {
    console.log('→ Applying _fix_web_search_proxy.mjs (web_search Assistix proxy)')
    const r = spawnSync(process.execPath, [fixSearch], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  _fix_web_search_proxy.mjs exited', r.status)
  }
}

// Ship Assistix public update feed config inside the packaged app.
{
  const dest = path.join(DIST, 'resources', 'app-update.yml')
  if (fs.existsSync(APP_UPDATE_YML_SRC)) {
    fs.copyFileSync(APP_UPDATE_YML_SRC, dest)
    const disabled = dest + '.disabled'
    if (fs.existsSync(disabled)) fs.unlinkSync(disabled)
    console.log('→ app-update.yml →', dest)
  } else {
    console.warn('→ missing', APP_UPDATE_YML_SRC)
  }
}

// Re-assert canonical coolicons frontend + minimal foot :has() CSS after any pack patches.
{
  const snapDir = path.join(ROOT, 'desktop', '_good-frontend-snapshot')
  const snapHtml = path.join(snapDir, 'index.html')
  const snapCss = path.join(snapDir, 'beam-override.css')
  const snapIcons = path.join(snapDir, 'beam-icons')
  if (fs.existsSync(snapHtml) && fs.existsSync(snapCss)) {
    const fronts = [
      path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist'),
      path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@deepseek-ai', 'dsh-web-frontend', 'dist'),
      path.join(RUNTIME_APP, 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist'),
      path.join(RUNTIME_APP, 'beam', 'node_modules', '@deepseek-ai', 'dsh-web-frontend', 'dist'),
    ]
    for (const dest of fronts) {
      if (!fs.existsSync(dest)) continue
      fs.mkdirSync(path.join(dest, 'assets'), { recursive: true })
      fs.copyFileSync(snapHtml, path.join(dest, 'index.html'))
      fs.copyFileSync(snapCss, path.join(dest, 'assets', 'beam-override.css'))
      // Physical coolicons asset tree (no injector)
      if (fs.existsSync(snapIcons)) {
        fs.cpSync(snapIcons, path.join(dest, 'assets', 'beam-icons'), { recursive: true })
      }
    }
    console.log('→ Restored canonical frontend from _good-frontend-snapshot (baked coolicons + foot :has() gate)')
  } else {
    console.warn('→ missing _good-frontend-snapshot; packing whatever is in dist')
  }
}

// Physically bake coolicons into JS bundles / strip injectors (idempotent). Icon-only; does not touch main.js.
// MUST stay after snapshot restore; MUST NOT be followed by any coolicons MutationObserver injector.
{
  const bake = path.join(ROOT, 'desktop', 'patch-bake-coolicons.mjs')
  if (fs.existsSync(bake)) {
    console.log('→ Applying patch-bake-coolicons.mjs (post-snapshot, physical icons)')
    const r = spawnSync(process.execPath, [bake], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-bake-coolicons.mjs failed (${r.status})`)
  }
  const frontJs = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets')
  if (fs.existsSync(frontJs)) {
    const bundle = fs.readdirSync(frontJs).find((n) => /^index-.*\.js$/.test(n))
    const htmlPath = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
    const jsText = bundle ? fs.readFileSync(path.join(frontJs, bundle), 'utf8') : ''
    const htmlText = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : ''
    if (!jsText.includes('beam-bake-coolicons-v1')) {
      throw new Error('Pack abort: beam-bake-coolicons-v1 missing from frontend index-*.js')
    }
    if (jsText.includes('beam-cool-inline') || htmlText.includes('beam-cool-inline') || htmlText.includes('beam-coolicons-sprite')) {
      throw new Error('Pack abort: coolicons injector (beam-cool-inline / sprite) reintroduced')
    }
    if (!/M4\.74024/.test(jsText)) {
      throw new Error('Pack abort: stock SEND airplane path M4.74024 missing after bake')
    }
    console.log('→ Assert OK: coolicons physical bake present; no cool-inline injector; SEND airplane kept')
  }
}

// 0.1.26 FULL icon semantic audit — MUST run AFTER patch-bake-coolicons.mjs
// (the bake matched by first path; audit rewrites wrong glyphs semantically).
{
  const audit = path.join(ROOT, 'desktop', 'patch-icon-audit-0126.mjs')
  if (fs.existsSync(audit)) {
    console.log('→ Applying patch-icon-audit-0126.mjs (post-bake icon semantic audit)')
    const r = spawnSync(process.execPath, [audit], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-icon-audit-0126.mjs failed (${r.status})`)
    const frontJs = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets')
    const bundle = fs.existsSync(frontJs) ? fs.readdirSync(frontJs).find((n) => /^index-.*\.js$/.test(n)) : null
    const jsText = bundle ? fs.readFileSync(path.join(frontJs, bundle), 'utf8') : ''
    for (const need of ['data-beam-icon-audit', 'data-cool-name']) {
      if (!jsText.includes(need)) throw new Error(`Pack abort: 0.1.26 icon audit marker ${need} missing from frontend bundle`)
    }
    for (const glyph of ['folder', 'terminal', 'globe']) {
      if (!jsText.includes(`data-cool-name":"${glyph}"`) && !jsText.includes(`"data-cool-name": "${glyph}"`) && !jsText.includes(`data-cool-name=${glyph}`)) {
        throw new Error(`Pack abort: 0.1.26 icon audit guide glyph ${glyph} missing from frontend bundle`)
      }
    }
    const guideClient = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-sidebar-right', 'lib', 'client.js')
    const guideText = fs.existsSync(guideClient) ? fs.readFileSync(guideClient, 'utf8') : ''
    if (!guideText.includes('data-beam-icon-audit') || !guideText.includes('compass')) {
      throw new Error('Pack abort: 0.1.26 icon audit compass missing from sidebar-right guide client')
    }
    if (!/M4\.74024/.test(jsText)) throw new Error('Pack abort: SEND airplane changed by icon audit')
    console.log('→ Assert OK: 0.1.26 icon audit markers (compass/folder/terminal/globe); SEND airplane kept')
  }
}

// 0.1.26 CHAT HOTFIX — MUST run AFTER bake-coolicons + patch-icon-audit-0126, BEFORE pack.
// Invented `strokeWidth:r` in panel-left (Xy) → ReferenceError in every
// conversation.chat.node → SlotErrorBoundary ate assistant text (empty Chat).
{
  const chatFix = path.join(ROOT, 'desktop', 'patch-fix-chat-node-r-0126.mjs')
  if (!fs.existsSync(chatFix)) throw new Error('Pack abort: patch-fix-chat-node-r-0126.mjs missing (chat would ship broken)')
  console.log('→ Applying patch-fix-chat-node-r-0126.mjs (chat node strokeWidth:r)')
  const r = spawnSync(process.execPath, [chatFix], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-fix-chat-node-r-0126.mjs failed (${r.status})`)
  const frontJs = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets')
  const bundle = fs.existsSync(frontJs) ? fs.readdirSync(frontJs).find((n) => /^index-.*\.js$/.test(n)) : null
  const jsText = bundle ? fs.readFileSync(path.join(frontJs, bundle), 'utf8') : ''
  const pl = jsText.indexOf('data-cool-name":"panel-left"')
  const plCtx = pl >= 0 ? jsText.slice(Math.max(0, pl - 300), pl + 300) : ''
  if (pl < 0) throw new Error('Pack abort: panel-left icon def missing from frontend bundle')
  if (/strokeWidth:r/.test(plCtx)) {
    throw new Error('Pack abort: strokeWidth:r still present at panel-left (chat node would render empty)')
  }
  console.log('→ Assert OK: panel-left has no strokeWidth:r (chat text renders)')
}

// Re-install iron-auth + session persist + sidebar foot AFTER snapshot restore so durable session ships.
for (const name of ['patch-iron-auth-gate.mjs', 'patch-session-persist.mjs', 'patch-sidebar-profile-foot.mjs']) {
  const script = path.join(ROOT, 'desktop', name)
  if (!fs.existsSync(script)) continue
  console.log('→ Re-apply', name, '(post-snapshot)')
  const r = spawnSync(process.execPath, [script], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) console.warn(' ', name, 'exited', r.status)
}

// UI main-thread perf AFTER durable injects (kills typing jank from characterData scrub / observer storms).
{
  const perf = path.join(ROOT, 'desktop', 'patch-ui-perf-0120.mjs')
  if (fs.existsSync(perf)) {
    console.log('→ Applying patch-ui-perf-0120.mjs (post-snapshot)')
    const r = spawnSync(process.execPath, [perf], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  patch-ui-perf-0120.mjs exited', r.status)
  }
}

// 0.1.21 host inactive race — must run AFTER black-never / boot-rev / ui-perf so markers stick.
{
  const hostFix = path.join(ROOT, 'desktop', 'patch-host-inactive-0121.mjs')
  if (fs.existsSync(hostFix)) {
    console.log('→ Applying patch-host-inactive-0121.mjs (post-snapshot)')
    const r = spawnSync(process.execPath, [hostFix], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) console.warn('  patch-host-inactive-0121.mjs exited', r.status)
  }
}

// 0.1.24 product UX — AFTER snapshot/coolicons/iron-auth; BEFORE remount final guard.
for (const name of [
  'patch-0124-boot-settle.mjs',
  'patch-0124-composer-ux.mjs',
  'patch-0124-quiet-update.mjs',
]) {
  const script = path.join(ROOT, 'desktop', name)
  if (!fs.existsSync(script)) continue
  console.log('→ Applying', name)
  runNodePatch(script, { required: true, label: name })
}

// 0.1.29 AUTO-RESUME — AFTER composer UX (TurnError rows + hidden Continue exist);
// auto-continues technical interruptions, never user Stop / fatal errors.
{
  const autoResume = path.join(ROOT, 'desktop', 'patch-0129-auto-resume.mjs')
  if (!fs.existsSync(autoResume)) throw new Error('Pack abort: patch-0129-auto-resume.mjs missing')
  console.log('→ Applying patch-0129-auto-resume.mjs (auto-resume on technical interruption)')
  const r = spawnSync(process.execPath, [autoResume], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-0129-auto-resume.mjs failed (${r.status})`)
  const htmlPath = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  const htmlText = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : ''
  if (!htmlText.includes('beam-0129-auto-resume')) throw new Error('Pack abort: beam-0129-auto-resume missing from dist frontend index.html')
  console.log('→ Assert OK: 0.1.29 auto-resume controller in dist frontend')
}

// Workspace-manager skill + tools (stable, all channels; no version bump here —
// rides the in-flight release). Installs @assistix/beam-tool-workspace-manager
// + workspace-manager SKILL.md into runtime/dist trees and the agent presets.
{
  const wsMgr = path.join(ROOT, 'desktop', 'patch-workspace-manager.mjs')
  if (!fs.existsSync(wsMgr)) throw new Error('Pack abort: patch-workspace-manager.mjs missing')
  console.log('→ Applying patch-workspace-manager.mjs (workspace/session tools + skill)')
  const r = spawnSync(process.execPath, [wsMgr], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-workspace-manager.mjs failed (${r.status})`)
  const wsPreset = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-app', 'presets', 'standard.patch.yml')
  const wsPresetText = fs.existsSync(wsPreset) ? fs.readFileSync(wsPreset, 'utf8') : ''
  if (!wsPresetText.includes('tool-workspace-manager')) throw new Error('Pack abort: tool-workspace-manager missing from dist standard preset')
  console.log('→ Assert OK: workspace-manager tools in dist standard preset')
}

// 0.1.23-beta computer-use — ONLY in beta packs. Stable 0.1.24 keeps CU separate.
// When beta: apply BEFORE final remount guard so 0122 stays last on remount regions.
if (IS_BETA) {
  const cu = path.join(ROOT, 'desktop', 'patch-computer-use-beta.mjs')
  if (fs.existsSync(cu)) {
    console.log('→ Applying patch-computer-use-beta.mjs (computer-use HUD + input) [BETA]')
    const r = spawnSync(process.execPath, [cu], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, BEAM_BETA: '1' },
    })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-computer-use-beta.mjs failed (${r.status})`)
  }
} else {
  console.log('→ Skipping computer-use beta patch (stable pack; leave beta.yml on 0.1.23-beta)')
}

// 0.1.22 remount-loop hard stop — MUST be last *remount* main.js patch so 4s injectors cannot win.
{
  const remountFix = path.join(ROOT, 'desktop', 'patch-remount-loop-0122.mjs')
  if (fs.existsSync(remountFix)) {
    console.log('→ Applying patch-remount-loop-0122.mjs (FINAL remount guard)')
    runNodePatch(remountFix, { required: true, label: 'patch-remount-loop-0122.mjs' })
  }
}

// 0.1.26 TTFT/UTF-8: ConstrainedLanguage-safe pwsh preamble + cp866 collector fallback (all channels).
{
  const fastUtf8 = path.join(ROOT, 'desktop', 'patch-0126-fast-utf8.mjs')
  if (fs.existsSync(fastUtf8)) {
    console.log('→ Applying patch-0126-fast-utf8.mjs (pwsh UTF-8 / collector decode)')
    const r = spawnSync(process.execPath, [fastUtf8], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-0126-fast-utf8.mjs failed (${r.status})`)
    const pwshLib = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-pwsh-local', 'lib', 'index.js')
    if (fs.existsSync(pwshLib)) {
      const pt = fs.readFileSync(pwshLib, 'utf8')
      if (!pt.includes('chcp 65001') || pt.includes('OutputEncoding = [System.Text.UTF8Encoding]::new')) {
        throw new Error('Pack abort: 0.1.26 pwsh UTF-8 preamble missing in dist beam-pwsh-local')
      }
      console.log('→ Assert OK: 0.1.26 pwsh preamble (chcp 65001 + try Encoding.UTF8) in dist')
    }
  }
}

// 0.1.26 «Продолжить» — hidden system resume (session.prompt), never a composer user message.
{
  const hiddenCont = path.join(ROOT, 'desktop', 'patch-0126-hidden-continue.mjs')
  if (!fs.existsSync(hiddenCont)) throw new Error('Pack abort: patch-0126-hidden-continue.mjs missing')
  console.log('→ Applying patch-0126-hidden-continue.mjs (Continue = hidden resume)')
  const r = spawnSync(process.execPath, [hiddenCont], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-0126-hidden-continue.mjs failed (${r.status})`)
  const chatLib = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-chat', 'lib', 'client.js')
  const ct = fs.existsSync(chatLib) ? fs.readFileSync(chatLib, 'utf8') : ''
  if (!ct.includes('beam-0126-hidden-continue') || !ct.includes('continueTurn: async')) {
    throw new Error('Pack abort: hidden-continue (turn-error session.prompt) missing in dist chat client')
  }
  const htmlPath2 = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  const ht = fs.existsSync(htmlPath2) ? fs.readFileSync(htmlPath2, 'utf8') : ''
  if (!ht.includes('beam-0126-hidden-continue-html') || ht.includes('Continue exactly where the previous generation stopped')) {
    throw new Error('Pack abort: HTML continue handler still sends a visible user message')
  }
  console.log('→ Assert OK: Continue is hidden resume; no composer user message')
}

// 0.1.29 CONTINUATION FLAG — AFTER hidden-continue (it flags its prompt parts);
// data-level beamHidden flag, renderers skip by flag, regex is pre-flag fallback.
{
  const contFlag = path.join(ROOT, 'desktop', 'patch-0129-continuation-flag.mjs')
  if (!fs.existsSync(contFlag)) throw new Error('Pack abort: patch-0129-continuation-flag.mjs missing')
  console.log('→ Applying patch-0129-continuation-flag.mjs (hidden continuation flag)')
  const r = spawnSync(process.execPath, [contFlag], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-0129-continuation-flag.mjs failed (${r.status})`)
  const chatLib2 = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-chat', 'lib', 'client.js')
  const ct2 = fs.existsSync(chatLib2) ? fs.readFileSync(chatLib2, 'utf8') : ''
  if (!ct2.includes('beam-0129-continuation-flag') || !ct2.includes('beamHidden: { kind: "continuation"') || !ct2.includes('PendingSteeringBubble') || !ct2.includes('__beamContinuationRequestId') || !ct2.includes('be012900')) {
    throw new Error('Pack abort: continuation flag (rpcId channel) missing in dist chat client')
  }
  const outlineLib = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-session-turn-outline', 'lib', 'index.js')
  const ot = fs.existsSync(outlineLib) ? fs.readFileSync(outlineLib, 'utf8') : ''
  if (!ot.includes('beam-0129-continuation-flag')) throw new Error('Pack abort: continuation skip missing in dist turn outline')
  if (!ot.includes('be012900')) throw new Error('Pack abort: continuation rpcId skip missing in dist turn outline')
  const convLib = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-conversation', 'lib', 'client.js')
  const cv = fs.existsSync(convLib) ? fs.readFileSync(convLib, 'utf8') : ''
  if (!cv.includes('beam-0129-continuation-flag:queue-dock')) throw new Error('Pack abort: queue-dock continuation filter missing in dist conversation client')
  if (!ct2.includes('beam-0129-continuation-flag:cont-guard')) throw new Error('Pack abort: continuation dupe guard missing in dist chat client')
  console.log('→ Assert OK: 0.1.29 continuation flag (chat + turn outline + queue dock + dupe guard) in dist')
}

// 0.1.29 CONTINUE CHIP — Continue button copies #beam-top-update styles 1:1.
{
  const chip = path.join(ROOT, 'desktop', 'patch-0129-continue-chip.mjs')
  if (!fs.existsSync(chip)) throw new Error('Pack abort: patch-0129-continue-chip.mjs missing')
  console.log('→ Applying patch-0129-continue-chip.mjs (Continue = update chip design)')
  const r = spawnSync(process.execPath, [chip], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-0129-continue-chip.mjs failed (${r.status})`)
  const cssPath = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets', 'beam-override.css')
  const cssText = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : ''
  if (!cssText.includes('beam-0129-continue-chip') || !cssText.includes('.beam-gen-error-btn.beam-continue-btn')) {
    throw new Error('Pack abort: continue-chip CSS missing in dist beam-override.css')
  }
  const chatLib3 = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-chat', 'lib', 'client.js')
  const ct3 = fs.existsSync(chatLib3) ? fs.readFileSync(chatLib3, 'utf8') : ''
  if (!ct3.includes('data-beam-continue-btn')) throw new Error('Pack abort: data-beam-continue-btn missing in dist chat client')
  // Guard: the update chip itself must still exist (source of the copied style)
  const htmlPath3 = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  const ht3 = fs.existsSync(htmlPath3) ? fs.readFileSync(htmlPath3, 'utf8') : ''
  if (!ht3.includes('beam-0124-quiet-update') || !cssText.includes('#beam-top-update')) {
    throw new Error('Pack abort: update chip (#beam-top-update) missing — continue-chip copied from nothing')
  }
  console.log('→ Assert OK: 0.1.29 Continue button = update chip (#beam-top-update) in dist')
}

// 0.1.29 BILLING OVERLOAD — AFTER chat/llm patches above (they rewrite those
// bundles); upstream wallet/billing failures must surface only as the
// friendly "server overloaded" SERVER_BUSY error: no money wording in Chat,
// no QUOTA/top-up modal, no llm-retry or auto-resume retries.
{
  const billing = path.join(ROOT, 'desktop', 'patch-0129-billing-overload.mjs')
  if (!fs.existsSync(billing)) throw new Error('Pack abort: patch-0129-billing-overload.mjs missing')
  console.log('→ Applying patch-0129-billing-overload.mjs (billing → friendly server-busy)')
  const r = spawnSync(process.execPath, [billing], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-0129-billing-overload.mjs failed (${r.status})`)
  const distBridge = path.join(DIST, 'bridge', 'server.js')
  const bt = fs.existsSync(distBridge) ? fs.readFileSync(distBridge, 'utf8') : ''
  if (!bt.includes('beam-0129-billing-overload') || !bt.includes('server_busy') || !bt.includes('isBillingUpstreamError')) {
    throw new Error('Pack abort: billing overload mapping missing in dist bridge/server.js')
  }
  const llmAssistix = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-llm-assistix', 'lib', 'index.js')
  const lt = fs.existsSync(llmAssistix) ? fs.readFileSync(llmAssistix, 'utf8') : ''
  if (!lt.includes('"SERVER_BUSY"')) throw new Error('Pack abort: SERVER_BUSY missing in dist beam-llm-assistix')
  const chatLibB = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-chat', 'lib', 'client.js')
  const ctB = fs.existsSync(chatLibB) ? fs.readFileSync(chatLibB, 'utf8') : ''
  if (!ctB.includes('SERVER_BUSY') || !ctB.includes('beam-0129-billing-overload')) {
    throw new Error('Pack abort: SERVER_BUSY TurnError mapping missing in dist chat client')
  }
  const htmlB = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  const htB = fs.existsSync(htmlB) ? fs.readFileSync(htmlB, 'utf8') : ''
  if (!htB.includes('beam-0129-billing-overload')) throw new Error('Pack abort: auto-resume billing fatal missing in dist frontend index.html')
  console.log('→ Assert OK: 0.1.29 billing → server-busy (bridge + llm SERVER_BUSY + chat TurnError + auto-resume fatal) in dist')
}

// 0.1.25 splash hard-escape — AFTER remount-0122 so stale-splash blank-probe fix sticks.
if (!IS_BETA) {
  const splashEscape = path.join(ROOT, 'desktop', 'patch-0125-splash-escape.mjs')
  if (fs.existsSync(splashEscape)) {
    console.log('→ Applying patch-0125-splash-escape.mjs (hard splash timeout)')
    const r = spawnSync(process.execPath, [splashEscape], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-0125-splash-escape.mjs failed (${r.status})`)
  }
}

// 0.1.27 media preview — right-sidebar video/audio player + image viewer.
// Renderer overlay ships in the canonical snapshot; this re-asserts it plus
// the Host /api/file Range patch and the main-process beam-app media stream.
{
  const mediaPatch = path.join(ROOT, 'desktop', 'patch-media-preview.mjs')
  if (fs.existsSync(mediaPatch)) {
    console.log('→ Applying patch-media-preview.mjs (sidebar media player + Range streaming)')
    const r = spawnSync(process.execPath, [mediaPatch], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-media-preview.mjs failed (${r.status})`)
    const distHtml = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
    const distMain = path.join(DIST, 'resources', 'app', 'lib', 'main.js')
    const distHost = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-api-session-controller', 'lib', 'index.js')
    const distCss = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets', 'beam-override.css')
    if (!fs.readFileSync(distHtml, 'utf8').includes('id="beam-media-preview"')) throw new Error('Pack abort: 0.1.27 media preview script missing from dist frontend index.html')
    if (!fs.readFileSync(distMain, 'utf8').includes('beam-media-range-v1')) throw new Error('Pack abort: 0.1.27 media Range stream missing from dist main.js')
    if (!fs.readFileSync(distHost, 'utf8').includes('beam-media-range-v1')) throw new Error('Pack abort: 0.1.27 media Range patch missing from dist session-controller')
    if (!fs.readFileSync(distCss, 'utf8').includes('beam-media-preview-v1')) throw new Error('Pack abort: 0.1.27 media preview CSS missing from dist beam-override.css')
    // Browser-semantics verify (cloud AUDIT defect): extract the inline media
    // script at its FIRST </script> — exactly how the HTML parser sees it —
    // and node --check it. A <script> block spliced inside the JS (at the
    // "<body>" inside an overlay comment) truncates the script, spills JS
    // as page text and kills media preview; a marker/regex check cannot
    // see that, a parse check can. Failure here fails the whole pack.
    {
      const htmlText = fs.readFileSync(distHtml, 'utf8')
      const open = '<script id="beam-media-preview">'
      const mi = htmlText.indexOf(open)
      const mEnd = mi >= 0 ? htmlText.indexOf('</script>', mi + open.length) : -1
      if (mi < 0 || mEnd < 0) throw new Error('Pack abort: media preview script not extractable from dist index.html')
      const mBody = htmlText.slice(mi + open.length, mEnd)
      if (/<script[\s>]/.test(mBody)) throw new Error('Pack abort: nested <script> block inside media-preview inline JS in dist index.html')
      if (!mBody.includes('beam-media-preview-v1')) throw new Error('Pack abort: media-preview marker missing in extracted dist script')
      const tmpCheck = path.join(OUT_DIR, '_media-extract-check.js')
      fs.writeFileSync(tmpCheck, mBody)
      const chk = spawnSync(process.execPath, ['--check', tmpCheck], { encoding: 'utf8', windowsHide: true })
      try { fs.unlinkSync(tmpCheck) } catch {}
      if (chk.status !== 0) {
        throw new Error(`Pack abort: media-preview inline script fails node --check in dist index.html: ${(chk.stderr || '').slice(0, 400)}`)
      }
      console.log('→ Assert OK: media-preview inline script parses (node --check, browser extraction)')
    }
    console.log('→ Assert OK: 0.1.27 media preview (overlay + host Range + main stream) in dist')
  }
}

// Right-panel width per session (default 45% unchanged for new sessions).
{
  const widthPatch = path.join(ROOT, 'desktop', 'patch-rightbar-per-session.mjs')
  if (fs.existsSync(widthPatch)) {
    console.log('→ Applying patch-rightbar-per-session.mjs (per-session right panel width)')
    const r = spawnSync(process.execPath, [widthPatch], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`patch-rightbar-per-session.mjs failed (${r.status})`)
    const distLayout = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-layout', 'lib', 'client.js')
    if (!fs.readFileSync(distLayout, 'utf8').includes('beam-rightbar-per-session-v1')) throw new Error('Pack abort: per-session rightbar width patch missing from dist layout bundle')
    console.log('→ Assert OK: per-session rightbar width in dist')
  }
}

// 0.1.27 blank-live-ui — MUST run AFTER remount-0122 + splash-escape + media/rightbar:
// hollow shell (solid grey, no UI) heals, remount cap decays on healthy UI,
// hung-renderer probe timeout heals, watchdog log persisted. Window never stays blank.
{
  const blankFix = path.join(ROOT, 'desktop', 'patch-blank-live-ui-0127.mjs')
  if (!fs.existsSync(blankFix)) throw new Error('Pack abort: patch-blank-live-ui-0127.mjs missing (window could stay solid-blank)')
  console.log('→ Applying patch-blank-live-ui-0127.mjs (live-UI blank watchdog, FINAL)')
  const r = spawnSync(process.execPath, [blankFix], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-blank-live-ui-0127.mjs failed (${r.status})`)
  const distMain = path.join(DIST, 'resources', 'app', 'lib', 'main.js')
  const distMainText = fs.readFileSync(distMain, 'utf8')
  for (const need of ['beam-blank-live-ui-0127', 'renderer-unresponsive:probe-timeout', 'cooldown expired -> one retry allowed', 'hollow-root']) {
    if (!distMainText.includes(need)) throw new Error(`Pack abort: ${need} missing from dist main.js (blank watchdog half-applied)`)
  }
  console.log('→ Assert OK: 0.1.27 live-UI blank watchdog in dist (hollow heal + cap decay + probe timeout)')
}

// 0.1.29 boot comfort — MUST run AFTER 0124 settle / 0125 splash-escape (they
// regenerate the settle+watchdog scripts), after iron-auth re-apply and after
// blank-live-ui-0127: splash follows the app theme from the first frame
// (pre-paint html[data-beam-boot-theme]), the sign-in gate can never paint
// before the first auth hydrate (live session = splash → shell, no flash),
// settle handoff 380→180ms, themed native window background. No version
// change here — the 0.1.29 stamp below owns the number.
{
  const bootComfort = path.join(ROOT, 'desktop', 'patch-0129-boot-comfort.mjs')
  if (!fs.existsSync(bootComfort)) throw new Error('Pack abort: patch-0129-boot-comfort.mjs missing (themed splash / no auth flash)')
  console.log('→ Applying patch-0129-boot-comfort.mjs (themed splash, no auth-gate flash, fast settle)')
  runNodePatch(bootComfort, { required: true, label: 'patch-0129-boot-comfort.mjs' })
  const distHtml = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  const distCss = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets', 'beam-override.css')
  const distMain2 = path.join(DIST, 'resources', 'app', 'lib', 'main.js')
  const htmlT = fs.readFileSync(distHtml, 'utf8')
  for (const need of ['beam-0129-theme-boot', 'beam-0129-boot-comfort', '__beamAuthHydrated = authHydrated', 'SETTLE_MS = 180']) {
    if (!htmlT.includes(need)) throw new Error(`Pack abort: ${need} missing from dist frontend index.html (boot comfort half-applied)`)
  }
  if (!fs.readFileSync(distCss, 'utf8').includes('beam-0129-boot-comfort')) throw new Error('Pack abort: beam-0129-boot-comfort missing from dist beam-override.css')
  const mainT2 = fs.readFileSync(distMain2, 'utf8')
  // Window bg may come from boot-comfort OR later white-boot / theme fills.
  const hasBootBg =
    mainT2.includes('beam-0129-boot-comfort') ||
    mainT2.includes('beam-white-boot') ||
    /backgroundColor:\s*(chromeFallbackFill\(\)|"#[0-9A-Fa-f]{3,8}"|"[^"]+")/.test(mainT2)
  if (!hasBootBg) {
    throw new Error('Pack abort: window backgroundColor missing from dist main.js (boot comfort / white-boot)')
  }
  console.log('→ Assert OK: 0.1.29 boot comfort in dist (themed splash + no pre-hydrate auth gate + 180ms settle)')
}

// 0.1.29 terminology — на ПК нет «сессий», локальные диалоги = проекты.
// MUST run LAST (after snapshot restore, all locale/RU patches and
// patch-workspace-manager, which would otherwise resurrect «сессии»).
// Login-сессия Assistix ID и код (sessionController, session_* tools) не трогаются.
{
  const projectsRename = path.join(ROOT, 'desktop', 'patch-0129-projects-rename.mjs')
  if (!fs.existsSync(projectsRename)) throw new Error('Pack abort: patch-0129-projects-rename.mjs missing (desktop would ship «сессии» instead of «проекты»)')
  console.log('→ Applying patch-0129-projects-rename.mjs (сессии → проекты, FINAL)')
  const r = spawnSync(process.execPath, [projectsRename], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-0129-projects-rename.mjs failed (${r.status})`)
  const wsClient = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-workspace', 'lib', 'client.js')
  const wsText = fs.readFileSync(wsClient, 'utf8')
  if (!wsText.includes('"Новый проект"') || !wsText.includes('"New project"')) throw new Error('Pack abort: projects rename half-applied in dist workspace client')
  if (wsText.includes('"Новая сессия"') || wsText.includes('"New session"')) throw new Error('Pack abort: «сессия/New session» still present in dist workspace client after projects rename')
  const snapHtml2 = fs.readFileSync(path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html'), 'utf8')
  if (!snapHtml2.includes('Новый проект') || snapHtml2.includes('"Новая сессия"')) throw new Error('Pack abort: projects rename missing from dist frontend index.html')
  console.log('→ Assert OK: 0.1.29 проекты (не сессии) in dist sidebar + frontend; Assistix ID login session untouched')
}

{
  const mainJs = path.join(DIST, 'resources', 'app', 'lib', 'main.js')
  if (fs.existsSync(mainJs)) {
    const text = fs.readFileSync(mainJs, 'utf8')
    if (/__beamBlankInterval[\s\S]{0,800}?},\s*4000\)/.test(text)) {
      throw new Error('Pack abort: 4s __beamBlankInterval still present after 0.1.22 guard')
    }
    if (!text.includes('beam-blank-live-ui-0127')) {
      throw new Error('Pack abort: beam-blank-live-ui-0127 marker missing from main.js')
    }
    if (!text.includes('beam-remount-loop-0122')) {
      throw new Error('Pack abort: beam-remount-loop-0122 marker missing from main.js')
    }
    if (IS_BETA && !text.includes('beam-computer-use-beta')) {
      throw new Error('Pack abort: beam-computer-use-beta marker missing from main.js (beta pack)')
    }
    if (!IS_BETA && !text.includes('beam-0125-splash-escape')) {
      throw new Error('Pack abort: beam-0125-splash-escape marker missing from main.js')
    }
    if (!text.includes('beam-0124-boot-settle') && !IS_BETA) {
      // boot settle patches HTML primarily; main marker is optional softcap
      console.log('→ Note: main softcap marker may be absent if pattern drifted (HTML settle still ships)')
    }
    console.log('→ Assert OK: no 4s blank remount; 0122 present; CU=', IS_BETA ? 'beta' : 'skipped-stable')
  }
  // Final frontend bake check AFTER iron-auth / sidebar / ui-perf (must not reintroduce cool-inline)
  const frontJs = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets')
  const htmlPath = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  if (fs.existsSync(frontJs)) {
    const bundle = fs.readdirSync(frontJs).find((n) => /^index-.*\.js$/.test(n))
    const jsText = bundle ? fs.readFileSync(path.join(frontJs, bundle), 'utf8') : ''
    const htmlText = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : ''
    if (!jsText.includes('beam-bake-coolicons-v1')) {
      throw new Error('Pack abort (final): beam-bake-coolicons-v1 missing after post-snapshot patches')
    }
    if (htmlText.includes('beam-cool-inline') || htmlText.includes('beam-coolicons-sprite') || jsText.includes('beam-cool-inline')) {
      throw new Error('Pack abort (final): coolicons MutationObserver/injector reintroduced after bake')
    }
    if (jsText.includes('function lZ(){return d.jsxs("svg",{width:"16",height:"16",className:t,')) {
      throw new Error('Pack abort (final): broken baked glyph className:t still present (right panel crash)')
    }
    // gearSvg is JSON.stringify'd into index.html → quotes appear as \"
    if (!/data-cool-name=\\*"settings\\*"/.test(htmlText) || !htmlText.includes('stroke-opacity') || !htmlText.includes('bsl-gear-svg')) {
      throw new Error('Pack abort (final): settings gear must be coolicons duocolor inline SVG')
    }
    console.log('→ Assert OK (final): coolicons bake intact; gear duocolor; no broken lZ')
    if (!IS_BETA) {
      if (!htmlText.includes('beam-0124-boot-settle') || !htmlText.includes('beam-0124-quiet-update') || !htmlText.includes('beam-0124-composer-ux')) {
        throw new Error('Pack abort (final): 0.1.24 markers missing from frontend index.html')
      }
      if (!htmlText.includes('beam-0125-splash-escape') || !htmlText.includes('HARD_MS')) {
        throw new Error('Pack abort (final): 0.1.25 splash hard-escape missing from frontend index.html')
      }
      if (!htmlText.includes('beam-top-update') && !htmlText.includes('beam-0124-quiet-update')) {
        throw new Error('Pack abort (final): quiet update chip script missing')
      }
      console.log('→ Assert OK (final): 0.1.25 splash-escape + 0.1.24 boot/composer/update markers present')
      // 0.1.26: floating Stop plaque must not come back; the Stop button itself stays.
      const cssPath = path.join(path.dirname(htmlPath), 'assets', 'beam-override.css')
      const cssText = fs.existsSync(cssPath) ? fs.readFileSync(cssPath, 'utf8') : ''
      if (cssText.includes('content: attr(data-beam-stop-label)') || /data-beam-composer-stop="1"\]::after/.test(cssText)) {
        throw new Error('Pack abort (final): 0.1.26 Stop label plaque (::after) reintroduced in beam-override.css')
      }
      console.log('→ Assert OK (final): 0.1.26 no floating Stop plaque; stop button kept')
      // 0.1.29: light-theme dark-plaques fix from the snapshot must survive the pack.
      if (!cssText.includes('beam-light-plaques-0128')) {
        throw new Error('Pack abort (final): beam-light-plaques-0128 missing from final beam-override.css (light theme fix lost)')
      }
      if (!htmlText.includes('beam-0129-auto-resume')) {
        throw new Error('Pack abort (final): beam-0129-auto-resume missing from final frontend index.html')
      }
      console.log('→ Assert OK (final): beam-light-plaques-0128 in final CSS; 0.1.29 auto-resume present')
      // 0.1.26: exactly one Continue (resume) button — no injected duplicate Retry.
      if (htmlText.includes('beamRetry') || htmlText.includes('data-beam-retry')) {
        throw new Error('Pack abort (final): 0.1.26 duplicate Retry injection present in frontend index.html')
      }
      const chatClient = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-client-ui-chat', 'lib', 'client.js')
      const chatText = fs.existsSync(chatClient) ? fs.readFileSync(chatClient, 'utf8') : ''
      if (!chatText.includes('beam:continue-turn') || !chatText.includes('Продолжить')) {
        throw new Error('Pack abort (final): 0.1.26 Continue (beam:continue-turn) missing from chat client')
      }
      if (!htmlText.includes('beam:continue-turn') || !htmlText.includes('partialAssistantText')) {
        throw new Error('Pack abort (final): 0.1.26 continuation handler missing from frontend index.html')
      }
      console.log('→ Assert OK (final): 0.1.26 single Continue button + same-session continuation handler')
    }
  }
}

// Подключения / GitHub tool-web — MUST ship with output.render.
// Broken inject (github without output.render) crashes defineTool →
// agent-preset/invalid and breaks New project + session resume.
{
  const connectors = path.join(ROOT, 'cloud', 'ship', 'beam', 'patch-connectors.mjs')
  if (!fs.existsSync(connectors)) throw new Error('Pack abort: cloud/ship/beam/patch-connectors.mjs missing')
  console.log('→ Applying patch-connectors.mjs (github tool output.render hardening)')
  const r = spawnSync(process.execPath, [connectors], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) throw new Error(`patch-connectors.mjs failed (${r.status})`)
  const toolWeb = path.join(
    DIST,
    'resources',
    'app',
    'beam',
    'node_modules',
    '@assistix',
    'beam-tool-web',
    'lib',
    'index.js',
  )
  const toolText = fs.existsSync(toolWeb) ? fs.readFileSync(toolWeb, 'utf8') : ''
  // Description + parameters can push render well past 4k chars from name:"github".
  if (!toolText.includes('BEAM_GITHUB_TOOL_OUTPUT') || !/name:\s*"github"[\s\S]{0,12000}?render:\s*\(/.test(toolText)) {
    throw new Error('Pack abort: github tool missing BEAM_GITHUB_TOOL_OUTPUT / output.render in dist beam-tool-web')
  }
  console.log('→ Assert OK: github tool output.render present in dist beam-tool-web')
}

// Final global auth UX re-apply (must win over older iron/sidebar patches).
{
  const authSync = path.join(ROOT, 'desktop', '_apply-auth-0131-sync.mjs')
  if (fs.existsSync(authSync)) {
    console.log('→ Final auth UX sync (_apply-auth-0131-sync.mjs)')
    const r = spawnSync(process.execPath, [authSync], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
    if (r.status !== 0) throw new Error(`_apply-auth-0131-sync.mjs failed (${r.status})`)
  }
  const iron = path.join(ROOT, 'desktop', 'patch-iron-auth-gate.mjs')
  if (fs.existsSync(iron)) {
    console.log('→ Final iron-auth overlay install')
    const r = spawnSync(process.execPath, [iron], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
    if (r.stdout) process.stdout.write(r.stdout)
    if (r.stderr) process.stderr.write(r.stderr)
  }
  const htmlPath = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'index.html')
  const htmlText = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : ''
  if (!htmlText.includes('BEAM_GLOBAL_AUTH_UX_0131')) {
    throw new Error('Pack abort: BEAM_GLOBAL_AUTH_UX_0131 missing from frontend index.html')
  }
  const ironPath = path.join(DIST, 'resources', 'app', 'beam', 'node_modules', '@assistix', 'beam-web-frontend', 'dist', 'assets', 'beam-iron-auth.js')
  const ironText = fs.existsSync(ironPath) ? fs.readFileSync(ironPath, 'utf8') : ''
  // 0.1.32: Assistix login must not flash before /assistix/me resolves.
  if (!ironText.includes('holdPreauth') || !ironText.includes('beam-auth-no-flicker-0132')) {
    throw new Error('Pack abort: beam-auth-no-flicker-0132 / holdPreauth missing from dist beam-iron-auth.js')
  }
  if (!htmlText.includes('beam-auth-no-flicker-0132') || !htmlText.includes('never invent guest logout')) {
    throw new Error('Pack abort: beam-auth-no-flicker-0132 injector soft-fail guard missing from dist index.html')
  }
  console.log('→ Assert OK: global auth UX 0.1.31 + Assistix login no-flicker (holdPreauth) present')
}

// Final stable version stamp (remount-0122 must not leave older version on a 0.1.31 pack).
if (!IS_BETA) {
  const stamp = '0.1.32'
  const pkgs = [
    path.join(RUNTIME_APP, 'package.json'),
    path.join(RUNTIME_APP, 'beam', 'package.json'),
    path.join(DIST, 'resources', 'app', 'package.json'),
    path.join(DIST, 'resources', 'app', 'beam', 'package.json'),
  ]
  for (const pkg of pkgs) {
    if (!fs.existsSync(pkg)) continue
    const j = JSON.parse(fs.readFileSync(pkg, 'utf8'))
    if (j.version !== stamp) {
      j.version = stamp
      fs.writeFileSync(pkg, JSON.stringify(j, null, 2) + '\n')
      console.log('→ Version stamp', path.relative(ROOT, pkg), '→', stamp)
    }
  }
  const rts = [
    path.join(RUNTIME_APP, 'beam', 'desktop-runtime.json'),
    path.join(DIST, 'resources', 'app', 'beam', 'desktop-runtime.json'),
  ]
  for (const rt of rts) {
    if (!fs.existsSync(rt)) continue
    const j = JSON.parse(fs.readFileSync(rt, 'utf8'))
    if (j.release && j.release.version !== stamp) {
      j.release.version = stamp
      fs.writeFileSync(rt, JSON.stringify(j))
      console.log('→ Runtime release', path.relative(ROOT, rt), '→', stamp)
    }
  }
}

console.log('→ Stripping any .env files from dist (no secrets in installer)')
stripEnvFiles(DIST)

// Drop unused Chromium DevTools issue-description markdown (long paths flake ISCC; not used at runtime).
{
  const appRoot = path.join(DIST, 'resources', 'app')
  let pruned = 0
  function walkDirs(dir, visit) {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const full = path.join(dir, entry.name)
      if (entry.name === 'descriptions' && /issues_manager[\\/]descriptions$/i.test(full)) visit(full)
      else walkDirs(full, visit)
    }
  }
  walkDirs(appRoot, (descDir) => {
    for (const name of fs.readdirSync(descDir)) {
      const fp = path.join(descDir, name)
      try {
        if (fs.statSync(fp).isFile()) {
          fs.unlinkSync(fp)
          pruned++
        }
      } catch {
        /* ignore */
      }
    }
  })
  if (pruned) console.log(`→ Pruned ${pruned} unused inspector description files`)
}

// Stamp Beam Early Alpha version everywhere user-facing / installer-visible.
{
  const appRoot = path.join(DIST, 'resources', 'app')
  const pkgPath = path.join(appRoot, 'package.json')
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    pkg.version = INSTALLER_VERSION
    pkg.productName = 'Beam Agent'
    pkg.description = 'Beam Agent — Assistix desktop AI agent (Early Alpha)'
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
    console.log(`→ package.json version → ${INSTALLER_VERSION}`)
  }

  const beamPkgPath = path.join(appRoot, 'beam', 'package.json')
  if (fs.existsSync(beamPkgPath)) {
    const beamPkg = JSON.parse(fs.readFileSync(beamPkgPath, 'utf8'))
    beamPkg.version = INSTALLER_VERSION
    fs.writeFileSync(beamPkgPath, JSON.stringify(beamPkg, null, 2) + '\n')
    console.log(`→ beam/package.json version → ${INSTALLER_VERSION}`)
  }

  const runtimeJson = path.join(appRoot, 'beam', 'desktop-runtime.json')
  if (fs.existsSync(runtimeJson)) {
    const rt = JSON.parse(fs.readFileSync(runtimeJson, 'utf8'))
    if (rt.release) rt.release.version = INSTALLER_VERSION
    fs.writeFileSync(runtimeJson, JSON.stringify(rt) + '\n')
    console.log(`→ desktop-runtime.json release.version → ${INSTALLER_VERSION}`)
  }

  const stampPaths = [
    path.join(appRoot, 'lib', 'main.js'),
    path.join(appRoot, 'beam', 'node_modules', '@assistix', 'beam-client-ui-settings-general', 'lib', 'client.js'),
    path.join(appRoot, 'beam', 'node_modules', '@deepseek-ai', 'dsh-client-ui-settings-general', 'lib', 'client.js'),
    path.join(appRoot, 'beam', 'node_modules', '@assistix', 'beam-client-ui-settings-account', 'lib', 'client.js'),
    path.join(appRoot, 'beam', 'node_modules', '@deepseek-ai', 'dsh-client-ui-settings-account', 'lib', 'client.js'),
    path.join(appRoot, 'beam', 'node_modules', '@assistix', 'beam-client-ui-sidebar', 'lib', 'client.js'),
    path.join(appRoot, 'beam', 'node_modules', '@deepseek-ai', 'dsh-client-ui-sidebar', 'lib', 'client.js'),
  ]
  const stampJs = (file) => {
    if (!fs.existsSync(file)) return false
    const text = fs.readFileSync(file, 'utf8')
    const next = text
      .replace(/return "0\.[^"]+";/, `return "${INSTALLER_VERSION}";`)
      .replace(/general\.currentVersion", \{ version: "[^"]+" \}/g, `general.currentVersion", { version: "${INSTALLER_VERSION}" }`)
      .replace(/accountClientMetadata\(([^,]+),\s*"[^"]+"\)/g, `accountClientMetadata($1, "${INSTALLER_VERSION}")`)
      .replace(/version:\s*"0\.[^"]+"/g, `version: "${INSTALLER_VERSION}"`)
      .replace(/return `0\.[^`]+`/g, `return \`${INSTALLER_VERSION}-beam\``)
    if (next === text) return false
    fs.writeFileSync(file, next)
    return true
  }

  let stamped = 0
  for (const file of stampPaths) {
    if (stampJs(file)) stamped++
  }
  console.log(`→ stamped Beam version into ${stamped} UI/runtime files → ${INSTALLER_VERSION}`)

  // Keep runtime mirror coherent so unpackaged / next sync does not resurrect DSH version.
  const runtimeStamp = [
    path.join(RUNTIME_APP, 'package.json'),
    path.join(RUNTIME_APP, 'lib', 'main.js'),
    path.join(RUNTIME_APP, 'beam', 'package.json'),
    path.join(RUNTIME_APP, 'beam', 'desktop-runtime.json'),
    path.join(RUNTIME_APP, 'beam', 'node_modules', '@assistix', 'beam-client-ui-settings-general', 'lib', 'client.js'),
    path.join(RUNTIME_APP, 'beam', 'node_modules', '@deepseek-ai', 'dsh-client-ui-settings-general', 'lib', 'client.js'),
    path.join(RUNTIME_APP, 'beam', 'node_modules', '@assistix', 'beam-client-ui-settings-account', 'lib', 'client.js'),
    path.join(RUNTIME_APP, 'beam', 'node_modules', '@deepseek-ai', 'dsh-client-ui-settings-account', 'lib', 'client.js'),
    path.join(RUNTIME_APP, 'beam', 'node_modules', '@assistix', 'beam-client-ui-sidebar', 'lib', 'client.js'),
    path.join(RUNTIME_APP, 'beam', 'node_modules', '@deepseek-ai', 'dsh-client-ui-sidebar', 'lib', 'client.js'),
  ]
  for (const file of runtimeStamp) {
    if (!fs.existsSync(file)) continue
    try {
      if (file.endsWith('package.json')) {
        const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
        pkg.version = INSTALLER_VERSION
        if (path.basename(path.dirname(file)) === 'app') {
          pkg.productName = 'Beam Agent'
          pkg.description = 'Beam Agent — Assistix desktop AI agent (Early Alpha)'
        }
        fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
        continue
      }
      if (file.endsWith('desktop-runtime.json')) {
        const rt = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (rt.release) rt.release.version = INSTALLER_VERSION
        fs.writeFileSync(file, JSON.stringify(rt) + '\n')
        continue
      }
      stampJs(file)
    } catch (error) {
      // OneDrive / AV can lock runtime mirror files; dist stamp is authoritative for Setup.exe.
      console.warn('  runtime stamp skipped', path.relative(ROOT, file), String(error?.message || error))
    }
  }
}

mustExist(path.join(DIST, 'Start Beam Agent.vbs'))
mustExist(path.join(DIST, 'bridge', 'server.js'))
mustExist(path.join(DIST, 'resources', 'app.ico'))
mustExist(path.join(DIST, 'resources', 'runtime', 'primary-runtime', 'dependencies', 'node', 'bin', 'node.exe'), 'bundled node.exe')

writeTesterReadme()

const iscc = findIscc()
if (!iscc) throw new Error('Inno Setup ISCC.exe not found — install Inno Setup 6+')
console.log('→ Compiling with', iscc)
fs.mkdirSync(OUT_DIR, { recursive: true })

// Short drive letters avoid OneDrive / long-path flakiness during ISCC compression.
// Fall back to C:\Temp paths when subst is unavailable (missing drive letter / policy).
const SRC_DRIVE = 'B:'
const OUT_DRIVE = 'J:'
function subst(drive, target) {
  spawnSync('subst', [drive, '/D'], { windowsHide: true, encoding: 'utf8' })
  const r = spawnSync('subst', [drive, target], { windowsHide: true, encoding: 'utf8' })
  if (r.status !== 0) {
    throw new Error(`subst ${drive} -> ${target} failed: ${(r.stderr || r.stdout || '').trim()}`)
  }
  if (!fs.existsSync(drive + path.sep)) {
    throw new Error(`subst ${drive} mounted but path not visible`)
  }
}
function unsubst(drive) {
  spawnSync('subst', [drive, '/D'], { windowsHide: true, encoding: 'utf8' })
}

// Stage outside OneDrive to avoid mid-compress file vanish; quiet ISCC to avoid OOM on stdout.
const STAGE = process.env.BEAM_INSTALLER_STAGE || 'C:\\Temp\\BeamAgent-EarlyAlpha-Stage'
const STAGE_APP = path.join(STAGE, 'app')
const STAGE_OUT = path.join(STAGE, 'out')
const isccLog = path.join(STAGE, 'iscc.log')

console.log('→ Staging pack tree outside OneDrive →', STAGE_APP)
for (let attempt = 0; attempt < 4; attempt++) {
  try {
    if (fs.existsSync(STAGE)) fs.rmSync(STAGE, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })
    break
  } catch (err) {
    if (attempt === 3) throw err
    spawnSync('cmd', ['/c', `rmdir /s /q "${STAGE}"`], { windowsHide: true, encoding: 'utf8' })
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000)
  }
}
fs.mkdirSync(STAGE_APP, { recursive: true })
fs.mkdirSync(STAGE_OUT, { recursive: true })
robocopy(DIST, STAGE_APP)

// Prefer absolute C:\Temp stage paths. subst B:/J: previously failed mid-compile
// ("Could not copy SetupLdr.e32 to J:\...") and produced truncated ~180–260MB Setup.
// Opt-in: BEAM_ISCC_SUBST=1
let usedSubst = false
try {
  let sourceDir = STAGE_APP
  let outDir = STAGE_OUT
  const wantSubst = process.env.BEAM_ISCC_SUBST === '1'
  if (wantSubst) {
    try {
      subst(SRC_DRIVE, STAGE_APP)
      subst(OUT_DRIVE, STAGE_OUT)
      usedSubst = true
      sourceDir = SRC_DRIVE
      outDir = OUT_DRIVE
      console.log('→ ISCC via subst', SRC_DRIVE, OUT_DRIVE)
    } catch (e) {
      console.warn('→ subst unavailable, using absolute stage paths:', String(e.message || e).slice(0, 160))
      unsubst(SRC_DRIVE)
      unsubst(OUT_DRIVE)
      usedSubst = false
      sourceDir = STAGE_APP
      outDir = STAGE_OUT
    }
  } else {
    console.log('→ ISCC via absolute stage paths (set BEAM_ISCC_SUBST=1 to use B:/J:)')
  }
  // Forward slashes: ISCC/ISPP treats \r \n \t as escapes in /D values
  // (B:\resources\... would become B:<CR>esources\... and fail SetupIconFile).
  const iconFs = path.join(sourceDir === SRC_DRIVE ? SRC_DRIVE + path.sep : STAGE_APP, 'resources', 'app.ico')
  mustExist(iconFs)
  const icon = sourceDir === SRC_DRIVE
    ? `${SRC_DRIVE}/resources/app.ico`
    : STAGE_APP.replace(/\\/g, '/') + '/resources/app.ico'
  const outArg = outDir === OUT_DRIVE ? OUT_DRIVE : STAGE_OUT.replace(/\\/g, '/')
  const srcArg = sourceDir === SRC_DRIVE ? SRC_DRIVE : STAGE_APP.replace(/\\/g, '/')
  // Quote MyAppVersion ONLY when it has a prerelease tag (0.1.23-beta): unquoted -beta is a stray switch.
  // Stable 0.1.24 must stay unquoted — quotes become literal chars in OutputBaseFilename and ISCC rejects it.
  // Do NOT quote MyVersionInfo — quotes become part of the string and invalidate VersionInfoVersion.
  // Do NOT JSON-stringify paths — embedded quotes become literal path characters and truncate the pack.
  const versionDefine = /[^0-9.]/.test(INSTALLER_VERSION)
    ? `/DMyAppVersion="${INSTALLER_VERSION}"`
    : `/DMyAppVersion=${INSTALLER_VERSION}`
  const args = [
    ISS,
    '/Q',
    versionDefine,
    `/DMyVersionInfo=${INSTALLER_VERSION_INFO}`,
    `/DSourceDir=${srcArg}`,
    `/DOutDir=${outArg}`,
    `/DIconFile=${icon}`,
  ]
  console.log('→ ISCC quiet compile; log →', isccLog)
  const compile = spawnSync(iscc, args, {
    cwd: path.dirname(ISS),
    windowsHide: true,
    stdio: ['ignore', fs.openSync(isccLog, 'w'), fs.openSync(isccLog, 'a')],
  })
  if (compile.status !== 0) {
    const tail = fs.existsSync(isccLog) ? fs.readFileSync(isccLog, 'utf8').slice(-4000) : ''
    throw new Error(`ISCC failed with status ${compile.status}\n${tail}`)
  }
  const stagedExe = path.join(STAGE_OUT, INSTALLER_EXE)
  mustExist(stagedExe)
  const stagedMb = stagedExe && fs.statSync(stagedExe).size / (1024 * 1024)
  if (!(stagedMb >= 480)) {
    throw new Error(
      `Refusing incomplete Setup: ${stagedExe} is only ${stagedMb.toFixed(1)} MB (need ~568 MB like prior releases)`,
    )
  }
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.copyFileSync(stagedExe, path.join(OUT_DIR, INSTALLER_EXE))
  console.log('→ Copied installer into', OUT_DIR, `(${stagedMb.toFixed(1)} MB)`)
} finally {
  if (usedSubst) {
    unsubst(SRC_DRIVE)
    unsubst(OUT_DRIVE)
  }
}

const artifact = path.join(OUT_DIR, INSTALLER_EXE)
mustExist(artifact)
{
  const mb = fs.statSync(artifact).size / (1024 * 1024)
  if (!(mb >= 480)) {
    throw new Error(`Refusing to publish incomplete Setup: ${artifact} is only ${mb.toFixed(1)} MB`)
  }
}

const sign = maybeSignInstaller(artifact)
if (sign.signed) console.log('✓ Code signed:', artifact)
else console.log('· Code signing skipped:', sign.reason)

writeUpdateFeeds(artifact)

const mb = (fs.statSync(artifact).size / (1024 * 1024)).toFixed(1)
console.log(`✓ Installer ready: ${artifact} (${mb} MB)`)
console.log(`✓ Version: ${INSTALLER_VERSION}`)
console.log(`✓ Update feeds: ${path.join(OUT_DIR, 'nightly.yml')} + latest.yml`)
console.log(`✓ Tester README: ${README_OUT}`)
console.log(`✓ Public feed URL: ${UPDATE_FEED_URL}`)
