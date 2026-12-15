<?php
require __DIR__ . '/config.php';
require __DIR__ . '/Cache.php';
require __DIR__ . '/TwitterScraper.php';
require __DIR__ . '/StatsService.php';

$username = $_GET['user']   ?? '';
$format   = $_GET['format'] ?? 'html';
$service  = new StatsService();
$data     = $username ? $service->getData($username) : null;

if (!$data) {
    http_response_code(404);
    exit('Usuario no analizado.');
}
$stats = $service->buildStats($data['username'], $data['tweets']);

// Exportación CSV
if ($format === 'csv') {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="reporte_' . $stats['username'] . '.csv"');
    $out = fopen('php://output', 'w');
    fputcsv($out, ['Fecha', 'Tweets', 'Likes', 'Retweets', 'Replies', 'Quotes', 'Reacciones totales']);
    foreach ($stats['daily'] as $d) {
        fputcsv($out, [
            $d['stat_date'], $d['tweet_count'], $d['total_likes'],
            $d['total_retweets'], $d['total_replies'],
            $d['total_quotes'], $d['total_reactions'],
        ]);
    }
    fclose($out);
    exit;
}

// Vista HTML imprimible
$s = $stats['summary'];
?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Reporte @<?= htmlspecialchars($stats['username']) ?></title>
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
<style>
body { padding: 2rem; font-size: 13px; }
h1 { color: #1DA1F2; }
h2 { color: #1DA1F2; border-bottom: 2px solid #1DA1F2; padding-bottom: 4px; margin-top: 2rem; }
.summary { display: grid; grid-template-columns: repeat(6, 1fr); gap: 10px; margin: 20px 0; }
.card-stat { border: 1px solid #ddd; padding: 10px; text-align: center; border-radius: 6px; }
.card-stat .value { font-size: 20px; font-weight: bold; color: #1DA1F2; }
.card-stat .label { font-size: 10px; color: #666; text-transform: uppercase; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
th { background: #1DA1F2; color: white; }
@media print {
  .no-print { display: none; }
  body { padding: 0; }
}
</style>
</head>
<body>
<div class="no-print mb-3">
  <button class="btn btn-primary" onclick="window.print()">🖨️ Imprimir / Guardar como PDF</button>
  <a href="report.php?user=<?= urlencode($stats['username']) ?>&format=csv"
     class="btn btn-success">⬇️ Descargar CSV</a>
  <a href="dashboard.php?user=<?= urlencode($stats['username']) ?>"
     class="btn btn-outline-secondary">← Volver al dashboard</a>
</div>

<h1>Reporte de @<?= htmlspecialchars($stats['username']) ?></h1>
<p class="text-muted">Generado el <?= date('Y-m-d H:i:s') ?>
  · Período: <?= htmlspecialchars($s['first_tweet'] ?? '-') ?> → <?= htmlspecialchars($s['last_tweet'] ?? '-') ?></p>

<div class="summary">
  <div class="card-stat"><div class="value"><?= number_format($s['total_tweets']) ?></div><div class="label">Tweets</div></div>
  <div class="card-stat"><div class="value"><?= number_format($s['total_likes']) ?></div><div class="label">Likes</div></div>
  <div class="card-stat"><div class="value"><?= number_format($s['total_retweets']) ?></div><div class="label">Retweets</div></div>
  <div class="card-stat"><div class="value"><?= number_format($s['total_replies']) ?></div><div class="label">Replies</div></div>
  <div class="card-stat"><div class="value"><?= number_format($s['total_quotes']) ?></div><div class="label">Quotes</div></div>
  <div class="card-stat"><div class="value"><?= number_format($s['total_reactions']) ?></div><div class="label">Reacciones</div></div>
</div>

<h2>Actividad diaria</h2>
<table>
  <thead><tr>
    <th>Fecha</th><th>Tweets</th><th>Likes</th><th>Retweets</th>
    <th>Replies</th><th>Quotes</th><th>Reacciones</th>
  </tr></thead>
  <tbody>
  <?php foreach ($stats['daily'] as $d): ?>
    <tr>
      <td><?= htmlspecialchars($d['stat_date']) ?></td>
      <td><?= $d['tweet_count'] ?></td>
      <td><?= number_format($d['total_likes']) ?></td>
      <td><?= number_format($d['total_retweets']) ?></td>
      <td><?= number_format($d['total_replies']) ?></td>
      <td><?= number_format($d['total_quotes']) ?></td>
      <td><strong><?= number_format($d['total_reactions']) ?></strong></td>
    </tr>
  <?php endforeach; ?>
  </tbody>
</table>

<h2>Últimas publicaciones</h2>
<table>
  <thead><tr>
    <th>Fecha</th><th>Texto</th>
    <th>Likes</th><th>RT</th><th>Replies</th><th>Quotes</th>
  </tr></thead>
  <tbody>
  <?php foreach ($stats['recent'] as $t): ?>
    <tr>
      <td class="text-nowrap"><?= htmlspecialchars($t['posted_at'] ?? '') ?></td>
      <td><?= htmlspecialchars(mb_substr($t['text'] ?? '', 0, 120)) ?></td>
      <td><?= number_format($t['like_count']) ?></td>
      <td><?= number_format($t['retweet_count']) ?></td>
      <td><?= number_format($t['reply_count']) ?></td>
      <td><?= number_format($t['quote_count']) ?></td>
    </tr>
  <?php endforeach; ?>
  </tbody>
</table>
</body>
</html>