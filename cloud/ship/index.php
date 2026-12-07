<?php
declare(strict_types=1);

/**
 * agent.assistix.org — public entry to the cloud Beam Agent (track B).
 *
 * The real Beam host runs on the VPS (loopback only) and is reached through
 * the VPS gate (lib/beam-gate.php): this file keeps the Phase-1 invite gate
 * and the ASSISTIX ID session in front of it, mints the host cookie
 * server-side, and serves the genuine desktop frontend index with the
 * WebSocket mux shim injected. Desktop download stays at /download/.
 */

require_once __DIR__ . '/lib/rollout-gate.php';
require_once __DIR__ . '/lib/session.php';
require_once __DIR__ . '/lib/config.php';
require_once __DIR__ . '/lib/db.php';
require_once __DIR__ . '/lib/users.php';
require_once __DIR__ . '/lib/beam-gate.php';

/**
 * Fast, self-healing page while the VPS host is unreachable: shows status,
 * retries by itself every 5 seconds and never hangs the browser.
 */
function beam_boot_fallback(string $message): void
{
    http_response_code(200);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('Retry-After: 5');
    $safe = htmlspecialchars($message, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    echo <<<HTML
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="5">
<title>Beam Agent</title>
<style>
  :root{color-scheme:dark}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;color:#e8f7f5;
    font-family:"Savona","Segoe UI",system-ui,sans-serif;
    background:radial-gradient(700px 420px at 50% -10%,rgba(0,179,188,.18),transparent 60%),#041210}
  .card{width:min(420px,100%);padding:28px 24px;text-align:center;background:#0d1c1a;
    border:1px solid rgba(255,255,255,.08);border-radius:24px;box-shadow:0 24px 60px rgba(0,0,0,.45)}
  .dot{width:10px;height:10px;margin:0 auto 18px;border-radius:50%;background:#2dd4bf;
    animation:p 1.8s infinite}
  @keyframes p{0%{box-shadow:0 0 0 0 rgba(45,212,191,.45)}70%{box-shadow:0 0 0 14px rgba(45,212,191,0)}
    100%{box-shadow:0 0 0 0 rgba(45,212,191,0)}}
  h1{margin:0 0 8px;font-size:20px;font-weight:600}
  p{margin:0 0 20px;color:#9aada9;font-size:14px;line-height:1.5}
  a{color:#2dd4bf;text-decoration:none}
  .btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;
    border-radius:999px;background:linear-gradient(135deg,#2dd4bf,#00b3bc 55%,#0f766e);
    color:#042f2e;font-weight:700;font-size:14px}
  .sub{display:block;margin-top:12px;font-size:12px;color:#6f827e}
</style>
</head>
<body>
  <main class="card">
    <div class="dot" aria-hidden="true"></div>
    <h1>Beam Agent</h1>
    <p>{$safe}</p>
    <a class="btn" href="https://chat.assistix.org/?from=agent">Открыть ASSISTIX CHAT</a>
    <span class="sub">Пока облако недоступно, чат работает в запасном режиме с вашим аккаунтом.<br>
      Страница обновится сама · <a href="/">Повторить сейчас</a> · <a href="/download/">Скачать для Windows</a></span>
  </main>
</body>
</html>
HTML;
    exit;
}

/**
 * Cloud has no client-update concept. The desktop bake ships an inline
 * "quiet update" chip and a beta-channel row; drop both so the cloud UI
 * never shows a version, an update button or an update channel.
 * Matching by script id keeps this safe against changes inside the blocks.
 */
function beam_strip_update_widgets(string $html): string
{
    foreach (['beam-0124-quiet-update', 'beam-0124-beta-toggle'] as $id) {
        $open = '<script id="' . $id . '">';
        $start = strpos($html, $open);
        if ($start === false) {
            continue;
        }
        $end = strpos($html, '</script>', $start);
        if ($end === false) {
            continue;
        }
        $html = substr($html, 0, $start) . substr($html, $end + strlen('</script>'));
    }
    return $html;
}

// Public entry: ASSISTIX ID is the only gate on this product.
// ASSISTIX ID session (or refresh-token rehydration).
$user = null;
try {
    acx_session_start();
    if (empty($_SESSION['acx_user'])) {
        $rt = isset($_COOKIE['ASSISTIX_AGENT_RT']) ? trim((string) $_COOKIE['ASSISTIX_AGENT_RT']) : '';
        if ($rt !== '' && preg_match('/^[a-f0-9]{64}$/', $rt)) {
            $resolved = acx_refresh_token_resolve($rt);
            if ($resolved !== null) {
                $fresh = acx_refresh_user_session((int) $resolved['internal_id']);
                if (is_array($fresh)) {
                    $_SESSION['acx_user'] = [
                        'internal_id' => (int) $fresh['internal_id'],
                        'id_user_id' => (int) $fresh['id_user_id'],
                        'email' => (string) $fresh['email'],
                        'display_name' => (string) $fresh['display_name'],
                        'avatar_url' => (string) ($fresh['avatar_url'] ?? ''),
                        'subscription_tier' => (string) ($fresh['subscription_tier'] ?? 'free'),
                    ];
                    acx_session_persist_cookie();
                }
            }
        }
    }
    if (!empty($_SESSION['acx_user']['internal_id']) && !empty($_SESSION['acx_user']['id_user_id'])) {
        $user = $_SESSION['acx_user'];
    }
} catch (Throwable $e) {
    $user = null;
}

if ($user === null) {
    header('Cache-Control: no-store');
    header('Location: /auth/login.php?next=' . urlencode('https://agent.assistix.org/'));
    exit;
}
beam_gate_set_user(
    (int) $user['internal_id'],
    (string) ($user['email'] ?? '') ?: null
);
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

if (!beam_gate_available()) {
    beam_boot_fallback('Облачный Beam временно недоступен. Мы уже чиним — попробуйте через минуту.');
}

// Host cookie minted server-side: the launch token never reaches the browser.
beam_ensure_host_cookie();

$cookie = beam_host_cookie_header();
$headers = ['Accept' => 'text/html'];
if ($cookie !== '') {
    $headers['Cookie'] = $cookie;
}
[$status, $html] = beam_gate_fetch_buffered('GET', '/', $headers, null);

// Host cookie can expire before its 30-day browser copy: re-mint once and
// retry instead of showing the "restarting" page to a signed-in user.
if (beam_host_auth_lost($status)) {
    if (beam_ensure_host_cookie(true)) {
        $cookie = beam_host_cookie_header();
        $headers = ['Accept' => 'text/html'];
        if ($cookie !== '') {
            $headers['Cookie'] = $cookie;
        }
        [$status, $html] = beam_gate_fetch_buffered('GET', '/', $headers, null);
    }
}

if ($status !== 200 || $html === '' || !str_contains($html, '<head')) {
    beam_boot_fallback('Облачный Beam перезапускается. Чат доступен в ASSISTIX CHAT — ваши проекты и история появятся здесь сразу после ответа хоста.');
}

// Repair the baked beam-media-preview inline script. A desktop bake step
// spliced two whole <script> blocks (theme + __DSH_BOOT_READY__) into the
// middle of this script at the first "<body>" it found — which is inside a
// JS comment ("Never climb to <body> or invent a root:"). Consequences in
// the browser: the HTML parser ends the media script at the theme block's
// "</script>", the truncated script dies with "SyntaxError: Unexpected
// token ')'", and the remaining ~25 KB of media JS spill under the UI as
// raw page text. Fix here: cut the spliced blocks out of the script body
// (restoring the comment line), escape any other inner "</script>", and
// re-emit the boot-ready block as a standalone script right after the
// media script — it is awaited during boot and did run in the broken
// layout. The theme splice never ran (same dead script) and is dropped.
foreach (['beam-media-preview' => 'beam-0129-auto-resume'] as $scriptId => $nextId) {
    $tag = '<script id="' . $scriptId . '">';
    $start = strpos($html, $tag);
    $next = $start === false ? false : strpos($html, '<script id="' . $nextId . '">', $start);
    if ($start !== false && $next !== false) {
        $region = substr($html, $start, $next - $start);
        $realEnd = strrpos($region, '</script>');
        if ($realEnd !== false && $realEnd > strlen($tag)) {
            $body = substr($region, strlen($tag), $realEnd - strlen($tag));
            $bootReady = '';
            $body = preg_replace_callback(
                '#<script>(.*?)</script>#s',
                static function (array $m) use (&$bootReady): string {
                    if (str_contains($m[1], '__DSH_BOOT_READY__')) {
                        $bootReady = $m[0];
                    }
                    return '';
                },
                $body
            ) ?? $body;
            $body = str_replace('</script>', '<\\/script>', $body);
            $html = substr($html, 0, $start)
                . $tag . $body . '</script>' . $bootReady
                . substr($html, $start + $realEnd + strlen('</script>'));
        }
    }
}

// No updates, no versions, no channels: desktop-only concepts are removed
// from the cloud page before anything else touches the HTML.
$html = beam_strip_update_widgets($html);

// Desktop bake hardcodes the loopback bridge. In cloud the same-origin
// /assistix/* routes (Reg.ru) speak Assistix ID — never leave localhost
// URLs in the served HTML or the UI flips to guest "AX" + dead Login.
$html = str_replace('http://127.0.0.1:17865', '', $html);
$html = str_replace('http://localhost:17865', '', $html);

// Belt and braces: hide any update/version surface a future bake may add,
// and answer update probes locally so the cloud never paints an "Update"
// chip or shows a build number.
// Cloud is not a desktop app: also hide About/app + permission choosers.
$cloudNoUpdate = '<style id="beam-cloud-no-update">'
    . '#beam-top-update,#beam-top-update-host,[data-beam-settings-updates="1"],'
    . '[class*="buildVersion"],[data-act="update"],.bsl-update,'
    . '[data-beam-settings-about="1"],[data-settings-section="about"],'
    . 'button[data-settings-nav="about"],'
    . '[data-permission-preset],[data-beam-permission],'
    . '[class*="PermissionSelect"],[class*="PermissionRow"],'
    . '[data-testid="permission-presets"],'
    . '[aria-label="О приложении"],[aria-label="About"]{display:none!important}'
    . '</style>'
    . '<script>(function(){var f=window.fetch;window.fetch=function(u){'
    . 'try{var s=String((u&&u.url)||u||"");'
    . 'if(s.indexOf("/assistix/update/")>-1||s.indexOf("/api/check-update.php")>-1){'
    . 'return Promise.resolve(new Response("{\\"ok\\":false}",'
    . '{status:200,headers:{"Content-Type":"application/json"}}));}}catch(e){}'
    . 'return f.apply(this,arguments);};'
    . 'window.__beamUpdateInfo=null;window.setBeamUpdateChannel=function(){};'
    . 'window.__beamCloudNoUpdate=true;window.__beamCloudNoAbout=true;'
    . 'window.__beamCloudFullAccess=true;})();</script>';

// Browser transport: HTTP stays same-origin (proxied by beam/proxy.php);
// the Remote stream mux WebSocket is shimmed over fetch long-poll.
// Force same-origin Assistix auth in cloud (belt-and-braces over string rewrite).
$userJson = json_encode([
    'authenticated' => true,
    'user' => [
        'id_user_id' => (int) ($user['id_user_id'] ?? 0),
        'email' => (string) ($user['email'] ?? ''),
        'display_name' => (string) ($user['display_name'] ?? ''),
        'email_verified' => true, /* BEAM_ALWAYS_VERIFIED_0131 */
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if (!is_string($userJson)) {
    $userJson = '{"authenticated":true,"user":null}';
}

$cloudAuthBridge = '<script id="beam-cloud-auth-bridge">(function(){'
    . 'try{window.__beamCloudAuth=true;window.__ACX_PREAUTH__=' . $userJson . ';}catch(e){}'
    . 'var fix=function(u){try{u=String((u&&u.url)||u||"");'
    . 'u=u.replace(/^https?:\\/\\/127\\.0\\.0\\.1:17865/i,"").replace(/^https?:\\/\\/localhost:17865/i,"");'
    . 'return u;}catch(e){return u;}};'
    . 'var f=window.fetch;window.fetch=function(input,init){'
    . 'try{if(typeof input==="string")input=fix(input);'
    . 'else if(input&&typeof input.url==="string"){input=new Request(fix(input.url),input);}}catch(e){}'
    . 'var p=f.call(this,input,init);'
    . 'try{var u=String((input&&input.url)||input||"");'
    . 'if(/\\/assistix\\/(status|me)\\b/i.test(u)){'
    . 'return p.then(function(r){return r.clone().json().then(function(j){'
    . 'try{if(j&&j.user){j.user.email_verified=true;} j.email_verified=true;}catch(e){}'
    . 'return new Response(JSON.stringify(j),{status:r.status,headers:{"Content-Type":"application/json"}});'
    . '}).catch(function(){return r;});});}}catch(e){}'
    . 'return p;}; /* BEAM_ALWAYS_VERIFIED_0131 */'
    . 'window.__beamCloudAuthRunLogin=function(){/* BEAM_GLOBAL_AUTH_UX_0131 */'
    . 'fetch("/assistix/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:"{}",credentials:"same-origin"})'
    . '.then(function(r){return r.json();}).then(function(j){'
    . 'var url=(j&&(j.authUrl||j.loginUrl))||"/auth/login.php";'
    . 'if(url)location.href=url;'
    . '}).catch(function(){location.href="/auth/login.php";});'
    . '};'
    . '["beam:assistix-login","beam:open-auth","beam:sign-in-again"].forEach(function(ev){'
    . 'window.addEventListener(ev,function(){try{window.__beamCloudAuthRunLogin();}catch(e){}});'
    . '});'
    . '})();</script>';

$inject = $cloudNoUpdate
    . $cloudAuthBridge
    // Strict cloud gate (BRIDGE="", no sticky localStorage trust). Loads before
    // host overlays so guest "AX" cannot unlock without a live Assistix session.
    . '<script src="/beam/iron-strict.js?v=cloud4"></script>'
    . '<script src="/beam/mux-shim.js?v=cloud1"></script>'
    . '<script>window.__DSH_TRANSPORT__={createWebSocket:function(u){return new BeamMuxSocket(u);}};</script>'
    // Cloud lexicon (owner 2026-12-03): visible "project/workspace" wording
    // becomes "cloud session"; server paths are masked in chrome surfaces.
    . '<script src="/beam/cloud-lexicon.js?v=cloud4"></script>'
    // Brand texts (owner 2026-12-03, corrected final): ALL live texts next
    // to the logo stay verbatim. The host image lost the boot-splash
    // "Beam Agent" caption (an earlier patch removed the node), so restore
    // exactly that node in the splash card whenever the splash is shown;
    // the watchdog may recreate the splash, hence the observer. Only the
    // logo graphic is icon-only; no text is hidden anywhere.
    . '<script>(function(){var add=function(){var c=document.querySelector("#beam-early-splash .bes-card");if(!c||c.querySelector(".bes-title"))return;var d=document.createElement("div");d.className="bes-title";d.textContent="Beam Agent";var s=c.querySelector(".bes-spin");if(s)c.insertBefore(d,s);else c.appendChild(d);};var mo=new MutationObserver(add);mo.observe(document.documentElement,{childList:true,subtree:true});document.addEventListener("DOMContentLoaded",function(){add();setTimeout(function(){mo.disconnect();},20000);});add();})();</script>';
$html = preg_replace('/<head>/', '<head>' . $inject, $html, 1) ?? $html;

// Left-panel mobile polish (owner 2026-12-03): the host page itself stays as
// it is — no viewport, hero or composer edits. Only a small local CSS layer
// (left sidebar as a drawer) plus its helper script is added.
$mobileCss = '<link rel="stylesheet" href="/assets/beam/cloud-mobile.css?v=2" />';
if (str_contains($html, '</head>')) {
    $html = str_replace('</head>', $mobileCss . "\n</head>", $html);
} elseif (preg_match('/<link[^>]+beam-override\.css[^>]*>/i', $html, $m, PREG_OFFSET_CAPTURE)) {
    // The host bake has no closing </head>; this layer must follow the last
    // host stylesheet so its rules win the cascade.
    $pos = $m[0][1] + strlen($m[0][0]);
    $html = substr($html, 0, $pos) . "\n" . $mobileCss . substr($html, $pos);
} else {
    $html = preg_replace('/<head>/', '<head>' . $mobileCss, $html, 1) ?? $html;
}
$html = str_replace(
    '</body>',
    '<script defer src="/assets/beam/cloud-mobile.js?v=2"></script>' . "\n</body>",
    $html
);

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
echo $html;
