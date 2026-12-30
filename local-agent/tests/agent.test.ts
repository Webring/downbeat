import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseFilenameMeta } from "../src/metadata"
import { LibraryScanner } from "../src/scanner"
import { startAgentServer } from "../src/server"
import { AgentStore } from "../src/store"
import {
  buildNotifyIconDataW,
  buildPlayIconDib,
  buildWndClassExW,
  formatTracksCount,
  NOTIFYICONDATAW_SIZE_X64,
  toUtf16Z,
  WNDCLASSEXW_SIZE_X64,
} from "../src/tray"

// Минимальный валидный WAV-файл (0.25 сек тишины, 8 кГц моно 8-bit)
function makeWav(seconds = 0.25, sampleRate = 8000): Uint8Array {
  const numSamples = Math.floor(seconds * sampleRate)
  const buf = new ArrayBuffer(44 + numSamples)
  const v = new DataView(buf)
  const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)) }
  writeStr(0, "RIFF")
  v.setUint32(4, 36 + numSamples, true)
  writeStr(8, "WAVE")
  writeStr(12, "fmt ")
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate, true)
  v.setUint16(32, 1, true)
  v.setUint16(34, 8, true)
  writeStr(36, "data")
  v.setUint32(40, numSamples, true)
  new Uint8Array(buf, 44).fill(128)
  return new Uint8Array(buf)
}

describe("parseFilenameMeta", () => {
  test("выделяет артиста, название и BPM из имени файла", () => {
    expect(parseFilenameMeta("/music/01. Daft Punk - Get Lucky (116 bpm).mp3")).toEqual({
      artist: "Daft Punk",
      title: "Get Lucky",
      bpm: 116,
    })
    expect(parseFilenameMeta("/music/Solo_Track_98bpm.wav")).toEqual({
      artist: "",
      title: "Solo Track",
      bpm: 98,
    })
  })
})

