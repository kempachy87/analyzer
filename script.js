/* ------------------------------------------------------------------
 *  CONFIGURACIÓN — URL real de tu Worker de Cloudflare
 * ------------------------------------------------------------------ */
const WORKER_URL = "https://x-analyzer-proxy.rainelestrada87.workers.dev";

/* ------------------------------------------------------------------
 *  Estado de los gráficos
 * ------------------------------------------------------------------ */
let dailyChart = null;
let weekdayChart = null;
let hourChart = null;
let hashtagChart = null;
let mediaChart = null;

/* ------------------------------------------------------------------
 *  Utilidades
 * ------------------------------------------------------------------ */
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

function formatNumber(n) {
  if (n === null || n === undefined || isNaN(n)) return "—";
  return Number(n).toLocaleString("es-ES");
}

/* ------------------------------------------------------------------
 *  Búsqueda
 * ------------------------------------------------------------------ */
async function search(handle) {
  const btn = document.getElementById("search-btn");
  btn.disabled = true;
  setStatus(`Buscando @${handle}…`);
  document.getElementById("results").hidden = true;

  try {
    const url = `${WORKER_URL}/api/tweets?username=${encodeURIComponent(handle)}`;
    const res = await fetch(url);
    const data = await res.json().catch(() => null);

    if (!res.ok || !data) {
      const msg = data?.message || data?.error || `HTTP ${res.status}`;
      throw new Error(msg);
    }

    if (!data.tweets || data.tweets.length === 0) {
      throw new Error(
        "No se encontraron tweets. El usuario puede no existir, ser privado, o ambas fuentes fallaron."
      );
    }

    render(data);
    setStatus(`Mostrando actividad de ${data.tweets.length} posts.`);
    localStorage.setItem("x-activity:last-handle", handle);
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || "no se pudo obtener la información."), true);
  } finally {
    btn.disabled = false;
  }
}

/* ------------------------------------------------------------------
 *  Cálculo de series para las gráficas
 * ------------------------------------------------------------------ */

function buildDailySeries(tweets, daysBack = 30) {
  const dailyMap = new Map();
  for (const t of tweets) {
    if (!t.created_at) continue;
    const day = t.created_at.slice(0, 10); // UTC
    dailyMap.set(day, (dailyMap.get(day) || 0) + 1);
  }

  const maxTs = tweets.reduce((m, t) => Math.max(m, t.timestamp || 0), 0);
  if (!maxTs) return { labels: [], data: [] };

  const endDate = new Date(maxTs);
  const labels = [];
  const data = [];

  for (let i = daysBack - 1; i >= 0; i--) {
    const d = new Date(endDate.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    labels.push(`${d.getUTCDate()}/${d.getUTCMonth() + 1}`);
    data.push(dailyMap.get(key) || 0);
  }

  return { labels, data };
}

function buildWeekdaySeries(tweets) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const t of tweets) {
    if (!t.created_at) continue;
    const d = new Date(t.created_at);
    const idx = (d.getUTCDay() + 6) % 7; // 0=Lunes … 6=Domingo
    counts[idx]++;
  }
  return {
    labels: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
    data: counts,
  };
}

function buildHourSeries(tweets) {
  const counts = new Array(24).fill(0);
  for (const t of tweets) {
    if (!t.created_at) continue;
    counts[new Date(t.created_at).getUTCHours()]++;
  }
  return {
    labels: Array.from({ length: 24 }, (_, i) => `${i}`),
    data: counts,
  };
}

function buildMediaSplit(tweets) {
  let media = 0, text = 0;
  for (const t of tweets) {
    if (t.has_media) media++;
    else text++;
  }
  return { media, text };
}

/* ------------------------------------------------------------------
 *  Render
 * ------------------------------------------------------------------ */
