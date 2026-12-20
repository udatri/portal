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

header('Access-Control-Allow-Origin: *');
portal_json([
    'menu_label' => $data['menu_label'],
    'apps' => $apps,
    'sso_aktif' => $data['sso_aktif'],
]);
