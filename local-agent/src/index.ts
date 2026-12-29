import { LibraryScanner } from "./scanner"
import { startAgentServer } from "./server"
import { AgentStore, defaultDataDir } from "./store"

function parseArgs(argv: string[]) {
  const dirs: string[] = []
  let port = Number(process.env.PORT || 4123)
  let host = process.env.HOST || "127.0.0.1"
  let token = process.env.HUSTLE_TOKEN || undefined
  let dataDir = process.env.HUSTLE_DATA_DIR || defaultDataDir()
  let help = false

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "-h" || a === "--help") help = true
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

  return { dirs, port: Number.isFinite(port) && port > 0 ? port : 4123, host, token, dataDir, help }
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
  --token <секрет>   Необязательный токен доступа
  --data-dir <путь>  Папка для кеша и настроек
  -h, --help         Показать справку`)
  process.exit(0)
}

const store = new AgentStore(args.dataDir, args.dirs.length ? args.dirs : undefined)
const scanner = new LibraryScanner(store)

console.log("Сканирование локальной музыки...")
const tracks = await scanner.scan()

let server
try {
  server = startAgentServer({
    host: args.host,
    port: args.port,
    token: args.token,
    scanner,
  })
} catch (err) {
  console.error(`Не удалось запустить сервер на ${args.host}:${args.port}. Возможно, приложение уже запущено или порт занят.`)
  if (err instanceof Error) console.error(err.message)
  process.exit(1)
}

console.log("")
console.log(`Hustle Local Agent работает: http://${args.host}:${server.port}`)
console.log(`Папки (${scanner.folders.length}): ${scanner.folders.length ? scanner.folders.join(", ") : "не выбраны — добавьте в настройках плеера"}`)
console.log(`Найдено треков: ${tracks.length}`)
if (args.token) console.log("Авторизация по токену: включена")
console.log("Не закрывайте это окно, пока пользуетесь локальным плеером.")
console.log("Откройте в браузере: https://webring.github.io/hustle-music/local")
