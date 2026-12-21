<?php

declare(strict_types=1);

/**
 * Pustaka bersama Portal: penyimpanan pengaturan (JSON) dan sesi admin.
 * Folder data/ harus bisa ditulis oleh web server dan TIDAK boleh dapat diakses publik.
 *
 * Multi-sekolah (satu folder portal untuk semua subdomain sekolah):
 *   data/settings.json        akun Superadmin (berlaku di semua sekolah)
 *   data/sites/<host>.json    tautan, nama menu, akun Admin, dan aplikasi SSO yang aktif milik satu
 *                             sekolah (per host). Data Siswa juga membaca 'sso_aktif' dari file ini.
 */

const PORTAL_DATA_DIR = __DIR__ . '/../data';
const PORTAL_DATA_FILE = PORTAL_DATA_DIR . '/settings.json';
const PORTAL_SITES_DIR = PORTAL_DATA_DIR . '/sites';
const PORTAL_ATTEMPTS_FILE = PORTAL_DATA_DIR . '/attempts.json';
const PORTAL_MAX_APPS = 40;
const PORTAL_ICONS = ['link', 'globe', 'book', 'file', 'calendar', 'users', 'mail', 'chart', 'camera', 'star'];
const PORTAL_TAMPIL = ['utama', 'menu', 'nonaktif'];
/** Aplikasi single login; yang tidak dicentang tidak dapat dibuka lewat SSO di sekolah ini. */
const PORTAL_SSO_APPS = [
    'datasiswa' => ['label' => 'Data Siswa', 'desc' => 'Administrasi & data (pusat login)', 'utama' => true],
    'manisqu' => ['label' => 'ManisQu', 'desc' => 'Kuis & ujian online'],
    'mansageka' => ['label' => 'Perpustakaan', 'desc' => 'Katalog & peminjaman buku'],
    'komite' => ['label' => 'Komite', 'desc' => 'Keuangan sekolah'],
];

