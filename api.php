<?php
/**
 * API unificada. Responde JSON según la acción solicitada.
 * Uso: api.php?action=analyze&user=xxx  (GET o POST con JSON)
 *      api.php?action=stats&user=xxx
 *      api.php?action=users
 *      api.php?action=clear   (opcional, para mantenimiento)
 */
require __DIR__ . '/config.php';
require __DIR__ . '/Cache.php';
require __DIR__ . '/TwitterScraper.php';
require __DIR__ . '/StatsService.php';

header('Content-Type: application/json; charset=utf-8');

$action   = $_GET['action'] ?? '';
$username = '';

// Permitir username en GET o en body JSON
if (isset($_GET['user'])) {
    $username = $_GET['user'];
} else {
    $input = json_decode(file_get_contents('php://input'), true);
    $username = $input['username'] ?? '';
}

$service = new StatsService();

try {
    switch ($action) {
        case 'analyze':
            $result = $service->analyze($username);
            echo json_encode($result);
            break;

        case 'stats':
            $data = $service->getData($username);
            if (!$data) {
                echo json_encode(['success' => false, 'message' => 'Usuario no analizado todavía.']);
            } else {
                echo json_encode([
                    'success' => true,
                    'stats'   => $service->buildStats($data['username'], $data['tweets']),
                    'fetched_at' => $data['fetched_at'] ?? null,
                ]);
            }
            break;

        case 'users':
            echo json_encode(['success' => true, 'users' => $service->listUsers()]);
            break;

        case 'clear':
            Cache::clear();
            echo json_encode(['success' => true, 'message' => 'Caché vaciado.']);
            break;

        default:
            http_response_code(400);
            echo json_encode(['success' => false, 'message' => 'Acción no válida.']);
    }
} catch (Throwable $e) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Error: ' . $e->getMessage()]);
}