/**
 * Beam Agent 0.1.29 — BILLING OVERLOAD mapping.
 *
 * Product rule: when the upstream API fails because the Assistix service
 * account cannot fund the request (wallet / insufficient funds / billing /
 * payment-required style errors), the user must NEVER see money, wallet,
 * balance or provider wording in Chat. The raw upstream text stays in the
 * bridge diagnostic log only. In its place the turn error shows one friendly
 * "server overloaded" message (support@assistix.org), classified everywhere
 * as SERVER_BUSY:
 * - bridge (desktop/bridge/server.js): kumoErrorMessage maps billing -> the
 *   localized serverBusy text; generation endpoints answer 503 with
 *   error.code "server_busy" (kind "billing") — never 402/QUOTA.
 * - LLM transport (beam-llm-assistix / beam-llm-deepseek providerError):
 *   billing detail -> SERVER_BUSY before the QUOTA branch, and the message
 *   is replaced by the friendly text when it is not already friendly.
 *   SERVER_BUSY is not in DEFAULT_RETRYABLE_CODES, so llm-retry does not
 *   hammer the server, and no ACCOUNT_QUOTA top-up modal can claim it.
 * - Chat TurnError (failureMessage + title): SERVER_BUSY (or any raw billing
 *   text that somehow arrived) renders only the friendly overload text.
 *   The manual Continue button stays (one user-initiated run is fine);
 *   auto-resume treats SERVER_BUSY as fatal (see patch-0129-auto-resume).
 * Rate-limit (429) and timeout/transport behaviour is untouched.
 * Idempotent. Targets bridge source + dist bridge, runtime + dist bundles.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MARK = "beam-0129-billing-overload";
const BUSY_RU = "Сервер Assistix временно перегружен: сейчас много пользователей, поэтому генерация приостановлена. Подождите немного и попробуйте снова. Если не проходит — напишите на support@assistix.org";
const BUSY_EN = "Assistix servers are temporarily overloaded: many people are using the service right now, so generation is paused. Please wait a bit and try again. If it keeps happening, write to support@assistix.org";

let changed = 0;
function rep(s, from, to, label, file) {
  if (s.includes(to)) return s;
  if (!s.includes(from)) throw new Error(`${MARK}: anchor missing (${label}) in ${file}`);
  changed++;
  return s.replace(from, to);
}
function patchFile(file, fn, label) {
  if (!fs.existsSync(file)) { console.log(MARK, "skip missing", label); return; }
  const before = fs.readFileSync(file, "utf8");
  const crlf = before.includes("\r\n");
  const normalized = crlf ? before.replace(/\r\n/g, "\n") : before;
  let after = fn(normalized, file);
  if (crlf) after = after.replace(/\n/g, "\r\n");
  if (after !== before) { fs.writeFileSync(file, after); console.log(MARK, label); }
  else console.log(MARK, "already", label);
}

/* ---------------- bridge ---------------- */
function patchBridge(s, file) {
  s = rep(s,
    `    apiDown: 'Assistix upstream temporarily unavailable (server error). Wait a moment and retry.',`,
    `    apiDown: 'Assistix upstream temporarily unavailable (server error). Wait a moment and retry.',\n    serverBusy: '${BUSY_EN}',`,
    "i18n en serverBusy", file);
  s = rep(s,
    `    apiDown: 'Сервер Assistix временно недоступен (ошибка upstream). Подождите и нажмите «Повторить».',`,
    `    apiDown: 'Сервер Assistix временно недоступен (ошибка upstream). Подождите и нажмите «Повторить».',\n    serverBusy: '${BUSY_RU}',`,
    "i18n ru serverBusy", file);
  s = rep(s,
    `function kumoErrorMessage(status, bodyText, req) {`,
    `/* ${MARK}: upstream billing/wallet failures are user-visible ONLY as a
   friendly "server overloaded" notice (error.code server_busy, HTTP 503).
   Raw upstream text remains in bridgeLog diagnostics, never in Chat. */
const BEAM_BILLING_UPSTREAM_RE = /\\bwallet\\b|\\bcannot fund\\b|\\bcan(?:not|'t) fund\\b|insufficient[\\s_-]+(?:funds?|balance|credits?|quota)|\\b(?:balance|funds?)[\\s_-]+(?:is[\\s_-]+)?(?:insufficient|low|empty|exhausted|depleted)|\\bout of credits?\\b|(?:quota|usage[\\s_-]+limit)[\\s_-]+(?:exceeded|exhausted|reached)|\\bbilling\\b|payment[\\s_-]+(?:required|failed|method|due)|\\bserver[\\s_-]?busy\\b/i
function isBillingUpstreamError(status, bodyText) {
  if (status === 402) return true
  const raw = String(bodyText || '')
  let parsed
  try { parsed = JSON.parse(raw) } catch {}
  const codeType = \`${"${parsed?.error?.code || ''} ${parsed?.error?.type || ''} ${parsed?.code || ''} ${parsed?.type || ''}"}\`
  if (/billing|payment|insufficient_funds|wallet|server_busy/i.test(codeType)) return true
  return BEAM_BILLING_UPSTREAM_RE.test(raw)
}

function kumoErrorMessage(status, bodyText, req) {`,
    "billing helper", file);
  s = rep(s,
    `  const providerMsg = parsed?.error?.message || parsed?.message || ''`,
    `  const providerMsg = parsed?.error?.message || parsed?.message || ''\n  if (isBillingUpstreamError(status, raw)) return tr.serverBusy`,
    "kumoErrorMessage billing first", file);
  s = rep(s,
    `    : kind === 'limits' ? 'insufficient_quota'\n    : kind === 'network' ? 'network_error'`,
    `    : kind === 'limits' ? 'insufficient_quota'\n    : kind === 'billing' ? 'server_busy'\n    : kind === 'network' ? 'network_error'`,
    "beamGenError billing code", file);
  // sync (non-stream) generation endpoint
  s = rep(s,
    `        const kind = (status === 401 || status === 403) ? 'auth' : (status === 402) ? 'limits' : (status >= 500 ? 'upstream' : (status === 0 || !status ? 'network' : 'upstream'))\n        return sendJson(res, status, beamGenError(kind, msg))`,
    `        const billing = typeof isBillingUpstreamError === 'function' && isBillingUpstreamError(status, rawErr) /* ${MARK} */\n        const kind = billing ? 'billing' : (status === 401 || status === 403) ? 'auth' : (status === 402) ? 'limits' : (status >= 500 ? 'upstream' : (status === 0 || !status ? 'network' : 'upstream'))\n        return sendJson(res, billing ? 503 : status, beamGenError(kind, msg))`,
    "sync endpoint billing kind", file);
  // streaming generation endpoint
  s = rep(s,
    `      const kind = (status === 401 || status === 403) ? 'auth' : (status === 402) ? 'limits' : (status >= 500 ? 'upstream' : 'upstream')\n      return sendJson(res, status, beamGenError(kind, msg))`,
    `      const billing = typeof isBillingUpstreamError === 'function' && isBillingUpstreamError(status, text) /* ${MARK} */\n      const kind = billing ? 'billing' : (status === 401 || status === 403) ? 'auth' : (status === 402) ? 'limits' : (status >= 500 ? 'upstream' : 'upstream')\n      return sendJson(res, billing ? 503 : status, beamGenError(kind, msg))`,
    "stream endpoint billing kind", file);
  return s;
}

