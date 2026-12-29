import { useSyncExternalStore } from "react"
import {
  clearSpotifyIssue,
  detectSpotifyPreview,
  isBrowserSecureContext,
  isEmeSupported,
  raiseSpotifyIssue,
  resetSpotifyDismissed,
  type SpotifyIframeStatus,
  type SpotifyPlaybackMode,
} from "./spotify-status"

// Управление встраиваемым плеером Spotify через официальный Embed IFrame API:
// https://open.spotify.com/embed/iframe-api/v1
//
// В отличие от Web API / Spotify Connect, Embed IFrame API не требует Client ID,
// OAuth и не имеет лимита в 5 пользователей. Если пользователь вошёл в Spotify Premium
// в этом браузере и не блокирует сторонние cookie, играют полные треки; иначе — отрывки 30 сек.

export const SPOTIFY_ORIGIN = "https://open.spotify.com"
const IFRAME_API_SRC = `${SPOTIFY_ORIGIN}/embed/iframe-api/v1`
const READY_TIMEOUT_MS = 12_000
// Тестовый трек для проверки доступности iframe, если в базе ещё нет Spotify-треков
const PROBE_URI = "spotify:track:4cOdK2wGLETKBW3PvgPWqT"

type EmbedPlaybackData = {
  isPaused?: boolean
  isBuffering?: boolean
  duration?: number
  position?: number
  playingURI?: string
}

type EmbedController = {
  loadUri: (uri: string) => void
  play: () => void
  pause: () => void
  resume?: () => void
  togglePlay?: () => void
  seek: (seconds: number) => void
  destroy?: () => void
  addListener: (event: string, cb: (e: { data?: EmbedPlaybackData }) => void) => void
  removeListener?: (event: string, cb: (e: { data?: EmbedPlaybackData }) => void) => void
}

type SpotifyIFrameAPI = {
  createController: (
    element: HTMLElement,
    options: { uri: string; width?: string | number; height?: string | number },
    callback: (controller: EmbedController) => void,
  ) => void
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyIFrameAPI) => void
    SpotifyIframeConfig?: { loading?: number; host?: string }
  }
}

export type SpotifyWidgetEvent =
  | { type: "ready" }
  | {
      type: "update"
      playingURI: string | null
      isPaused: boolean
      isBuffering: boolean
      positionMs: number
      durationMs: number
    }
  | { type: "blocked"; reason: string }

export type SpotifyWidgetSnapshot = {
  status: SpotifyIframeStatus
  ready: boolean
  activated: boolean // нужно ли монтировать/инициализировать iframe
  latencyMs: number | null
  secureContext: boolean
  emeSupported: boolean
  playbackMode: SpotifyPlaybackMode
  currentUri: string | null
  isPaused: boolean
  positionMs: number
  durationMs: number
  errorReason: string | null
}

let cachedApi: SpotifyIFrameAPI | null = null
let apiPromise: Promise<SpotifyIFrameAPI> | null = null

function loadSpotifyIframeApi(forceReload = false): Promise<SpotifyIFrameAPI> {
  if (cachedApi && !forceReload) return Promise.resolve(cachedApi)
  if (apiPromise && !forceReload) return apiPromise

  if (forceReload) {
    cachedApi = null
    apiPromise = null
    document.querySelectorAll('script[data-spotify-iframe-api], script#spotify-iframeapi-script').forEach((s) => s.remove())
    if (window.SpotifyIframeConfig) delete window.SpotifyIframeConfig.loading
  }

  apiPromise = new Promise<SpotifyIFrameAPI>((resolve, reject) => {
    const prevCallback = window.onSpotifyIframeApiReady
    let settled = false
    const finish = (ok: boolean, val: SpotifyIFrameAPI | Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (ok) {
        cachedApi = val as SpotifyIFrameAPI
        resolve(val as SpotifyIFrameAPI)
      } else {
        apiPromise = null
        reject(val)
      }
    }

    const timer = setTimeout(() => {
      finish(false, new Error("Скрипт Spotify IFrame API не ответил вовремя."))
    }, READY_TIMEOUT_MS)

    window.onSpotifyIframeApiReady = (api) => {
      prevCallback?.(api)
      finish(true, api)
    }

    const script = document.createElement("script")
    script.src = IFRAME_API_SRC
    script.async = true
    script.dataset.spotifyIframeApi = "1"
    script.onerror = () => finish(false, new Error("Не удалось загрузить скрипт open.spotify.com (сеть, VPN или блокировщик)."))
    document.head.appendChild(script)
  })

  return apiPromise
}

