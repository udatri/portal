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

header('Access-Control-Allow-Origin: *');
portal_json(['hub' => portal_hub_path()]);
