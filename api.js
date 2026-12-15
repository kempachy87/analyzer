/**
 * Cliente para obtener datos de X desde el navegador.
 * Usa proxy.cors.dev, que permite GET/HEAD gratis y sin API key.
 */
const XAnalyzerAPI = (function() {
    const SYNDICATION_URL = 'https://syndication.twitter.com/srv/timeline-profile/screen-name/';
    const PROXY_HOST = 'https://proxy.cors.dev/';

    async function fetchProfile(username) {
        username = username.replace(/^@/, '');
        const targetUrl = SYNDICATION_URL + encodeURIComponent(username) + '?showReplies=false';
        const proxyUrl  = PROXY_HOST + targetUrl; // ¡Ojo! No se usa ?url=, se concatena直接.

        try {
            const response = await fetch(proxyUrl);
            if (!response.ok) {
                throw new Error('HTTP ' + response.status + ' desde el proxy CORS');
            }

            const html = await response.text();
            if (!html || html.length < 100) {
                throw new Error('Respuesta vacía o demasiado pequeña');
            }

            const nextDataMatch = html.match(
                /<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/
            );
            if (!nextDataMatch) {
                throw new Error('No se encontró __NEXT_DATA__ en el HTML devuelto');
            }

            const data    = JSON.parse(nextDataMatch[1]);
            const entries = extractEntries(data);
            if (!entries || entries.length === 0) {
                throw new Error('No se encontraron entradas de timeline');
            }

            const tweets = entries
                .filter(e => e && e.type === 'tweet')
                .map(e => {
                    const t = (e.content && e.content.tweet) || e.tweet;
                    return parseTweet(t);
                })
                .filter(t => t && t.tweet_id);

            if (tweets.length === 0) {
                throw new Error('No se pudieron parsear tweets');
            }

            return { username, tweets };
        } catch (err) {
            return {
                username,
                tweets: [],
                error: 'No se pudieron obtener datos: ' + err.message
            };
        }
    }

    function extractEntries(data) {
        if (!data) return [];
        if (data.props?.pageProps?.timeline?.entries) return data.props.pageProps.timeline.entries;
        if (data.timeline?.entries) return data.timeline.entries;
        if (data.$R?.timeline?.entries) return data.$R.timeline.entries;
        return [];
    }

    function parseTweet(t) {
        if (!t) return null;
        const id = t.id_str || t.id;
        if (!id) return null;

        let postedAt = null;
        if (t.created_at) {
            try { postedAt = new Date(t.created_at).toISOString().slice(0, 19).replace('T', ' '); }
            catch (e) { /* ignorar */ }
        }

        return {
            tweet_id: String(id),
            text: t.full_text || t.text || '',
            posted_at: postedAt,
            like_count: Number(t.favorite_count || t.like_count || 0),
            retweet_count: Number(t.retweet_count || 0),
            reply_count: Number(t.reply_count || 0),
            quote_count: Number(t.quote_count || 0),
            view_count: Number(t.views_count || t.ext_views?.views || 0),
            is_reply: Boolean(t.in_reply_to_status_id_str || t.in_reply_to_status_id),
            is_retweet: Boolean(t.retweeted_status)
        };
    }

    return { fetchProfile };
})();
