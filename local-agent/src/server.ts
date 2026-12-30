import { randomBytes } from "node:crypto"
import { audioMimeType, readCoverArt } from "./metadata"
import { LibraryScanner, stripPrivate } from "./scanner"
import { renderGuiHtml } from "./gui"
import { GUI_CLIENT_JS } from "./gui-bundle.generated"
import { pickFolderNative } from "./picker"
import type { HealthResponse, TrackOverride } from "./types"

const VERSION = "1.2.0"

export function generateAccessToken(): string {
  return randomBytes(18).toString("base64url")
}

export type ServerOptions = {
  host: string
  port: number
  token?: string
  getToken?: () => string | null
  setToken?: (token: string | null) => void
  tokenLockedByCli?: boolean
  configPath?: string
  scanner: LibraryScanner
  onLibraryChanged?: () => void
  onShutdown?: () => void
}

function corsHeaders(req: Request): Headers {
  const h = new Headers()
  const origin = req.headers.get("origin")
  h.set("Access-Control-Allow-Origin", origin || "*")
  h.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
  h.set("Access-Control-Allow-Headers", "Content-Type, Authorization, Range")
  h.set("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length")
  // Необходимо для Chrome Private Network Access: https://webring.github.io → http://127.0.0.1
  h.set("Access-Control-Allow-Private-Network", "true")
  h.set("Vary", "Origin")
  return h
}

function jsonResponse(req: Request, data: unknown, status = 200): Response {
  const h = corsHeaders(req)
  h.set("Content-Type", "application/json; charset=utf-8")
  return new Response(JSON.stringify(data), { status, headers: h })
}

function isAuthorized(req: Request, url: URL, token?: string): boolean {
  if (!token) return true
  const auth = req.headers.get("authorization")
  if (auth === `Bearer ${token}`) return true
  if (url.searchParams.get("token") === token) return true
  return false
}

function parseRange(rangeHeader: string, size: number): { start: number; end: number } | null {
  const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/)
  if (!match) return null
  const [, rawStart, rawEnd] = match
  let start = rawStart ? Number(rawStart) : NaN
  let end = rawEnd ? Number(rawEnd) : NaN

  if (Number.isNaN(start) && !Number.isNaN(end)) {
    start = Math.max(0, size - end)
    end = size - 1
  } else {
    if (Number.isNaN(start)) start = 0
    if (Number.isNaN(end) || end >= size) end = size - 1
  }
  if (start < 0 || start > end || start >= size) return null
  return { start, end }
}

