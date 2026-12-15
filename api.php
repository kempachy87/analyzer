<?php
/**
 * API unificada. SIEMPRE devuelve JSON, incluso ante errores.
 *
 * - Suprime la salida de warnings/notices al navegador (los registra en log).
 * - Captura errores fatales con shutdown handler.
 * - Envuelve toda la lógica en try/catch.
 * - Usa buffer de salida para descartar cualquier echo accidental.
 */

// 1. No mostrar errores al navegador (romperían el JSON).
//    Sí registrarlos en el log de PHP para diagnóstico.
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

// 2. Cabecera JSON desde el primer byte.
header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

// 3. Buffer de salida: si algo se imprime antes del JSON final, lo descartamos.
ob_start();

// 4. Función helper para responder y terminar.
function respond(array $payload, int $code = 200): void
{
    // Limpiar cualquier salida accidental anterior
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

// 5. Shutdown handler: convierte errores fatales en JSON.
register_shutdown_function(function () {
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        respond([
            'success' => false,
            'message' => 'Error fatal en el servidor: ' . $err['message']
                       . ' (archivo: ' . basename($err['file']) . ':' . $err['line'] . ')',
        ], 500);
    }
});

// 6. Cargar dependencias. Si alguna falla (archivo no encontrado), devolver JSON.
$files = [
    __DIR__ . '/config.php',
    __DIR__ . '/Cache.php',
    __DIR__ . '/TwitterScraper.php',
    __DIR__ . '/StatsService.php',
];
foreach ($files as $file) {
    if (!file_exists($file)) {
        respond([
            'success' => false,
            'message' => 'Falta el archivo requerido: ' . basename($file)
                       . '. Verifica que la carpeta del proyecto contiene todos los PHP.',
        ], 500);
    }
    require_once $file;
}

// 7. Lógica principal envuelta en try/catch.
try {
    $action   = $_GET['action'] ?? '';
    $username = '';

    if (isset($_GET['user'])) {
        $username = $_GET['user'];
    } else {
        $input = json_decode(file_get_contents('php://input'), true);
        if (is_array($input) && isset($input['username'])) {
            $username = $input['username'];
        }
    }

    $service = new StatsService();

    switch ($action) {
        case 'analyze':
            $result = $service->analyze($username);
            respond($result);
            break;

        case 'stats':
            $data = $service->getData($username);
            if (!$data) {
                respond(['success' => false, 'message' => 'Usuario no analizado todavía.']);
            }
            respond([
                'success'    => true,
                'stats'      => $service->buildStats($data['username'], $data['tweets']),
                'fetched_at' => $data['fetched_at'] ?? null,
            ]);
            break;

        case 'users':
            respond(['success' => true, 'users' => $service->listUsers()]);
            break;

        case 'clear':
            Cache::clear();
            respond(['success' => true, 'message' => 'Caché vaciado.']);
            break;

        default:
            respond(['success' => false, 'message' => 'Acción no válida.'], 400);
    }
} catch (Throwable $e) {
    respond([
        'success' => false,
        'message' => 'Error: ' . $e->getMessage()
                   . ' (en ' . basename($e->getFile()) . ':' . $e->getLine() . ')',
    ], 500);
}
