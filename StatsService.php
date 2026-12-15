<?php
/**
 * Servicio de estadísticas. Trabaja sobre la caché JSON.
 */
class StatsService
{
    private TwitterScraper $scraper;

    public function __construct()
    {
        $this->scraper = new TwitterScraper();
    }

    /**
     * Analiza un usuario: scrapea (o lee de caché), guarda y devuelve stats.
     * @return array{success:bool, message?:string, stats?:array}
     */
    public function analyze(string $username): array
    {
        $username = ltrim($username, '@');
        if (!preg_match('/^[A-Za-z0-9_]{1,15}$/', $username)) {
            return ['success' => false, 'message' => 'Nombre de usuario inválido.'];
        }

        $cacheKey = 'user_' . $username;
        $cached   = Cache::get($cacheKey);

        if ($cached !== null && !empty($cached['tweets'])) {
            return [
                'success'      => true,
                'message'      => 'Datos obtenidos de caché.',
                'tweets_found' => count($cached['tweets']),
                'stats'        => $this->buildStats($username, $cached['tweets']),
            ];
        }

        $result = $this->scraper->fetchProfile($username);
        if (empty($result['tweets'])) {
            return [
                'success' => false,
                'message' => $result['error'] ?? 'No se obtuvieron publicaciones.',
            ];
        }

        Cache::set($cacheKey, [
            'username'    => $username,
            'fetched_at'  => date('Y-m-d H:i:s'),
            'tweets'      => $result['tweets'],
        ]);

        return [
            'success'      => true,
            'message'      => 'Análisis completado.',
            'tweets_found' => count($result['tweets']),
            'stats'        => $this->buildStats($username, $result['tweets']),
        ];
    }

    /** Obtiene los datos ya analizados desde la caché. */
    public function getData(string $username): ?array
    {
        $username = ltrim($username, '@');
        return Cache::get('user_' . $username);
    }

    /** Construye el paquete de estadísticas a partir de una lista de tweets. */
    public function buildStats(string $username, array $tweets): array
    {
        $summary = [
            'total_tweets'    => count($tweets),
            'total_likes'     => 0,
            'total_retweets'  => 0,
            'total_replies'   => 0,
            'total_quotes'    => 0,
            'total_views'     => 0,
            'total_reactions' => 0,
            'first_tweet'     => null,
            'last_tweet'      => null,
        ];

        $daily = []; // [fecha => [count, likes, rt, replies, quotes, reactions]]

        foreach ($tweets as $t) {
            $summary['total_likes']    += $t['like_count'];
            $summary['total_retweets'] += $t['retweet_count'];
            $summary['total_replies']  += $t['reply_count'];
            $summary['total_quotes']   += $t['quote_count'];
            $summary['total_views']    += $t['view_count'];
            $reactions = $t['like_count'] + $t['retweet_count']
                       + $t['reply_count'] + $t['quote_count'];
            $summary['total_reactions'] += $reactions;

            if ($t['posted_at']) {
                if (!$summary['first_tweet'] || $t['posted_at'] < $summary['first_tweet']) {
                    $summary['first_tweet'] = $t['posted_at'];
                }
                if (!$summary['last_tweet'] || $t['posted_at'] > $summary['last_tweet']) {
                    $summary['last_tweet'] = $t['posted_at'];
                }

                $day = substr($t['posted_at'], 0, 10);
                if (!isset($daily[$day])) {
                    $daily[$day] = [
                        'stat_date'       => $day,
                        'tweet_count'     => 0,
                        'total_likes'     => 0,
                        'total_retweets'  => 0,
                        'total_replies'   => 0,
                        'total_quotes'    => 0,
                        'total_reactions' => 0,
                    ];
                }
                $daily[$day]['tweet_count']++;
                $daily[$day]['total_likes']    += $t['like_count'];
                $daily[$day]['total_retweets'] += $t['retweet_count'];
                $daily[$day]['total_replies']  += $t['reply_count'];
                $daily[$day]['total_quotes']   += $t['quote_count'];
                $daily[$day]['total_reactions'] += $reactions;
            }
        }

        ksort($daily); // orden cronológico ascendente

        // Tweets recientes (primeros 20, orden descendente)
        $recent = $tweets;
        usort($recent, fn($a, $b) => strcmp($b['posted_at'] ?? '', $a['posted_at'] ?? ''));
        $recent = array_slice($recent, 0, 20);

        return [
            'username' => $username,
            'summary'  => $summary,
            'daily'    => array_values($daily),
            'recent'   => $recent,
        ];
    }

    /** Lista todos los usuarios en caché. */
    public function listUsers(): array
    {
        $users = [];
        foreach (Cache::listKeys() as $key) {
            if (str_starts_with($key, 'user_')) {
                $data = Cache::get($key, PHP_INT_MAX); // no expirar para listar
                if ($data) {
                    $username = $data['username'] ?? substr($key, 5);
                    $tweets   = $data['tweets'] ?? [];
                    $reactions = 0;
                    foreach ($tweets as $t) {
                        $reactions += ($t['like_count'] ?? 0)
                                    + ($t['retweet_count'] ?? 0)
                                    + ($t['reply_count'] ?? 0)
                                    + ($t['quote_count'] ?? 0);
                    }
                    $users[] = [
                        'username'        => $username,
                        'tweet_count'     => count($tweets),
                        'total_reactions' => $reactions,
                        'fetched_at'      => $data['fetched_at'] ?? null,
                    ];
                }
            }
        }
        usort($users, fn($a, $b) => strcmp($b['fetched_at'] ?? '', $a['fetched_at'] ?? ''));
        return $users;
    }
}