class SpotifyWidget {
  private host: HTMLElement | null = null
  private controller: EmbedController | null = null
  private pending: Array<(c: EmbedController) => void> = []
  private handlers = new Set<(e: SpotifyWidgetEvent) => void>()
  private storeListeners = new Set<() => void>()
  private readyTimer: ReturnType<typeof setTimeout> | undefined
  private initGen = 0
  private initStartedAt = 0
  private desiredUri: string | null = null
  private snap: SpotifyWidgetSnapshot = {
    status: this.supported ? "idle" : "unsupported",
    ready: false,
    activated: false,
    latencyMs: null,
    secureContext: isBrowserSecureContext(),
    emeSupported: isEmeSupported(),
    playbackMode: "unknown",
    currentUri: null,
    isPaused: true,
    positionMs: 0,
    durationMs: 0,
    errorReason: null,
  }

  get supported() {
    return typeof location !== "undefined" && (location.protocol === "http:" || location.protocol === "https:")
  }

  attach(host: HTMLElement) {
    this.host = host
    if (this.snap.activated && !this.controller && this.snap.status !== "checking") {
      void this.init(false)
    }
  }

  detach(host: HTMLElement) {
    if (this.host !== host) return
    clearTimeout(this.readyTimer)
    try {
      this.controller?.destroy?.()
    } catch { /* ignore */ }
    this.controller = null
    this.host = null
    this.setSnap({ ready: false })
  }

  // Явная проверка доступности Spotify iframe в браузере (или повторная после ошибки).
  checkAvailability(uri?: string) {
    if (!this.supported) {
      this.setSnap({ status: "unsupported", errorReason: "Spotify iframe работает только на странице по http(s), а не из локального файла." })
      return
    }
    if (uri) this.desiredUri = uri
    resetSpotifyDismissed("unreachable")
    clearSpotifyIssue("unreachable")
    const shouldForce = this.snap.status === "blocked"
    if (this.snap.ready && this.controller && !shouldForce) {
      this.setSnap({ secureContext: isBrowserSecureContext(), emeSupported: isEmeSupported() })
      return
    }
    this.setSnap({ activated: true })
    if (this.host) void this.init(shouldForce)
  }

  private async init(forceReload: boolean) {
    if (!this.supported) {
      this.setSnap({ status: "unsupported", errorReason: "Spotify iframe работает только на http(s)." })
      return
    }
    const host = this.host
    if (!host) return

    const gen = ++this.initGen
    this.initStartedAt = performance.now()
    clearTimeout(this.readyTimer)
    try {
      this.controller?.destroy?.()
    } catch { /* ignore */ }
    this.controller = null
    host.innerHTML = ""
    const mount = document.createElement("div")
    host.appendChild(mount)

    this.setSnap({
      status: "checking",
      ready: false,
      errorReason: null,
      secureContext: isBrowserSecureContext(),
      emeSupported: isEmeSupported(),
    })

    let api: SpotifyIFrameAPI
    try {
      api = await loadSpotifyIframeApi(forceReload)
    } catch (err) {
      if (gen !== this.initGen) return
      const reason = err instanceof Error ? err.message : "Не удалось загрузить Spotify IFrame API."
      this.fail(reason)
      return
    }
    if (gen !== this.initGen || this.host !== host) return

    this.readyTimer = setTimeout(() => {
      if (gen !== this.initGen) return
      this.fail("Встроенный плеер Spotify не ответил (iframe заблокирован браузером, расширением или недоступен без VPN).")
    }, READY_TIMEOUT_MS)

    try {
      const uri = this.desiredUri || PROBE_URI
      api.createController(mount, { uri, width: "100%", height: 152 }, (controller) => {
        if (gen !== this.initGen) {
          try { controller.destroy?.() } catch { /* ignore */ }
          return
        }
        this.controller = controller
        // Spotify iframe может создать <iframe> без явного allow="autoplay; encrypted-media" в некоторых версиях,
        // но официальный API проставляет его сам; подстрахуем title и border.
        const iframe = host.querySelector("iframe")
        if (iframe) {
          iframe.title = "Spotify"
          iframe.style.display = "block"
          iframe.style.borderRadius = "12px"
        }

        const markReady = () => {
          if (gen !== this.initGen || this.snap.ready) return
          clearTimeout(this.readyTimer)
          clearSpotifyIssue("unreachable")
          const latencyMs = Math.max(1, Math.round(performance.now() - this.initStartedAt))
          this.setSnap({ status: "ready", ready: true, latencyMs, currentUri: uri, errorReason: null })
          const queued = this.pending
          this.pending = []
          queued.forEach((fn) => fn(controller))
          this.fire({ type: "ready" })
        }

        controller.addListener("ready", markReady)
        controller.addListener("playback_update", (e) => {
          if (gen !== this.initGen) return
          if (!this.snap.ready) markReady()
          const d = e?.data ?? {}
          const playingURI = typeof d.playingURI === "string" && d.playingURI ? d.playingURI : this.snap.currentUri
          const isPaused = d.isPaused !== false
          const isBuffering = Boolean(d.isBuffering)
          const positionMs = typeof d.position === "number" && Number.isFinite(d.position) ? d.position : 0
          const durationMs = typeof d.duration === "number" && Number.isFinite(d.duration) ? d.duration : 0
          const detected = detectSpotifyPreview(durationMs)
          const playbackMode = detected === "unknown" ? this.snap.playbackMode : detected
          this.setSnap({ currentUri: playingURI, isPaused, positionMs, durationMs, playbackMode })
          this.fire({ type: "update", playingURI, isPaused, isBuffering, positionMs, durationMs })
        })
      })
    } catch (err) {
      if (gen !== this.initGen) return
      const reason = err instanceof Error ? err.message : "Браузер не разрешил создать iframe Spotify."
      this.fail(reason)
    }
  }

