/**
 * Cliente para obtener datos de X desde el navegador.
 * Usa una cadena de proxies CORS públicos gratuitos (sin API key).
 * Orden de intentos:
 *   1. proxy.cors.dev        (sin key, funciona en producción)
 *   2. api.allorigins.win    (sin key, devuelve contenido raw)
 *   3. api.codetabs.com      (sin key, con rate limit)
 *   4. thingproxy.freeboard.io (sin key, 10 req/s)
 */
const XAnalyzerAPI = (function() {
    const SYNDICATION_URL = 'https://syndication.twitter.com/srv/timeline-profile/screen-name/';

    /**
     * Cada proxy recibe la URL objetivo y devuelve la URL completa a pedir.
     * Todos devuelven el HTML/texto de la respuesta (no un wrapper JSON).
     */
    const PROXIES = [
        {
            name: 'cors.dev',
            build: function(target) {
                return 'https://proxy.cors.dev/?url=' + encodeURIComponent(target);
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
     * Obtiene los tweets de un usuario.
     * @param {string} username
     * @returns {Promise<{username: string, tweets: Array, error?: string}>}
     */
    async function fetchProfile(username) {
        username = username.replace(/^@/, '');
        const targetUrl = SYNDICATION_URL + encodeURIComponent(username) + '?showReplies=false';

        var lastError = '';

        for (var i = 0; i < PROXIES.length; i++) {
            var proxy = PROXIES[i];
            var proxyUrl = proxy.build(targetUrl);

            try {
                var response = await fetch(proxyUrl);
                if (!response.ok) {
                    lastError = proxy.name + ': HTTP ' + response.status;
                    continue; // probar el siguiente proxy
                }

                var html = await response.text();
                if (!html || html.length < 100) {
                    lastError = proxy.name + ': respuesta vacía o demasiado pequeña';
                    continue;
                }

                // Extraer JSON de __NEXT_DATA__
                var nextDataMatch = html.match(
                    /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/
                );
                if (!nextDataMatch) {
                    lastError = proxy.name + ': HTML sin __NEXT_DATA__';
                    continue;
                }

                var data    = JSON.parse(nextDataMatch[1]);
                var entries = extractEntries(data);
                if (!entries || entries.length === 0) {
                    lastError = proxy.name + ': sin entradas de timeline';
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
                    lastError = proxy.name + ': 0 tweets parseados';
                    continue;
                }

                return { username: username, tweets: tweets };

            } catch (err) {
                lastError = proxy.name + ': ' + err.message;
                // continuar con el siguiente proxy
            }
        }

        return {
            username: username,
            tweets:   [],
            error:    'No se pudieron obtener datos. Último error: ' + lastError
        };
    }

    function extractEntries(data) {
        if (!data) return [];
        if (data.props && data.props.pageProps && data.props.pageProps.timeline
            && data.props.pageProps.timeline.entries) {
            return data.props.pageProps.timeline.entries;
        }
        if (data.timeline && data.timeline.entries) return data.timeline.entries;
        if (data.$R && data.$R.timeline && data.$R.timeline.entries) {
            return data.$R.timeline.entries;
        }
        return [];
    }

    function parseTweet(t) {
        if (!t) return null;
        var id = t.id_str || t.id;
        if (!id) return null;

        var postedAt = null;
        if (t.created_at) {
            try {
                postedAt = new Date(t.created_at)
                    .toISOString().slice(0, 19).replace('T', ' ');
            } catch (e) { postedAt = null; }
        }

        return {
            tweet_id:      String(id),
            text:          t.full_text || t.text || '',
            posted_at:     postedAt,
            like_count:    Number(t.favorite_count || t.like_count || 0),
            retweet_count: Number(t.retweet_count || 0),
            reply_count:   Number(t.reply_count || 0),
            quote_count:   Number(t.quote_count || 0),
            view_count:    Number(t.views_count || (t.ext_views && t.ext_views.views) || 0),
            is_reply:      Boolean(t.in_reply_to_status_id_str || t.in_reply_to_status_id),
            is_retweet:    Boolean(t.retweeted_status)
        };
    }

    return { fetchProfile: fetchProfile };
})();
