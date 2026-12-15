<?php
/**
 * Scraper de perfiles de X usando el endpoint público de sindicación.
 * No requiere API key, cuenta, ni dependencias externas.
 *
 * CORRECCIÓN: el endpoint devuelve HTML con el JSON incrustado en
 * <script id="__NEXT_DATA__" type="application/json">...</script>
 * por lo que hay que extraerlo antes de decodificar.
 */
class TwitterScraper
{
    /** Último error detallado para diagnóstico. */
    public ?string $lastError = null;

    /**
     * Obtiene las últimas publicaciones de un usuario.
     * @return array{username:string, tweets:array, error?:string}
     */
    public function fetchProfile(string $username): array
    {
        $this->lastError = null;
        $username = ltrim($username, '@');

        // Intento 1: endpoint principal de sindicación (devuelve HTML con __NEXT_DATA__)
        $result = $this->trySyndication(
            "https://syndication.twitter.com/srv/timeline-profile/screen-name/"
            . urlencode($username) . "?showReplies=false"
        );
        if (!empty($result)) {
            return ['username' => $username, 'tweets' => $result];
        }
        $error1 = $this->lastError;

        // Intento 2: CDN de sindicación (puede devolver JSON directo o HTML)
        $result = $this->trySyndication(
            "https://cdn.syndication.twimg.com/timeline/profile?screen_name="
            . urlencode($username) . "&with_replies=false&dnt=false"
        );
        if (!empty($result)) {
            return ['username' => $username, 'tweets' => $result];
        }
        $error2 = $this->lastError;

        return [
            'username' => $username,
            'tweets'   => [],
            'error'    => 'No se pudieron obtener datos. '
                        . 'Intento 1: ' . ($error1 ?: 'sin detalle') . '. '
                        . 'Intento 2: ' . ($error2 ?: 'sin detalle') . '.',
        ];
    }

