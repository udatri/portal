<?php

declare(strict_types=1);

/** Admin Portal: login, logout, pengaturan aplikasi/tautan, ganti kata sandi. */

require __DIR__ . '/_lib.php';

portal_session_start();

$action = (string) ($_GET['action'] ?? '');
$isPost = ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';

function body(): array
{
    $j = json_decode(file_get_contents('php://input') ?: '{}', true);
    if (!is_array($j)) {
        portal_json(['error' => 'JSON tidak valid.'], 422);
    }
    return $j;
}

if ($action === 'me') {
    $cur = portal_current_admin();
    portal_json([
        'logged_in' => $cur !== null,
        'username' => $cur['username'] ?? '',
        'role' => $cur['role'] ?? '',
        'csrf' => $_SESSION['csrf'],
    ]);
}

if (!$isPost && !in_array($action, ['settings', 'admins'], true)) {
    portal_json(['error' => 'Metode tidak diizinkan.'], 405);
}

if ($action === 'login') {
    portal_require_csrf();
    if (portal_attempts_blocked()) {
        portal_json(['error' => 'Terlalu banyak percobaan gagal. Coba lagi dalam 10 menit.'], 429);
    }
    $in = body();
    $user = trim((string) ($in['username'] ?? ''));
    $pass = (string) ($in['password'] ?? '');
    $data = portal_load();
    portal_ensure_admins($data);
    $acc = portal_find_admin_by_username($data, $user);
    if ($acc === null || !password_verify($pass, $acc['hash'])) {
        portal_attempts_fail();
        usleep(400000);
        portal_json(['error' => 'Username atau kata sandi salah.'], 401);
    }
    portal_attempts_clear();
    session_regenerate_id(true);
    $_SESSION['portal_admin'] = $acc['id'];
    $_SESSION['csrf'] = bin2hex(random_bytes(24));
    portal_json([
        'success' => true,
        'username' => $acc['username'],
        'role' => $acc['role'],
        'csrf' => $_SESSION['csrf'],
    ]);
}

if ($action === 'logout') {
    portal_require_csrf();
    $_SESSION = [];
    session_destroy();
    portal_json(['success' => true]);
}

$me = portal_require_admin();

if ($action === 'settings') {
    $data = portal_load();
    portal_json([
        'menu_label' => $data['menu_label'],
        'apps' => $data['apps'],
        'sso_apps' => PORTAL_SSO_APPS,
        'sso_aktif' => $data['sso_aktif'],
        'sso_url' => $data['sso_url'],
        'sso_tampil' => $data['sso_tampil'],
        'sso_custom' => $data['sso_custom'],
        'max_sso_custom' => PORTAL_MAX_SSO_CUSTOM,
        'icons' => PORTAL_ICONS,
        'max_apps' => PORTAL_MAX_APPS,
        'username' => $me['username'],
        'role' => $me['role'],
        'site' => portal_site_key(),
    ]);
}

if ($action === 'admins') {
    portal_require_super();
    $data = portal_load();
    $list = [];
    foreach ($data['admins'] as $a) {
        $list[] = [
            'id' => $a['id'],
            'username' => $a['username'],
            'role' => $a['role'],
            'created' => $a['created'],
            'is_me' => $a['id'] === $me['id'],
        ];
    }
    portal_json(['admins' => $list]);
}

portal_require_csrf();

if ($action === 'save_apps') {
    $in = body();
    $data = portal_load();
    $label = trim(preg_replace('/\s+/u', ' ', (string) ($in['menu_label'] ?? '')) ?? '');
    if (mb_strlen($label) > 30) {
        portal_json(['error' => 'Nama menu maksimal 30 karakter.'], 422);
    }
    $data['menu_label'] = $label !== '' ? $label : 'Aplikasi Lain';
    $data['apps'] = portal_clean_apps($in['apps'] ?? []);
    portal_save($data);
    portal_json(['success' => true, 'menu_label' => $data['menu_label'], 'apps' => $data['apps']]);
}

