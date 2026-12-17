const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

const CORS_PROXIES = [
  url => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`,
  url => `https://corsproxy.io/?url=${encodeURIComponent(url)}`,
  url => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
  url => `https://thingproxy.freeboard.io/fetch/${url}`,
];

let timelineChart = null;
let hashtagChart = null;

function escapeHtml(texto) {
  return String(texto).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function setStatus(msg, isError = false) {
  const el = document.getElementById("status");
  el.textContent = msg;
  el.classList.toggle("error", isError);
}

function sanitizeHandle(input) {
  return input.trim().replace(/^@+/, "").replace(/[^A-Za-z0-9_]/g, "");
}

function getCacheKey(handle) {
  return "x-activity:" + handle.toLowerCase();
}

function readCache(handle) {
  try {
    const raw = localStorage.getItem(getCacheKey(handle));
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (Date.now() - obj.ts > CACHE_TTL_MS) return null;
    return obj.data;
  } catch {
    return null;
  }
}

function writeCache(handle, data) {
  try {
    localStorage.setItem(
      getCacheKey(handle),
      JSON.stringify({ ts: Date.now(), data })
    );
  } catch {}
}

async function fetchTimelineHtml(handle) {
  const target =
    `https://syndication.twitter.com/srv/timeline-profile/screen-name/${handle}`;

  let lastError = null;

  for (const build of CORS_PROXIES) {
    const url = build(target);
    try {
      const res = await fetch(url, { headers: { Accept: "text/html" } });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      const text = await res.text();
      if (text && text.includes("__NEXT_DATA__")) return text;
      lastError = new Error("Respuesta sin __NEXT_DATA__");
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("No se pudo descargar el timeline");
}

function parseNextData(html) {
  const match = html.match(
    /<script[^>]+id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/
  );
  if (!match) throw new Error("No se encontró __NEXT_DATA__");
  return JSON.parse(match[1]);
}

function parseTwitterDate(str) {
  if (!str) return null;
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function extractTweets(nextData) {
  const entries =
    nextData?.props?.pageProps?.timeline?.entries || [];

  const tweets = [];

  for (const entry of entries) {
    if (entry?.type !== "tweet") continue;

    const tweet = entry?.content?.tweet;
    if (!tweet) continue;

    const dt = parseTwitterDate(tweet.created_at);
    const user = tweet.user || {};

    tweets.push({
      id: tweet.id_str || String(tweet.id || ""),
      text: tweet.full_text || tweet.text || "",
      created_at: dt ? dt.toISOString() : "",
      timestamp: dt ? dt.getTime() : 0,
      likes: tweet.favorite_count || 0,
      retweets: tweet.retweet_count || 0,
      replies: tweet.reply_count || 0,
      quotes: tweet.quote_count || 0,
      user: {
        screen_name: user.screen_name || "",
        followers: user.followers_count || 0,
      },
      hashtags:
        (tweet.entities?.hashtags || [])
          .map(h => h.text)
          .filter(Boolean),
    });
  }

  tweets.sort((a, b) => b.timestamp - a.timestamp);
  return tweets;
}

function computeStats(tweets) {
  const total = tweets.length;
  const sum = (key) => tweets.reduce((s, t) => s + (t[key] || 0), 0);

  const avgLikes = total ? sum("likes") / total : 0;
  const avgRetweets = total ? sum("retweets") / total : 0;
  const followers = tweets[0]?.user?.followers || 0;

  const engagementRate = followers
    ? ((avgLikes + avgRetweets) / followers) * 100
    : 0;

  const dayCounts = new Map();
  for (const t of tweets) {
    if (!t.created_at) continue;
    const day = t.created_at.slice(0, 10);
    dayCounts.set(day, (dayCounts.get(day) || 0) + 1);
  }

  const postingFrequency = dayCounts.size
    ? total / dayCounts.size
    : 0;

  const hashtagCounts = new Map();
  for (const t of tweets) {
    for (const h of t.hashtags) {
      hashtagCounts.set(h, (hashtagCounts.get(h) || 0) + 1);
    }
  }

  const topHashtags = [...hashtagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  return {
    total_tweets: total,
    avg_likes: +avgLikes.toFixed(2),
    avg_retweets: +avgRetweets.toFixed(2),
    followers,
    engagement_rate: +engagementRate.toFixed(4),
    posting_frequency_per_day: +postingFrequency.toFixed(2),
    top_hashtags: topHashtags,
    last_updated: new Date().toISOString(),
  };
}

function render(tweets, stats) {
  document.getElementById("results").hidden = false;

  document.getElementById("total-tweets").textContent = stats.total_tweets;
  document.getElementById("avg-likes").textContent = stats.avg_likes;
  document.getElementById("avg-retweets").textContent = stats.avg_retweets;
  document.getElementById("engagement-rate").textContent =
    stats.engagement_rate + "%";
  document.getElementById("posting-freq").textContent =
    stats.posting_frequency_per_day + " / día";
  document.getElementById("followers").textContent =
    stats.followers.toLocaleString();

  const ordered = [...tweets].reverse();
  const labels = ordered.map(t =>
    t.created_at ? new Date(t.created_at).toLocaleDateString() : ""
  );
  const likes = ordered.map(t => t.likes);
  const retweets = ordered.map(t => t.retweets);

  if (timelineChart) timelineChart.destroy();
  timelineChart = new Chart(
    document.getElementById("timelineChart"),
    {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            label: "Likes",
            data: likes,
            borderColor: "#1da1f2",
            tension: 0.2,
          },
          {
            label: "Retweets",
            data: retweets,
            borderColor: "#17bf63",
            tension: 0.2,
          },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false },
    }
  );

  if (hashtagChart) hashtagChart.destroy();
  hashtagChart = new Chart(
    document.getElementById("hashtagChart"),
    {
      type: "bar",
      data: {
        labels: stats.top_hashtags.map(h => "#" + h[0]),
        datasets: [
          {
            label: "Frecuencia",
            data: stats.top_hashtags.map(h => h[1]),
            backgroundColor: "#f45d22",
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: "y",
      },
    }
  );

  const container = document.getElementById("tweets-container");
  container.innerHTML = tweets
    .slice(0, 30)
    .map(
      t => `
        <div class="tweet-card">
          <p class="tweet-text">${escapeHtml(t.text)}</p>
          <div class="tweet-meta">
            <span>❤️ ${t.likes}</span>
            <span>🔁 ${t.retweets}</span>
            <span>💬 ${t.replies}</span>
            <span>📅 ${
              t.created_at
                ? new Date(t.created_at).toLocaleString()
                : ""
            }</span>
          </div>
        </div>
      `
    )
    .join("");
}

async function search(handle) {
  const btn = document.getElementById("search-btn");
  btn.disabled = true;
  setStatus("Buscando @" + handle + "…");
  document.getElementById("results").hidden = true;

  try {
    const cached = readCache(handle);
    let tweets, stats;

    if (cached) {
      tweets = cached.tweets;
      stats = cached.stats;
      setStatus("Mostrando datos en caché (1h).");
    } else {
      const html = await fetchTimelineHtml(handle);
      const nextData = parseNextData(html);
      tweets = extractTweets(nextData);

      if (!tweets.length) {
        throw new Error(
          "No se encontraron tweets. El usuario puede no existir, ser privado o el proxy falló."
        );
      }

      stats = computeStats(tweets);
      writeCache(handle, { tweets, stats });
      setStatus(`Mostrando ${tweets.length} tweets recientes.`);
    }

    render(tweets, stats);
    localStorage.setItem("x-activity:last-handle", handle);
  } catch (err) {
    console.error(err);
    setStatus(
      "Error: " + (err.message || "no se pudo obtener la información."),
      true
    );
  } finally {
    btn.disabled = false;
  }
}

document.getElementById("search-form").addEventListener("submit", e => {
  e.preventDefault();
  const raw = document.getElementById("username-input").value;
  const handle = sanitizeHandle(raw);

  if (!handle) {
    setStatus("Introduce un nombre de usuario válido.", true);
    return;
  }

  document.getElementById("username-input").value = handle;
  history.replaceState(null, "", "?u=" + encodeURIComponent(handle));
  search(handle);
});

// Cargar automáticamente si viene en la URL o fue el último buscado
window.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get("u");
  const last = localStorage.getItem("x-activity:last-handle");
  const initial = sanitizeHandle(fromUrl || last || "");

  if (initial) {
    document.getElementById("username-input").value = initial;
    search(initial);
  }
});