describe("local-agent HTTP API", () => {
  let tmpRoot: string
  let musicDir: string
  let dataDir: string
  let server: ReturnType<typeof startAgentServer>
  let baseUrl: string

  beforeAll(async () => {
    tmpRoot = mkdtempSync(join(tmpdir(), "hustle-agent-test-"))
    musicDir = join(tmpRoot, "music")
    dataDir = join(tmpRoot, "data")
    const { mkdirSync } = await import("node:fs")
    mkdirSync(musicDir, { recursive: true })
    writeFileSync(join(musicDir, "01. Test Artist - Hustle Beat (112 bpm).wav"), makeWav(0.5))
    writeFileSync(join(musicDir, "Slow Track.wav"), makeWav(0.25))

    const store = new AgentStore(dataDir, [musicDir])
    const scanner = new LibraryScanner(store)
    await scanner.scan()
    server = startAgentServer({ host: "127.0.0.1", port: 0, scanner })
    baseUrl = `http://127.0.0.1:${server.port}`
  })

  afterAll(() => {
    server.stop(true)
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  test("GET /api/health возвращает статус и CORS / PNA заголовки", async () => {
    const res = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "https://webring.github.io" } })
    expect(res.status).toBe(200)
    expect(res.headers.get("access-control-allow-origin")).toBe("https://webring.github.io")
    expect(res.headers.get("access-control-allow-private-network")).toBe("true")
    const body = (await res.json()) as { ok: boolean; trackCount: number; name: string }
    expect(body.ok).toBe(true)
    expect(body.name).toBe("hustle-local-agent")
    expect(body.trackCount).toBe(2)
  })

  test("GET /api/tracks и PATCH /api/tracks/:id работают и сохраняют BPM/теги", async () => {
    const res = await fetch(`${baseUrl}/api/tracks`)
    const data = (await res.json()) as { tracks: Array<{ id: string; title: string; artist: string; bpm: number | null; durationMs: number | null; tags: string[] }> }
    expect(data.tracks.length).toBe(2)
    const beat = data.tracks.find((t) => t.title === "Hustle Beat")!
    expect(beat.artist).toBe("Test Artist")
    expect(beat.bpm).toBe(112)
    expect(beat.durationMs).toBeGreaterThan(400)

    const patch = await fetch(`${baseUrl}/api/tracks/${beat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bpm: 114, tags: ["разминка", "fast"] }),
    })
    expect(patch.status).toBe(200)
    const updated = (await patch.json()) as { bpm: number; tags: string[] }
    expect(updated.bpm).toBe(114)
    expect(updated.tags).toEqual(["разминка", "fast"])
  })

  test("GET /api/tracks/:id/audio поддерживает Range 206 для перемотки", async () => {
    const { tracks } = (await (await fetch(`${baseUrl}/api/tracks`)).json()) as { tracks: Array<{ id: string; size: number }> }
    const track = tracks[0]

    const full = await fetch(`${baseUrl}/api/tracks/${track.id}/audio`)
    expect(full.status).toBe(200)
    expect(full.headers.get("content-type")).toBe("audio/wav")
    expect(full.headers.get("accept-ranges")).toBe("bytes")
    const fullBytes = new Uint8Array(await full.arrayBuffer())
    expect(fullBytes.length).toBe(track.size)

    const partial = await fetch(`${baseUrl}/api/tracks/${track.id}/audio`, { headers: { Range: "bytes=0-43" } })
    expect(partial.status).toBe(206)
    expect(partial.headers.get("content-range")).toBe(`bytes 0-43/${track.size}`)
    const slice = new Uint8Array(await partial.arrayBuffer())
    expect(slice.length).toBe(44)
    expect(new TextDecoder().decode(slice.slice(0, 4))).toBe("RIFF")
  })

  test("авторизация по токену защищает /api/tracks и аудио, но оставляет /api/health открытым", async () => {
    const authStore = new AgentStore(join(tmpRoot, "auth-data"), [musicDir])
    const authScanner = new LibraryScanner(authStore)
    await authScanner.scan()
    const authServer = startAgentServer({ host: "127.0.0.1", port: 0, token: "secret-123", scanner: authScanner })
    try {
      const url = `http://127.0.0.1:${authServer.port}`
      const health = await (await fetch(`${url}/api/health`)).json() as { authRequired: boolean }
      expect(health.authRequired).toBe(true)

      const unauth = await fetch(`${url}/api/tracks`)
      expect(unauth.status).toBe(401)

      const bearer = await fetch(`${url}/api/tracks`, { headers: { Authorization: "Bearer secret-123" } })
      expect(bearer.status).toBe(200)
      const { tracks } = (await bearer.json()) as { tracks: Array<{ id: string }> }

      const audioQuery = await fetch(`${url}/api/tracks/${tracks[0].id}/audio?token=secret-123`)
      expect(audioQuery.status).toBe(200)
    } finally {
      authServer.stop(true)
    }
  })

  test("GET / и /gui.js отдают встроенный интерфейс управления с блоком токена", async () => {
    const html = await fetch(`${baseUrl}/`)
    expect(html.status).toBe(200)
    const htmlText = await html.text()
    expect(htmlText).toContain("Hustle Local Agent")
    expect(htmlText).toContain("Доступ по токену")

    const js = await fetch(`${baseUrl}/gui.js`)
    expect(js.status).toBe(200)
    expect((await js.text()).length).toBeGreaterThan(1000)
  })

  test("POST /api/token включает, сохраняет в config.json и отключает токен на лету", async () => {
    const tokDir = join(tmpRoot, "tok-data")
    const tokStore = new AgentStore(tokDir, [musicDir])
    const tokScanner = new LibraryScanner(tokStore)
    await tokScanner.scan()
    const tokServer = startAgentServer({
      host: "127.0.0.1",
      port: 0,
      getToken: () => tokStore.config.token ?? null,
      setToken: (t) => tokStore.setToken(t),
      configPath: tokStore.configFile,
      scanner: tokScanner,
    })
    try {
      const url = `http://127.0.0.1:${tokServer.port}`
      const before = (await (await fetch(`${url}/api/token`)).json()) as { enabled: boolean; token: string | null }
      expect(before.enabled).toBe(false)
      expect(before.token).toBeNull()

      const genRes = await fetch(`${url}/api/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "generate" }),
      })
      expect(genRes.status).toBe(200)
      const generated = (await genRes.json()) as { enabled: boolean; token: string }
      expect(generated.enabled).toBe(true)
      expect(generated.token.length).toBeGreaterThanOrEqual(16)

      // Без токена теперь 401
      expect((await fetch(`${url}/api/tracks`)).status).toBe(401)
      // С токеном — 200
      expect((await fetch(`${url}/api/tracks`, { headers: { Authorization: `Bearer ${generated.token}` } })).status).toBe(200)

      // Перечитываем store с диска — токен сохранился
      const reloaded = new AgentStore(tokDir)
      expect(reloaded.config.token).toBe(generated.token)

      // Отключаем токен
      const offRes = await fetch(`${url}/api/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${generated.token}` },
        body: JSON.stringify({ action: "disable" }),
      })
      expect(offRes.status).toBe(200)
      expect((await fetch(`${url}/api/tracks`)).status).toBe(200)
    } finally {
      tokServer.stop(true)
    }
  })

  test("нативные Win32 структуры трея (x64) и иконка Play собираются с корректными смещениями", () => {
    const wc = buildWndClassExW({ wndProcPtr: 0x11223344n, hInstance: 0x5566n, classNamePtr: 0x7788n })
    expect(wc.byteLength).toBe(WNDCLASSEXW_SIZE_X64)
    const wcView = new DataView(wc.buffer)
    expect(wcView.getUint32(0, true)).toBe(80)
    expect(wcView.getBigUint64(8, true)).toBe(0x11223344n)
    expect(wcView.getBigUint64(24, true)).toBe(0x5566n)
    expect(wcView.getBigUint64(64, true)).toBe(0x7788n)

    const nid = buildNotifyIconDataW({ hwnd: 0xaaabbbn, hIcon: 0xcccdddn, tip: "Hustle Трей" })
    expect(nid.byteLength).toBe(NOTIFYICONDATAW_SIZE_X64)
    const nidView = new DataView(nid.buffer)
    expect(nidView.getUint32(0, true)).toBe(976)
    expect(nidView.getBigUint64(8, true)).toBe(0xaaabbbn)
    expect(nidView.getUint32(20, true)).toBe(0x07)
    expect(nidView.getBigUint64(32, true)).toBe(0xcccdddn)
    expect(Buffer.from(nid.subarray(40, 40 + 22)).toString("utf16le")).toBe("Hustle Трей")

    const dib = buildPlayIconDib(32)
    expect(dib.byteLength).toBe(40 + 32 * 32 * 4 + 32 * 4)
    const dibView = new DataView(dib.buffer)
    expect(dibView.getUint32(0, true)).toBe(40)
    expect(dibView.getInt32(4, true)).toBe(32)
    expect(dibView.getInt32(8, true)).toBe(64)
    // Угол (0,0) прозрачный, центр треугольника (16,16) белый непрозрачный
    const cornerOff = 40 + (31 * 32 + 0) * 4
    expect(dib[cornerOff + 3]).toBe(0)
    const centerOff = 40 + (15 * 32 + 16) * 4
    expect(dib[centerOff]).toBe(255)
    expect(dib[centerOff + 1]).toBe(255)
    expect(dib[centerOff + 2]).toBe(255)
    expect(dib[centerOff + 3]).toBe(255)

    expect(toUtf16Z("ok").toString("utf16le")).toBe("ok\0")
    expect(formatTracksCount(1)).toBe("1 трек")
    expect(formatTracksCount(3)).toBe("3 трека")
    expect(formatTracksCount(12)).toBe("12 треков")
  })
})