  private fail(reason: string) {
    clearTimeout(this.readyTimer)
    this.pending = []
    this.setSnap({ status: "blocked", ready: false, errorReason: reason })
    raiseSpotifyIssue("unreachable")
    this.fire({ type: "blocked", reason })
  }

  private run(fn: (c: EmbedController) => void, initialUri?: string) {
    if (!this.supported) return
    if (initialUri) this.desiredUri = initialUri
    if (this.snap.ready && this.controller) {
      fn(this.controller)
      return
    }
    this.pending.push(fn)
    if (!this.snap.activated) {
      this.setSnap({ activated: true })
      if (this.host) void this.init(false)
    } else if (this.snap.status === "blocked") {
      if (this.host) void this.init(true)
    } else if (this.snap.status === "idle" && this.host) {
      void this.init(false)
    }
  }

  playUri(uri: string) {
    this.desiredUri = uri
    this.pending = []
    this.run((c) => {
      if (this.snap.currentUri !== uri) {
        c.loadUri(uri)
        this.setSnap({ currentUri: uri, positionMs: 0 })
      } else if (this.snap.positionMs > 0) {
        c.seek(0)
      }
      c.play()
    }, uri)
  }

  pause() {
    this.pending = []
    if (this.snap.ready && this.controller) {
      this.controller.pause()
    }
  }

  resume() {
    this.run((c) => {
      if (typeof c.resume === "function") c.resume()
      else c.play()
    })
  }

  seek(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return
    if (this.snap.ready && this.controller) {
      this.controller.seek(Math.max(0, Math.floor(seconds)))
    }
  }

  on(fn: (e: SpotifyWidgetEvent) => void) {
    this.handlers.add(fn)
    return () => void this.handlers.delete(fn)
  }
  private fire(e: SpotifyWidgetEvent) {
    this.handlers.forEach((fn) => fn(e))
  }

  private setSnap(p: Partial<SpotifyWidgetSnapshot>) {
    this.snap = { ...this.snap, ...p }
    this.storeListeners.forEach((fn) => fn())
  }
  subscribe = (fn: () => void) => (this.storeListeners.add(fn), () => void this.storeListeners.delete(fn))
  getSnapshot = () => this.snap
}

export const spotifyWidget = new SpotifyWidget()
export const useSpotifyWidget = () => useSyncExternalStore(spotifyWidget.subscribe, spotifyWidget.getSnapshot)

export type SpotifyOEmbed = {
  title: string
  thumbnailUrl: string | null
}

// Публичный oEmbed Spotify отдаёт название и обложку трека без токена и с CORS (*).
export async function fetchSpotifyOEmbed(trackUrl: string, signal?: AbortSignal): Promise<SpotifyOEmbed | null> {
  try {
    const response = await fetch(`${SPOTIFY_ORIGIN}/oembed?url=${encodeURIComponent(trackUrl)}`, { signal })
    if (!response.ok) return null
    const data = (await response.json()) as { title?: unknown; thumbnail_url?: unknown }
    const title = typeof data.title === "string" ? data.title.trim() : ""
    const thumbnailUrl = typeof data.thumbnail_url === "string" && /^https:\/\/[a-z0-9.-]*(?:spotifycdn\.com|scdn\.co)\//i.test(data.thumbnail_url)
      ? data.thumbnail_url
      : null
    if (!title && !thumbnailUrl) return null
    return { title, thumbnailUrl }
  } catch {
    return null
  }
}
