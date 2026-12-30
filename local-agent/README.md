# Downbeat Deck

Лёгкое приложение на **Bun + TypeScript** для macOS, Windows и Linux. Работает тихо в трее (menu bar на macOS / трей на Windows), сканирует локальные папки с музыкой, читает метаданные (название, артист, альбом, длительность, BPM, обложки) и отдаёт треки по HTTP (с поддержкой `Range`-перемотки и CORS) в веб-интерфейс **Downbeat Player → Локальный**.

## Быстрый запуск (через Bun)

```bash
cd local-agent
bun install
bun run start --dir ~/Music
```

На Windows (PowerShell):

```powershell
cd local-agent
bun install
bun run start --dir "$env:USERPROFILE\Music"
```

По умолчанию сервер слушает `http://127.0.0.1:4123`.

### Опции запуска

- `--dir <путь>` — папка с музыкой (можно передать несколько раз; также папки можно добавлять прямо из браузера).
- `--port <число>` — порт (по умолчанию `4123`).
- `--host <адрес>` — адрес (`127.0.0.1` по умолчанию, `0.0.0.0` для доступа с телефона в локальной сети).
- `--token <секрет>` — необязательный токен для защиты, если сервер открыт в локальную сеть.

## Сборка standalone-бинарников для macOS и Windows

Bun умеет собирать однофайловые исполняемые файлы без необходимости ставить Bun или Node.js на целевую машину:

```bash
bun run build:mac-arm64   # dist/downbeat-deck-macos-arm64 (Apple Silicon)
bun run build:mac-x64     # dist/downbeat-deck-macos-x64 (Intel Mac)
bun run build:win-x64     # dist/downbeat-deck-windows-x64.exe (Windows)
bun run build:linux-x64   # dist/downbeat-deck-linux-x64 (Linux)
```

## HTTP API

| Метод и путь | Описание |
|---|---|
| `GET /api/health` | Статус, платформа, папки, количество треков |
| `GET /api/tracks` | Список треков и метаданных (`?q=`, `?minBpm=`, `?maxBpm=`, `?tag=`, `?folder=`) |
| `GET /api/tracks/:id` | Метаданные одного трека |
| `PATCH /api/tracks/:id` | Сохранить свой BPM, название, артиста или теги (в локальный `overrides.json`, не трогая аудиофайл) |
| `GET /api/tracks/:id/audio` | Поток аудиофайла с поддержкой `Range` (`206 Partial Content`) |
| `GET /api/tracks/:id/cover` | Встроенная обложка трека |
| `POST /api/rescan` | Пересканировать папки |
| `GET / POST / DELETE /api/folders` | Список, добавление и удаление папок с музыкой |
