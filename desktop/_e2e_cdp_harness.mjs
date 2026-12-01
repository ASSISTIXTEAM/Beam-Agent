/**
 * Beam Agent CDP E2E harness: select model, send prompt, wait for completion.
 * Usage: node desktop/_e2e_cdp_harness.mjs --model flare --task files --out _e2e_task1.json
 */
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const WS = require("ws");

const CDP = process.env.BEAM_CDP || "http://127.0.0.1:9222";
const args = process.argv.slice(2);
function arg(name, def = null) {
  const i = args.indexOf("--" + name);
  if (i >= 0 && args[i + 1]) return args[i + 1];
  return def;
}

const MODEL = (arg("model", "flare") || "flare").toLowerCase();
const OUT = arg("out", `_e2e_${MODEL}_${Date.now()}.json`);
const TIMEOUT_MS = Number(arg("timeout", "300000")) || 300000;
const PROMPT = arg("prompt") || fs.readFileSync(arg("prompt-file", null) || "NUL", "utf8").catch?.() || null;

// Prefer --prompt-file if provided
let promptText = arg("prompt", null);
const pf = arg("prompt-file", null);
if (pf) promptText = fs.readFileSync(pf, "utf8");
if (!promptText) {
  console.error("Need --prompt or --prompt-file");
  process.exit(2);
}

async function getPage() {
  const list = await (await fetch(`${CDP}/json/list`)).json();
  const page =
    list.find((p) => /beam-app:\/\//i.test(p.url || "")) ||
    list.find((p) => p.type === "page");
  if (!page?.webSocketDebuggerUrl) throw new Error("NO_CDP_PAGE");
  return page;
}

function connect(wsUrl) {
  const ws = new WS(wsUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.on("message", (d) => {
    const m = JSON.parse(String(d));
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(JSON.stringify(m.error)));
      else res(m.result);
    } else if (m.method) {
      events.push({ t: Date.now(), method: m.method, params: m.params });
      if (events.length > 200) events.shift();
    }
  });
  const send = (method, params = {}, timeoutMs = 30000) =>
    new Promise((res, rej) => {
      const i = ++id;
      const t = setTimeout(() => rej(new Error("timeout " + method)), timeoutMs);
      pending.set(i, {
        res: (v) => {
          clearTimeout(t);
          res(v);
        },
        rej,
      });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const ready = new Promise((r, j) => {
    ws.once("open", r);
    ws.once("error", j);
  });
  return { ws, send, ready, events };
}

async function evaluate(send, expression, timeoutMs = 30000) {
  const r = await send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true },
    timeoutMs
  );
  if (r?.exceptionDetails) {
    throw new Error(
      "eval_exc: " +
        (r.exceptionDetails.exception?.description || r.exceptionDetails.text || "")
    );
  }
  return r?.result?.value;
}

const WAIT_BOOT = `(() => {
  if (typeof window.__beamForceComposer === "function") window.__beamForceComposer();
  const phase = document.querySelector("[data-phase]")?.getAttribute("data-phase");
  const input =
    document.querySelector('[data-composer-seat] [contenteditable="true"]') ||
    document.querySelector('[data-composer-seat] [data-lexical-editor]') ||
    document.querySelector('div[contenteditable="true"]') ||
    document.querySelector("textarea");
  const gate = document.getElementById("beam-iron-gate");
  const gateVis = gate && getComputedStyle(gate).display !== "none" && getComputedStyle(gate).visibility !== "hidden";
  const text = (document.body?.innerText || "").replace(/\\s+/g, " ").slice(0, 200);
  return {
    phase,
    hasInput: !!input,
    inputVisible: !!(input && (() => {
      const r = input.getBoundingClientRect();
      const cs = getComputedStyle(input);
      return cs.visibility !== "hidden" && cs.display !== "none" && r.height > 10 && r.width > 40;
    })()),
    gateVis: !!gateVis,
    signedHint: /Alessandro|alessandro_calandrini|Выйти|Sign out/i.test(text),
    text,
  };
})()`;

const SELECT_MODEL = (model) => `(() => {
  const want = ${JSON.stringify(model)};
  const label = want === "pine" ? "Pine" : want === "flare" ? "Flare" : "Tide";
  // Already selected?
  const cur = [...document.querySelectorAll("button,[role=button],div")].find(b => {
    const t = (b.innerText||"").trim();
    return /^(Tide|Flare|Pine|Auto)/i.test(t) && t.length < 24;
  });
  if (cur && new RegExp("^"+label+"\\\\b","i").test((cur.innerText||"").trim())) {
    return { ok:true, already:true, text:(cur.innerText||"").trim() };
  }
  // Open model menu
  const openers = [...document.querySelectorAll("button,[role=button],div,[role=combobox]")];
  let opener = openers.find(b => /Select model|Выбрать модель|Tide|Flare|Pine|Auto/i.test(b.innerText||"") && (b.innerText||"").length < 48);
  if (!opener) opener = openers.find(b => /model/i.test(b.getAttribute("aria-label")||"") );
  if (opener) opener.click();
  // Try click option
  const pick = () => {
    const items = [...document.querySelectorAll("[role=menuitem],[role=option],li,button,div")];
    const hit = items.find(el => {
      const t = (el.innerText||"").trim();
      return t === label || new RegExp("^"+label+"\\\\b").test(t) || t.toLowerCase() === want;
    });
    if (hit) { hit.click(); return true; }
    return false;
  };
  let clicked = pick();
  if (!clicked) {
    // retry after microtask
  }
  return { ok: clicked, opener: opener ? (opener.innerText||"").slice(0,40) : null, label };
})()`;

