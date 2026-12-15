/**
 * Cliente para obtener datos de X desde el navegador.
 *
 * - Usa una cadena de proxies CORS públicos gratuitos (sin API key).
 * - Reintenta con retroceso exponencial ante 429 (rate limit).
 * - Respeta la cabecera Retry-After si el proxy la envía.
 * - Devuelve el HTML de syndication.twitter.com y extrae el JSON
 *   incrustado en <script id="__NEXT_DATA__">.
 *
 * Orden de proxies:
 *   1. proxy.cors.dev        → URL: https://proxy.cors.dev/https://...
 *   2. api.allorigins.win    → URL: https://api.allorigins.win/raw?url=...
 *   3. api.codetabs.com      → URL: https://api.codetabs.com/v1/proxy?quest=...
 *   4. thingproxy.freeboard.io → URL: https://thingproxy.freeboard.io/fetch/https://...
 */
const XAnalyzerAPI = (function() {
    const SYNDICATION_URL = 'https://syndication.twitter.com/srv/timeline-profile/screen-name/';

    /**
     * Cada proxy define cómo construir la URL final a partir de la URL objetivo.
     * Todos devuelven el cuerpo original (HTML) de la respuesta de X.
     */
    const PROXIES = [
        {
            name: 'cors.dev',
            build: function(target) {
                // cors.dev concatena directamente la URL objetivo tras la barra
                return 'https://proxy.cors.dev/' + target;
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
        },
        {
            name: 'thingproxy',
            build: function(target) {
                return 'https://thingproxy.freeboard.io/fetch/' + target;
            }
        }
    ];

    /**
     * fetch con reintentos y retroceso exponencial ante 429.
     * @param {string} url
     * @param {object} options
     * @param {number} maxRetries
     * @returns {Promise<Response>}
     */
    async function fetchWithRetry(url, options, maxRetries) {
        options     = options     || {};
        maxRetries  = maxRetries  || 3;

        var lastResponse = null;

        for (var attempt = 1; attempt <= maxRetries; attempt++) {
            var response = await fetch(url, options);
            lastResponse = response;

            if (response.status !== 429) {
                return response;
            }

            // Calcular espera: Retry-After si existe, si no 2s, 4s, 8s (tope 8s)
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
        var lastError = '(sin intentos)';

        for (var i = 0; i < PROXIES.length; i++) {
            var proxy    = PROXIES[i];
            var proxyUrl = proxy.build(targetUrl);

            try {
                var response = await fetchWithRetry(proxyUrl, { method: 'GET' }, 3);

                if (!response || !response.ok) {
                    lastError = proxy.name + ': HTTP ' + (response ? response.status : '???');
                    continue; // probar el siguiente proxy
                }

                var html = await response.text();
                if (!html || html.length < 100) {
                    lastError = proxy.name + ': respuesta vacía o demasiado pequeña (' +
                                (html ? html.length : 0) + ' bytes)';
                    continue;
                }

                // Extraer JSON de <script id="__NEXT_DATA__">...</script>
                var nextDataMatch = html.match(
                    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/
                );
                if (!nextDataMatch) {
                    lastError = proxy.name + ': HTML sin __NEXT_DATA__ (X puede estar ' +
                                'devolviendo una página de error o challenge)';
                    continue;
                }

                var data;
                try {
                    data = JSON.parse(nextDataMatch[1]);
                } catch (parseErr) {
                    lastError = proxy.name + ': JSON inválido en __NEXT_DATA__ (' +
                                parseErr.message + ')';
                    continue;
                }

                var entries = extractEntries(data);
                if (!entries || entries.length === 0) {
                    lastError = proxy.name + ': JSON válido pero sin entradas de timeline';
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
                    lastError = proxy.name + ': ' + entries.length +
                                ' entradas encontradas pero 0 tweets parseados';
                    continue;
                }

                // Éxito
                return { username: username, tweets: tweets };

            } catch (err) {
                // Error de red, timeout, CORS, etc.
                lastError = proxy.name + ': ' + (err && err.message ? err.message : String(err));
            }
        }

        return {
            username: username,
            tweets:   [],
            error:    'No se pudieron obtener datos. Último error: ' + lastError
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
