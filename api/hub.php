<?php

declare(strict_types=1);

/**
 * Publik: lokasi Data Siswa (hub SSO) relatif terhadap host yang sedang dibuka.
 * Dideteksi dari document root host ini, jadi susunan folder boleh berbeda per host:
 *   domain.com            → /datasiswa   (Data Siswa berdampingan dengan portal)
 *   sekolah.domain.com    → ''           (document root subdomain = folder Data Siswa)
 */

require __DIR__ . '/_lib.php';

function portal_hub_path(): string
{
    $root = rtrim(str_replace('\\', '/', (string) ($_SERVER['DOCUMENT_ROOT'] ?? '')), '/');
    if ($root !== '') {
        if (is_file($root . '/api/sso.php')) {
            return '';
        }
        if (is_file($root . '/datasiswa/api/sso.php')) {
            return '/datasiswa';
        }
    }
    // Portal di dalam folder Data Siswa (…/datasiswa/portal/api/hub.php)
    $base = rtrim(str_replace('\\', '/', dirname(dirname(dirname((string) ($_SERVER['SCRIPT_NAME'] ?? ''))))), '/');
    if (is_file(dirname(__DIR__, 2) . '/api/sso.php')) {
        return $base === '.' ? '' : $base;
    }

    return '/datasiswa';
}

/** Alamat Data Siswa yang diisi manual di Admin Portal (link atau folder); '' = deteksi otomatis. */
function portal_hub_override(): string
{
    $addr = trim((string) (portal_load()['sso_url']['datasiswa'] ?? ''));
    if ($addr === '') {
        return '';
    }
    if ($addr[0] === '/') {
        return $addr;
    }
    $https = !empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off';
    $host = strtolower(preg_replace('/[^A-Za-z0-9.:\[\]-]/', '', (string) ($_SERVER['HTTP_HOST'] ?? '')) ?? '');

    return str_replace(['{scheme}', '{host}'], [$https ? 'https' : 'http', $host], $addr);
}

header('Access-Control-Allow-Origin: *');
$override = portal_hub_override();
if ($override === '') {
    portal_json(['hub' => portal_hub_path()]);
}
portal_json($override[0] === '/'
    ? ['hub' => $override, 'override' => true]
    : ['hub' => '', 'hub_url' => rtrim($override, '/'), 'override' => true]);
