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

const INSTALLER_VERSION = '0.1.18'
const INSTALLER_EXE = 'Beam-Agent-0.1.18-Setup.exe'
const UPDATE_FEED_URL = 'https://agent.assistix.org/download/'
const APP_UPDATE_YML_SRC = path.join(ROOT, 'desktop', 'installer', 'app-update.yml')

function sha512Base64(filePath) {
  const hash = crypto.createHash('sha512')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('base64')
}

function writeUpdateFeeds(artifactPath) {
  const size = fs.statSync(artifactPath).size
  const digest = sha512Base64(artifactPath)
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
  for (const name of ['nightly.yml', 'latest.yml']) {
    const out = path.join(OUT_DIR, name)
    fs.writeFileSync(out, body)
    console.log('→ Wrote update feed', out)
  }
  fs.writeFileSync(
    path.join(OUT_DIR, 'update-feed-meta.json'),
    JSON.stringify(
      {
        version: INSTALLER_VERSION,
        file: INSTALLER_EXE,
        size,
        sha512: digest,
        feedUrl: UPDATE_FEED_URL,
        urls: {
          page: UPDATE_FEED_URL,
          exe: `https://github.com/ASSISTIXTEAM/Beam-Agent/releases/download/v${INSTALLER_VERSION}/${INSTALLER_EXE}`,
          github: `https://github.com/ASSISTIXTEAM/Beam-Agent/releases/tag/v${INSTALLER_VERSION}`,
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
    }
    console.log('→ Restored canonical frontend from _good-frontend-snapshot (coolicons + foot :has() gate)')
  } else {
    console.warn('→ missing _good-frontend-snapshot; packing whatever is in dist')
  }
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
const SRC_DRIVE = 'B:'
const OUT_DRIVE = 'J:'
function subst(drive, target) {
  spawnSync('subst', [drive, '/D'], { windowsHide: true, encoding: 'utf8' })
  const r = spawnSync('subst', [drive, target], { windowsHide: true, encoding: 'utf8' })
  if (r.status !== 0) {
    throw new Error(`subst ${drive} -> ${target} failed: ${(r.stderr || r.stdout || '').trim()}`)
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

try {
  subst(SRC_DRIVE, STAGE_APP)
  subst(OUT_DRIVE, STAGE_OUT)
  // Forward slashes: ISCC/ISPP treats \r \n \t as escapes in /D values
  // (B:\resources\... would become B:<CR>esources\... and fail SetupIconFile).
  const iconFs = path.join(SRC_DRIVE + path.sep, 'resources', 'app.ico')
  mustExist(iconFs)
  const icon = `${SRC_DRIVE}/resources/app.ico`
  const args = [
    ISS,
    '/Q',
    `/DSourceDir=${SRC_DRIVE}`,
    `/DOutDir=${OUT_DRIVE}`,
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
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.copyFileSync(stagedExe, path.join(OUT_DIR, INSTALLER_EXE))
  console.log('→ Copied installer into', OUT_DIR)
} finally {
  unsubst(SRC_DRIVE)
  unsubst(OUT_DRIVE)
}

const artifact = path.join(OUT_DIR, INSTALLER_EXE)
mustExist(artifact)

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
