/**
 * Cliente para obtener datos de X desde el navegador.
 *
 * Proxy principal: Cloudflare Worker propio del proyecto
 *   https://x-analyzer-proxy.rainelestrada87.workers.dev/?url=<encoded target>
 *   → IP dedicada, 100.000 peticiones/día gratis, sin API key.
 *
 * Proxies de respaldo (solo se usan si el Worker falla):
 *   - proxy.cors.dev
 *   - api.cors.lol
 *   - proxy.cors.sh
 *   - api.allorigins.win
 *   - api.codetabs.com
 *
 * Incluye reintentos con retroceso exponencial ante 429 (rate limit).
 */
const XAnalyzerAPI = (function() {
    const SYNDICATION_URL = 'https://syndication.twitter.com/srv/timeline-profile/screen-name/';
    const WORKER_HOST     = 'https://x-analyzer-proxy.rainelestrada87.workers.dev/';

    /**
     * Cadena de proxies en orden de prioridad.
     * El primero es el Worker propio; los demás son respaldos.
     * Cada uno sabe cómo construir la URL final a partir de la URL objetivo.
     */
    const PROXIES = [
        {
            name: 'worker-propio',
            build: function(target) {
                return WORKER_HOST + '?url=' + encodeURIComponent(target);
            }
        },
        {
            name: 'cors.dev',
            build: function(target) {
                return 'https://proxy.cors.dev/' + target;
            }
        },
        {
            name: 'cors.lol',
            build: function(target) {
                return 'https://api.cors.lol/?url=' + encodeURIComponent(target);
            }
        },
        {
            name: 'cors.sh',
            build: function(target) {
                return 'https://proxy.cors.sh/' + target;
            }
        },
        {
            name: 'allorigins',
            build: function(target) {
                return 'https://api.allorigins.win/raw?url=' + encodeURIComponent(target);
            }
        },
        {
            name: 'codetabs',
            build: function(target) {
                return 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(target);
            }
        }
    ];

    /**
     * fetch con reintentos y retroceso exponencial ante 429.
     */
    async function fetchWithRetry(url, options, maxRetries) {
        options    = options    || {};
        maxRetries = maxRetries || 3;

        var lastResponse = null;

        for (var attempt = 1; attempt <= maxRetries; attempt++) {
            var response = await fetch(url, options);
            lastResponse = response;

            if (response.status !== 429) {
                return response;
            }

            var retryAfter = response.headers.get('Retry-After');
            var waitMs;
            if (retryAfter) {
                var seconds = parseInt(retryAfter, 10);
                waitMs = isNaN(seconds) ? 2000 : Math.min(seconds * 1000, 15000);
            } else {
                waitMs = Math.min(2000 * Math.pow(2, attempt - 1), 8000);
            }

            console.warn(
                '[X Analyzer] 429 recibido (intento ' + attempt + '/' + maxRetries +
                '). Esperando ' + waitMs + 'ms antes de reintentar…'
            );
            await new Promise(function(resolve) { setTimeout(resolve, waitMs); });
        }

        return lastResponse;
    }

    /**
     * Obtiene los tweets de un usuario.
     * @param {string} username
     * @returns {Promise<{username: string, tweets: Array, error?: string}>}
     */
    async function fetchProfile(username) {
        username = String(username || '').replace(/^@/, '').trim();
        if (!username) {
            return { username: '', tweets: [], error: 'Nombre de usuario vacío.' };
        }

        var targetUrl = SYNDICATION_URL + encodeURIComponent(username) + '?showReplies=false';
        var errors    = [];

        for (var i = 0; i < PROXIES.length; i++) {
            var proxy    = PROXIES[i];
            var proxyUrl = proxy.build(targetUrl);

            try {
                var response = await fetchWithRetry(proxyUrl, { method: 'GET' }, 3);

                if (!response || !response.ok) {
                    errors.push(proxy.name + ': HTTP ' + (response ? response.status : '???'));
                    continue;
                }

                var html = await response.text();
                if (!html || html.length < 100) {
                    errors.push(proxy.name + ': respuesta vacía (' +
                                (html ? html.length : 0) + ' bytes)');
                    continue;
                }

                // Extraer JSON de <script id="__NEXT_DATA__">...</script>
                var nextDataMatch = html.match(
                    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/
                );
                if (!nextDataMatch) {
                    errors.push(proxy.name + ': HTML sin __NEXT_DATA__');
                    continue;
                }

                var data;
                try {
                    data = JSON.parse(nextDataMatch[1]);
                } catch (parseErr) {
                    errors.push(proxy.name + ': JSON inválido (' + parseErr.message + ')');
                    continue;
                }

                var entries = extractEntries(data);
                if (!entries || entries.length === 0) {
                    errors.push(proxy.name + ': JSON sin entradas de timeline');
                    continue;
                }

                var tweets = entries
                    .filter(function(e) { return e && e.type === 'tweet'; })
                    .map(function(e) {
                        var t = (e.content && e.content.tweet) || e.tweet;
                        return parseTweet(t);
                    })
                    .filter(function(t) { return t && t.tweet_id; });

                if (tweets.length === 0) {
                    errors.push(proxy.name + ': 0 tweets parseados de ' +
                                entries.length + ' entradas');
                    continue;
                }

                // Éxito: si no fue el primero, avisar en consola
                if (i > 0) {
                    console.info('[X Analyzer] Datos obtenidos vía proxy de respaldo: ' + proxy.name);
                }
                return { username: username, tweets: tweets };

            } catch (err) {
                errors.push(proxy.name + ': ' +
                            (err && err.message ? err.message : String(err)));
            }
        }

        // Todos los proxies fallaron
        return {
            username: username,
            tweets:   [],
            error:    'No se pudieron obtener datos. Detalles: ' + errors.join(' | ')
        };
    }

    /**
     * Extrae las entradas del timeline desde múltiples rutas posibles del JSON.
     */
    function extractEntries(data) {
        if (!data) return [];

        if (data.props && data.props.pageProps && data.props.pageProps.timeline
            && data.props.pageProps.timeline.entries) {
            return data.props.pageProps.timeline.entries;
        }
        if (data.timeline && data.timeline.entries) {
            return data.timeline.entries;
        }
        if (data.$R && data.$R.timeline && data.$R.timeline.entries) {
            return data.$R.timeline.entries;
        }
        return [];
    }

    /**
     * Normaliza un tweet al formato interno.
     */
    function parseTweet(t) {
        if (!t) return null;

        var id = t.id_str || t.id;
        if (!id) return null;

        var postedAt = null;
        if (t.created_at) {
            try {
                postedAt = new Date(t.created_at)
                    .toISOString().slice(0, 19).replace('T', ' ');
            } catch (e) {
                postedAt = null;
            }
        }

        var views = 0;
        if (t.views_count != null) {
            views = Number(t.views_count) || 0;
        } else if (t.ext_views && t.ext_views.views != null) {
            views = Number(t.ext_views.views) || 0;
        } else if (t.view_count != null) {
            views = Number(t.view_count) || 0;
        }

        return {
            tweet_id:      String(id),
            text:          t.full_text || t.text || '',
            posted_at:     postedAt,
            like_count:    Number(t.favorite_count != null ? t.favorite_count
                                                           : (t.like_count || 0)),
            retweet_count: Number(t.retweet_count || 0),
            reply_count:   Number(t.reply_count || 0),
            quote_count:   Number(t.quote_count || 0),
            view_count:    views,
            is_reply:      Boolean(t.in_reply_to_status_id_str || t.in_reply_to_status_id),
            is_retweet:    Boolean(t.retweeted_status)
        };
    }

    return { fetchProfile: fetchProfile };
})();