export function startAgentServer(options: ServerOptions) {
  const { host, port, scanner, onShutdown, onLibraryChanged } = options
  let inlineToken: string | null = options.token?.trim() || null
  const tokenLockedByCli = Boolean(options.tokenLockedByCli)
  const getToken = options.getToken ?? (() => inlineToken)
  const setToken = options.setToken ?? ((next: string | null) => { inlineToken = next })
  const configPath = options.configPath ?? ""
  const coverCache = new Map<string, { data: Uint8Array; format: string } | null>()

  const server: ReturnType<typeof Bun.serve> = Bun.serve({
    hostname: host,
    port,
    async fetch(req): Promise<Response> {
      const url = new URL(req.url)
      const path = url.pathname

      if (req.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(req) })
      }

      if (path === "/" && req.method === "GET") {
        const h = corsHeaders(req)
        h.set("Content-Type", "text/html; charset=utf-8")
        return new Response(renderGuiHtml(host, server.port ?? port), { headers: h })
      }

      if (path === "/gui.js" && req.method === "GET") {
        const h = corsHeaders(req)
        h.set("Content-Type", "application/javascript; charset=utf-8")
        return new Response(GUI_CLIENT_JS, { headers: h })
      }

      const activeToken = getToken() || undefined

      if (path === "/api/health" && req.method === "GET") {
        const body: HealthResponse = {
          ok: true,
          name: "hustle-local-agent",
          version: VERSION,
          platform: process.platform,
          host,
          port: server.port ?? port,
          authRequired: Boolean(activeToken),
          folders: scanner.folders,
          trackCount: scanner.tracks.length,
          scanning: scanner.scanning,
          scannedAt: scanner.scannedAt,
        }
        return jsonResponse(req, body)
      }

      if (!isAuthorized(req, url, activeToken)) {
        return jsonResponse(req, { error: "Требуется токен доступа." }, 401)
      }

      if (path === "/api/token") {
        if (req.method === "GET") {
          return jsonResponse(req, {
            enabled: Boolean(activeToken),
            token: activeToken ?? null,
            lockedByCli: tokenLockedByCli,
            configPath,
          })
        }
        if (req.method === "POST") {
          if (tokenLockedByCli) {
            return jsonResponse(req, { error: "Токен задан через параметр запуска --token и не может быть изменён в панели." }, 400)
          }
          try {
            const body = (await req.json()) as { action?: string; token?: string | null }
            let next: string | null
            if (body.action === "generate") {
              next = generateAccessToken()
            } else if (body.action === "disable") {
              next = null
            } else if (typeof body.token === "string") {
              next = body.token.trim() || null
            } else {
              return jsonResponse(req, { error: "Некорректный запрос для токена." }, 400)
            }
            setToken(next)
            return jsonResponse(req, {
              enabled: Boolean(next),
              token: next,
              lockedByCli: false,
              configPath,
            })
          } catch {
            return jsonResponse(req, { error: "Некорректный JSON." }, 400)
          }
        }
      }

      if (path === "/api/tracks" && req.method === "GET") {
        const q = url.searchParams.get("q")?.trim().toLowerCase() || ""
        const minBpm = Number(url.searchParams.get("minBpm") || "")
        const maxBpm = Number(url.searchParams.get("maxBpm") || "")
        const tag = url.searchParams.get("tag")?.trim().toLocaleLowerCase("ru") || ""
        const folder = url.searchParams.get("folder")?.trim() || ""

        const filtered = scanner.tracks.filter((t) => {
          if (q && !`${t.artist} ${t.title} ${t.album} ${t.folder} ${t.tags.join(" ")}`.toLowerCase().includes(q)) return false
          if (Number.isFinite(minBpm) && url.searchParams.has("minBpm") && (t.bpm == null || t.bpm < minBpm)) return false
          if (Number.isFinite(maxBpm) && url.searchParams.has("maxBpm") && (t.bpm == null || t.bpm > maxBpm)) return false
          if (tag && !t.tags.some((x) => x.toLocaleLowerCase("ru") === tag)) return false
          if (folder && t.folder !== folder) return false
          return true
        })

        return jsonResponse(req, {
          tracks: filtered.map(stripPrivate),
          folders: scanner.folders,
          scanning: scanner.scanning,
          scannedAt: scanner.scannedAt,
        })
      }

      if (path === "/api/rescan" && req.method === "POST") {
        coverCache.clear()
        await scanner.scan()
        onLibraryChanged?.()
        return jsonResponse(req, { trackCount: scanner.tracks.length, scannedAt: scanner.scannedAt })
      }

      if (path === "/api/pick-folder" && req.method === "POST") {
        try {
          const picked = await pickFolderNative()
          if (!picked) return jsonResponse(req, { cancelled: true })
          const res = await scanner.addFolder(picked)
          onLibraryChanged?.()
          return jsonResponse(req, { path: picked, ...res })
        } catch (err) {
          return jsonResponse(req, { error: err instanceof Error ? err.message : "Не удалось выбрать папку." }, 400)
        }
      }

      if (path === "/api/shutdown" && req.method === "POST") {
        if (onShutdown) {
          setTimeout(() => onShutdown(), 150)
          return jsonResponse(req, { ok: true })
        }
        return jsonResponse(req, { error: "Остановка недоступна в этом режиме." }, 400)
      }

      if (path === "/api/folders") {
        if (req.method === "GET") {
          return jsonResponse(req, { folders: scanner.folders })
        }
        if (req.method === "POST") {
          try {
            const body = (await req.json()) as { path?: unknown }
            if (typeof body.path !== "string" || !body.path.trim()) {
              return jsonResponse(req, { error: "Укажите путь к папке." }, 400)
            }
            const res = await scanner.addFolder(body.path)
            onLibraryChanged?.()
            return jsonResponse(req, res)
          } catch (err) {
            return jsonResponse(req, { error: err instanceof Error ? err.message : "Не удалось добавить папку." }, 400)
          }
        }
        if (req.method === "DELETE") {
          try {
            const body = (await req.json()) as { path?: unknown }
            if (typeof body.path !== "string" || !body.path.trim()) {
              return jsonResponse(req, { error: "Укажите путь к папке." }, 400)
            }
            const res = await scanner.removeFolder(body.path)
            onLibraryChanged?.()
            return jsonResponse(req, res)
          } catch (err) {
            return jsonResponse(req, { error: err instanceof Error ? err.message : "Не удалось убрать папку." }, 400)
          }
        }
      }

      const audioMatch = path.match(/^\/api\/tracks\/([a-f0-9]+)\/audio$/)
      if (audioMatch && req.method === "GET") {
        const track = scanner.getById(audioMatch[1])
        if (!track) return jsonResponse(req, { error: "Трек не найден." }, 404)

        const file = Bun.file(track.filePath)
        if (!(await file.exists())) return jsonResponse(req, { error: "Файл не найден на диске." }, 404)

        const size = file.size
        const mime = audioMimeType(track.filePath)
        const rangeHeader = req.headers.get("range")
        const h = corsHeaders(req)
        h.set("Content-Type", mime)
        h.set("Accept-Ranges", "bytes")
        h.set("Cache-Control", "no-cache")

        if (rangeHeader) {
          const range = parseRange(rangeHeader, size)
          if (!range) {
            h.set("Content-Range", `bytes */${size}`)
            return new Response(null, { status: 416, headers: h })
          }
          h.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`)
          h.set("Content-Length", String(range.end - range.start + 1))
          return new Response(file.slice(range.start, range.end + 1), { status: 206, headers: h })
        }

        h.set("Content-Length", String(size))
        return new Response(file, { status: 200, headers: h })
      }

      const coverMatch = path.match(/^\/api\/tracks\/([a-f0-9]+)\/cover$/)
      if (coverMatch && req.method === "GET") {
        const track = scanner.getById(coverMatch[1])
        if (!track || !track.hasCover) return new Response(null, { status: 404, headers: corsHeaders(req) })

        let art = coverCache.get(track.id)
        if (art === undefined) {
          art = await readCoverArt(track.filePath)
          if (coverCache.size > 200) coverCache.clear()
          coverCache.set(track.id, art)
        }
        if (!art) return new Response(null, { status: 404, headers: corsHeaders(req) })

        const h = corsHeaders(req)
        h.set("Content-Type", art.format)
        h.set("Cache-Control", "public, max-age=86400")
        return new Response(Buffer.from(art.data), { status: 200, headers: h })
      }

      const trackMatch = path.match(/^\/api\/tracks\/([a-f0-9]+)$/)
      if (trackMatch) {
        const id = trackMatch[1]
        if (req.method === "GET") {
          const track = scanner.getById(id)
          if (!track) return jsonResponse(req, { error: "Трек не найден." }, 404)
          return jsonResponse(req, stripPrivate(track))
        }
        if (req.method === "PATCH") {
          try {
            const patch = (await req.json()) as TrackOverride
            const updated = scanner.updateOverride(id, patch)
            if (!updated) return jsonResponse(req, { error: "Трек не найден." }, 404)
            return jsonResponse(req, stripPrivate(updated))
          } catch {
            return jsonResponse(req, { error: "Некорректный JSON." }, 400)
          }
        }
      }

      return jsonResponse(req, { error: "Маршрут не найден." }, 404)
    },
  })

  return server
}
