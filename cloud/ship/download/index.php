<?php
declare(strict_types=1);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
$EXE = 'https://github.com/ASSISTIXTEAM/Beam-Agent/releases/latest/download/Beam-Agent-Setup.exe';
?><!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <title>Скачать Beam Agent для Windows</title>
  <meta name="description" content="Скачайте Beam Agent для Windows — десктопный AI‑агент ASSISTIX. Прямая загрузка установщика." />
  <link rel="icon" href="/assets/beam/favicon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="/assets/beam/marketing.css?v=0132" />
</head>
<body>
  <div class="m-shell">
    <nav class="m-nav" aria-label="Навигация">
      <a class="m-brand" href="/agent">
        <img src="/assets/beam/marketing/mark.svg" alt="" width="34" height="34" />
        Beam Agent
      </a>
      <div class="m-nav-links">
        <a class="hide-sm" href="/agent">О продукте</a>
        <a href="/">Открыть в браузере</a>
      </div>
    </nav>

    <header class="m-hero">
      <div class="m-copy">
        <p class="m-kicker">Windows · Latest</p>
        <h1 class="m-title">Beam <em>Agent</em></h1>
        <p class="m-lead">Агент на вашем ПК — быстрее, стабильнее и удобнее облачной вкладки.</p>
        <div class="m-cta">
          <a class="m-btn m-btn-primary" id="dl" href="<?= htmlspecialchars($EXE, ENT_QUOTES) ?>">
            Скачать для Windows
            <span class="m-btn-meta">Latest</span>
          </a>
          <a class="m-btn m-btn-ghost" href="/">Продолжить в браузере</a>
        </div>
      </div>

      <div class="m-visual" aria-hidden="true">
        <div class="m-visual-frame">
          <img src="/assets/beam/marketing/ui-hero.png" alt="" width="960" height="640" />
        </div>
        <div class="m-chrome">
          <div class="m-composer">
            <div class="m-chips">
              <span class="m-chip">☁ Облачная сессия</span>
              <span class="m-chip"><strong>Tide</strong> · Auto</span>
            </div>
            <p class="m-composer-ph">Опишите, что нужно сделать, / команды, @ файлы…</p>
            <div class="m-composer-row">
              <div class="m-composer-tools">
                <span class="m-dot">+</span>
                <span>Правки в проекте</span>
              </div>
              <span class="m-send" aria-hidden="true">↑</span>
            </div>
          </div>
        </div>
      </div>
    </header>

    <section class="m-section">
      <h2>На рабочем столе — полный Beam</h2>
      <p>Локальные модели, бэкапы .beambackup, Подключения и GitHub — без лишних вкладок.</p>
      <div class="m-strip">
        <article>
          <h3>Stadium composer</h3>
          <p>Один чистый ввод: модель, сессия и отправка — без стопки кнопок.</p>
        </article>
        <article>
          <h3>Tide · Flare · Pine</h3>
          <p>Облачные модели ASSISTIX с понятными лимитами на вашем месте.</p>
        </article>
        <article>
          <h3>Ваш ПК</h3>
          <p>Сессия ASSISTIX ID сохраняется локально; установщик без прав администратора.</p>
        </article>
      </div>
      <p class="m-soon"><strong>Скоро:</strong> приложение для Android</p>
    </section>

    <footer class="m-foot">
      <span>ASSISTIX · Beam Agent</span>
      <span>
        <a href="/agent">О продукте</a> ·
        <a href="/">Облако</a> ·
        <a href="https://id.assistix.org">ASSISTIX ID</a>
      </span>
    </footer>
  </div>
</body>
</html>