/* ---------------- LLM transport providerError ---------------- */
const BILLING_DETAIL_RE = `/\\bwallet\\b|\\bcannot fund\\b|insufficient[\\s_-]+(?:funds|balance)|\\bbilling\\b|payment[\\s_-]+required|\\bserver[\\s_-]?busy\\b|временно перегруж/i`;
function patchLlm(s, file) {
  s = rep(s,
    `const message = typeof error.message === "string" ? error.message : \`ASSISTIX Messages request failed (\${status ?? "stream error"})\`;`,
    `let message = typeof error.message === "string" ? error.message : \`ASSISTIX Messages request failed (\${status ?? "stream error"})\`; /* ${MARK} */`,
    "providerError mutable message", file);
  const quotaV1 = `else if (isQuotaExceededError(detail) || status === 402 || error.code === "insufficient_quota") code = "QUOTA";`;
  const quotaV2 = `else if (isQuotaExceededError(detail) || status === 402) code = "QUOTA";`;
  const billingBranch = (orig) => `else if (error.code === "server_busy" || ${BILLING_DETAIL_RE}.test(detail)) code = "SERVER_BUSY"; /* ${MARK}: billing is never QUOTA/top-up */\n\t${orig}`;
  if (s.includes(quotaV1)) s = rep(s, quotaV1, billingBranch(quotaV1), "providerError billing before quota v1", file);
  else if (s.includes(quotaV2)) s = rep(s, quotaV2, billingBranch(quotaV2), "providerError billing before quota v2", file);
  else if (!s.includes('"SERVER_BUSY"')) throw new Error(`${MARK}: quota anchor missing in ${file}`);
  s = rep(s,
    `const retry = headers?.get("retry-after");`,
    `if (code === "SERVER_BUSY" && !/support@assistix\\.org/i.test(message)) message = "${BUSY_EN}"; /* ${MARK} */\n\tconst retry = headers?.get("retry-after");`,
    "providerError busy message", file);
  return s;
}

