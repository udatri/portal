<?php

declare(strict_types=1);

/**
 * Update Aplikasi Portal dari GitHub (hanya Superadmin).
 *   GET  ?action=status  cek versi, branch, dan apakah ada pembaruan
 *   POST ?action=pull    ambil pembaruan (git fetch + merge --ff-only)
 *
 * Folder portal/ harus berupa repository Git (git clone https://github.com/udatri/portal.git).
 * Repo privat: isi github_token di portal/data/update.json  {"github_token":"ghp_..."}
 * (data/ tidak dapat diakses publik), atau variabel lingkungan GITHUB_TOKEN. Bila kosong dan portal
 * berada di dalam folder Data Siswa, github_token di api/config.php Data Siswa ikut dipakai.
 */

require __DIR__ . '/_lib.php';

portal_session_start();
portal_require_super();

$action = (string) ($_GET['action'] ?? 'status');
if ($action === 'pull') {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
        portal_json(['error' => 'Metode tidak diizinkan.'], 405);
    }
    portal_require_csrf();
    update_pull();
}
if ($action !== 'status') {
    portal_json(['error' => 'Aksi tidak dikenal.'], 400);
}
update_status();

function upd_root(): string
{
    return realpath(__DIR__ . '/..') ?: dirname(__DIR__);
}

function upd_token(): string
{
    foreach (['GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_PAT'] as $k) {
        $v = trim((string) getenv($k));
        if ($v !== '') {
            return $v;
        }
    }
    $own = portal_read_json(PORTAL_DATA_DIR . '/update.json');
    $v = trim((string) ($own['github_token'] ?? ''));
    if ($v !== '') {
        return $v;
    }
    $ds = __DIR__ . '/../../api/config.php'; // portal/ di dalam folder Data Siswa
    if (is_file($ds)) {
        $cfg = (static fn () => require $ds)();
        if (is_array($cfg)) {
            return trim((string) ($cfg['github_token'] ?? ''));
        }
    }

    return '';
}

function upd_shell_ok(): bool
{
    if (!function_exists('exec')) {
        return false;
    }
    $off = array_map('trim', explode(',', (string) ini_get('disable_functions')));

    return !in_array('exec', $off, true);
}

function upd_git_bin(): ?string
{
    static $bin = false;
    if ($bin !== false) {
        return $bin;
    }
    $bin = null;
    if (!upd_shell_ok()) {
        return null;
    }
    foreach (['git', '/usr/bin/git', '/usr/local/bin/git'] as $b) {
        $out = [];
        $code = 1;
        exec(escapeshellarg($b) . ' --version 2>/dev/null', $out, $code);
        if ($code === 0) {
            return $bin = $b;
        }
    }

    return null;
}

function upd_redact(string $s): string
{
    $s = (string) preg_replace('#https://x-access-token:[^@\s]+@#i', 'https://x-access-token:***@', $s);

    return (string) preg_replace('#Authorization: (Bearer|Basic) [^\s\'"]+#i', 'Authorization: $1 ***', $s);
}

/** @param list<string> $args @param array<string,string> $conf */
function upd_git(string $root, array $args, array $conf = []): array
{
    $git = upd_git_bin();
    if ($git === null) {
        throw new RuntimeException('Git tidak tersedia di server ini.');
    }
    $cmd = 'GIT_TERMINAL_PROMPT=0 ' . escapeshellarg($git) . ' -C ' . escapeshellarg($root)
        . ' -c credential.helper= -c ' . escapeshellarg('safe.directory=' . $root);
    foreach ($conf as $k => $v) {
        $cmd .= ' -c ' . escapeshellarg($k . '=' . $v);
    }
    foreach ($args as $a) {
        $cmd .= ' ' . escapeshellarg($a);
    }
    $out = [];
    $code = 0;
    exec($cmd . ' 2>&1', $out, $code);

    return ['code' => $code, 'output' => upd_redact(implode("\n", $out))];
}

