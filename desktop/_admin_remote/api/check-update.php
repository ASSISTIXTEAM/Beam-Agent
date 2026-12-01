<?php
/**
 * Public Beam Agent desktop update check.
 * Prefers download/latest.yml (electron-updater feed) so in-app checks
 * never advertise a stale updates/manifest.json while yml is newer.
 * GET /api/check-update.php?current=0.1.14
 */
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, X-Beam-Client-Version');
header('Access-Control-Allow-Methods: GET, OPTIONS');
header('Cache-Control: no-store, max-age=0');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'GET only']);
    exit;
}

$agentRootCandidates = [
    dirname(__DIR__, 2), // …/agent.assistix.org when api/ is under it
    '/var/www/u3354161/data/www/agent.assistix.org',
];
$agentRoot = null;
foreach ($agentRootCandidates as $dir) {
    if (is_dir($dir . '/download') || is_dir($dir . '/updates')) {
        $agentRoot = $dir;
        break;
    }
}

/**
 * Parse electron-updater generic latest.yml / nightly.yml.
 */
function beam_parse_yml(string $path): ?array {
    if (!is_file($path)) return null;
    $raw = file_get_contents($path);
    if ($raw === false || $raw === '') return null;
    $version = null;
    $sha512 = null;
    $size = null;
    $url = null;
    $releaseDate = null;
    if (preg_match('/^version:\s*[\'"]?([^\s\'"]+)/m', $raw, $m)) $version = trim($m[1]);
    if (preg_match('/^sha512:\s*[\'"]?([^\s\'"]+)/m', $raw, $m)) $sha512 = trim($m[1]);
    if (preg_match('/^\s+sha512:\s*[\'"]?([^\s\'"]+)/m', $raw, $m) && !$sha512) $sha512 = trim($m[1]);
    if (preg_match('/^\s+size:\s*(\d+)/m', $raw, $m)) $size = (int)$m[1];
    if (preg_match('/^(?:path|files:\s*\n\s+-\s+url):\s*[\'"]?([^\s\'"]+)/m', $raw, $m)) $url = trim($m[1]);
    if (preg_match('/^\s+-\s+url:\s*[\'"]?([^\s\'"]+)/m', $raw, $m)) $url = trim($m[1]);
    if (preg_match('/^path:\s*[\'"]?([^\s\'"]+)/m', $raw, $m)) $url = trim($m[1]);
    if (preg_match('/^releaseDate:\s*[\'"]([^\'"]+)[\'"]/m', $raw, $m)) $releaseDate = trim($m[1]);
    if (!$version) return null;
    return [
        'version' => $version,
        'sha512' => $sha512,
        'size' => $size,
        'file' => $url ? basename(parse_url($url, PHP_URL_PATH) ?: $url) : null,
        'url' => $url,
        'releaseDate' => $releaseDate,
        'source' => basename($path),
    ];
}

function beam_semver_gt(string $a, string $b): bool {
    $na = preg_replace('/[^0-9A-Za-z\.\-\+]/', '', $a);
    $nb = preg_replace('/[^0-9A-Za-z\.\-\+]/', '', $b);
    return version_compare($na, $nb, '>');
}

$yml = null;
if ($agentRoot) {
    foreach (['download/latest.yml', 'download/nightly.yml', 'updates/latest.yml', 'updates/nightly.yml'] as $rel) {
        $parsed = beam_parse_yml($agentRoot . '/' . $rel);
        if ($parsed) {
            $yml = $parsed;
            break;
        }
    }
}

$manifestPath = $agentRoot ? ($agentRoot . '/updates/manifest.json') : null;
$manifest = null;
if ($manifestPath && is_file($manifestPath)) {
    $raw = file_get_contents($manifestPath);
    $manifest = json_decode($raw ?: 'null', true);
}

// Prefer the newer of yml vs manifest so stale manifest cannot advertise old builds.
$fromYml = is_array($yml) && !empty($yml['version']);
$fromMan = is_array($manifest) && !empty($manifest['version']);

