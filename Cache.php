<?php
/**
 * Caché basada en archivos JSON. Sin BD, sin dependencias.
 *
 * CORRECCIÓN: get() ahora rechaza resultados vacíos o sin tweets para
 * evitar envenenar el caché con respuestas fallidas.
 */
class Cache
{
    /** Lee un valor del caché. Devuelve null si no existe, expiró o está vacío. */
    public static function get(string $key, ?int $ttl = null): ?array
    {
        $file = self::path($key);
        if (!file_exists($file)) return null;

        $ttl = $ttl ?? CACHE_TTL;
        if (time() - filemtime($file) > $ttl) {
            @unlink($file);
            return null;
        }

        $content = @file_get_contents($file);
        if ($content === false) return null;

        $data = json_decode($content, true);
        if (!is_array($data)) return null;

        // --- CORRECCIÓN: rechazar entradas vacías o sin tweets ---
        if (array_key_exists('tweets', $data) && empty($data['tweets'])) {
            return null;
        }

        return $data;
    }

    /** Guarda un valor en caché. */
    public static function set(string $key, array $value): bool
    {
        $file = self::path($key);
        $json = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
        return @file_put_contents($file, $json, LOCK_EX) !== false;
    }

    /** Elimina un archivo de caché. */
    public static function delete(string $key): void
    {
        @unlink(self::path($key));
    }

    /** Lista todas las claves en caché. */
    public static function listKeys(): array
    {
        if (!is_dir(CACHE_DIR)) return [];
        $keys = [];
        foreach (glob(CACHE_DIR . '/*.json') as $file) {
            $keys[] = basename($file, '.json');
        }
        return $keys;
    }

    /** Limpia todo el caché. */
    public static function clear(): void
    {
        foreach (glob(CACHE_DIR . '/*.json') as $file) {
            @unlink($file);
        }
    }

    private static function path(string $key): string
    {
        $safe = preg_replace('/[^A-Za-z0-9_\-]/', '_', $key);
        return CACHE_DIR . '/' . $safe . '.json';
    }
}