const NEW_CHAT = `(() => {
  const btns = [...document.querySelectorAll("button,[role=button],a")];
  const hit = btns.find(b => /New (chat|session)|Нов(ый|ая)|\\\\+|Новый чат|New Agent/i.test((b.innerText||b.getAttribute("aria-label")||"")));
  if (hit) { hit.click(); return { ok:true, text:(hit.innerText||hit.getAttribute("aria-label")||"").slice(0,40) }; }
  // keyboard shortcut often Ctrl+N / Cmd+N — leave to harness
  return { ok:false, texts: btns.map(b=>(b.innerText||"").slice(0,30)).filter(Boolean).slice(0,30) };
})()`;

const FILL_AND_SEND = (text) => `(() => {
  const prompt = ${JSON.stringify(text)};
  const input =
    document.querySelector('[data-composer-seat] [contenteditable="true"]') ||
    document.querySelector('[data-composer-seat] [data-lexical-editor]') ||
    document.querySelector('[class*="GRgSLq_input"]') ||
    document.querySelector('div[contenteditable="true"]') ||
    document.querySelector("textarea");
  if (!input) return { ok:false, error:"no_input" };
  input.focus();
  if (input.tagName === "TEXTAREA" || input.tagName === "INPUT") {
    const proto = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")
      || Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
    proto?.set?.call(input, prompt);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.value = prompt;
  } else {
    // Lexical / contenteditable: prefer execCommand insertText after select-all
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(input);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("selectAll", false, null);
    const okInsert = document.execCommand("insertText", false, prompt);
    if (!okInsert) {
      input.textContent = prompt;
      input.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
    }
  }
  // Find send button
  const sendBtn =
    document.querySelector('[data-composer-seat] button[type=submit]') ||
    [...document.querySelectorAll("button")].find(b => {
      const al = (b.getAttribute("aria-label")||"").toLowerCase();
      const t = (b.innerText||"").trim();
      return /send|отправить|submit/i.test(al+t) || (b.querySelector("svg") && /composer|send/i.test(b.className||""));
    }) ||
    [...document.querySelectorAll('[data-composer-seat] button')].at(-1);
  if (sendBtn) {
    sendBtn.click();
    return { ok:true, method:"click", textLen: prompt.length, sendText:(sendBtn.getAttribute("aria-label")||sendBtn.innerText||"").slice(0,40) };
  }
  // Fallback: Enter
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
  return { ok:true, method:"enter", textLen: prompt.length };
})()`;

const STATUS = `(() => {
  const text = (document.body?.innerText || "").replace(/\\s+/g, " ");
  const streaming = !!(
    document.querySelector('[data-streaming="true"], [aria-busy="true"], .streaming, [class*="streaming"]') ||
    /Стоп|Stop generating|Остановить/i.test(text)
  );
  const err =
    [...document.querySelectorAll("[class*='error'], [data-error], .toast, [role=alert]")]
      .map(e => (e.innerText||"").trim())
      .filter(t => t && t.length < 400)
      .slice(0, 8);
  const toolErr = /tool (error|failed)|0xC0000142|capability_not_supported|сервер Assistix|generation (failed|error)|quota|exhausted/i.test(text);
  // Last assistant-ish block: take trailing chunk
  const msgs = [...document.querySelectorAll('[data-role="assistant"], [class*="assistant"], [class*="Assistant"], article, [data-message]')];
  let last = "";
  if (msgs.length) last = (msgs.at(-1).innerText || "").slice(0, 4000);
  else {
    // fallback: text after last user-looking prompt marker
    last = text.slice(-3500);
  }
  const modelChip = [...document.querySelectorAll("button,[role=button],div")]
    .map(b => (b.innerText||"").trim())
    .find(t => /^(Tide|Flare|Pine|Auto)\\b/i.test(t) && t.length < 28) || null;
  return {
    streaming,
    toolErrHint: toolErr,
    errors: err,
    modelChip,
    lastLen: last.length,
    lastSlice: last.slice(0, 2500),
    stopVisible: /Стоп|Stop generating|Остановить/i.test(text),
  };
})()`;