if ($action === 'save_sso') {
    portal_require_super();
    $in = body();
    $data = portal_load();
    $data['sso_aktif'] = portal_clean_sso_aktif($in['sso_aktif'] ?? []);
    $data['sso_url'] = portal_clean_sso_url($in['sso_url'] ?? []);
    $data['sso_tampil'] = portal_clean_sso_tampil($in['sso_tampil'] ?? []);
    $data['sso_custom'] = portal_clean_sso_custom($in['sso_custom'] ?? []);
    portal_save($data);
    portal_json([
        'success' => true,
        'sso_aktif' => $data['sso_aktif'],
        'sso_url' => $data['sso_url'],
        'sso_tampil' => $data['sso_tampil'],
        'sso_custom' => $data['sso_custom'],
    ]);
}

if ($action === 'change_password') {
    $in = body();
    $data = portal_load();
    $cur = (string) ($in['current'] ?? '');
    $new = (string) ($in['new'] ?? '');
    $idx = null;
    foreach ($data['admins'] as $i => $a) {
        if ($a['id'] === $me['id']) {
            $idx = $i;
        }
    }
    if ($idx === null || !password_verify($cur, $data['admins'][$idx]['hash'])) {
        portal_json(['error' => 'Kata sandi saat ini salah.'], 422);
    }
    portal_validate_password($new);
    $newUser = trim((string) ($in['username'] ?? ''));
    if ($newUser !== '' && strtolower($newUser) !== strtolower($me['username'])) {
        portal_validate_username($newUser);
        if (portal_find_admin_by_username($data, $newUser) !== null) {
            portal_json(['error' => 'Username sudah dipakai.'], 422);
        }
        $data['admins'][$idx]['username'] = $newUser;
    } elseif ($newUser !== '') {
        $data['admins'][$idx]['username'] = $newUser; // ubah huruf besar/kecil
    }
    $data['admins'][$idx]['hash'] = password_hash($new, PASSWORD_DEFAULT);
    portal_save($data);
    portal_json(['success' => true, 'username' => $data['admins'][$idx]['username']]);
}

if ($action === 'add_admin') {
    portal_require_super();
    $in = body();
    $data = portal_load();
    $u = trim((string) ($in['username'] ?? ''));
    $p = (string) ($in['password'] ?? '');
    portal_validate_username($u);
    portal_validate_password($p);
    if (portal_find_admin_by_username($data, $u) !== null) {
        portal_json(['error' => 'Username sudah dipakai.'], 422);
    }
    if (count($data['admins']) >= 50) {
        portal_json(['error' => 'Maksimal 50 akun admin.'], 422);
    }
    $data['admins'][] = [
        'id' => bin2hex(random_bytes(4)),
        'username' => $u,
        'hash' => password_hash($p, PASSWORD_DEFAULT),
        'role' => 'admin',
        'created' => date('c'),
    ];
    portal_save($data);
    portal_json(['success' => true]);
}

if ($action === 'reset_admin_password') {
    portal_require_super();
    $in = body();
    $data = portal_load();
    $p = (string) ($in['password'] ?? '');
    portal_validate_password($p);
    $found = false;
    foreach ($data['admins'] as $i => $a) {
        if ($a['id'] === (string) ($in['id'] ?? '')) {
            $data['admins'][$i]['hash'] = password_hash($p, PASSWORD_DEFAULT);
            $found = true;
        }
    }
    if (!$found) {
        portal_json(['error' => 'Akun tidak ditemukan.'], 404);
    }
    portal_save($data);
    portal_json(['success' => true]);
}

if ($action === 'delete_admin') {
    portal_require_super();
    $in = body();
    $data = portal_load();
    $id = (string) ($in['id'] ?? '');
    $target = portal_find_admin($data, $id);
    if ($target === null) {
        portal_json(['error' => 'Akun tidak ditemukan.'], 404);
    }
    if ($target['id'] === $me['id']) {
        portal_json(['error' => 'Akun yang sedang dipakai tidak dapat dihapus.'], 422);
    }
    if ($target['role'] === 'superadmin') {
        portal_json(['error' => 'Akun Superadmin tidak dapat dihapus.'], 422);
    }
    $data['admins'] = array_values(array_filter($data['admins'], fn ($a) => $a['id'] !== $id));
    portal_save($data);
    portal_json(['success' => true]);
}

portal_json(['error' => 'Aksi tidak dikenal.'], 404);