    private function trySyndication(string $url): array
    {
        $context = stream_context_create([
            'http' => [
                'method'        => 'GET',
                'timeout'       => 30,
                'ignore_errors' => true,
                'header'        => implode("\r\n", [
                    'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
                        . '(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                    'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language: en-US,en;q=0.9',
                    'Referer: https://platform.twitter.com/',
                    'Origin: https://platform.twitter.com',
                ]),
            ],
        ]);

        $body = @file_get_contents($url, false, $context);

        // --- Extraer código HTTP de la respuesta ---
        $httpCode = 0;
        if (!empty($http_response_header)) {
            $statusLine = $http_response_header[0];
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $statusLine, $m)) {
                $httpCode = (int)$m[1];
            }
        }

        // --- Validar cuerpo ---
        if ($body === false) {
            $this->lastError = "HTTP $httpCode, sin respuesta (timeout o bloqueo de red)";
            return [];
        }
        if (strlen($body) < 100) {
            $this->lastError = "HTTP $httpCode, cuerpo vacío o demasiado pequeño (" . strlen($body) . " bytes)";
            return [];
        }
        if ($httpCode === 429) {
            $this->lastError = "HTTP 429 (Too Many Requests) — rate limit de X";
            return [];
        }
        if ($httpCode === 403) {
            $this->lastError = "HTTP 403 (Forbidden) — IP bloqueada o User-Agent rechazado";
            return [];
        }
        if ($httpCode === 404) {
            $this->lastError = "HTTP 404 — perfil no existe o ruta del endpoint cambiada";
            return [];
        }

        // --- Intentar decodificar como JSON puro (CDN endpoint) ---
        $data = json_decode($body, true);
        $decoded = (json_last_error() === JSON_ERROR_NONE && is_array($data));

        if (!$decoded) {
            // --- No es JSON: extraer __NEXT_DATA__ del HTML ---
            $pattern = '#<script[^>]*id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>#s';
            if (!preg_match($pattern, $body, $matches)) {
                $preview = substr(strip_tags($body), 0, 120);
                $this->lastError = "HTTP $httpCode, HTML sin __NEXT_DATA__. Vista previa: " . trim($preview);
                return [];
            }
            $data = json_decode($matches[1], true);
            if (json_last_error() !== JSON_ERROR_NONE || !is_array($data)) {
                $this->lastError = "HTTP $httpCode, JSON inválido en __NEXT_DATA__: " . json_last_error_msg();
                return [];
            }
        }

        // --- Buscar las entradas del timeline en múltiples rutas posibles ---
        $entries = $this->extractEntries($data);
        if (empty($entries)) {
            $keys = implode(', ', array_keys($data));
            $this->lastError = "HTTP $httpCode, JSON válido pero sin entries. Claves raíz: [$keys]";
            return [];
        }

        // --- Parsear cada entrada ---
        $tweets = [];
        foreach ($entries as $entry) {
            if (!is_array($entry)) continue;
            if (($entry['type'] ?? '') !== 'tweet') continue;

            // El tweet puede estar en content.tweet o directamente en entry.tweet
            $tweet = $entry['content']['tweet'] ?? $entry['tweet'] ?? null;
            if (!is_array($tweet)) continue;

            // Si el tweet viene como referencia ($R), resolverla
            if (isset($tweet['$R']) && is_string($tweet['$R'])) {
                $tweet = $this->resolveRef($data, $tweet['$R']);
                if (!is_array($tweet)) continue;
            }

            if (empty($tweet['id_str']) && empty($tweet['id'])) continue;

            $tweets[] = $this->parseTweet($tweet);
        }

        if (empty($tweets)) {
            $this->lastError = "HTTP $httpCode, {$entriesCount} entries encontradas pero 0 tweets parseados"
                             ?? "HTTP $httpCode, entries sin tweets válidos";
            return [];
        }

        return $tweets;
    }

    /**
     * Busca el array de entries en las rutas conocidas del JSON.
     */
    private function extractEntries(array $data): array
    {
        $paths = [
            ['props', 'pageProps', 'timeline', 'entries'],
            ['props', 'pageProps', 'timelineProps', 'timeline', 'entries'],
            ['props', 'pageProps', 'timeline', 'instructions'],
            ['timeline', 'entries'],
            ['entries'],
            ['$R', 'timeline', 'entries'],
        ];

        foreach ($paths as $path) {
            $value = $data;
            $ok = true;
            foreach ($path as $key) {
                if (!is_array($value) || !array_key_exists($key, $value)) {
                    $ok = false;
                    break;
                }
                $value = $value[$key];
            }
            if ($ok && is_array($value) && !empty($value)) {
                return $value;
            }
        }
        return [];
    }

    /**
     * Resuelve una referencia $R (formato manifest del CDN de sindicación).
     */
    private function resolveRef(array $data, string $ref): ?array
    {
        $path = explode('.', $ref);
        $value = $data;
        foreach ($path as $key) {
            if (!is_array($value) || !array_key_exists($key, $value)) {
                return null;
            }
            $value = $value[$key];
        }
        return is_array($value) ? $value : null;
    }

    private function parseTweet(array $t): array
    {
        $createdAt = $t['created_at'] ?? null;
        $postedAt  = $createdAt ? date('Y-m-d H:i:s', strtotime($createdAt)) : null;

        // Views: probar múltiples ubicaciones
        $views = 0;
        if (isset($t['views_count']))            $views = (int)$t['views_count'];
        elseif (isset($t['ext_views']['views'])) $views = (int)$t['ext_views']['views'];
        elseif (isset($t['view_count']))         $views = (int)$t['view_count'];

        // Likes: favorite_count (formato clásico) o like_count
        $likes = (int)($t['favorite_count'] ?? $t['like_count'] ?? 0);

        // Texto: full_text o text
        $text = $t['full_text'] ?? $t['text'] ?? '';

        // ID: id_str o id (convertir a string)
        $id = (string)($t['id_str'] ?? $t['id'] ?? '');

        return [
            'tweet_id'      => $id,
            'text'          => $text,
            'posted_at'     => $postedAt,
            'like_count'    => $likes,
            'retweet_count' => (int)($t['retweet_count'] ?? 0),
            'reply_count'   => (int)($t['reply_count'] ?? 0),
            'quote_count'   => (int)($t['quote_count'] ?? 0),
            'view_count'    => $views,
            'is_reply'      => !empty($t['in_reply_to_status_id_str']) || !empty($t['in_reply_to_status_id']),
            'is_retweet'    => isset($t['retweeted_status']),
        ];
    }
}