/* ---------------- Chat TurnError ---------------- */
function patchChat(s, file) {
  s = rep(s,
    `function failureMessage(message, code, t) {`,
    `function failureMessage(message, code, t) { /* ${MARK} */\n\t\tif (code === "SERVER_BUSY" || /\\bwallet\\b|\\bcannot fund\\b|insufficient[\\s_-]+(?:funds|balance)|\\bbilling\\b|payment[\\s_-]+required/i.test(String(message ?? ""))) return ((document.documentElement.lang || "").toLowerCase().startsWith("ru") || (document.documentElement.dataset.beamLang || "") === "ru") ? "${BUSY_RU}" : "${BUSY_EN}";`,
    "failureMessage billing", file);
  if (!s.includes(`const isServerBusy = code === "SERVER_BUSY"; /* ${MARK} */`)) {
    if (s.includes(`const isQuota = code === "QUOTA" || code === "ACCOUNT_QUOTA";`)) {
      s = rep(s,
        `const isQuota = code === "QUOTA" || code === "ACCOUNT_QUOTA";`,
        `const isQuota = code === "QUOTA" || code === "ACCOUNT_QUOTA";\n\t\t\tconst isServerBusy = code === "SERVER_BUSY"; /* ${MARK} */`,
        "TurnError isServerBusy", file);
    } else if (s.includes("const isQuota = quotaCode && beamLimitRealExhaustion(node.message);")) {
      s = rep(s,
        `const isQuota = quotaCode && beamLimitRealExhaustion(node.message);`,
        `const isQuota = quotaCode && beamLimitRealExhaustion(node.message);\n\t\t\tconst isServerBusy = code === "SERVER_BUSY"; /* ${MARK} */`,
        "TurnError isServerBusy (quotaCode)", file);
    } else {
      throw new Error(`${MARK}: anchor missing (TurnError isServerBusy) in ${file}`);
    }
  }
  s = rep(s,
    `const title = isQuota`,
    `const title = isServerBusy\n\t\t\t\t? (ru ? "Сервер перегружен" : "Server overloaded")\n\t\t\t\t: isQuota`,
    "TurnError busy title", file);
  s = rep(s,
    `children: isNetwork ? "NETWORK" : isUpstream ? "UPSTREAM"`,
    `children: isServerBusy ? "UPSTREAM" : isNetwork ? "NETWORK" : isUpstream ? "UPSTREAM"`,
    "TurnError busy chip", file);
  return s;
}

patchFile(path.join(ROOT, "desktop/bridge/server.js"), patchBridge, "bridge source");
patchFile(path.join(ROOT, "dist/Beam-Agent/bridge/server.js"), patchBridge, "bridge dist");

const appRoots = [
  path.join(ROOT, "runtime/app/beam/node_modules"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules"),
];
let llmCount = 0, chatCount = 0;
for (const nm of appRoots) {
  if (!fs.existsSync(nm)) continue;
  for (const scope of fs.readdirSync(nm)) {
    if (!scope.startsWith("@")) continue;
    const scopeDir = path.join(nm, scope);
    if (!fs.statSync(scopeDir).isDirectory()) continue;
    for (const pkg of fs.readdirSync(scopeDir)) {
      const libIndex = path.join(scopeDir, pkg, "lib/index.js");
      if (fs.existsSync(libIndex)) {
        const text = fs.readFileSync(libIndex, "utf8");
        if (text.includes("function providerError(raw, status, headers)")) { patchFile(libIndex, patchLlm, `llm ${scope}/${pkg}`); llmCount++; }
      }
      const chatClient = path.join(scopeDir, pkg, "lib/client.js");
      if (fs.existsSync(chatClient)) {
        const text = fs.readFileSync(chatClient, "utf8");
        if (text.includes("function failureMessage(message, code, t)")) { patchFile(chatClient, patchChat, `chat ${scope}/${pkg}`); chatCount++; }
      }
    }
  }
}
console.log("done", MARK, "changed:", changed, "llm files seen:", llmCount, "chat files seen:", chatCount);
if (!llmCount || !chatCount) throw new Error(`${MARK}: expected llm+chat targets, got llm=${llmCount} chat=${chatCount}`);