if (!$fromYml && !$fromMan) {
    http_response_code(404);
    echo json_encode([
        'ok' => false,
        'error' => 'no_release',
        'updateAvailable' => false,
    ]);
    exit;
}

$useYml = false;
if ($fromYml && $fromMan) {
    $useYml = beam_semver_gt((string)$yml['version'], (string)$manifest['version'])
        || !beam_semver_gt((string)$manifest['version'], (string)$yml['version']);
} elseif ($fromYml) {
    $useYml = true;
}

$latest = $useYml ? (string)$yml['version'] : (string)$manifest['version'];
$releaseDate = $useYml ? ($yml['releaseDate'] ?? null) : ($manifest['releaseDate'] ?? null);
$notes = $useYml ? '' : (string)($manifest['notes'] ?? $manifest['changelog'] ?? '');
$sha512 = $useYml ? ($yml['sha512'] ?? null) : ($manifest['sha512'] ?? null);
$sha256 = $useYml ? null : ($manifest['sha256'] ?? null);
$size = $useYml ? ($yml['size'] ?? null) : (isset($manifest['size']) ? (int)$manifest['size'] : null);
$file = $useYml ? ($yml['file'] ?? null) : ($manifest['file'] ?? null);
$channel = $useYml ? 'nightly' : (string)($manifest['channel'] ?? 'nightly');
$criticalFlag = !$useYml && (!empty($manifest['critical']) || !empty($manifest['mandatory']) || !empty($manifest['force']));

$downloadUrl = '';
if ($useYml) {
    $u = (string)($yml['url'] ?? '');
    if ($u !== '' && preg_match('#^https?://#i', $u)) {
        $downloadUrl = $u;
    } elseif ($file) {
        // Prefer GitHub release asset when filename matches Beam-Agent-x.y.z-Setup.exe
        if (preg_match('/^Beam-Agent-(\d+\.\d+\.\d+(?:[-.][A-Za-z0-9]+)?)-Setup\.exe$/i', $file, $mm)) {
            $downloadUrl = 'https://github.com/ASSISTIXTEAM/Beam-Agent/releases/download/v' . $mm[1] . '/' . $file;
        } else {
            $downloadUrl = 'https://agent.assistix.org/download/' . rawurlencode($file);
        }
    }
} else {
    $downloadUrl = (string)($manifest['downloadUrl'] ?? $manifest['url'] ?? '');
    if ($downloadUrl === '' && !empty($manifest['file'])) {
        $downloadUrl = 'https://agent.assistix.org/updates/' . rawurlencode((string)$manifest['file']);
    }
}

$current = trim((string)($_GET['current'] ?? $_SERVER['HTTP_X_BEAM_CLIENT_VERSION'] ?? ''));
$updateAvailable = false;
if ($current !== '' && $latest !== '') {
    $updateAvailable = beam_semver_gt($latest, $current);
} elseif ($latest !== '') {
    $updateAvailable = true;
}

$critical = $updateAvailable && $criticalFlag;

echo json_encode([
    'ok' => true,
    'updateAvailable' => $updateAvailable,
    'critical' => $critical,
    'mandatory' => $critical,
    'version' => $latest,
    'current' => $current !== '' ? $current : null,
    'releaseDate' => $releaseDate,
    'notes' => $notes,
    'downloadUrl' => $downloadUrl,
    'sha512' => $sha512,
    'sha256' => $sha256,
    'size' => $size !== null ? (int)$size : null,
    'file' => $file,
    'channel' => $channel,
    'minAppVersion' => $useYml ? null : ($manifest['minAppVersion'] ?? null),
    'source' => $useYml ? ('yml:' . ($yml['source'] ?? 'latest.yml')) : 'manifest',
    'feed' => [
        'nightly' => 'https://agent.assistix.org/download/nightly.yml',
        'latest' => 'https://agent.assistix.org/download/latest.yml',
        'updates' => 'https://agent.assistix.org/updates/manifest.json',
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
