<?php
// Only this controller lives under the web root. Game files and sessions stay private.
declare(strict_types=1);
ini_set('display_errors', '0');
header('Cache-Control: private, no-store');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' https://accounts.spotify.com https://api.spotify.com");

const ORIGIN = 'https://groovely.louispthibault.ca';
const COOKIE_NAME = '__Host-groovely';
const COOKIE_OPTIONS = ['path'=>'/', 'secure'=>true, 'httponly'=>true, 'samesite'=>'Lax'];

function finish(int $status): void {
    http_response_code($status);
    exit;
}
function sendAsset(string $file, string $mime): void {
    if (!is_file($file) || is_link($file)) finish(404);
    header('Content-Type: ' . $mime);
    $size = filesize($file);
    $start = 0;
    $end = $size - 1;
    if ($mime === 'audio/mp4') {
        // Safari probes the first bytes, then requests the rest.
        header('Accept-Ranges: bytes');
        if (isset($_SERVER['HTTP_RANGE'])) {
            $range = $_SERVER['HTTP_RANGE'];
            if (!preg_match('/^bytes=(\d*)-(\d*)$/D', $range, $m) || ($m[1] === '' && $m[2] === '')) {
                finish(416);
            }
            if ($m[1] === '') $start = max(0, $size - (int)$m[2]);
            else {
                $start = (int)$m[1];
                if ($m[2] !== '') $end = min($end, (int)$m[2]);
            }
            if ($start > $end) {
                header("Content-Range: bytes */$size");
                finish(416);
            }
            header("Content-Range: bytes $start-$end/$size");
            http_response_code(206);
        }
    }
    $length = $end - $start + 1;
    header('Content-Length: ' . $length);
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') echo file_get_contents($file, false, null, $start, $length);
    exit;
}

function limitAttempts(string $dir): string {
    $file = $dir . '/limit-' . hash('sha256', $_SERVER['REMOTE_ADDR']);
    $handle = fopen($file, 'c+');
    if (!$handle || !flock($handle, LOCK_EX)) finish(503);
    [$until, $count] = array_pad(explode(' ', stream_get_contents($handle)), 2, 0);
    if ((int)$until <= time()) { $until = time() + 60; $count = 0; }
    if ((int)$count >= 8) {
        header('Retry-After: ' . ($until - time()));
        finish(429);
    }
    rewind($handle);
    ftruncate($handle, 0);
    if (!fwrite($handle, $until.' '.((int)$count + 1))) finish(503);
    fclose($handle);
    return $file;
}

$path = explode('?', $_SERVER['REQUEST_URI'], 2)[0];
$method = $_SERVER['REQUEST_METHOD'];
if (($_SERVER['HTTPS'] ?? '') !== 'on') {
    if ($method !== 'GET' && $method !== 'HEAD') finish(403);
    header('Location: ' . ORIGIN . $_SERVER['REQUEST_URI'], true, 301);
    exit;
}
$home = dirname(__DIR__);
$state = $home . '/.groovely-deploy';
$game = $state . '/game';
$sessions = $state . '/sessions';
$credential = trim((string)file_get_contents($home . '/.groovely-passwd'));
if (!preg_match('~^groovely:(\$2y\$[0-9]{2}\$[./A-Za-z0-9]{53})$~D', $credential, $matches)
    || !is_dir($game) || !is_writable($sessions)) finish(503);
$passwordHash = $matches[1];
$token = $_COOKIE[COOKIE_NAME] ?? '';
$session = is_string($token) && preg_match('/^[a-f0-9]{64}$/D', $token)
    ? $sessions . '/session-' . hash('sha256', $passwordHash . $token) : '';
$valid = $session !== '' && is_file($session) && (int)file_get_contents($session) > time();

if ($method === 'POST') {
    if (($_SERVER['HTTP_ORIGIN'] ?? '') !== ORIGIN || ($_SERVER['HTTP_X_GROOVELY'] ?? '') !== '1') finish(403);
    if ($path === '/logout') {
        if ($valid && !unlink($session)) finish(503);
        setcookie(COOKIE_NAME, '', ['expires'=>1] + COOKIE_OPTIONS);
        finish(204);
    }
    if ($path !== '/login') finish(404);
    $limit = limitAttempts($sessions);
    $code = $_POST['code'] ?? '';
    if (!is_string($code) || strlen($code) > 72 || strpos($code, chr(0)) !== false || !password_verify($code, $passwordHash)) finish(401);
    @unlink($limit);
    if ($valid) unlink($session);
    // Store only a digest-derived filename and an absolute expiry. Rotating the
    // site's existing password also invalidates every previous device.
    $remember = isset($_POST['remember']);
    $expires = time() + ($remember ? 90 * 86400 : 12 * 3600);
    $newToken = bin2hex(random_bytes(32));
    $file = $sessions . '/session-' . hash('sha256', $passwordHash . $newToken);
    if (!file_put_contents($file, (string)$expires, LOCK_EX)) finish(503);
    foreach (glob($sessions . '/{session,limit}-*', GLOB_BRACE) ?: [] as $old) {
        if ((int)@file_get_contents($old) < time() - 60) @unlink($old);
    }
    setcookie(COOKIE_NAME, $newToken, ['expires'=>$remember ? $expires : 0] + COOKIE_OPTIONS);
    finish(204);
}
if ($method !== 'GET' && $method !== 'HEAD') finish(405);
if ($path === '/session') finish($valid ? 204 : 401);
if ($path === '/' || $path === '/index.html') {
    header('Content-Type: text/html; charset=utf-8');
    header('X-Groovely: ' . ($valid ? 'game' : 'login'));
    if (!$valid) sendAsset($state . '/entry.html', 'text/html; charset=utf-8');
    echo str_replace('<html lang="en">', '<html lang="en" data-private>', file_get_contents($game . '/index.html'));
    exit;
}
$public = ['/entry.js','/entry.css','/record.js','/type.css','/icon.png','/manifest.webmanifest'];
if (!$valid && !in_array($path, $public, true)) finish(401);
if (!preg_match('~^/(?:[a-zA-Z0-9_-]+\.(?:css|js|png)|manifest\.webmanifest|Samples/[0-9]+\.m4a)$~D', $path)) finish(404);
$types = ['css'=>'text/css', 'js'=>'text/javascript', 'png'=>'image/png', 'webmanifest'=>'application/manifest+json', 'm4a'=>'audio/mp4'];
sendAsset($game . $path, $types[pathinfo($path, PATHINFO_EXTENSION)]);
