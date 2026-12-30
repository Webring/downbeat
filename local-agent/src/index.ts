import { LibraryScanner } from "./scanner"
import { startAgentServer } from "./server"
import { AgentStore, defaultDataDir } from "./store"
import { openBrowser, pickFolderNative } from "./picker"
import { startWindowsTray } from "./tray"

const WEB_PLAYER_URL = "https://webring.github.io/hustle-music/local"

function parseArgs(argv: string[]) {
  const dirs: string[] = []
  let port = Number(process.env.PORT || 4123)
  let host = process.env.HOST || "127.0.0.1"
  let token = process.env.HUSTLE_TOKEN || undefined
  let dataDir = process.env.HUSTLE_DATA_DIR || defaultDataDir()
  let noOpen = process.env.HUSTLE_NO_OPEN === "1"
  let forceOpen = false
  let noTray = process.env.HUSTLE_NO_TRAY === "1"
  let help = false

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "-h" || a === "--help") help = true
    else if (a === "--no-open") noOpen = true
    else if (a === "--open") forceOpen = true
    else if (a === "--no-tray") noTray = true
    else if (a === "--dir" && argv[i + 1]) dirs.push(argv[++i])
    else if (a.startsWith("--dir=")) dirs.push(a.slice(6))
    else if (a === "--port" && argv[i + 1]) port = Number(argv[++i])
    else if (a.startsWith("--port=")) port = Number(a.slice(7))
    else if (a === "--host" && argv[i + 1]) host = argv[++i]
    else if (a.startsWith("--host=")) host = a.slice(7)
    else if (a === "--token" && argv[i + 1]) token = argv[++i]
    else if (a.startsWith("--token=")) token = a.slice(8)
    else if (a === "--data-dir" && argv[i + 1]) dataDir = argv[++i]
    else if (a.startsWith("--data-dir=")) dataDir = a.slice(11)
  }

  return { dirs, port: Number.isFinite(port) && port > 0 ? port : 4123, host, token, dataDir, noOpen, forceOpen, noTray, help }
}

const args = parseArgs(process.argv.slice(2))

if (args.help) {
  console.log(`Hustle Local Agent — локальный сервер музыки для Hustle Player (macOS / Windows / Linux)

Использование:
  hustle-local-agent [опции]

Опции:
  --dir <путь>       Папка с музыкой (можно указать несколько раз)
  --port <число>     Порт HTTP-сервера (по умолчанию 4123)
  --host <адрес>     Хост (по умолчанию 127.0.0.1; 0.0.0.0 для доступа по локальной сети)
  --token <секрет>   Необязательный токен доступа (или включите его в панели управления)
  --data-dir <путь>  Папка для кеша и настроек
  --open             Открыть окно управления в браузере при запуске
  --no-open          Не открывать браузер при запуске
  --no-tray          Не показывать иконку в системном трее
  -h, --help         Показать справку`)
  process.exit(0)
}

const store = new AgentStore(args.dataDir, args.dirs.length ? args.dirs : undefined)
const scanner = new LibraryScanner(store)

const cliToken = args.token?.trim() || null
const getActiveToken = (): string | null => cliToken ?? store.config.token ?? null
const setActiveToken = (next: string | null) => {
  if (cliToken) return
  store.setToken(next)
}

console.log("Сканирование локальной музыки...")
const tracks = await scanner.scan()

let tray: ReturnType<typeof startWindowsTray> = null
let server: ReturnType<typeof startAgentServer>

const shutdown = () => {
  tray?.stop()
  try { server?.stop(true) } catch { /* ignore */ }
  setTimeout(() => process.exit(0), 200)
}

try {
  server = startAgentServer({
    host: args.host,
    port: args.port,
    getToken: getActiveToken,
    setToken: setActiveToken,
    tokenLockedByCli: Boolean(cliToken),
    configPath: store.configFile,
    scanner,
    onLibraryChanged: () => tray?.updateTip(scanner.tracks.length),
    onShutdown: shutdown,
  })
} catch (err) {
  console.error(`Не удалось запустить сервер на ${args.host}:${args.port}. Возможно, приложение уже запущено или порт занят.`)
  if (err instanceof Error) console.error(err.message)
  process.exit(1)
}

const guiHost = args.host === "0.0.0.0" ? "127.0.0.1" : args.host
const buildGuiUrl = (hash = "") => {
  const t = getActiveToken()
  return `http://${guiHost}:${server.port}/${t ? `?token=${encodeURIComponent(t)}` : ""}${hash}`
}

if (!args.noTray && process.platform === "win32") {
  tray = startWindowsTray(
    () => ({ trackCount: scanner.tracks.length, hasToken: Boolean(getActiveToken()) }),
    (action) => {
      if (action === "open-player") openBrowser(WEB_PLAYER_URL)
      else if (action === "open-gui") openBrowser(buildGuiUrl())
      else if (action === "open-token-settings") openBrowser(buildGuiUrl("#token"))
      else if (action === "copy-token") {
        const t = getActiveToken()
        if (t) tray?.copyText(t)
      } else if (action === "pick-folder") {
        void pickFolderNative()
          .then((dir) => (dir ? scanner.addFolder(dir) : undefined))
          .then(() => tray?.updateTip(scanner.tracks.length))
          .catch(() => {})
      } else if (action === "rescan") {
        void scanner.scan()
          .then(() => tray?.updateTip(scanner.tracks.length))
          .catch(() => {})
      } else if (action === "quit") {
        shutdown()
      }
    },
  )
}

process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)

console.log("")
console.log(`Hustle Local Agent работает: ${buildGuiUrl()}`)
console.log(`Папки (${scanner.folders.length}): ${scanner.folders.length ? scanner.folders.join(", ") : "не выбраны — выберите в окне управления"}`)
console.log(`Найдено треков: ${tracks.length}`)
if (getActiveToken()) console.log("Авторизация по токену: включена")

// Если запущен системный трей (Windows), живём тихо в трее и открываем браузер только при --open или если папок ещё нет.
// Без трея — открываем окно управления в браузере (если не передан --no-open).
if (!args.noOpen && (args.forceOpen || !tray || scanner.folders.length === 0)) {
  openBrowser(buildGuiUrl())
}
