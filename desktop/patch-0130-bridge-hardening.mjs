#!/usr/bin/env node
/**
 * 0.1.30 — local bridge hardening.
 *
 * P0 from the 2026-12-05 review:
 *  - no wildcard CORS / no cross-site access to the local bridge
 *    (Origin + Host guard; loopback-only, native callers unaffected);
 *  - OAuth callback validates the state nonce (login-CSRF / code injection);
 *  - bounded request bodies (no unbounded buffering / memory DoS);
 *  - internal errors no longer leak stack traces to callers;
 *  - one canonical /assistix/model-prefs handler;
 *  - bridge.log / telemetry.jsonl rotation.
 *
 * Usage: node patch-0130-bridge-hardening.mjs <path-to-server.js> [...]
 * Idempotent: every anchor is checked; already-patched files are skipped.
 */
import fs from 'node:fs'

const MARK = 'beam-0130-bridge-hardening'

const SECURITY_BLOCK = `const PORT = Number(process.env.BEAM_BRIDGE_PORT || 17865)

// #region ${MARK}
// Loopback-only guard. The bridge has no API key (the desktop UI must keep
// working unchanged), so the boundary is Origin + Host: a page served from a
// remote site always sends its own Origin and is rejected before routing.
const LOCAL_ORIGIN_RE = /^(?:https?:\\/\\/(?:127\\.0\\.0\\.1|localhost|\\[::1\\])(?::\\d+)?)$/i
function beamAllowedOrigin(req) {
  const origin = String(req?.headers?.origin || '').trim()
  return LOCAL_ORIGIN_RE.test(origin) ? origin : 'null'
}
function beamOriginAllowed(req) {
  const origin = String(req?.headers?.origin || '').trim()
  if (!origin) return true // native caller (Electron main, curl, local service)
  return LOCAL_ORIGIN_RE.test(origin)
}
function beamHostAllowed(req) {
  const host = String(req?.headers?.host || '').trim().toLowerCase()
  if (!host) return true
  return host === \`127.0.0.1:\${PORT}\` || host === \`localhost:\${PORT}\` || host === \`[::1]:\${PORT}\`
}
function rotateIfBig(file, maxBytes) {
  try {
    const st = fs.statSync(file)
    if (st.size > maxBytes) fs.renameSync(file, file + '.1')
  } catch {}
}
// #endregion ${MARK}`

const READBODY = `function readBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let done = false
    const fail = (err) => {
      if (done) return
      done = true
      try { req.destroy() } catch {}
      reject(err)
    }
    req.on('data', (c) => {
      if (done) return
      total += c.length
      if (total > maxBytes) {
        const err = new Error('body_too_large')
        err.code = 'body_too_large'
        fail(err)
        return
      }
      chunks.push(c)
    })
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)) } })
    req.on('error', (e) => fail(e))
  })
}`

const HANDLER_START_OLD = `    const url = new URL(req.url || '/', \`http://127.0.0.1:\${PORT}\`)
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      })
      return res.end()
    }`

const HANDLER_START_NEW = `    const url = new URL(req.url || '/', \`http://127.0.0.1:\${PORT}\`)
    if (!beamHostAllowed(req)) return sendJson(res, 403, { error: 'forbidden_host' })
    if (!beamOriginAllowed(req)) return sendJson(res, 403, { error: 'forbidden_origin' })
    res.setHeader('Access-Control-Allow-Origin', beamAllowedOrigin(req))
    res.setHeader('Vary', 'Origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Headers': 'content-type, authorization, x-api-key, x-beam-locale, anthropic-version, anthropic-dangerous-direct-browser-access, x-stainless-lang, x-stainless-package-version, x-stainless-os, x-stainless-arch, x-stainless-runtime, x-stainless-runtime-version',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Max-Age': '600',
      })
      return res.end()
    }`

const SENDJSON_OLD = `function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  })
  res.end(body)`

const SENDJSON_NEW = `function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)`

const SSE_OLD = `  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*',
  })`

const SSE_NEW = `  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })`

