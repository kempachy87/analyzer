<?php
require __DIR__ . '/config.php';
require __DIR__ . '/Cache.php';
require __DIR__ . '/TwitterScraper.php';
require __DIR__ . '/StatsService.php';

$username = $_GET['user'] ?? '';
$service  = new StatsService();
$data     = $username ? $service->getData($username) : null;
$stats    = $data ? $service->buildStats($data['username'], $data['tweets']) : null;
?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= $username ? '@'.htmlspecialchars($username).' — ' : '' ?>Dashboard</title>
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css" rel="stylesheet">
<style>body { background: #f5f8fa; }</style>
</head>
<body>
<nav class="navbar navbar-dark bg-primary mb-4">
  <div class="container">
    <a class="navbar-brand" href="index.php"><i class="bi bi-bar-chart-line"></i> <?= APP_NAME ?></a>
    <?php if ($username): ?>
    <div class="d-flex gap-2">
      <button class="btn btn-sm btn-light" onclick="window.print()">
        <i class="bi bi-printer"></i> Imprimir / PDF
      </button>
      <a href="report.php?user=<?= urlencode($username) ?>&format=csv"
         class="btn btn-sm btn-light"><i class="bi bi-filetype-csv"></i> CSV</a>
    </div>
    <?php endif; ?>
  </div>
</nav>

<div class="container pb-5">
<?php if (!$stats): ?>
  <div class="alert alert-warning">
    Usuario no analizado. <a href="index.php" class="alert-link">Volver al inicio</a>
  </div>
<?php else: ?>
  <div class="d-flex justify-content-between align-items-center mb-4">
    <div>
      <h2 class="mb-0">@<?= htmlspecialchars($stats['username']) ?></h2>
      <p class="text-muted mb-0 small">
        Último análisis: <?= htmlspecialchars($data['fetched_at'] ?? '-') ?>
        (<?= $stats['summary']['total_tweets'] ?> tweets encontrados)
      </p>
    </div>
    <div>
      <label class="form-label small mb-1">Ventana de días</label>
      <select class="form-select form-select-sm" id="daysSelect">
        <option value="7">7 días</option>
        <option value="30" selected>30 días</option>
        <option value="90">90 días</option>
        <option value="365">Todos</option>
      </select>
    </div>
  </div>

  <div class="row g-3 mb-4">
    <?php
    $cards = [
        ['Tweets', $stats['summary']['total_tweets'], 'primary'],
        ['Likes', $stats['summary']['total_likes'], 'primary'],
        ['Retweets', $stats['summary']['total_retweets'], 'primary'],
        ['Replies', $stats['summary']['total_replies'], 'primary'],
        ['Quotes', $stats['summary']['total_quotes'], 'primary'],
        ['Reacciones', $stats['summary']['total_reactions'], 'success'],
    ];
    foreach ($cards as [$label, $value, $color]):
    ?>
      <div class="col-md-2 col-6">
        <div class="card text-center shadow-sm">
          <div class="card-body">
            <div class="fs-4 fw-bold text-<?= $color ?>"><?= number_format($value) ?></div>
            <div class="small text-muted"><?= $label ?></div>
          </div>
        </div>
      </div>
    <?php endforeach; ?>
  </div>

  <div class="card shadow-sm mb-4">
    <div class="card-body">
      <h5><i class="bi bi-graph-up"></i> Actividad diaria</h5>
      <div style="height: 380px;"><canvas id="dailyChart"></canvas></div>
    </div>
  </div>

  <div class="card shadow-sm">
    <div class="card-body">
      <h5><i class="bi bi-list-ul"></i> Publicaciones recientes</h5>
      <div class="table-responsive">
        <table class="table table-sm table-hover align-middle">
          <thead><tr>
            <th>Fecha</th><th>Texto</th>
            <th class="text-end">Likes</th>
            <th class="text-end">RT</th>
            <th class="text-end">Replies</th>
            <th class="text-end">Quotes</th>
          </tr></thead>
          <tbody id="recentTweets"></tbody>
        </table>
      </div>
    </div>
  </div>
<?php endif; ?>
</div>

<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<script>
<?php if ($stats): ?>
const USERNAME = <?= json_encode($stats['username']) ?>;
let chart = null;

async function loadStats(days) {
  const res = await fetch('api.php?action=stats&user=' + encodeURIComponent(USERNAME));
  const json = await res.json();
  if (!json.success) { console.error(json.message); return; }
  const stats = json.stats;

  // Filtrar por ventana de días
  const now = new Date();
  const cutoff = new Date(now.getTime() - days * 86400000);
  const daily = stats.daily.filter(d => new Date(d.stat_date) >= cutoff);

  const labels        = daily.map(d => d.stat_date);
  const tweetsData    = daily.map(d => +d.tweet_count);
  const reactionsData = daily.map(d => +d.total_reactions);
  const likesData     = daily.map(d => +d.total_likes);
  const rtData        = daily.map(d => +d.total_retweets);

  if (chart) chart.destroy();
  chart = new Chart(document.getElementById('dailyChart'), {
    type: 'line',
    data: { labels, datasets: [
      { label: 'Tweets', data: tweetsData, borderColor: '#1DA1F2',
        backgroundColor: 'rgba(29,161,242,0.1)', tension: 0.3, yAxisID: 'y' },
      { label: 'Reacciones totales', data: reactionsData, borderColor: '#28a745',
        backgroundColor: 'rgba(40,167,69,0.1)', tension: 0.3, yAxisID: 'y1' },
      { label: 'Likes', data: likesData, borderColor: '#ffc107',
        backgroundColor: 'rgba(255,193,7,0.1)', tension: 0.3, yAxisID: 'y1', hidden: true },
      { label: 'Retweets', data: rtData, borderColor: '#dc3545',
        backgroundColor: 'rgba(220,53,69,0.1)', tension: 0.3, yAxisID: 'y1', hidden: true },
    ]},
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        y:  { type: 'linear', position: 'left',  title: { display: true, text: 'Tweets' } },
        y1: { type: 'linear', position: 'right', title: { display: true, text: 'Reacciones' },
              grid: { drawOnChartArea: false } },
      }
    }
  });

  document.getElementById('recentTweets').innerHTML = stats.recent.map(t => `
    <tr>
      <td class="text-nowrap small">${t.posted_at || ''}</td>
      <td class="small">${escapeHtml((t.text || '').slice(0, 120))}</td>
      <td class="text-end">${numberFormat(t.like_count)}</td>
      <td class="text-end">${numberFormat(t.retweet_count)}</td>
      <td class="text-end">${numberFormat(t.reply_count)}</td>
      <td class="text-end">${numberFormat(t.quote_count)}</td>
    </tr>`).join('');
}
function numberFormat(n) { return new Intl.NumberFormat().format(n || 0); }
function escapeHtml(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

document.getElementById('daysSelect').addEventListener('change', e => loadStats(e.target.value));
loadStats(30);
<?php endif; ?>
</script>
</body>
</html>