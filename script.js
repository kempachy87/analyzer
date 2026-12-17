/* ------------------------------------------------------------------
 *  CONFIGURACIÓN
 * ------------------------------------------------------------------ */
const WORKER_URL = "https://x-analyzer-proxy.rainelestrada87.workers.dev";

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"
];

/* ------------------------------------------------------------------
 *  Utilidades 
 * ------------------------------------------------------------------ */
function escapeHtml(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({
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
      throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    }
    if (!data.tweets || data.tweets.length === 0) {
      throw new Error("No se encontraron tweets para este usuario.");
    }

    render(data);
    setStatus(`Mostrando actividad de ${data.tweets.length} posts.`);
    localStorage.setItem("x-activity:last-handle", handle);
  } catch (err) {
    console.error(err);
    setStatus("Error: " + (err.message || "desconocido"), true);
  } finally {
    btn.disabled = false;
  }
}

/* ------------------------------------------------------------------
 *  Cálculo: posts por día del mes de referencia
 * ------------------------------------------------------------------ */

function getMonthData(tweets) {
  const maxTs = tweets.reduce((m, t) => Math.max(m, t.timestamp || 0), 0);
  if (!maxTs) return null;

  const ref = new Date(maxTs);
  const year = ref.getUTCFullYear();
  const month = ref.getUTCMonth(); // 0-11
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

  const dayCounts = new Map();
  for (const t of tweets) {
    if (!t.created_at) continue;
    const d = new Date(t.created_at);
    if (d.getUTCFullYear() === year && d.getUTCMonth() === month) {
      const day = d.getUTCDate();
      dayCounts.set(day, (dayCounts.get(day) || 0) + 1);
    }
  }

  const days = [];
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({ day: i, count: dayCounts.get(i) || 0 });
  }

  return { year, month, monthName: MONTH_NAMES[month], days, daysInMonth };
}

function shouldShowDay(day, daysInMonth) {
  if (day === 1) return true;
  if (day === daysInMonth) return true;
  if (day % 5 === 0 && day < daysInMonth - 1) return true;
  return false;
}

/* ------------------------------------------------------------------
 *  Render
 * ------------------------------------------------------------------ */
