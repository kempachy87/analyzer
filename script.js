/* ------------------------------------------------------------------
 *  CONFIGURACIÓN
 * ------------------------------------------------------------------ */
const WORKER_URL = "https://x-analyzer-proxy.rainelestrada87.workers.dev";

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
 *  Cálculos
 * ------------------------------------------------------------------ */
function buildDailyMap(tweets) {
  const map = new Map();
  for (const t of tweets) {
    if (!t.created_at) continue;
    const day = t.created_at.slice(0, 10);
    map.set(day, (map.get(day) || 0) + 1);
  }
  return map;
}

function getHeatmapCells(tweets, daysBack = 30) {
  const map = buildDailyMap(tweets);
  const maxTs = tweets.reduce((m, t) => Math.max(m, t.timestamp || 0), 0);
  const endDate = new Date(maxTs);
  const cells = [];
  let maxCount = 0;

  for (let i = daysBack - 1; i >= 0; i--) {
    const d = new Date(endDate.getTime() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    const count = map.get(key) || 0;
    maxCount = Math.max(maxCount, count);
    cells.push({ date: d, key, count });
  }
  return { cells, maxCount };
}

function levelFor(count, maxCount) {
  if (count <= 0 || maxCount <= 0) return 0;
  const r = count / maxCount;
  if (r >= 1) return 4;
  if (r >= 0.7) return 3;
  if (r >= 0.4) return 2;
  return 1;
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
    avatarEl.querySelector("img").onerror = function () {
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

  /* ---------- Heatmap ---------- */
  const { cells, maxCount } = getHeatmapCells(tweets, 30);
  document.getElementById("heatmap").innerHTML = cells
    .map((c) => {
      const lv = levelFor(c.count, maxCount);
      const title = `${c.key} · ${c.count} post${c.count === 1 ? "" : "s"}`;
      return `<div class="hm-cell level-${lv}" title="${title}">${c.date.getUTCDate()}</div>`;
    })
    .join("");

  /* ---------- KPI: día más activo ---------- */
  let bestDay = null;
  for (const c of cells) {
    if (!bestDay || c.count > bestDay.count) bestDay = c;
  }
  if (bestDay && bestDay.count > 0) {
    document.getElementById("kpi-day").textContent =
      `${bestDay.date.getUTCDate()}/${bestDay.date.getUTCMonth() + 1}`;
    document.getElementById("kpi-day-count").textContent =
      `${bestDay.count} post${bestDay.count === 1 ? "" : "s"}`;
  } else {
    document.getElementById("kpi-day").textContent = "—";
    document.getElementById("kpi-day-count").textContent = "sin datos";
  }

  /* ---------- Hours strip ---------- */
  const hourCounts = new Array(24).fill(0);
  for (const t of tweets) {
    if (!t.created_at) continue;
    hourCounts[new Date(t.created_at).getUTCHours()]++;
  }
  const maxHour = Math.max(...hourCounts, 1);

  const hourBars = hourCounts
    .map((c, h) => {
      const pct = (c / maxHour) * 100;
      const tip = `${String(h).padStart(2, "0")}:00 UTC · ${c} post${c === 1 ? "" : "s"}`;
      return `<div class="hour-col" title="${tip}">
        <div class="hour-fill" style="height:${Math.max(3, pct)}%"></div>
      </div>`;
    })
    .join("");

  const tickMarks = [0, 6, 12, 18, 23];
  const hourTicks = hourCounts
    .map((_, h) => `<span>${tickMarks.includes(h) ? h : ""}</span>`)
    .join("");

  document.getElementById("hours-container").innerHTML = `
    <div class="hours-bars">${hourBars}</div>
    <div class="hours-ticks">${hourTicks}</div>
  `;

  /* ---------- KPI: hora más activa ---------- */
  let bestH = 0, bestHC = 0;
  hourCounts.forEach((c, h) => {
    if (c > bestHC) { bestHC = c; bestH = h; }
  });
  document.getElementById("kpi-hour").textContent =
    bestHC > 0 ? `${String(bestH).padStart(2, "0")}:00` : "—";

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
