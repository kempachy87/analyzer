<?php
require __DIR__ . '/config.php';
require __DIR__ . '/Cache.php';
require __DIR__ . '/TwitterScraper.php';
require __DIR__ . '/StatsService.php';

$service = new StatsService();
$users   = $service->listUsers();
?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title><?= APP_NAME ?> — Análisis gratuito de X</title>
<link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css" rel="stylesheet">
<style>
body { background: #f5f8fa; }
.hero { background: linear-gradient(135deg, #1DA1F2, #0d8bd9); color: white;
        padding: 2.5rem 0; border-radius: 0 0 24px 24px; }
</style>
</head>
<body>
<div class="hero mb-4">
  <div class="container text-center">
    <h1 class="display-5 fw-bold"><i class="bi bi-bar-chart-line"></i> <?= APP_NAME ?></h1>
    <p class="lead mb-0">Análisis estadístico gratuito de usuarios de X</p>
  </div>
</div>

<div class="container pb-5">
  <div class="row justify-content-center">
    <div class="col-lg-8">
      <div class="card shadow-sm mb-4">
        <div class="card-body p-4">
          <h4 class="card-title"><i class="bi bi-search"></i> Analizar usuario</h4>
          <p class="text-muted small">Introduce el nombre de usuario (sin @). El análisis se hace de forma pública y sin API de pago.</p>
          <form id="analyzeForm" class="row g-2">
            <div class="col-md-9">
              <div class="input-group input-group-lg">
                <span class="input-group-text">@</span>
                <input type="text" class="form-control" id="username"
                       placeholder="nombre_de_usuario" required pattern="[A-Za-z0-9_]{1,15}">
              </div>
            </div>
            <div class="col-md-3">
              <button type="submit" class="btn btn-primary btn-lg w-100" id="analyzeBtn">
                <i class="bi bi-play-circle"></i> Analizar
              </button>
            </div>
          </form>
          <div id="analyzeStatus" class="mt-3"></div>
        </div>
      </div>

      <?php if (!empty($users)): ?>
      <div class="card shadow-sm">
        <div class="card-body">
          <h5><i class="bi bi-clock-history"></i> Usuarios analizados</h5>
          <div class="table-responsive">
            <table class="table table-sm table-hover align-middle">
              <thead><tr><th>Usuario</th><th>Tweets</th><th>Reacciones</th><th>Último análisis</th><th></th></tr></thead>
              <tbody>
              <?php foreach ($users as $u): ?>
                <tr>
                  <td><strong>@<?= htmlspecialchars($u['username']) ?></strong></td>
                  <td><?= number_format($u['tweet_count']) ?></td>
                  <td><?= number_format($u['total_reactions']) ?></td>
                  <td class="text-muted small"><?= htmlspecialchars($u['fetched_at'] ?? '-') ?></td>
                  <td>
                    <a href="dashboard.php?user=<?= urlencode($u['username']) ?>"
                       class="btn btn-sm btn-outline-primary">
                      <i class="bi bi-graph-up"></i> Ver
                    </a>
                    <a href="report.php?user=<?= urlencode($u['username']) ?>"
                       target="_blank" class="btn btn-sm btn-outline-secondary">
                      <i class="bi bi-printer"></i>
                    </a>
                  </td>
                </tr>
              <?php endforeach; ?>
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <?php endif; ?>
    </div>
  </div>
</div>

<script>
document.getElementById('analyzeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('username').value.trim().replace(/^@/, '');
  if (!username) return;

  const btn = document.getElementById('analyzeBtn');
  const status = document.getElementById('analyzeStatus');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Analizando...';
  status.innerHTML = '<div class="alert alert-info">Obteniendo datos públicos de @' + username + '...</div>';

  try {
    const res = await fetch('api.php?action=analyze', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username})
    });
    const data = await res.json();
    if (data.success) {
      status.innerHTML = '<div class="alert alert-success">'
        + data.message + ' (' + data.tweets_found + ' publicaciones). '
        + '<a href="dashboard.php?user=' + encodeURIComponent(username)
        + '" class="alert-link">Ver dashboard</a></div>';
    } else {
      status.innerHTML = '<div class="alert alert-danger">'
        + (data.message || 'Error desconocido') + '</div>';
    }
  } catch (err) {
    status.innerHTML = '<div class="alert alert-danger">Error de conexión: ' + err.message + '</div>';
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="bi bi-play-circle"></i> Analizar';
  }
});
</script>
</body>
</html>