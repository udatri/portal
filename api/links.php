<?php

declare(strict_types=1);

/** Publik: daftar tautan tambahan untuk halaman depan portal (tanpa data admin). */

require __DIR__ . '/_lib.php';

$data = portal_load();
$apps = [];
foreach ($data['apps'] as $a) {
    if (($a['tampil'] ?? 'utama') === 'nonaktif') {
        continue;
    }
    $apps[] = [
        'id' => (string) ($a['id'] ?? ''),
        'nama' => (string) ($a['nama'] ?? ''),
        'url' => (string) ($a['url'] ?? ''),
        'deskripsi' => (string) ($a['deskripsi'] ?? ''),
        'ikon' => (string) ($a['ikon'] ?? 'link'),
        'tampil' => ($a['tampil'] ?? 'utama') === 'menu' ? 'menu' : 'utama',
        'tab_baru' => !empty($a['tab_baru']),
    ];
}

// Aplikasi single login tambahan yang aktif: dibuka lewat tiket login (api/sso.php?action=go&app=x-<id>).
foreach ($data['sso_custom'] as $c) {
    if (empty($c['aktif']) || empty($c['id'])) {
        continue;
    }
    $apps[] = [
        'id' => (string) $c['id'],
        'nama' => (string) ($c['nama'] ?? ''),
        'url' => '',
        'sso' => 'x-' . $c['id'],
        'deskripsi' => (string) ($c['deskripsi'] ?? ''),
        'ikon' => (string) ($c['ikon'] ?? 'link'),
        'tampil' => ($c['tampil'] ?? 'menu') === 'utama' ? 'utama' : 'menu',
        'tab_baru' => !empty($c['tab_baru']),
    ];
}

header('Access-Control-Allow-Origin: *');
portal_json([
    'menu_label' => $data['menu_label'],
    'apps' => $apps,
    'sso_aktif' => $data['sso_aktif'],
    'sso_tampil' => $data['sso_tampil'],
]);
