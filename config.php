<?php
/**
 * Configuración global — sin dependencias externas.
 */
define('APP_NAME', 'X Analyzer');
define('CACHE_DIR', __DIR__ . '/cache');
define('CACHE_TTL', 3600 * 6); // 6 horas de caché por defecto

// Crear carpeta de caché si no existe
if (!is_dir(CACHE_DIR)) {
    @mkdir(CACHE_DIR, 0775, true);
}

// Zona horaria
date_default_timezone_set('America/Havana'); // ajusta a tu país