function render(data) {
  document.getElementById("results").hidden = false;
  const { stats, tweets, source, user, username } = data;

  /* ---------- Source info ---------- */
  const parts = [];
  if (source === "nitter") parts.push("⚠️ Datos desde Nitter (respaldo)");
  else if (source === "fxtwitter") parts.push("Fuente: FxTwitter API");
  else parts.push("Fuente: " + source);
  parts.push("@" + (user?.screen_name || username));
  document.getElementById("source-info").textContent = parts.join(" · ");

  /* ---------- KPI: seguidores ---------- */
  document.getElementById("kpi-followers").textContent =
    stats.followers > 0 ? formatNumber(stats.followers) : "—";
  document.getElementById("kpi-handle").textContent =
    "@" + (user?.screen_name || username);

  const avatarEl = document.getElementById("kpi-avatar");
  if (user?.avatar) {
    avatarEl.innerHTML = `<img src="${escapeHtml(user.avatar)}" alt="">`;
    const img = avatarEl.querySelector("img");
    img.onerror = function () {
      this.parentElement.textContent = "👥";
    };
  } else {
    avatarEl.textContent = "👥";
  }

  /* ---------- KPI: otros ---------- */
  document.getElementById("kpi-total").textContent =
    formatNumber(stats.total_tweets);

  document.getElementById("kpi-freq").textContent =
    stats.posting_frequency_per_day !== null
      ? stats.posting_frequency_per_day + "/día"
      : "—";

  /* ---------- Month chart ---------- */
  const monthData = getMonthData(tweets);
  const monthContainer = document.getElementById("month-container");
  const monthTitle = document.getElementById("month-title");

  if (!monthData) {
    monthTitle.textContent = "Posts por día";
    monthContainer.innerHTML = `<p class="empty">Sin datos de fechas</p>`;
    document.getElementById("kpi-day").textContent = "—";
    document.getElementById("kpi-day-count").textContent = "sin datos";
  } else {
    monthTitle.textContent = `Posts por día · ${monthData.monthName} ${monthData.year}`;

    const maxCount = Math.max(...monthData.days.map((d) => d.count), 1);

    const barsHtml = monthData.days
      .map((d) => {
        const pct = (d.count / maxCount) * 100;
        const tip = `${d.day} de ${monthData.monthName} · ${d.count} post${d.count === 1 ? "" : "s"}`;
        return `<div class="month-col ${d.count === 0 ? "empty" : ""}" title="${tip}">
          <div class="month-fill" style="height:${Math.max(3, pct)}%"></div>
        </div>`;
      })
      .join("");

    const ticksHtml = monthData.days
      .map((d) => {
        const show = shouldShowDay(d.day, monthData.daysInMonth);
        return `<span>${show ? d.day : ""}</span>`;
      })
      .join("");

    monthContainer.style.setProperty("--days", monthData.daysInMonth);
    monthContainer.innerHTML = `
      <div class="month-bars">${barsHtml}</div>
      <div class="month-ticks">${ticksHtml}</div>
    `;

    /* ---------- KPI: día más activo (del mes) ---------- */
    let mostActive = { day: 0, count: 0 };
    for (const d of monthData.days) {
      if (d.count > mostActive.count) mostActive = d;
    }
    if (mostActive.count > 0) {
      document.getElementById("kpi-day").textContent =
        `${mostActive.day}/${monthData.month + 1}`;
      document.getElementById("kpi-day-count").textContent =
        `${mostActive.count} post${mostActive.count === 1 ? "" : "s"}`;
    } else {
      document.getElementById("kpi-day").textContent = "—";
      document.getElementById("kpi-day-count").textContent = "sin datos";
    }
  }

  /* ---------- Weekday ---------- */
  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  for (const t of tweets) {
    if (!t.created_at) continue;
    weekdayCounts[(new Date(t.created_at).getUTCDay() + 6) % 7]++;
  }
  const maxWd = Math.max(...weekdayCounts, 1);
  const dayNames = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  document.getElementById("weekday-bars").innerHTML = weekdayCounts
    .map((c, i) => {
      const pct = (c / maxWd) * 100;
      return `<div class="wd-row">
        <span class="wd-label">${dayNames[i]}</span>
        <div class="wd-bar-wrap"><div class="wd-bar" style="width:${pct}%"></div></div>
        <span class="wd-value">${c}</span>
      </div>`;
    })
    .join("");

  /* ---------- Media split ---------- */
  const total = tweets.length || 1;
  const mediaCount = tweets.filter((t) => t.has_media).length;
  const mediaPct = (mediaCount / total) * 100;
  const textCount = total - mediaCount;
  const textPct = 100 - mediaPct;

  document.getElementById("media-split").innerHTML = `
    <div class="media-row">
      <div class="media-head">
        <strong>🖼️ Con media</strong>
        <span>${mediaCount} · ${mediaPct.toFixed(0)}%</span>
      </div>
      <div class="media-bar-wrap">
        <div class="media-bar media-bar-media" style="width:${mediaPct}%"></div>
      </div>
    </div>
    <div class="media-row">
      <div class="media-head">
        <strong>📝 Solo texto</strong>
        <span>${textCount} · ${textPct.toFixed(0)}%</span>
      </div>
      <div class="media-bar-wrap">
        <div class="media-bar media-bar-text" style="width:${textPct}%"></div>
      </div>
    </div>
  `;

  /* ---------- Hashtags ---------- */
  const hashtags = stats.top_hashtags || [];
  const hc = document.getElementById("hashtags-cloud");
  if (hashtags.length === 0) {
    hc.innerHTML = `<p class="empty">Sin hashtags en estos posts</p>`;
  } else {
    const max = hashtags[0][1] || 1;
    hc.innerHTML = hashtags
      .map(([tag, count]) => {
        const weight = 0.85 + (count / max) * 0.75;
        return `<span class="hashtag-pill" style="font-size:${weight.toFixed(2)}rem">#${escapeHtml(tag)}<em>${count}</em></span>`;
      })
      .join("");
  }

  /* ---------- Últimos 5 posts ---------- */
  const container = document.getElementById("tweets-container");
  container.innerHTML = tweets
    .slice(0, 5)
    .map((t) => {
      const meta = [];
      meta.push(
        `<span>📅 ${t.created_at ? new Date(t.created_at).toLocaleString("es-ES") : ""}</span>`
      );
      if (t.has_media) meta.push(`<span>🖼️ media</span>`);
      if (t.link) {
        meta.push(
          `<a href="${escapeHtml(t.link)}" target="_blank" rel="noopener">Ver en X ↗</a>`
        );
      }
      return `<article class="tweet-card">
        <p class="tweet-text">${escapeHtml(t.text || "(sin texto)")}</p>
        <div class="tweet-meta">${meta.join("")}</div>
      </article>`;
    })
    .join("");
}

/* ------------------------------------------------------------------
 *  Eventos
 * ------------------------------------------------------------------ */
document.getElementById("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const handle = sanitizeHandle(document.getElementById("username-input").value);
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
  const initial = sanitizeHandle(
    params.get("u") || localStorage.getItem("x-activity:last-handle") || ""
  );
  if (initial) {
    document.getElementById("username-input").value = initial;
    search(initial);
  }
});
