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
  <title>Beam Agent — десктопный AI‑агент ASSISTIX</title>
  <meta name="description" content="Beam Agent — агент ASSISTIX на вашем компьютере. Скачайте для Windows или откройте в браузере." />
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
        <a href="/download">Скачать</a>
        <a class="hide-sm" href="/">Облако</a>
      </div>
    </nav>

    <header class="m-hero">
      <div class="m-copy">
        <p class="m-kicker">ASSISTIX</p>
        <h1 class="m-title">Beam <em>Agent</em></h1>
        <p class="m-lead">Ваш агент рядом с файлами, терминалом и проектами — не только во вкладке браузера.</p>
        <div class="m-cta">
          <a class="m-btn m-btn-primary" href="/download">
            Скачать для Windows
            <span class="m-btn-meta">Latest</span>
          </a>
          <a class="m-btn m-btn-ghost" href="/">Открыть в браузере</a>
        </div>
      </div>

      <div class="m-visual" aria-hidden="true">
        <div class="m-visual-frame">
          <img src="/assets/beam/marketing/ui-chat.png" alt="" width="960" height="640" />
        </div>
        <div class="m-chrome">
          <div class="m-composer">
            <div class="m-chips">
              <span class="m-chip">☁ Облачная сессия</span>
              <span class="m-chip"><strong>Flare</strong></span>
              <span class="m-chip">Подключения</span>
            </div>
            <p class="m-composer-ph">Сообщение или задача, / команды, @ файлы или сессии</p>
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
      <h2>Собран для работы, не для демо</h2>
      <p>Те же Tide, Flare и Pine, что в облаке — плюс локальный ритм: бэкапы, речь, GitHub и сессии на диске.</p>
      <div class="m-strip">
        <article>
          <h3>Интерфейс агента</h3>
          <p>Реальный chrome Beam: composer, чипы моделей и облачные сессии — не стоковые картинки.</p>
        </article>
        <article>
          <h3>Облако рядом</h3>
          <p>Можно начать в браузере на agent.assistix.org и перейти на ПК, когда понадобится глубина.</p>
        </article>
        <article>
          <h3>Прямая загрузка</h3>
          <p>Кнопка ведёт сразу на Setup.exe с GitHub Latest — без страницы релизов.</p>
        </article>
      </div>
      <p class="m-soon"><strong>Скоро:</strong> приложение для Android</p>
      <div class="m-cta">
        <a class="m-btn m-btn-primary" href="<?= htmlspecialchars($EXE, ENT_QUOTES) ?>">Скачать для Windows</a>
        <a class="m-btn m-btn-ghost" href="/download">Страница загрузки</a>
      </div>
    </section>

    <footer class="m-foot">
      <span>ASSISTIX · Beam Agent</span>
      <span>
        <a href="/download">Скачать</a> ·
        <a href="/">Облако</a> ·
        <a href="https://assistix.org">assistix.org</a>
      </span>
    </footer>
  </div>
</body>
</html>
