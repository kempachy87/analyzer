/* ------------------------------------------------------------------
 *  CONFIGURACIÓN — cambia esto por la URL de tu Worker de Cloudflare
 * ------------------------------------------------------------------ */
const WORKER_URL = "https://x-analyzer-proxy.rainelestrada87.workers.dev/";

/* ------------------------------------------------------------------ */

let timelineChart = null;
let hashtagChart = null;

function escapeHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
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

async function search(handle) {
  const btn = document.getElementById("search-btn");
  btn.disabled = true;
  setStatus(`Buscando @${handle}…`);
  document.getElementById("results").hidden = true;

  try {
    const url =
      `${WORKER_URL}/api/tweets?username=${encodeURIComponent(handle)}`;

    const res = await fetch(url);
    const data = await res.json().catch(() => null);

    if (!res.ok || !data) {
      const msg =
        data?.message ||
        data?.error ||
        `HTTP ${res.status}`;
      throw new Error(msg);
    }

    if (!data.tweets || data.tweets.length === 0) {
      throw new Error(
        "No se encontraron tweets. El usuario puede no existir, ser privado, o ambas fuentes fallaron."
      );
    }

    render(data);
    setStatus(`Mostrando ${data.tweets.length} tweets recientes.`);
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

function render(data) {
  document.getElementById("results").hidden = false;

  const { stats, tweets, source, user } = data;

  // Aviso de fuente
  const sourceEl = document.getElementById("source-info");
  if (source === "nitter" || !stats.has_engagement_data) {
    sourceEl.textContent =
      "⚠️ Datos obtenidos desde Nitter (respaldo). Likes, retweets y engagement no están disponibles; el resto de estadísticas sí.";
  } else {
    sourceEl.textContent = "Fuente: endpoint público de X (Syndication).";
  }

  // Tarjetas
  document.getElementById("total-tweets").textContent = stats.total_tweets;
  document.getElementById("avg-likes").textContent = stats.has_engagement_data
    ? stats.avg_likes
    : "—";
  document.getElementById("avg-retweets").textContent = stats.has_engagement_data
    ? stats.avg_retweets
    : "—";
  document.getElementById("engagement-rate").textContent = stats.has_engagement_data
    ? stats.engagement_rate + "%"
    : "—";
  document.getElementById("posting-freq").textContent =
    stats.posting_frequency_per_day + " / día";
  document.getElementById("followers").textContent =
    stats.followers ? stats.followers.toLocaleString() : "—";

  // Gráfico de evolución
  const ordered = [...tweets].reverse();
  const labels = ordered.map((t) =>
    t.created_at ? new Date(t.created_at).toLocaleDateString() : ""
  );
  const likesData = ordered.map((t) => t.likes || 0);
  const retweetsData = ordered.map((t) => t.retweets || 0);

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
            data: likesData,
            borderColor: "#1da1f2",
            tension: 0.2,
          },
          {
            label: "Retweets",
            data: retweetsData,
            borderColor: "#17bf63",
            tension: 0.2,
          },
        ],
      },
      options: { responsive: true, maintainAspectRatio: false },
    }
  );

  // Gráfico de hashtags
  const hashtags = stats.top_hashtags || [];
  if (hashtagChart) hashtagChart.destroy();
  hashtagChart = new Chart(
    document.getElementById("hashtagChart"),
    {
      type: "bar",
      data: {
        labels: hashtags.map((h) => "#" + h[0]),
        datasets: [
          {
            label: "Frecuencia",
            data: hashtags.map((h) => h[1]),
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

  // Lista de tweets
  const container = document.getElementById("tweets-container");
  container.innerHTML = tweets
    .slice(0, 30)
    .map(
      (t) => `
        <div class="tweet-card">
          <p class="tweet-text">${escapeHtml(t.text)}</p>
          <div class="tweet-meta">
            ${stats.has_engagement_data ? `<span>❤️ ${t.likes}</span>` : ""}
            ${stats.has_engagement_data ? `<span>🔁 ${t.retweets}</span>` : ""}
            ${stats.has_engagement_data ? `<span>💬 ${t.replies}</span>` : ""}
            <span>📅 ${
              t.created_at
                ? new Date(t.created_at).toLocaleString()
                : ""
            }</span>
            ${t.link ? `<a href="${t.link}" target="_blank" rel="noopener">Ver en X ↗</a>` : ""}
          </div>
        </div>
      `
    )
    .join("");
}

/* ------------------------------------------------------------------ */
/* Eventos                                                             */
/* ------------------------------------------------------------------ */

document.getElementById("search-form").addEventListener("submit", (e) => {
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
