<?php

declare(strict_types=1);

/**
 * Manifest PWA dinamis: nama shortcut mengikuti ?nama= (nama pendek / nama sekolah dari Data Siswa).
 * Harus berupa alamat asli (bukan blob:) agar Chrome Android dapat memasang aplikasi.
 */

$nama = trim((string) preg_replace('/\s+/u', ' ', strip_tags((string) ($_GET['nama'] ?? ''))));
$nama = function_exists('mb_substr') ? mb_substr($nama, 0, 30) : substr($nama, 0, 30);
if ($nama === '') {
    $nama = 'MANIS';
}

$https = !empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off';
$host = strtolower((string) preg_replace('/[^A-Za-z0-9.:\[\]-]/', '', (string) ($_SERVER['HTTP_HOST'] ?? 'localhost')));
$base = rtrim(str_replace('\\', '/', dirname(dirname((string) ($_SERVER['SCRIPT_NAME'] ?? '/api/manifest.php')))), '/') . '/';
$root = ($https ? 'https' : 'http') . '://' . $host . $base;

header('Content-Type: application/manifest+json; charset=utf-8');
header('Cache-Control: no-cache');
header('Access-Control-Allow-Origin: *');

echo json_encode([
    'id' => $root . '?manis-portal',
    'name' => $nama,
    'short_name' => $nama,
    'description' => 'Data Siswa, ManisQu, Perpustakaan, dan Komite dalam sekali masuk.',
    'lang' => 'id',
    'start_url' => $root,
    'scope' => $root,
    'display' => 'standalone',
    'background_color' => '#faf6f0',
    'theme_color' => '#a67c52',
    'icons' => [
        ['src' => $root . 'assets/img/icon-192.png', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => $root . 'assets/img/logo.png', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'],
    ],
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
