/**
 * Force-select Tide/Flare/Pine via menuitemradio with confirm retries.
 * Usage: node desktop/_e2e_force_model.mjs --model flare
 */
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";

const require = createRequire(import.meta.url);
const WS = require("ws");
const MODEL = (process.argv.find((_, i, a) => a[i - 1] === "--model") || "flare").toLowerCase();
const LABEL = MODEL === "pine" ? "Pine" : MODEL === "tide" ? "Tide" : "Flare";

const list = await (await fetch("http://127.0.0.1:9222/json/list")).json();
const page = list.find((p) => p.type === "page");
if (!page) throw new Error("NO_CDP");
const ws = new WS(page.webSocketDebuggerUrl);
await new Promise((r, j) => {
  ws.once("open", r);
  ws.once("error", j);
});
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
const send = (method, params = {}, timeoutMs = 20000) =>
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
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r?.exceptionDetails)
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r?.result?.value;
};

await send("Runtime.enable");

async function currentChip() {
  return ev(`(() => {
    const chips = [...document.querySelectorAll("button")].filter((b) => /^(Tide|Flare|Pine|Auto)\\b/i.test((b.innerText || "").trim()) && (b.innerText || "").trim().length < 30);
    return chips.at(-1) ? (chips.at(-1).innerText || "").trim() : null;
  })()`);
}

let last = null;
for (let attempt = 0; attempt < 5; attempt++) {
  const cur = await currentChip();
  if (cur && new RegExp("^" + LABEL + "\\b", "i").test(cur)) {
    last = { ok: true, already: true, chip: cur, attempt };
    break;
  }
  await ev(`(() => {
    const chips = [...document.querySelectorAll("button")].filter((b) => /^(Tide|Flare|Pine|Auto)\\b/i.test((b.innerText || "").trim()) && (b.innerText || "").trim().length < 30);
    chips.at(-1)?.click();
    return true;
  })()`);
  await sleep(450);
  const pick = await ev(`(() => {
    const label = ${JSON.stringify(LABEL)};
    const items = [...document.querySelectorAll("[role=menuitemradio],[role=menuitem],[role=option]")];
    const hit = items.find((el) => (el.innerText || "").trim() === label)
      || items.find((el) => new RegExp("^" + label + "\\\\b", "i").test((el.innerText || "").trim()));
    if (hit) {
      hit.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      hit.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      hit.click();
      hit.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      hit.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    }
    return {
      clicked: !!hit,
      role: hit?.getAttribute("role") || null,
      sample: items.map((e) => ({ t: (e.innerText || "").trim(), role: e.getAttribute("role") })).filter((x) => x.t && x.t.length < 40).slice(0, 20),
    };
  })()`);
  await sleep(550);
  const chip = await currentChip();
  last = { ok: !!(chip && new RegExp("^" + LABEL + "\\b", "i").test(chip)), chip, pick, attempt };
  if (last.ok) break;
  // Escape close leftover menu
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Escape",
    code: "Escape",
    windowsVirtualKeyCode: 27,
    nativeVirtualKeyCode: 27,
  });
  await sleep(200);
}

console.log(JSON.stringify(last, null, 2));
ws.close();
process.exit(last?.ok ? 0 : 1);