function portal_json(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function portal_defaults(): array
{
    return [
        'admins' => [],
        'menu_label' => 'Aplikasi Lain',
        'apps' => [],
        'sso_aktif' => array_fill_keys(array_keys(PORTAL_SSO_APPS), true),
        'sso_url' => array_fill_keys(array_keys(PORTAL_SSO_APPS), ''),
        'sso_tampil' => array_fill_keys(array_keys(PORTAL_SSO_APPS), true),
        'sso_custom' => [],
    ];
}

const PORTAL_MAX_SSO_CUSTOM = 20;

/**
 * Alamat aplikasi: link http(s):// lengkap, atau nama folder (mis. "mansageka" / "/mansageka").
 * Folder dibaca relatif terhadap alamat dasar aplikasi (sso.base_url di Data Siswa, atau host ini).
 */
function portal_clean_address(mixed $v, string $label): string
{
    $v = trim((string) $v);
    if ($v === '') {
        return '';
    }
    if (preg_match('#^(https?|\{scheme\})://#i', $v)) {
        // {scheme}/{host} = host sekolah yang sedang dipakai (diganti oleh Data Siswa)
        $p = parse_url(str_replace(['{scheme}', '{host}'], ['https', 'sekolah.example'], $v));
        if (!$p || empty($p['host']) || strlen($v) > 300 || preg_match('/\s/', $v)) {
            portal_json(['error' => "Alamat \"$label\" tidak valid."], 422);
        }

        return rtrim($v, '/');
    }
    if (!preg_match('#^/?[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*/?$#', $v) || str_contains($v, '..') || strlen($v) > 120) {
        portal_json(['error' => "Alamat \"$label\" harus berupa link (https://…) atau nama folder (mis. /mansageka)."], 422);
    }

    return '/' . trim($v, '/');
}

function portal_clean_sso_url(mixed $map): array
{
    $map = is_array($map) ? $map : [];
    $out = [];
    foreach (PORTAL_SSO_APPS as $key => $info) {
        // Data Siswa (utama): kosong = lokasi dideteksi otomatis (api/hub.php).
        $out[$key] = portal_clean_address($map[$key] ?? '', $info['label']);
    }

    return $out;
}

function portal_clean_path(mixed $v, string $default): string
{
    $v = trim((string) $v);
    if ($v === '') {
        return $default;
    }
    if (!preg_match('#^/[A-Za-z0-9._/-]{0,100}$#', $v) || str_contains($v, '..')) {
        portal_json(['error' => 'Alamat penerima/keluar harus diawali / (mis. /sso.php).'], 422);
    }

    return $v;
}

/** Aplikasi single login tambahan (butuh penerima SSO + kunci dari Data Siswa). */
function portal_clean_sso_custom(mixed $list): array
{
    if (!is_array($list)) {
        return [];
    }
    if (count($list) > PORTAL_MAX_SSO_CUSTOM) {
        portal_json(['error' => 'Maksimal ' . PORTAL_MAX_SSO_CUSTOM . ' aplikasi single login tambahan.'], 422);
    }
    $out = [];
    $seen = [];
    foreach ($list as $i => $a) {
        if (!is_array($a)) {
            continue;
        }
        $n = $i + 1;
        $nama = trim(preg_replace('/\s+/u', ' ', (string) ($a['nama'] ?? '')) ?? '');
        $desc = trim(preg_replace('/\s+/u', ' ', (string) ($a['deskripsi'] ?? '')) ?? '');
        if ($nama === '' || mb_strlen($nama) > 60) {
            portal_json(['error' => "Nama aplikasi single login #$n wajib diisi (maks. 60 karakter)."], 422);
        }
        if (mb_strlen($desc) > 80) {
            portal_json(['error' => "Deskripsi \"$nama\" maksimal 80 karakter."], 422);
        }
        $url = portal_clean_address($a['url'] ?? '', $nama);
        if ($url === '') {
            portal_json(['error' => "Alamat \"$nama\" wajib diisi."], 422);
        }
        $id = preg_replace('/[^a-f0-9]/', '', strtolower((string) ($a['id'] ?? '')));
        if ($id === '' || strlen($id) > 16 || isset($seen[$id])) {
            $id = bin2hex(random_bytes(4));
        }
        $seen[$id] = true;
        $ikon = (string) ($a['ikon'] ?? 'link');
        $tampil = (string) ($a['tampil'] ?? 'menu');
        $logout = trim((string) ($a['logout'] ?? ''));
        $out[] = [
            'id' => $id,
            'nama' => $nama,
            'deskripsi' => $desc,
            'url' => $url,
            'receive' => portal_clean_path($a['receive'] ?? '', '/sso.php'),
            'logout' => $logout === '' ? '' : portal_clean_path($logout, ''),
            'ikon' => in_array($ikon, PORTAL_ICONS, true) ? $ikon : 'link',
            'tampil' => $tampil === 'utama' ? 'utama' : 'menu',
            'aktif' => !array_key_exists('aktif', $a) || (bool) $a['aktif'],
            'tab_baru' => !empty($a['tab_baru']),
        ];
    }

    return $out;
}

/** @return array<string,bool> semua aplikasi SSO, bawaan aktif */
function portal_clean_sso_aktif(mixed $map): array
{
    $map = is_array($map) ? $map : [];
    $out = [];
    foreach (PORTAL_SSO_APPS as $key => $info) {
        // Data Siswa adalah hub login: selalu aktif.
        $out[$key] = !empty($info['utama']) || !array_key_exists($key, $map) || (bool) $map[$key];
    }
    return $out;
}

/** @return array<string,bool> aplikasi bawaan yang tampil di halaman depan (false = dihapus dari tampilan) */
function portal_clean_sso_tampil(mixed $map): array
{
    $map = is_array($map) ? $map : [];
    $out = [];
    foreach (array_keys(PORTAL_SSO_APPS) as $key) {
        $out[$key] = !array_key_exists($key, $map) || (bool) $map[$key];
    }
    return $out;
}

/** Kunci situs = host yang dibuka (tiap subdomain sekolah punya pengaturan sendiri). */
function portal_site_key(): string
{
    $h = strtolower(trim((string) ($_SERVER['HTTP_HOST'] ?? '')));
    $h = preg_replace('/:\d+$/', '', $h) ?? '';
    $h = preg_replace('/^www\./', '', $h) ?? '';
    if ($h === '127.0.0.1' || $h === '::1' || $h === '[::1]') {
        return 'localhost';
    }
    if ($h === '' || !preg_match('/^[a-z0-9.-]{1,120}$/', $h) || str_contains($h, '..')) {
        return 'default';
    }

    return $h;
}

function portal_site_file(): string
{
    return PORTAL_SITES_DIR . '/' . portal_site_key() . '.json';
}

function portal_read_json(string $file): array
{
    if (!is_file($file)) {
        return [];
    }
    $raw = @file_get_contents($file);
    $j = json_decode($raw === false ? '' : $raw, true);

    return is_array($j) ? $j : [];
}

function portal_write_json(string $file, array $data): void
{
    $dir = dirname($file);
    if (!is_dir($dir)) {
        @mkdir($dir, 0775, true);
    }
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($json === false || @file_put_contents($file, $json, LOCK_EX) === false) {
        portal_json(['error' => 'Gagal menyimpan. Pastikan folder portal/data dapat ditulis oleh web server.'], 500);
    }
}

/** @return list<array{id:string,username:string,hash:string,role:string,created:string}> */
function portal_clean_admins(mixed $list, string $role): array
{
    $out = [];
    foreach ((array) $list as $a) {
        if (!is_array($a) || empty($a['username']) || empty($a['hash'])) {
            continue;
        }
        if ((($a['role'] ?? '') === 'superadmin' ? 'superadmin' : 'admin') !== $role) {
            continue;
        }
        $out[] = [
            'id' => (string) ($a['id'] ?? bin2hex(random_bytes(4))),
            'username' => (string) $a['username'],
            'hash' => (string) $a['hash'],
            'role' => $role,
            'created' => (string) ($a['created'] ?? ''),
        ];
    }

    return $out;
}

/** Gabungan: Superadmin (global) + Admin, tautan, dan nama menu milik sekolah (host) ini. */
function portal_load(): array
{
    $def = portal_defaults();
    $global = portal_read_json(PORTAL_DATA_FILE);
    $site = portal_read_json(portal_site_file());

    $out = $def;
    $out['admins'] = array_merge(
        portal_clean_admins($global['admins'] ?? [], 'superadmin'),
        portal_clean_admins($site['admins'] ?? [], 'admin')
    );
    $out['menu_label'] = trim((string) ($site['menu_label'] ?? '')) ?: $def['menu_label'];
    $out['apps'] = array_values(array_filter((array) ($site['apps'] ?? []), 'is_array'));
    $out['sso_aktif'] = portal_clean_sso_aktif($site['sso_aktif'] ?? null);
    $out['sso_url'] = array_map(static fn ($v) => is_string($v) ? $v : '', array_merge($def['sso_url'], array_intersect_key((array) ($site['sso_url'] ?? []), $def['sso_url'])));
    $out['sso_tampil'] = portal_clean_sso_tampil($site['sso_tampil'] ?? null);
    $out['sso_custom'] = array_values(array_filter((array) ($site['sso_custom'] ?? []), 'is_array'));

    return $out;
}

function portal_save(array $data): void
{
    $supers = array_values(array_filter($data['admins'], fn ($a) => ($a['role'] ?? '') === 'superadmin'));
    $admins = array_values(array_filter($data['admins'], fn ($a) => ($a['role'] ?? '') !== 'superadmin'));

    $global = portal_read_json(PORTAL_DATA_FILE);
    $global['admins'] = $supers;
    unset($global['apps'], $global['menu_label']);
    portal_write_json(PORTAL_DATA_FILE, $global);

    portal_write_json(portal_site_file(), [
        'site' => portal_site_key(),
        'admins' => $admins,
        'menu_label' => $data['menu_label'],
        'apps' => $data['apps'],
        'sso_aktif' => portal_clean_sso_aktif($data['sso_aktif'] ?? null),
        'sso_url' => $data['sso_url'] ?? portal_defaults()['sso_url'],
        'sso_tampil' => portal_clean_sso_tampil($data['sso_tampil'] ?? null),
        'sso_custom' => $data['sso_custom'] ?? [],
    ]);
}

function portal_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    $base = rtrim(str_replace('\\', '/', dirname(dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/portal/api/x.php')))), '/') . '/';
    $https = !empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off';
    session_name('portal_admin');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => $base,
        'secure' => $https,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
    }
}

/** Akun awal bila belum ada Superadmin sama sekali: Superadmin / Admin123 (segera ganti kata sandi). */
function portal_ensure_admins(array &$data): void
{
    foreach ($data['admins'] as $a) {
        if ($a['role'] === 'superadmin') {
            return;
        }
    }
    $data['admins'][] = [
        'id' => bin2hex(random_bytes(4)),
        'username' => 'Superadmin',
        'hash' => password_hash('Admin123', PASSWORD_DEFAULT),
        'role' => 'superadmin',
        'created' => date('c'),
    ];
    portal_save($data);
}

function portal_find_admin(array $data, string $id): ?array
{
    foreach ($data['admins'] as $a) {
        if (hash_equals((string) $a['id'], $id)) {
            return $a;
        }
    }
    return null;
}

function portal_find_admin_by_username(array $data, string $username): ?array
{
    foreach ($data['admins'] as $a) {
        if (strtolower($a['username']) === strtolower($username)) {
            return $a;
        }
    }
    return null;
}

/** Admin yang sedang login (null bila tidak ada / akunnya sudah dihapus). */
function portal_current_admin(?array $data = null): ?array
{
    $id = (string) ($_SESSION['portal_admin'] ?? '');
    if ($id === '') {
        return null;
    }
    return portal_find_admin($data ?? portal_load(), $id);
}

function portal_is_admin(): bool
{
    return portal_current_admin() !== null;
}

function portal_require_admin(): array
{
    $a = portal_current_admin();
    if ($a === null) {
        portal_json(['error' => 'Sesi berakhir. Silakan masuk kembali.'], 401);
    }
    return $a;
}

function portal_require_super(): array
{
    $a = portal_require_admin();
    if ($a['role'] !== 'superadmin') {
        portal_json(['error' => 'Hanya Superadmin yang dapat melakukan ini.'], 403);
    }
    return $a;
}

function portal_validate_username(string $u): void
{
    if (!preg_match('/^[A-Za-z0-9._-]{3,30}$/', $u)) {
        portal_json(['error' => 'Username 3–30 karakter (huruf, angka, titik, garis bawah, strip).'], 422);
    }
}

function portal_validate_password(string $p): void
{
    if (mb_strlen($p) < 8) {
        portal_json(['error' => 'Kata sandi minimal 8 karakter.'], 422);
    }
}

function portal_require_csrf(): void
{
    $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    $real = (string) ($_SESSION['csrf'] ?? '');
    if ($real === '' || !hash_equals($real, $sent)) {
        portal_json(['error' => 'Token keamanan tidak valid. Muat ulang halaman.'], 403);
    }
}

/** Validasi & normalisasi daftar aplikasi/tautan dari admin. */
function portal_clean_apps(mixed $list): array
{
    if (!is_array($list)) {
        portal_json(['error' => 'Data tidak valid.'], 422);
    }
    if (count($list) > PORTAL_MAX_APPS) {
        portal_json(['error' => 'Maksimal ' . PORTAL_MAX_APPS . ' tautan.'], 422);
    }
    $out = [];
    $seen = [];
    foreach ($list as $i => $a) {
        if (!is_array($a)) {
            continue;
        }
        $nama = trim(preg_replace('/\s+/u', ' ', (string) ($a['nama'] ?? '')) ?? '');
        $url = trim((string) ($a['url'] ?? ''));
        $desc = trim(preg_replace('/\s+/u', ' ', (string) ($a['deskripsi'] ?? '')) ?? '');
        $n = $i + 1;
        if ($nama === '') {
            portal_json(['error' => "Nama aplikasi #$n wajib diisi."], 422);
        }
        if (mb_strlen($nama) > 60) {
            portal_json(['error' => "Nama aplikasi \"$nama\" maksimal 60 karakter."], 422);
        }
        if (mb_strlen($desc) > 80) {
            portal_json(['error' => "Deskripsi \"$nama\" maksimal 80 karakter."], 422);
        }
        $parts = parse_url($url);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        if ($url === '' || strlen($url) > 500 || !in_array($scheme, ['http', 'https'], true) || empty($parts['host'])) {
            portal_json(['error' => "Link \"$nama\" harus berupa alamat http:// atau https:// yang valid."], 422);
        }
        $id = preg_replace('/[^a-f0-9]/', '', strtolower((string) ($a['id'] ?? '')));
        if ($id === '' || strlen($id) > 16 || isset($seen[$id])) {
            $id = bin2hex(random_bytes(4));
        }
        $seen[$id] = true;
        $ikon = (string) ($a['ikon'] ?? 'link');
        $tampil = (string) ($a['tampil'] ?? 'utama');
        $out[] = [
            'id' => $id,
            'nama' => $nama,
            'url' => $url,
            'deskripsi' => $desc,
            'ikon' => in_array($ikon, PORTAL_ICONS, true) ? $ikon : 'link',
            'tampil' => in_array($tampil, PORTAL_TAMPIL, true) ? $tampil : 'utama',
            'tab_baru' => !empty($a['tab_baru']),
        ];
    }
    return $out;
}

function portal_client_ip(): string
{
    return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}

/** Pembatasan percobaan login: 5 gagal berturut-turut, lalu tunggu maksimal 2 menit per IP. */
const PORTAL_LOGIN_LOCK_SECONDS = 120;

function portal_attempts_state(): array
{
    $all = [];
    if (is_file(PORTAL_ATTEMPTS_FILE)) {
        $j = json_decode((string) @file_get_contents(PORTAL_ATTEMPTS_FILE), true);
        if (is_array($j)) {
            $all = $j;
        }
    }
    $now = time();
    foreach ($all as $k => $v) {
        if (!is_array($v) || ($v['t'] ?? 0) < $now - PORTAL_LOGIN_LOCK_SECONDS) {
            unset($all[$k]);
        }
    }
    return $all;
}

function portal_attempts_blocked(): bool
{
    $all = portal_attempts_state();
    $k = hash('sha256', portal_client_ip());
    return (int) ($all[$k]['n'] ?? 0) >= 5;
}

function portal_attempts_fail(): void
{
    $all = portal_attempts_state();
    $k = hash('sha256', portal_client_ip());
    $all[$k] = ['n' => (int) ($all[$k]['n'] ?? 0) + 1, 't' => time()];
    @file_put_contents(PORTAL_ATTEMPTS_FILE, json_encode($all), LOCK_EX);
}

function portal_attempts_clear(): void
{
    $all = portal_attempts_state();
    unset($all[hash('sha256', portal_client_ip())]);
    @file_put_contents(PORTAL_ATTEMPTS_FILE, json_encode($all), LOCK_EX);
}
