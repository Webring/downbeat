import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseFilenameMeta } from "../src/metadata"
import { LibraryScanner } from "../src/scanner"
import { startAgentServer } from "../src/server"
import { AgentStore } from "../src/store"
import { encodePowerShellUtf16 } from "../src/tray"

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

  test("GET / и /gui.js отдают встроенный интерфейс управления и кодирование трея корректно", async () => {
    const html = await fetch(`${baseUrl}/`)
    expect(html.status).toBe(200)
    expect(await html.text()).toContain("Hustle Local Agent")

    const js = await fetch(`${baseUrl}/gui.js`)
    expect(js.status).toBe(200)
    expect((await js.text()).length).toBeGreaterThan(1000)

    const encoded = encodePowerShellUtf16("test")
    expect(Buffer.from(encoded, "base64").toString("utf16le")).toBe("test")
  })
})