const result = {
  model: MODEL,
  startedAt: new Date().toISOString(),
  promptLen: promptText.length,
  steps: [],
  ok: false,
};

try {
  const page = await getPage();
  const { ws, send, ready } = connect(page.webSocketDebuggerUrl);
  await ready;
  await send("Runtime.enable");
  await send("Page.enable");

  // Wait boot
  let boot = null;
  for (let i = 0; i < 60; i++) {
    boot = await evaluate(send, WAIT_BOOT);
    result.steps.push({ t: "boot", i, boot });
    if (boot?.inputVisible && !boot?.gateVis) break;
    await sleep(500);
  }
  if (!boot?.inputVisible) throw new Error("composer_not_ready: " + JSON.stringify(boot));

  // New chat (best effort)
  const nc = await evaluate(send, NEW_CHAT);
  result.steps.push({ t: "new_chat", nc });
  await sleep(800);

  // Select model — open menu then pick
  let sel = await evaluate(send, SELECT_MODEL(MODEL));
  result.steps.push({ t: "select_model_1", sel });
  await sleep(600);
  // Second pass after menu open
  sel = await evaluate(
    send,
    `(() => {
      const want = ${JSON.stringify(MODEL)};
      const label = want === "pine" ? "Pine" : want === "flare" ? "Flare" : "Tide";
      const items = [...document.querySelectorAll("[role=menuitem],[role=option],li,button,div,span")];
      const hit = items.find(el => {
        const t = (el.innerText||"").trim();
        return t === label || /^${MODEL === "pine" ? "Pine" : MODEL === "flare" ? "Flare" : "Tide"}$/i.test(t);
      });
      if (hit) { hit.click(); return { ok:true, text:(hit.innerText||"").slice(0,40) }; }
      return { ok:false, sample: items.map(e=>(e.innerText||"").trim()).filter(t=>t&&t.length<40).slice(0,40) };
    })()`
  );
  result.steps.push({ t: "select_model_2", sel });
  await sleep(500);

  // Fill + send via CDP Input for reliability on Lexical
  const filled = await evaluate(send, FILL_AND_SEND(promptText));
  result.steps.push({ t: "fill_send", filled });
  if (!filled?.ok) {
    // Try Input.insertText path
    await evaluate(
      send,
      `(() => {
        const input = document.querySelector('[data-composer-seat] [contenteditable="true"]') || document.querySelector('div[contenteditable="true"]');
        if (input) input.focus();
        return !!input;
      })()`
    );
    await send("Input.insertText", { text: promptText });
    await sleep(200);
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    result.steps.push({ t: "fill_send_fallback", ok: true });
  }

  // Poll until done
  const t0 = Date.now();
  let lastStatus = null;
  let stableCount = 0;
  let prevLen = 0;
  while (Date.now() - t0 < TIMEOUT_MS) {
    await sleep(2500);
    lastStatus = await evaluate(send, STATUS);
    result.steps.push({
      t: "poll",
      at: Date.now() - t0,
      streaming: lastStatus?.streaming,
      stop: lastStatus?.stopVisible,
      lastLen: lastStatus?.lastLen,
      modelChip: lastStatus?.modelChip,
      toolErrHint: lastStatus?.toolErrHint,
      errors: lastStatus?.errors,
    });
    if (lastStatus?.streaming || lastStatus?.stopVisible) {
      stableCount = 0;
      prevLen = lastStatus.lastLen || 0;
      continue;
    }
    // Not streaming: if we have substantial output and length stable, done
    if ((lastStatus?.lastLen || 0) > 80) {
      if (lastStatus.lastLen === prevLen) stableCount++;
      else {
        stableCount = 0;
        prevLen = lastStatus.lastLen;
      }
      if (stableCount >= 2) break;
    }
    // Early failure signals
    if (lastStatus?.errors?.length && /Assistix|generation|quota|0xC0000142/i.test(lastStatus.errors.join(" "))) {
      // keep waiting a bit — may recover
    }
  }

  // Final screenshot
  const shot = await send("Page.captureScreenshot", { format: "png" });
  const shotPath = OUT.replace(/\\.json$/i, ".png");
  fs.writeFileSync(shotPath, Buffer.from(shot.data, "base64"));

  result.finishedAt = new Date().toISOString();
  result.durationMs = Date.now() - t0;
  result.status = lastStatus;
  result.screenshot = shotPath;
  result.ok = !!(lastStatus && lastStatus.lastLen > 80 && !lastStatus.streaming);
  result.toolErrHint = !!lastStatus?.toolErrHint;

  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ ok: result.ok, out: OUT, modelChip: lastStatus?.modelChip, lastLen: lastStatus?.lastLen, toolErrHint: result.toolErrHint, durationMs: result.durationMs }, null, 2));
  try { ws.close(); } catch {}
  process.exit(result.ok ? 0 : 1);
} catch (e) {
  result.error = String(e?.stack || e);
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.error(result.error);
  process.exit(1);
}
