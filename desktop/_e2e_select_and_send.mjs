/**
 * More reliable: new session → pick project → pick model → send prompt → poll + auto-approve.
 */
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const WS = require("ws");

const MODEL = (process.argv.find((_, i, a) => a[i - 1] === "--model") || "flare").toLowerCase();
const PROMPT_FILE = process.argv.find((_, i, a) => a[i - 1] === "--prompt-file");
const OUT = process.argv.find((_, i, a) => a[i - 1] === "--out") || `_e2e_${MODEL}.json`;
const TIMEOUT = Number(process.argv.find((_, i, a) => a[i - 1] === "--timeout") || 360000);
const PROJECT = process.argv.find((_, i, a) => a[i - 1] === "--project") || "1111";
const promptText = fs.readFileSync(PROMPT_FILE, "utf8");
const MODEL_LABEL = MODEL === "pine" ? "Pine" : MODEL === "flare" ? "Flare" : "Tide";

const list = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const page = list.find((p) => p.type === "page");
if (!page) throw new Error("NO_CDP");
const ws = new WS(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.once("open", r); ws.once("error", j); });
let id = 0;
const pending = new Map();
ws.on("message", (d) => {
  const m = JSON.parse(String(d));
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  }
});
const send = (method, params = {}, timeoutMs = 30000) =>
  new Promise((res, rej) => {
    const i = ++id;
    const t = setTimeout(() => rej(new Error("timeout " + method)), timeoutMs);
    pending.set(i, { res: (v) => { clearTimeout(t); res(v); }, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression, timeoutMs = 30000) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};

await send("Runtime.enable");
await send("Page.enable");

const result = { model: MODEL, project: PROJECT, startedAt: new Date().toISOString(), steps: [], promptLen: promptText.length };

// Force bridge prefs so Auto/seat drift cannot override the intended manual tier.
try {
  const prefRes = await fetch("http://127.0.0.1:17865/assistix/model-prefs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auto: false, lastManual: MODEL }),
  });
  result.steps.push({ t: "prefs", status: prefRes.status, body: await prefRes.text().then((t) => t.slice(0, 200)).catch(() => "") });
} catch (e) {
  result.steps.push({ t: "prefs", err: String(e?.message || e) });
}

// Wait composer
for (let i = 0; i < 50; i++) {
  const boot = await ev(`(() => {
    if (typeof window.__beamForceComposer === "function") window.__beamForceComposer();
    const input = document.querySelector('[data-composer-seat] [contenteditable="true"]') || document.querySelector('div[contenteditable="true"]');
    const gate = document.getElementById("beam-iron-gate");
    const gateVis = gate && getComputedStyle(gate).display !== "none";
    return { ok: !!input && input.getBoundingClientRect().height > 10 && !gateVis, phase: document.querySelector("[data-phase]")?.getAttribute("data-phase") };
  })()`);
  result.steps.push({ t: "boot", boot });
  if (boot?.ok) break;
  await sleep(400);
}

// Click project folder in sidebar (exact name first; avoid matching "1" when wanting "1111")
const proj = await ev(`(() => {
  const want = ${JSON.stringify(PROJECT)};
  const nodes = [...document.querySelectorAll("button,a,div,span")];
  const score = (el) => {
    const t = (el.innerText || "").trim();
    if (t === want) return 3;
    if (t.startsWith(want + "\\n")) return 2;
    if (t.split("\\n")[0] === want) return 2;
    return 0;
  };
  const ranked = nodes.map((el) => ({ el, s: score(el) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  const hit = ranked[0]?.el;
  if (hit) { hit.click(); return { ok:true, text:(hit.innerText||"").slice(0,40), score: ranked[0].s }; }
  return { ok:false };
})()`);
result.steps.push({ t: "project", proj });
await sleep(700);

// New session
const nc = await ev(`(() => {
  const b = [...document.querySelectorAll("button")].find(x => /Новая сессия|New session|New chat/i.test((x.innerText||"")+(x.getAttribute("aria-label")||"")));
  if (b) { b.click(); return { ok:true }; }
  return { ok:false };
})()`);
result.steps.push({ t: "new_session", nc });
await sleep(1000);

// Select model with confirm retries (menuitemradio + chip verify)
let pickModel = { ok: false };
let openModel = null;
for (let attempt = 0; attempt < 5; attempt++) {
  openModel = await ev(`(() => {
    const byAria = [...document.querySelectorAll("button")].find(b => /Model,\\s*current/i.test(b.getAttribute("aria-label")||""));
    const chips = [...document.querySelectorAll("button")].filter(b => {
      if (b.closest("#beam-side-limits,#beam-profile-modal,aside,#beam-iron-gate")) return false;
      const t = (b.innerText||"").trim();
      return /^(Tide|Flare|Pine|Auto)\\b/i.test(t) && t.length < 30;
    });
    const chip = byAria || chips.at(-1) || chips[0];
    if (!chip) return { ok:false, reason:"no_chip", attempt: ${attempt} };
    const aria = (chip.getAttribute("aria-label")||"").trim();
    const before = (aria || chip.innerText || "").trim().slice(0,60);
    // Require composer Model aria — never treat sidebar Tide/Flare/Pine rings as "already selected".
    if (/Model,\\s*current\\s+${MODEL_LABEL}\\b/i.test(aria)) {
      return { ok:true, before, already:true, attempt: ${attempt} };
    }
    chip.click();
    return { ok:true, before, attempt: ${attempt} };
  })()`);
  if (openModel?.already) { pickModel = { ok:true, text: MODEL_LABEL, via: "already" }; break; }
  await sleep(450);
  await ev(`(() => {
    const modelCell = [...document.querySelectorAll("[role=menuitem],button")].find(el => /^(Модель|Model)\\b/i.test((el.innerText||"").trim().split("\\n")[0]));
    if (modelCell) modelCell.click();
    return !!modelCell;
  })()`).catch(() => {});
  await sleep(350);
  pickModel = await ev(`(() => {
    const label = ${JSON.stringify(MODEL_LABEL)};
    const radios = [...document.querySelectorAll("[role=menuitemradio]")];
    let hit = radios.find(el => (el.innerText||"").trim().split("\\n")[0] === label);
    if (!hit) {
      const items = [...document.querySelectorAll("[role=menuitem],[role=option],button,li,div")];
      hit = items.find(el => (el.innerText||"").trim() === label || (el.innerText||"").trim().startsWith(label + "\\n"));
    }
    if (hit) {
      hit.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      hit.click();
      return { ok:true, text:(hit.innerText||"").slice(0,40), via: hit.getAttribute("role")||"el", attempt: ${attempt} };
    }
    return { ok:false, sample: [...document.querySelectorAll("[role=menuitemradio],[role=menuitem]")].map(e=>(e.innerText||"").trim().slice(0,40)).filter(Boolean).slice(0,30), attempt: ${attempt} };
  })()`);
  await sleep(500);
  const chipNow = await ev(`(() => {
    const byAria = [...document.querySelectorAll("button")].find(b => /Model,\\s*current/i.test(b.getAttribute("aria-label")||""));
    const chips = [...document.querySelectorAll("button")].filter(b => {
      if (b.closest("#beam-side-limits,#beam-profile-modal,aside")) return false;
      const t = (b.innerText||"").trim();
      return /^(Tide|Flare|Pine|Auto)\\b/i.test(t) && t.length < 30;
    });
    const chip = byAria || chips.at(-1) || chips[0];
    return (chip?.innerText || chip?.getAttribute("aria-label") || "").trim().slice(0,60);
  })()`);
  pickModel = { ...pickModel, chipNow };
  if (chipNow && new RegExp("^" + MODEL_LABEL + "\\b", "i").test(chipNow)) { pickModel.ok = true; break; }
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
  await sleep(200);
}
result.steps.push({ t: "open_model", openModel });
result.steps.push({ t: "pick_model", pickModel });
await sleep(300);

// Prefer workspace-write access if menu visible
await ev(`(() => {
  const b = [...document.querySelectorAll("button")].find(x => /Правки в проекте|workspace|Edit in project|Доступ/i.test(x.innerText||""));
  if (b && /Чтение|read-only|Ask/i.test(b.innerText||"")) b.click();
  return true;
})()`).catch(() => {});

// Focus input and insert via Input domain (best for Lexical)
await ev(`(() => {
  const input = document.querySelector('[data-composer-seat] [contenteditable="true"]') || document.querySelector('div[contenteditable="true"]');
  if (!input) return false;
  input.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(input);
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
})()`);
await send("Input.insertText", { text: promptText });
await sleep(300);

// Click send
const sent = await ev(`(() => {
  const seat = document.querySelector("[data-composer-seat]");
  const btns = [...(seat ? seat.querySelectorAll("button") : document.querySelectorAll("button"))];
  let sendBtn = btns.find(b => /send|отправить/i.test((b.getAttribute("aria-label")||"")+(b.innerText||"")));
  if (!sendBtn) sendBtn = btns.at(-1);
  if (sendBtn) { sendBtn.click(); return { ok:true, al:(sendBtn.getAttribute("aria-label")||sendBtn.innerText||"").slice(0,40) }; }
  return { ok:false };
})()`);
result.steps.push({ t: "send", sent });
if (!sent?.ok) {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
}

const t0 = Date.now();
let last = null;
let stable = 0;
let prevLen = -1;
while (Date.now() - t0 < TIMEOUT) {
  await sleep(2500);
  const ap = await ev(`(() => {
    const btns = [...document.querySelectorAll("button")];
    const hit = btns.find(b => {
      const t = ((b.innerText||"")+" "+(b.getAttribute("aria-label")||"")).trim();
      return /Allow once|Allow always|^Allow$|Approve|Разрешить|Одобрить|Always allow/i.test(t);
    });
    if (hit) { hit.click(); return { clicked:true, text:(hit.innerText||"").slice(0,50) }; }
    return { clicked:false };
  })()`);
  if (ap?.clicked) result.steps.push({ t: "approve", at: Date.now() - t0, ap });

  last = await ev(`(() => {
    const main = document.querySelector("main") || document.querySelector("[data-conversation]") || document.body;
    const text = (main?.innerText||"").replace(/\\s+/g," ");
    const stopBtn = [...document.querySelectorAll("button")].some((b) => /Stop generating|Остановить|Стоп/i.test(((b.getAttribute("aria-label")||"")+" "+(b.innerText||"")).trim()) && b.getBoundingClientRect().width > 8);
    const streaming = stopBtn || /Working…|Работаю…|Думаю…|Thinking…/i.test(text.slice(-800));
    const waiting = /Waiting for (your )?approval|Разрешить один раз|Allow once/i.test(text.slice(-1200));
    const toolErr = /0xC0000142|tool error|capability_not_supported|generation failed|quota exhausted/i.test(text.slice(-1500));
    const modelChip = [...document.querySelectorAll("button")].map(b=>(b.getAttribute("aria-label")||b.innerText||"").trim()).find(t=>/Model, current (Tide|Flare|Pine)/i.test(t))?.replace(/.*current\\s+/i,"").split(",")[0]
      || [...document.querySelectorAll("button")].map(b=>(b.innerText||"").trim()).find(t=>/^(Tide|Flare|Pine)\\b/i.test(t)&&t.length<28)||null;
    const slice = text.slice(-3500);
    const failedHard = /bridgeSystemPrefix is not defined|Нет сети|Retried model request \\(5\\/5\\)|generation failed|quota exhausted/i.test(slice);
    const completed = /Completed in \\d+s|Завершено за \\d+|Completed Completed/i.test(slice);
    // Only score assistant output after a Completed marker — never the user prompt itself.
    const afterDone = (() => {
      const m = slice.match(/Completed in \\d+s|Завершено за \\d+|Completed Completed/i);
      if (!m) return "";
      const idx = slice.lastIndexOf(m[0]);
      return idx >= 0 ? slice.slice(idx) : "";
    })();
    const markerHit = /promo_fresh_note|PROMO_NOTE_OK|read-back ok|promo_amphibious_brief|beam-promo-shell-ok|promo_beam_overview|nodejs\\.org|mit\\.edu|cam\\.ac\\.uk|Example Domain|openai\\.com|QA018_[A-Z0-9_]+|TIDE_PING_OK|BRIDGE_[A-Z_]+_OK|PING_OK|GEN_OK_|я Assistix|I(?:'m| am) Assistix/i.test(afterDone);
    const done = !failedHard && completed && (markerHit || afterDone.length > 40);
    return { streaming, waiting, toolErr, modelChip, lastLen: slice.length, lastSlice: slice, done, completed, failedHard, markerHit };
  })()`);
  result.steps.push({ t: "poll", at: Date.now() - t0, streaming: last.streaming, waiting: last.waiting, toolErr: last.toolErr, modelChip: last.modelChip, done: last.done, lastLen: last.lastLen });

  if (last.waiting) { stable = 0; continue; }
  if (last.streaming) { stable = 0; prevLen = last.lastLen; continue; }
  if (last.lastLen > 120) {
    if (last.lastLen === prevLen) stable++;
    else { stable = 0; prevLen = last.lastLen; }
    if (stable >= 3 || (last.done && stable >= 1)) break;
  }
}

const shot = await send("Page.captureScreenshot", { format: "png" });
const shotPath = OUT.replace(/\\.json$/i, ".png");
fs.writeFileSync(shotPath, Buffer.from(shot.data, "base64"));
result.finishedAt = new Date().toISOString();
result.durationMs = Date.now() - t0;
result.status = last;
result.screenshot = shotPath;
const failedHard = !!(last?.failedHard) || /bridgeSystemPrefix is not defined|Нет сети|Retried model request \(5\/5\)|generation failed/i.test(String(last?.lastSlice || ""));
const completed = !!(last?.completed) || /Completed in \d+s|Завершено за \d+/i.test(String(last?.lastSlice || ""));
result.ok = !!(last && (completed || last.done) && !failedHard && !last.toolErr && last.lastLen > 80);
result.toolErr = !!last?.toolErr;
result.failedHard = failedHard;
result.completed = completed;
fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ok: result.ok, out: OUT, modelChip: last?.modelChip, done: last?.done, toolErr: result.toolErr, durationMs: result.durationMs, sliceHead: last?.lastSlice?.slice(0, 400) }, null, 2));
ws.close();
process.exit(result.ok ? 0 : 1);
