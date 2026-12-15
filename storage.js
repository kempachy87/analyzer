/**
 * Caché en localStorage. Sustituye a Cache.php.
 * Los datos persisten en el navegador del usuario.
 */
const XAnalyzerStorage = (function() {
    const PREFIX = 'x_analyzer_';

    function getKey(username) {
        return PREFIX + 'user_' + String(username).replace(/^@/, '').toLowerCase();
    }

    /** Lee datos de un usuario desde localStorage. */
    function getUser(username) {
        if (!username) return null;
        var raw = localStorage.getItem(getKey(username));
        if (!raw) return null;
        try {
            var data = JSON.parse(raw);
            if (!data.tweets || data.tweets.length === 0) {
                localStorage.removeItem(getKey(username));
                return null;
            }
            return data;
        } catch (e) {
            localStorage.removeItem(getKey(username));
            return null;
        }
    }

    /** Guarda datos de un usuario en localStorage. */
    function saveUser(username, tweets) {
        var data = {
            username:   String(username).replace(/^@/, ''),
            fetched_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
            tweets:     tweets || []
        };
        try {
            localStorage.setItem(getKey(username), JSON.stringify(data));
            return true;
        } catch (e) {
            console.error('No se pudo guardar en localStorage:', e);
            return false;
        }
    }

    /** Lista todos los usuarios en caché. */
    function listUsers() {
        var users = [];
        for (var i = 0; i < localStorage.length; i++) {
            var key = localStorage.key(i);
            if (key && key.indexOf(PREFIX + 'user_') === 0) {
                try {
                    var data = JSON.parse(localStorage.getItem(key));
                    if (!data || !data.tweets || data.tweets.length === 0) continue;
                    var stats = XAnalyzerStats.buildStats(data.username, data.tweets);
                    users.push({
                        username:        data.username,
                        tweet_count:     data.tweets.length,
                        total_reactions: stats.summary.total_reactions,
                        fetched_at:      data.fetched_at
                    });
                } catch (e) { /* ignorar */ }
            }
        }
        return users.sort(function(a, b) {
            return (b.fetched_at || '').localeCompare(a.fetched_at || '');
        });
    }

    /** Limpia toda la caché del proyecto. */
    function clearAll() {
        var keys = [];
        for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (k && k.indexOf(PREFIX) === 0) keys.push(k);
        }
        keys.forEach(function(k) { localStorage.removeItem(k); });
    }

    return {
        getUser:   getUser,
        saveUser:  saveUser,
        listUsers: listUsers,
        clearAll:  clearAll
    };
})();