const CALLBACK_OLD = `      if (!code) {
        res.writeHead(302, { Location: '/assistix/done' })
        return res.end()
      }
      try {`

const CALLBACK_NEW = `      if (!code) {
        res.writeHead(302, { Location: '/assistix/done' })
        return res.end()
      }
      // ${MARK}: the state nonce was generated on login and must come back
      // unchanged — otherwise an injected authorization code can swap the
      // signed-in account under the user.
      const rawState = url.searchParams.get('state') || ''
      let stateNonce = ''
      try {
        stateNonce = String(JSON.parse(Buffer.from(String(rawState), 'base64url').toString('utf8'))?.nonce || '')
      } catch {}
      const expectedNonce = String(loadState()?.oauth_nonce || '')
      const stateOk = stateNonce.length > 0 && stateNonce.length === expectedNonce.length
        && crypto.timingSafeEqual(Buffer.from(stateNonce), Buffer.from(expectedNonce))
      if (!stateOk) {
        const stBad = loadState()
        stBad.authWaiting = false
        stBad.lastAuthError = 'oauth_state_mismatch'
        saveState(stBad)
        bridgeLog('oauth_state_mismatch code=' + (code ? 'yes' : 'no') + ' state=' + (rawState ? 'present' : 'absent'))
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
        return res.end(page(tr.callbackFailTitle, esc('oauth_state_mismatch'), tr.callbackFailBody))
      }
      try {`

const NONCE_ELSE_OLD = `        } else {
          bridgeLog('oauth_callback_keep_existing id=' + state.session.id_user_id)
          state.authWaiting = false
          saveState(state)
        }`

const NONCE_ELSE_NEW = `        } else {
          bridgeLog('oauth_callback_keep_existing id=' + state.session.id_user_id)
          state.authWaiting = false
          state.oauth_nonce = crypto.randomBytes(16).toString('hex')
          saveState(state)
        }`

const DUP_OLD = `    if (url.pathname === '/assistix/model-prefs') {
      if (req.method === 'GET') return sendJson(res, 200, { ok: true, prefs: (loadState()?.modelPrefs) || {} })
      if (req.method === 'POST') {
        try {
          const body = JSON.parse(await readBody(req))
          const st = loadState() || {}
          st.modelPrefs = body?.prefs || body || {}
          saveState(st)
          return sendJson(res, 200, { ok: true })
        } catch (e) {
          return sendJson(res, 500, { ok: false, error: String(e?.message || e) })
        }
      }
    }
`

const DUP_NEW = `    // (${MARK}) duplicate legacy /assistix/model-prefs handler removed; the
    // canonical one lives above and returns both {ok,prefs} and bare prefs
    // fields the UI reads.
`

const LOG_OLD = `function bridgeLog(line) {
  try { fs.appendFileSync(path.join(DATA_DIR, 'bridge.log'), \`[\${new Date().toISOString()}] \${line}\\n\`) } catch {}
}`

const LOG_NEW = `const BRIDGE_LOG_FILE = path.join(DATA_DIR, 'bridge.log')
const BRIDGE_LOG_MAX = Number(process.env.BEAM_LOG_MAX_BYTES || 5 * 1024 * 1024)
let __bridgeLogBytes = null
function bridgeLog(line) {
  try {
    const text = \`[\${new Date().toISOString()}] \${line}\\n\`
    if (__bridgeLogBytes === null) {
      try { __bridgeLogBytes = fs.statSync(BRIDGE_LOG_FILE).size } catch { __bridgeLogBytes = 0 }
    }
    if (__bridgeLogBytes > BRIDGE_LOG_MAX) {
      try { fs.renameSync(BRIDGE_LOG_FILE, BRIDGE_LOG_FILE + '.1') } catch {}
      __bridgeLogBytes = 0
    }
    fs.appendFileSync(BRIDGE_LOG_FILE, text)
    __bridgeLogBytes += Buffer.byteLength(text)
  } catch {}
}`