function upd_clean_url(string $u): string
{
    return (string) preg_replace('#^https://[^@/]+@github\.com/#i', 'https://github.com/', trim($u));
}

function upd_is_auth_error(string $o): bool
{
    $l = strtolower($o);
    foreach (['could not read username', 'authentication failed', 'invalid username or password', 'repository not found', 'password authentication was removed'] as $n) {
        if (str_contains($l, $n)) {
            return true;
        }
    }

    return false;
}

function upd_auth_message(string $detail): string
{
    if (upd_token() === '') {
        return 'Repository GitHub memerlukan autentikasi. Isi github_token di portal/data/update.json, atau upload file manual lewat FTP/cPanel.';
    }
    if (str_contains(strtolower($detail), 'repository not found')) {
        return 'Repository tidak ditemukan atau token tidak punya akses (butuh izin Contents: read).';
    }

    return 'Autentikasi GitHub gagal. Periksa github_token (Personal Access Token dengan akses baca ke repository).';
}

function upd_fetch(string $root, string $branch): array
{
    $remote = upd_git($root, ['remote', 'get-url', 'origin']);
    if ($remote['code'] !== 0 || trim($remote['output']) === '') {
        return ['code' => 1, 'output' => 'Remote "origin" belum diatur. Jalankan: git remote add origin https://github.com/udatri/portal.git'];
    }
    $url = trim($remote['output']);
    $clean = upd_clean_url($url);
    $token = upd_token();
    $github = preg_match('#^https://github\.com/#i', $clean) === 1;

    if (!$github || $token === '') {
        if ($github) {
            return ['code' => 1, 'output' => "fatal: could not read Username for 'https://github.com': terminal prompts disabled"];
        }

        return upd_git($root, ['fetch', '--prune', 'origin']);
    }

    $spec = '+refs/heads/*:refs/remotes/origin/*';
    $withToken = (string) preg_replace('#^https://#i', 'https://x-access-token:' . rawurlencode($token) . '@', $clean);
    $tries = [
        [['fetch', '--prune', $clean, $spec], ['http.https://github.com/.extraheader' => 'Authorization: Bearer ' . $token]],
        [['fetch', '--prune', $clean, $spec], ['http.https://github.com/.extraheader' => 'Authorization: Basic ' . base64_encode('x-access-token:' . $token)]],
        [['fetch', '--prune', $withToken, $spec], []],
    ];
    $errors = [];
    foreach ($tries as [$args, $conf]) {
        $r = upd_git($root, $args, $conf);
        if ($r['code'] === 0) {
            return $r;
        }
        $errors[] = trim($r['output']);
    }

    return ['code' => 1, 'output' => implode("\n", array_filter($errors))];
}

function upd_version(string $root): string
{
    $f = $root . '/VERSION';
    $v = is_file($f) ? trim((string) file_get_contents($f)) : '';

    return $v !== '' ? $v : '1.0.0';
}

