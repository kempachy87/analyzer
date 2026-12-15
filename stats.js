/**
 * Servicio de estadísticas. Migrado de StatsService.php.
 * Trabaja sobre un array de tweets y devuelve el paquete { username, summary, daily, recent }.
 */
const XAnalyzerStats = (function() {
    function buildStats(username, tweets) {
        tweets = tweets || [];

        var summary = {
            total_tweets:    tweets.length,
            total_likes:     0,
            total_retweets:  0,
            total_replies:   0,
            total_quotes:    0,
            total_views:     0,
            total_reactions: 0,
            first_tweet:     null,
            last_tweet:      null
        };

        var dailyMap = {};

        for (var i = 0; i < tweets.length; i++) {
            var t = tweets[i];
            var reactions = (t.like_count || 0) + (t.retweet_count || 0)
                          + (t.reply_count || 0) + (t.quote_count || 0);

            summary.total_likes     += t.like_count     || 0;
            summary.total_retweets  += t.retweet_count  || 0;
            summary.total_replies   += t.reply_count    || 0;
            summary.total_quotes    += t.quote_count    || 0;
            summary.total_views     += t.view_count     || 0;
            summary.total_reactions += reactions;

            if (t.posted_at) {
                if (!summary.first_tweet || t.posted_at < summary.first_tweet) {
                    summary.first_tweet = t.posted_at;
                }
                if (!summary.last_tweet || t.posted_at > summary.last_tweet) {
                    summary.last_tweet = t.posted_at;
                }

                var day = t.posted_at.slice(0, 10);
                if (!dailyMap[day]) {
                    dailyMap[day] = {
                        stat_date:       day,
                        tweet_count:     0,
                        total_likes:     0,
                        total_retweets:  0,
                        total_replies:   0,
                        total_quotes:    0,
                        total_reactions: 0
                    };
                }
                dailyMap[day].tweet_count++;
                dailyMap[day].total_likes     += t.like_count     || 0;
                dailyMap[day].total_retweets  += t.retweet_count  || 0;
                dailyMap[day].total_replies   += t.reply_count    || 0;
                dailyMap[day].total_quotes    += t.quote_count    || 0;
                dailyMap[day].total_reactions += reactions;
            }
        }

        var daily = Object.values(dailyMap).sort(function(a, b) {
            return a.stat_date.localeCompare(b.stat_date);
        });

        var recent = tweets.slice().sort(function(a, b) {
            return (b.posted_at || '').localeCompare(a.posted_at || '');
        }).slice(0, 20);

        return {
            username: username,
            summary:  summary,
            daily:    daily,
            recent:   recent
        };
    }

    return { buildStats: buildStats };
})();