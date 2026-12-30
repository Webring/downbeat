// Минималистичный встроенный GUI для локального агента на http://127.0.0.1:4123/

export function renderGuiHtml(host: string, port: number): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hustle Local Agent</title>
<style>
  :root { color-scheme: light dark; --bg:#fafafa; --card:#fff; --fg:#18181b; --muted:#71717a; --border:#e4e4e7; --accent:#18181b; --accent-fg:#fff; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#09090b; --card:#111114; --fg:#f4f4f5; --muted:#a1a1aa; --border:#27272a; --accent:#f4f4f5; --accent-fg:#09090b; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--fg); line-height: 1.5; }
  .wrap { max-width: 920px; margin: 0 auto; padding: 28px 20px 56px; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 24px; }
  h1 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
  h2 { margin: 0 0 12px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.14em; color: var(--muted); }
  .muted { color: var(--muted); font-size: 13px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; margin-bottom: 18px; }
  .btn { appearance: none; border: 1px solid var(--border); background: var(--card); color: var(--fg); padding: 7px 12px; border-radius: 8px; font-size: 13px; font-weight: 500; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; }
  .btn:hover:not(:disabled) { opacity: 0.85; }
  .btn:disabled { opacity: 0.45; cursor: default; }
  .btn.primary { background: var(--accent); color: var(--accent-fg); border-color: var(--accent); }
  .btn.danger { color: #dc2626; }
  .btn.ghost { border-color: transparent; background: transparent; color: var(--muted); padding: 4px 8px; font-size: 12px; }
  .btn.sm { padding: 5px 10px; font-size: 12px; }
  input[type="text"], input[type="search"], input[type="number"], input[type="password"] { border: 1px solid var(--border); background: var(--bg); color: var(--fg); border-radius: 8px; padding: 7px 10px; font-size: 13px; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; }
  .badge { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; border: 1px solid var(--border); font-size: 12px; color: var(--muted); }
  .badge.on { border-color: #10b981; color: #10b981; }
  .folder-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border: 1px solid var(--border); border-radius: 8px; margin-bottom: 6px; font-size: 12px; }
  .folder-row code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .msg { padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-bottom: 14px; border: 1px solid var(--border); background: var(--card); }
  .msg.err { border-color: #ef4444; color: #ef4444; }
  .hidden { display: none; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  td { padding: 8px 6px; border-top: 1px solid var(--border); vertical-align: middle; }
  .track-cell { width: 52%; }
  .t-title { font-size: 14px; font-weight: 500; }
  .t-sub { font-size: 12px; color: var(--muted); }
  .bpm-cell { width: 88px; }
  .bpm-input { width: 76px; text-align: center; font-variant-numeric: tabular-nums; }
  .act-cell { width: 136px; }
  .links-cell { text-align: right; white-space: nowrap; }
  .link { font-size: 12px; color: var(--muted); text-decoration: none; margin-left: 10px; }
  .link:hover { color: var(--fg); text-decoration: underline; }
  .empty { text-align: center; padding: 24px 8px; }
</style>
</head>
<body>
<main class="wrap">
  <header>
    <div>
      <h1>Hustle Local Agent</h1>
      <div class="muted">http://${host}:${port} · <span id="stats">Загрузка…</span></div>
    </div>
    <div class="row">
      <a class="btn primary" href="https://webring.github.io/hustle-music/local" target="_blank" rel="noreferrer">Открыть Hustle Player</a>
      <button class="btn" id="rescan">Пересканировать</button>
      <button class="btn danger" id="shutdown">Остановить</button>
    </div>
  </header>

  <div id="msg" class="msg hidden" role="status"></div>

  <section id="auth-gate" class="card hidden">
    <h2>Требуется токен доступа</h2>
    <p class="muted" style="margin: 0 0 12px;">
      Этот агент защищён токеном. Нажмите на иконку Hustle Local Agent в трее и выберите «Скопировать токен доступа» или откройте панель управления из меню трея.
    </p>
    <form id="auth-form" class="row">
      <input id="auth-token-input" class="mono" type="password" placeholder="Вставьте токен доступа" style="flex: 1; min-width: 220px;" autocomplete="off" />
      <button type="submit" class="btn primary">Войти</button>
    </form>
  </section>

  <div id="main-panels">
    <section class="card">
      <h2>Папки с музыкой</h2>
      <div id="folders"></div>
      <form id="add-folder-form" class="row" style="margin-top: 10px;">
        <button type="button" class="btn primary" id="pick-folder">Выбрать папку…</button>
        <input id="folder-input" type="text" placeholder="Или вставьте путь к папке вручную" style="flex: 1; min-width: 220px;" />
        <button type="submit" class="btn">Добавить</button>
      </form>
    </section>

    <section id="token" class="card">
      <div class="row" style="justify-content: space-between; margin-bottom: 8px;">
        <h2 style="margin: 0;">Доступ по токену (необязательно)</h2>
        <span id="token-badge" class="badge">Выключен</span>
      </div>
      <p class="muted" style="margin: 0 0 12px;">
        На этом компьютере (<code>127.0.0.1</code>) токен не нужен — можно оставить выключенным. Включите его, если запускаете агент для доступа с телефона или других устройств в сети.
      </p>
      <div id="token-off-box" class="row">
        <button type="button" class="btn" id="token-enable">Включить и создать токен</button>
      </div>
      <div id="token-on-box" class="hidden">
        <div class="row">
          <input id="token-value" class="mono" type="text" readonly style="flex: 1; min-width: 220px;" />
          <button type="button" class="btn primary" id="token-copy">Скопировать</button>
          <button type="button" class="btn" id="token-regen">Пересоздать</button>
          <button type="button" class="btn danger" id="token-disable">Отключить</button>
        </div>
        <p id="token-hint" class="muted" style="margin: 8px 0 0; font-size: 12px;">
          Вставьте этот токен в Hustle Player → «Локальный плеер» → «Настройки». Токен также можно скопировать из меню иконки в трее.
        </p>
      </div>
    </section>

    <section class="card">
      <div class="row" style="justify-content: space-between; margin-bottom: 10px;">
        <h2 style="margin: 0;">Треки и BPM</h2>
        <button class="btn sm" id="batch-bpm" disabled>Определить BPM</button>
      </div>
      <div class="row">
        <input id="search" type="search" placeholder="Поиск по названию, артисту, папке…" style="flex: 1; min-width: 220px;" />
        <label class="row muted" style="gap: 6px; cursor: pointer;">
          <input id="only-no-bpm" type="checkbox" /> Только без BPM
        </label>
      </div>
      <table>
        <tbody id="tracks-body"></tbody>
      </table>
    </section>
  </div>
</main>
<script src="/gui.js"></script>
</body>
</html>`
}