function update_status(): never
{
    $root = upd_root();
    $d = [
        'version' => upd_version($root),
        'git_available' => upd_git_bin() !== null,
        'is_git_repo' => is_dir($root . '/.git'),
        'branch' => null,
        'commit' => null,
        'commit_date' => null,
        'remote' => null,
        'has_updates' => false,
        'behind' => 0,
        'can_pull' => false,
        'token_configured' => upd_token() !== '',
        'message' => '',
        'detail' => '',
    ];
    if (!upd_shell_ok()) {
        $d['message'] = 'Server memblokir perintah shell. Update manual lewat FTP atau Terminal hosting.';
        portal_json($d);
    }
    if (!$d['git_available']) {
        $d['message'] = 'Git tidak terpasang. Unduh kode terbaru dari GitHub lalu upload ke server.';
        portal_json($d);
    }
    if (!$d['is_git_repo']) {
        $d['message'] = 'Folder portal belum terhubung ke Git. Jalankan git clone https://github.com/udatri/portal.git ke folder ini.';
        portal_json($d);
    }

    $b = upd_git($root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    $c = upd_git($root, ['rev-parse', '--short', 'HEAD']);
    $t = upd_git($root, ['log', '-1', '--format=%ci']);
    $r = upd_git($root, ['remote', 'get-url', 'origin']);
    $branch = $b['code'] === 0 ? trim($b['output']) : '';
    $d['branch'] = $branch !== '' ? $branch : null;
    $d['commit'] = $c['code'] === 0 ? (trim($c['output']) ?: null) : null;
    $d['commit_date'] = $t['code'] === 0 ? (trim($t['output']) ?: null) : null;
    $d['remote'] = $r['code'] === 0 ? upd_clean_url($r['output']) : null;

    $f = upd_fetch($root, $branch);
    if ($f['code'] !== 0) {
        $detail = trim($f['output']);
        $d['detail'] = $detail;
        $d['message'] = upd_is_auth_error($detail)
            ? upd_auth_message($detail)
            : 'Gagal mengambil informasi update dari remote GitHub.';
        portal_json($d);
    }

    $behind = 0;
    if ($branch !== '' && $branch !== 'HEAD') {
        $n = upd_git($root, ['rev-list', '--count', 'HEAD..origin/' . $branch]);
        if ($n['code'] === 0) {
            $behind = (int) trim($n['output']);
        }
    }
    $d['behind'] = $behind;
    $d['has_updates'] = $behind > 0;
    $d['can_pull'] = true;
    $d['message'] = $behind > 0 ? "Tersedia {$behind} pembaruan dari GitHub." : 'Portal sudah menggunakan versi terbaru.';
    portal_json($d);
}

function update_pull(): never
{
    if (!upd_shell_ok()) {
        portal_json(['error' => 'Server memblokir perintah shell.'], 403);
    }
    $root = upd_root();
    if (!is_dir($root . '/.git')) {
        portal_json(['error' => 'Bukan repository Git. Clone dari GitHub terlebih dahulu.'], 400);
    }
    $b = upd_git($root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    $branch = trim($b['output']);
    if ($b['code'] !== 0 || $branch === '' || $branch === 'HEAD') {
        portal_json(['error' => 'Tidak dapat membaca branch Git aktif.', 'output' => $b['output']], 500);
    }

    $f = upd_fetch($root, $branch);
    if ($f['code'] !== 0) {
        $detail = trim($f['output']);
        portal_json([
            'error' => upd_is_auth_error($detail) ? upd_auth_message($detail) : 'Gagal mengambil pembaruan dari GitHub.',
            'output' => $detail,
        ], 500);
    }

    // data/ tidak ikut Git, tetapi perubahan lokal lain (mis. hasil edit manual) disimpan sementara.
    $stashed = false;
    $st = upd_git($root, ['status', '--porcelain', '--untracked-files=no']);
    if ($st['code'] === 0 && trim($st['output']) !== '') {
        $s = upd_git($root, ['stash', 'push', '-m', 'portal auto-stash sebelum update ' . date('c')]);
        if ($s['code'] !== 0) {
            portal_json(['error' => 'Ada perubahan lokal di server yang menghalangi update. Gunakan Terminal hosting: git stash lalu git pull.', 'output' => $s['output']], 500);
        }
        $stashed = true;
    }

    $pull = upd_git($root, ['merge', '--ff-only', 'origin/' . $branch]);
    if ($pull['code'] !== 0) {
        portal_json(['error' => 'Gagal memperbarui portal.', 'output' => $pull['output']], 500);
    }

    $c = upd_git($root, ['rev-parse', '--short', 'HEAD']);
    portal_json([
        'success' => true,
        'message' => 'Portal berhasil diperbarui dari GitHub.' . ($stashed ? ' Perubahan lokal server disimpan sementara di git stash.' : ''),
        'output' => trim($pull['output']),
        'commit' => trim($c['output']) ?: null,
        'version' => upd_version($root),
    ]);
}