function render(data) {
  document.getElementById("results").hidden = false;

  const { stats, tweets, source, user } = data;

  /* ---------- Aviso de fuente ---------- */
  const sourceEl = document.getElementById("source-info");
  const info = [];
  if (source === "nitter") {
    info.push("⚠️ Datos obtenidos desde Nitter (respaldo)");
  } else if (source === "fxtwitter") {
    info.push("Fuente: FxTwitter API");
  } else {
    info.push("Fuente: " + source);
  }
  if (user?.screen_name) {
    info.push(`@${user.screen_name}`);
    if (user.followers > 0) {
      info.push(`${user.followers.toLocaleString("es-ES")} seguidores`);
    }
  }
  sourceEl.textContent = info.join(" · ");

  /* ---------- Series ---------- */
  const daily = buildDailySeries(tweets, 30);
  const weekday = buildWeekdaySeries(tweets);
  const hour = buildHourSeries(tweets);
  const mediaSplit = buildMediaSplit(tweets);

  /* ---------- Tarjetas ---------- */
  document.getElementById("total-tweets").textContent =
    formatNumber(stats.total_tweets);

  document.getElementById("posting-freq").textContent =
    stats.posting_frequency_per_day !== null
      ? stats.posting_frequency_per_day + " / día"
      : "—";

  let maxDay = 0, maxDayIdx = -1;
  daily.data.forEach((v, i) => {
    if (v > maxDay) { maxDay = v; maxDayIdx = i; }
  });
  document.getElementById("most-active-day").textContent =
    maxDayIdx >= 0 && maxDay > 0 ? daily.labels[maxDayIdx] : "—";

  let maxHour = 0, maxHourIdx = -1;
  hour.data.forEach((v, i) => {
    if (v > maxHour) { maxHour = v; maxHourIdx = i; }
  });
  document.getElementById("most-active-hour").textContent =
    maxHourIdx >= 0 && maxHour > 0
      ? `${String(maxHourIdx).padStart(2, "0")}:00`
      : "—";

  /* ---------- Gráfico: posts por día ---------- */
  if (dailyChart) dailyChart.destroy();
  dailyChart = new Chart(document.getElementById("dailyChart"), {
    type: "bar",
    data: {
      labels: daily.labels,
      datasets: [
        {
          label: "Posts",
          data: daily.data,
          backgroundColor: "#1da1f2",
          borderRadius: 4,
          maxBarThickness: 18,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => `Día ${items[0].label}`,
            label: (ctx) => `${ctx.parsed.y} post${ctx.parsed.y === 1 ? "" : "s"}`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
          title: { display: true, text: "Posts" },
        },
        x: {
          ticks: { maxTicksLimit: 10, maxRotation: 0, autoSkip: true },
        },
      },
    },
  });

  /* ---------- Gráfico: día de la semana ---------- */
  if (weekdayChart) weekdayChart.destroy();
  weekdayChart = new Chart(document.getElementById("weekdayChart"), {
    type: "bar",
    data: {
      labels: weekday.labels,
      datasets: [
        {
          label: "Posts",
          data: weekday.data,
          backgroundColor: "#17bf63",
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
          title: { display: true, text: "Posts" },
        },
      },
    },
  });

  /* ---------- Gráfico: hora del día ---------- */
  if (hourChart) hourChart.destroy();
  hourChart = new Chart(document.getElementById("hourChart"), {
    type: "bar",
    data: {
      labels: hour.labels,
      datasets: [
        {
          label: "Posts",
          data: hour.data,
          backgroundColor: "#f45d22",
          borderRadius: 3,
          maxBarThickness: 14,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        y: {
          beginAtZero: true,
          ticks: { precision: 0 },
          title: { display: true, text: "Posts" },
        },
        x: {
          ticks: { maxTicksLimit: 12, maxRotation: 0, autoSkip: true },
          title: { display: true, text: "Hora (UTC)" },
        },
      },
    },
  });

  /* ---------- Gráfico: top hashtags ---------- */
  const hashtags = stats.top_hashtags || [];
  if (hashtagChart) hashtagChart.destroy();

  if (hashtags.length === 0) {
    hashtagChart = new Chart(document.getElementById("hashtagChart"), {
      type: "bar",
      data: {
        labels: ["Sin hashtags en estos posts"],
        datasets: [{ label: "Frecuencia", data: [0], backgroundColor: "#ccc" }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: "y",
        plugins: { legend: { display: false } },
        scales: { x: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  } else {
    hashtagChart = new Chart(document.getElementById("hashtagChart"), {
      type: "bar",
      data: {
        labels: hashtags.map((h) => "#" + h[0]),
        datasets: [
          {
            label: "Frecuencia",
            data: hashtags.map((h) => h[1]),
            backgroundColor: "#6c5ce7",
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: "y",
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0 } },
        },
      },
    });
  }

  /* ---------- Gráfico: tipo de contenido ---------- */
  if (mediaChart) mediaChart.destroy();
  mediaChart = new Chart(document.getElementById("mediaChart"), {
    type: "doughnut",
    data: {
      labels: ["Con media", "Solo texto"],
      datasets: [
        {
          data: [mediaSplit.media, mediaSplit.text],
          backgroundColor: ["#1da1f2", "#aab8c2"],
          borderWidth: 2,
          borderColor: "#fff",
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom" },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const total = mediaSplit.media + mediaSplit.text || 1;
              const pct = ((ctx.parsed / total) * 100).toFixed(1);
              return `${ctx.label}: ${ctx.parsed} (${pct}%)`;
            },
          },
        },
      },
    },
  });

  /* ---------- Últimos 5 posts ---------- */
  const container = document.getElementById("tweets-container");
  container.innerHTML = tweets
    .slice(0, 5)
    .map((t) => {
      const meta = [];
      meta.push(
        `<span>📅 ${
          t.created_at ? new Date(t.created_at).toLocaleString("es-ES") : ""
        }</span>`
      );
      if (t.has_media) meta.push(`<span>🖼️ con media</span>`);
      if (t.link) {
        meta.push(
          `<a href="${t.link}" target="_blank" rel="noopener">Ver en X ↗</a>`
        );
      }
      return `
        <div class="tweet-card">
          <p class="tweet-text">${escapeHtml(t.text || "(sin texto)")}</p>
          <div class="tweet-meta">${meta.join("")}</div>
        </div>
      `;
    })
    .join("");
}

/* ------------------------------------------------------------------
 *  Eventos
 * ------------------------------------------------------------------ */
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