const TELEM_OLD = `function appendLocalTelemetry(ev) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.appendFileSync(TELEMETRY_FILE, JSON.stringify({ ...ev, at: new Date().toISOString() }) + '\\n')
  } catch {}
}`

const TELEM_NEW = `function appendLocalTelemetry(ev) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true })
    rotateIfBig(TELEMETRY_FILE, Number(process.env.BEAM_TELEMETRY_MAX_BYTES || 10 * 1024 * 1024))
    fs.appendFileSync(TELEMETRY_FILE, JSON.stringify({ ...ev, at: new Date().toISOString() }) + '\\n')
  } catch {}
}`

const HANDLE_OLD = `async function handleMessages(req, res) {
  const raw = await readBody(req)`

const HANDLE_NEW = `async function handleMessages(req, res) {
  let raw
  try {
    raw = await readBody(req)
  } catch (e) {
    if (e?.code === 'body_too_large') {
      return sendJson(res, 413, { type: 'error', error: { type: 'invalid_request_error', message: 'Request body too large' } })
    }
    return sendJson(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'Could not read request body' } })
  }`

const CATCH_OLD = `  } catch (error) {
    sendJson(res, 500, { type: 'error', error: { type: 'api_error', message: String(error?.stack || error) } })
  }`

const CATCH_NEW = `  } catch (error) {
    bridgeLog('request_error: ' + String(error?.stack || error))
    const tooLarge = error?.code === 'body_too_large'
    try {
      if (!res.headersSent) {
        sendJson(res, tooLarge ? 413 : 500, {
          type: 'error',
          error: {
            type: tooLarge ? 'invalid_request_error' : 'api_error',
            message: tooLarge ? 'Request body too large' : 'Bridge internal error',
          },
        })
      } else {
        try { res.end() } catch {}
      }
    } catch {}
  }`

const CHATCOMP_OLD = `    if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
      const raw = await readBody(req)
      const body = JSON.parse(raw.toString('utf8') || '{}')`

const CHATCOMP_NEW = `    if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
      const raw = await readBody(req)
      let body
      try { body = JSON.parse(raw.toString('utf8') || '{}') } catch {
        return sendJson(res, 400, { error: { type: 'invalid_request_error', message: 'Invalid JSON' } })
      }`

const PATCHES = [
  ['security-block', 'const PORT = Number(process.env.BEAM_BRIDGE_PORT || 17865)', SECURITY_BLOCK],
  ['readBody', `function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}`, READBODY],
  ['sendJson', SENDJSON_OLD, SENDJSON_NEW],
  ['handler-start', HANDLER_START_OLD, HANDLER_START_NEW],
  ['sse-headers', SSE_OLD, SSE_NEW],
  ['callback-state', CALLBACK_OLD, CALLBACK_NEW],
  ['callback-nonce', NONCE_ELSE_OLD, NONCE_ELSE_NEW],
  ['dup-model-prefs', DUP_OLD, DUP_NEW],
  ['bridge-log', LOG_OLD, LOG_NEW],
  ['telemetry-rotate', TELEM_OLD, TELEM_NEW],
  ['handle-readBody', HANDLE_OLD, HANDLE_NEW],
  ['error-catch', CATCH_OLD, CATCH_NEW],
  ['chat-completions-json', CHATCOMP_OLD, CHATCOMP_NEW],
]

function apply(file) {
  let text = fs.readFileSync(file, 'utf8')
  if (text.includes(MARK)) {
    console.log(`already patched: ${file}`)
    return
  }
  for (const [name, from, to] of PATCHES) {
    const count = text.split(from).length - 1
    if (count !== 1) {
      throw new Error(`${file}: anchor ${name} matched ${count} times (expected 1)`)
    }
    text = text.replace(from, () => to)
  }
  fs.writeFileSync(file, text)
  console.log(`patched: ${file}`)
}

const files = process.argv.slice(2)
if (!files.length) {
  console.error('usage: node patch-0130-bridge-hardening.mjs <server.js> [...]')
  process.exit(2)
}
for (const f of files) apply(f)
