import { useSyncExternalStore } from "react"
import { getSettings, type Interval } from "./settings"
import { getTracks, type Track, type TrackSource } from "./tracks"
import { fetchAudio, getAudioCredentials } from "./audio-source"
import { fadeGain, matchesTrackSource, pickTrackSource, spotifySourceUri, type TrackSourceKind } from "./track-data"
import { playSignal, stopSignal } from "./signal"
import { isDisliked } from "./marks"
import { claimAudio, registerAudio } from "./focus"
import { ymWidget } from "./ym-widget"
import { clearYmIssue, raiseYmIssue } from "./ym-status"
import { spotifyWidget } from "./spotify-widget"
import { clearSpotifyIssue, detectSpotifyPreview, detectSpotifyTrackEnded, raiseSpotifyIssue } from "./spotify-status"

const START_TIMEOUT_MS = 12_000 // попросили играть, а PLAYING нет — сообщаем, что не запускается
const PREVIEW_SEC = 30 // столько играют треки без подписки

// Плеер живёт вне React: держит очередь (песня + выбранный источник), таймер «90 секунд»
// и командует виджетами Яндекс Музыки, Spotify и прямым аудиопотоком.

type Status = "idle" | "loading" | "playing" | "paused" | "changing"

export type QueueItem = {
  id: string
  source: TrackSourceKind
}

export type PlayerState = {
  queue: QueueItem[]
  qi: number
  status: Status
  elapsed: number // сколько играет текущий трек, секунд
  preview: QueueItem | null // трек, запущенный из базы, вне очереди
  activeSource: TrackSourceKind | null // активный источник текущего трека
  time: number
  duration: number
  paused: boolean
  error: string | null
}

class Player {
  private gen = 0
  private pending: number | null = null // куда идёт автоматический переход
  private wantYmTrackId: string | null = null // какой trackId мы попросили у виджета ЯМ
  private wantSpotifyUri: string | null = null
  private failures = 0 // подряд недоступных треков — чтобы не крутиться бесконечно
  private startTimer: ReturnType<typeof setTimeout> | undefined
  private spotifyStartTimer: ReturnType<typeof setTimeout> | undefined
  private spotifyDurationSec = 0
  private spotifyLastPosMs = 0
  private audio = new Audio()
  private context: AudioContext | null = null
  private gain: GainNode | null = null
  private audioUrl: string | null = null
  private audioRequest: AbortController | null = null
  private s: Omit<PlayerState, "time" | "duration" | "paused" | "activeSource"> = {
    queue: [], qi: 0, status: "idle", elapsed: 0, preview: null, error: null,
  }
  private snap: PlayerState = { ...this.s, activeSource: null, time: 0, duration: 0, paused: true }
  private listeners = new Set<() => void>()

  constructor() {
    this.audio.preload = "auto"
    this.audio.addEventListener("playing", () => {
      if (this.isDirect() && this.audioUrl && this.s.status === "loading") this.emit({ status: "playing", error: null })
    })
    this.audio.addEventListener("loadedmetadata", () => this.isDirect() && this.emit())
    this.audio.addEventListener("ended", () => {
      if (!this.isDirect() || this.s.status !== "playing") return
      if (this.s.preview != null) this.stop()
      else this.advance()
    })
    this.audio.addEventListener("error", () => {
      if (this.isDirect() && this.audioUrl) this.emit({ status: "paused", error: "Браузер не смог воспроизвести аудиофайл. Проверьте ссылку и формат файла." })
    })
    registerAudio("player", () => this.yieldAudio())
    ymWidget.on((e) => {
      if (e.type === "state") this.onWidgetState(e.trackId, e.status)
      if (e.type === "error") this.onWidgetError()
    })
    spotifyWidget.on((e) => {
      if (e.type === "update") this.onSpotifyUpdate(e)
      if (e.type === "blocked") this.onSpotifyBlocked(e.reason)
    })

    let last = performance.now()
    setInterval(() => {
      const now = performance.now()
      const dt = (now - last) / 1000
      last = now
      if (this.s.status === "playing") {
        if (this.isDirect()) this.s.elapsed = this.audio.currentTime
        else if (!this.isSpotify()) this.s.elapsed += dt
        const cfg = getSettings()
        if (cfg.timed && this.s.preview == null && this.s.elapsed >= cfg.timedSec) this.advance()
      }
      this.applyVolume()
      this.emit()
    }, 250)
  }

  // ---------- подписка ----------
  subscribe = (fn: () => void) => (this.listeners.add(fn), () => void this.listeners.delete(fn))
  getSnapshot = () => this.snap
  private emit(patch?: Partial<typeof this.s>) {
    if (patch) Object.assign(this.s, patch)
    const item = this.currentItem()
    const t = item ? getTracks().byId.get(item.id) : undefined
    const activeSource = item && t ? (t.sources[item.source] ? item.source : pickTrackSource(t)) : null
    const duration = activeSource === "audio" && Number.isFinite(this.audio.duration)
      ? this.audio.duration
      : activeSource === "spotify" && this.spotifyDurationSec > 0
        ? this.spotifyDurationSec
        : t?.durationMs ? t.durationMs / 1000 : 0
    this.snap = {
      ...this.s,
      activeSource,
      time: this.s.status === "idle" ? 0 : this.s.elapsed,
      duration,
      paused: this.s.status !== "playing" && this.s.status !== "loading",
    }
    this.listeners.forEach((fn) => fn())
  }

  currentItem(): QueueItem | undefined {
    return this.s.preview ?? this.s.queue[this.s.qi]
  }

  current(): Track | undefined {
    const item = this.currentItem()
    return item ? getTracks().byId.get(item.id) : undefined
  }

  currentSource(): TrackSourceKind | null {
    const item = this.currentItem()
    const t = item ? getTracks().byId.get(item.id) : undefined
    if (!item || !t) return null
    return t.sources[item.source] ? item.source : pickTrackSource(t)
  }

  private isDirect() { return this.currentSource() === "audio" }
  private isSpotify() { return this.currentSource() === "spotify" }

  private unlockAudio() {
    if (!this.context) {
      this.context = new AudioContext()
      this.gain = this.context.createGain()
      this.context.createMediaElementSource(this.audio).connect(this.gain).connect(this.context.destination)
    }
    return this.context.resume()
  }

  private applyVolume() {
    if (!this.gain || !this.context || !this.isDirect()) return
    const cfg = getSettings()
    const limit = cfg.timed && this.s.preview == null ? Math.min(this.audio.duration, cfg.timedSec) : this.audio.duration
    const fade = cfg.fadeOut ? fadeGain(this.audio.currentTime, limit, cfg.fadeSec) : 1
    this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, cfg.vol / 100)) * fade, this.context.currentTime, 0.04)
  }

  private releaseAudio() {
    this.audioRequest?.abort()
    this.audioRequest = null
    this.audio.pause()
    if (this.audioUrl) URL.revokeObjectURL(this.audioUrl)
    this.audioUrl = null
    this.audio.removeAttribute("src")
    this.audio.load()
  }

  private async startAudio(t: Track, generation: number) {
    const src = t.sources.audio
    if (!src) return
    const request = new AbortController()
    this.audioRequest = request
    const timeout = setTimeout(() => request.abort(new DOMException("Audio timeout", "TimeoutError")), 60_000)
    try {
      await this.unlockAudio()
      if (generation !== this.gen) return
      const blob = await fetchAudio(src.url, src.auth, getAudioCredentials(t.id), request.signal)
      if (generation !== this.gen) return
      this.audioUrl = URL.createObjectURL(blob)
      this.audio.src = this.audioUrl
      this.gain?.gain.setValueAtTime(Math.max(0, Math.min(1, getSettings().vol / 100)), this.context!.currentTime)
      await this.audio.play()
    } catch (error) {
      if (generation !== this.gen) return
      const message = request.signal.reason?.name === "TimeoutError" ? "Аудиофайл загружается слишком долго. Попробуйте ещё раз." : error instanceof DOMException && error.name === "NotAllowedError" ? "Нажмите «Играть» ещё раз, чтобы браузер разрешил звук." : error instanceof Error ? error.message : "Не удалось включить аудиофайл."
      this.emit({ status: "paused", error: message })
    } finally {
      clearTimeout(timeout)
      if (this.audioRequest === request) this.audioRequest = null
    }
  }

  private async resumeAudio() {
    if (!this.audioUrl) return this.startCurrent()
    const generation = ++this.gen
    this.emit({ status: "loading", error: null })
    try {
      await this.unlockAudio()
      if (generation !== this.gen) return
      this.applyVolume()
      await this.audio.play()
    } catch {
      if (generation === this.gen) this.emit({ status: "paused", error: "Не удалось продолжить воспроизведение. Попробуйте включить трек заново." })
    }
  }

  // ---------- события виджета ЯМ ----------
  private onWidgetState(trackId: string | null, status: string) {
    if (this.isDirect() || this.isSpotify() || trackId !== this.wantYmTrackId || this.s.status === "idle" || this.s.status === "changing") return
    if (status === "PLAYING") {
      this.failures = 0
      this.waitStart(false)
      if (this.s.status !== "playing") this.emit({ status: "playing" })
    } else if (status === "PAUSED" && this.s.status === "playing") {
      this.emit({ status: "paused" })
    } else if (status === "ENDED" && this.s.status === "playing") {
      this.checkPreview()
      if (this.s.preview != null) return this.emit({ preview: null, status: "idle" })
      this.advance()
    }
  }

  private checkPreview() {
    const len = (this.current()?.durationMs ?? 0) / 1000
    const e = this.s.elapsed
    if (len > PREVIEW_SEC + 15 && e > PREVIEW_SEC - 8 && e < PREVIEW_SEC + 8) raiseYmIssue("preview")
    else if (e > PREVIEW_SEC + 15) clearYmIssue("preview")
  }

  // ---------- события виджета Spotify ----------
  private onSpotifyUpdate(e: { playingURI: string | null; isPaused: boolean; isBuffering: boolean; positionMs: number; durationMs: number }) {
    if (!this.isSpotify() || this.s.status === "idle" || this.s.status === "changing") return
    if (this.wantSpotifyUri && e.playingURI && e.playingURI !== this.wantSpotifyUri) return

    const prevPlaying = this.s.status === "playing"
    const prevPosMs = this.spotifyLastPosMs
    const prevDurMs = this.spotifyDurationSec * 1000

    if (e.durationMs > 0) {
      this.spotifyDurationSec = e.durationMs / 1000
      const mode = detectSpotifyPreview(e.durationMs, this.current()?.durationMs)
      if (mode === "preview") raiseSpotifyIssue("preview")
      else if (mode === "full") clearSpotifyIssue("preview")
    }

    const ended = detectSpotifyTrackEnded(
      { positionMs: prevPosMs, durationMs: prevDurMs, playing: prevPlaying },
      { positionMs: e.positionMs, durationMs: e.durationMs, isPaused: e.isPaused },
    )
    this.spotifyLastPosMs = e.positionMs

    if (ended) {
      if (this.s.preview != null) return this.emit({ preview: null, status: "idle", elapsed: 0 })
      return this.advance()
    }

    if (!e.isPaused) {
      this.failures = 0
      this.waitSpotifyStart(false)
      this.s.elapsed = e.positionMs / 1000
      const cfg = getSettings()
      if (cfg.timed && this.s.preview == null && this.s.elapsed >= cfg.timedSec) {
        this.emit({ status: "playing", error: null })
        return this.advance()
      }
      this.emit({ status: "playing", error: null })
    } else if (prevPlaying && !e.isBuffering) {
      this.s.elapsed = e.positionMs / 1000
      this.emit({ status: "paused" })
    } else if (this.s.status === "paused") {
      this.s.elapsed = e.positionMs / 1000
      this.emit()
    }
  }

  private onSpotifyBlocked(reason: string) {
    if (!this.isSpotify()) return
    this.waitSpotifyStart(false)
    if (this.s.status === "loading" || this.s.status === "playing") {
      this.emit({ status: "paused", error: reason })
    }
  }

  private pauseSource() {
    this.waitStart(false)
    this.waitSpotifyStart(false)
    ymWidget.pause()
    spotifyWidget.pause()
    this.audio.pause()
  }

  private waitStart(on: boolean) {
    clearTimeout(this.startTimer)
    if (on) this.startTimer = setTimeout(() => raiseYmIssue("stuck"), START_TIMEOUT_MS)
    else clearYmIssue("stuck")
  }

  private waitSpotifyStart(on: boolean) {
    clearTimeout(this.spotifyStartTimer)
    if (on) this.spotifyStartTimer = setTimeout(() => raiseSpotifyIssue("stuck"), START_TIMEOUT_MS)
    else clearSpotifyIssue("stuck")
  }

  private onWidgetError() {
    if (this.isDirect() || this.isSpotify()) return
    if (this.s.status !== "loading" && this.s.status !== "playing") return
    raiseYmIssue("unavailable", 6_000)
    if (this.s.preview != null) return this.emit({ preview: null, status: "idle" })
    const n = this.s.queue.length
    if (++this.failures >= Math.min(n, 10)) return this.stop()
    this.switchTo((this.s.qi + 1) % n)
  }

  // ---------- запуск трека ----------
  private startTrack(item: QueueItem | undefined) {
    if (!item) return this.stop()
    const t = getTracks().byId.get(item.id)
    if (!t) return this.stop()
    const source = t.sources[item.source] ? item.source : pickTrackSource(t)
    if (!source) return this.stop()

    const generation = ++this.gen
    this.pauseSource()
    this.releaseAudio()
    this.wantYmTrackId = null
    this.wantSpotifyUri = null
    this.spotifyDurationSec = 0
    this.spotifyLastPosMs = 0
    claimAudio("player")
    this.emit({ status: "loading", elapsed: 0, error: null })

    if (source === "audio") {
      void this.startAudio(t, generation)
      return
    }
    if (source === "spotify") {
      const sp = t.sources.spotify
      if (!sp) {
        this.emit({ status: "paused", error: "У трека не указана ссылка Spotify." })
        return
      }
      const uri = spotifySourceUri(sp)
      this.wantSpotifyUri = uri
      spotifyWidget.playUri(uri)
      this.waitSpotifyStart(true)
      return
    }
    const ym = t.sources.yandex
    if (!ym) {
      this.emit({ status: "paused", error: "У трека не указана ссылка Яндекс Музыки." })
      return
    }
    this.wantYmTrackId = ym.trackId
    ymWidget.playTracks([{ trackId: ym.trackId, albumId: ym.albumId, title: t.title, subtitle: t.artist }])
    this.waitStart(true)
  }

  private startCurrent() {
    this.startTrack(this.currentItem())
  }

  private async changeTo(i: number) {
    const g = ++this.gen
    this.pending = i
    this.emit({ status: "changing" })
    this.pauseSource()
    if (getSettings().bta) await playSignal()
    if (g !== this.gen) return
    this.pending = null
    this.emit({ qi: i })
    this.startCurrent()
  }

  private switchTo(i: number) {
    this.gen++
    this.pending = null
    stopSignal()
    this.emit({ qi: i })
    this.startCurrent()
  }

  private advance() {
    if (this.s.status !== "playing") return
    const n = this.s.queue.length
    this.changeTo(getSettings().repeat ? this.s.qi : (this.s.qi + 1) % n)
  }

  private yieldAudio() {
    if (this.s.status === "changing") return this.stop()
    if (this.s.status === "playing" || this.s.status === "loading") {
      this.gen++
      this.audioRequest?.abort()
      this.pauseSource()
      this.emit({ status: "paused" })
    }
  }

  // ---------- публичные действия ----------
  setQueue(items: QueueItem[]) {
    const wasPlaying = this.s.status !== "idle" && this.s.preview == null
    const cur = this.s.queue[this.s.qi]
    const keep = wasPlaying && cur ? items.findIndex((x) => x.id === cur.id) : -1
    if (keep >= 0 && cur) {
      // Если текущая песня осталась в подборке и источник по-прежнему есть — не прерываем воспроизведение
      const t = getTracks().byId.get(cur.id)
      const next = items.map((x, idx) => (idx === keep && t?.sources[cur.source] ? { ...x, source: cur.source } : x))
      return this.emit({ queue: next, qi: keep })
    }
    this.stop()
    this.emit({ queue: items, qi: 0 })
  }

  togglePlay() {
    if (this.s.status === "idle") {
      if (!this.s.queue.length) return
      this.failures = 0
      return this.startCurrent()
    }
    if (this.s.status === "changing" && this.pending != null) return this.switchTo(this.pending)
    if (this.s.status === "paused") {
      claimAudio("player")
      if (this.isDirect()) return void this.resumeAudio()
      if (this.isSpotify()) {
        if (!this.wantSpotifyUri) return this.startCurrent()
        spotifyWidget.resume()
        this.waitSpotifyStart(true)
        this.emit({ status: "loading", error: null })
        return
      }
      ymWidget.resume()
      this.waitStart(true)
      this.emit({ status: "loading" })
    } else {
      this.gen++
      this.audioRequest?.abort()
      this.pauseSource()
      this.emit({ status: "paused" })
    }
  }

  playAt(i: number) {
    this.failures = 0
    if (this.s.preview != null) this.emit({ preview: null })
    if (this.s.status === "idle") {
      this.emit({ qi: i })
      return this.startCurrent()
    }
    this.switchTo(i)
  }

  // Переключить источник песни прямо в очереди и сразу включить его
  switchSource(i: number, source: TrackSourceKind) {
    if (i < 0 || i >= this.s.queue.length) return
    const item = this.s.queue[i]
    const t = getTracks().byId.get(item.id)
    if (!t?.sources[source]) return
    this.failures = 0
    const queue = this.s.queue.map((x, idx) => (idx === i ? { ...x, source } : x))
    if (this.s.preview != null) this.s.preview = null
    this.s.queue = queue
    if (this.s.status === "idle") {
      this.emit({ queue, qi: i })
      return this.startCurrent()
    }
    this.switchTo(i)
  }

  switchCurrentSource(source: TrackSourceKind) {
    if (this.s.preview != null) {
      return this.preview(this.s.preview.id, source)
    }
    if (this.s.queue.length > 0) {
      return this.switchSource(this.s.qi, source)
    }
  }

  next() {
    const n = this.s.queue.length
    if (!n) return
    if (this.s.status === "idle") return this.emit({ qi: (this.s.qi + 1) % n })
    this.switchTo(this.pending ?? (this.s.qi + 1) % n)
  }

  prev() {
    const n = this.s.queue.length
    if (!n) return
    if ((this.s.status === "playing" || this.s.status === "paused") && this.s.elapsed > 3) return this.switchTo(this.s.qi)
    if (this.s.status === "idle") return this.emit({ qi: (this.s.qi - 1 + n) % n })
    this.switchTo((this.s.qi - 1 + n) % n)
  }

  removeFromQueue(id: string) {
    const idx = this.s.queue.findIndex((x) => x.id === id)
    if (idx < 0) return
    const queue = this.s.queue.filter((x) => x.id !== id)
    const isCur = idx === this.s.qi && this.s.status !== "idle" && this.s.preview == null
    let qi = idx < this.s.qi ? this.s.qi - 1 : this.s.qi
    if (this.pending != null && idx < this.pending) this.pending--
    if (!queue.length) {
      this.stop()
      return this.emit({ queue, qi: 0 })
    }
    if (qi >= queue.length) qi = 0
    if (this.pending != null && this.pending >= queue.length) this.pending = 0
    this.s.queue = queue
    if (isCur) return this.switchTo(qi)
    this.emit({ qi })
  }

  forgetTrack(id: string) {
    if (this.s.preview?.id === id) this.stop()
    this.removeFromQueue(id)
  }

  seek(time: number) {
    if (this.isDirect()) {
      if (!this.audioUrl || !Number.isFinite(this.audio.duration)) return
      this.audio.currentTime = Math.max(0, Math.min(time, this.audio.duration))
      this.emit({ elapsed: this.audio.currentTime })
      this.applyVolume()
      return
    }
    if (this.isSpotify()) {
      const duration = this.spotifyDurationSec || (this.current()?.durationMs ? this.current()!.durationMs! / 1000 : 0)
      if (duration <= 0) return
      const clamped = Math.max(0, Math.min(time, duration))
      spotifyWidget.seek(clamped)
      this.spotifyLastPosMs = clamped * 1000
      this.emit({ elapsed: clamped })
    }
  }

  stop() {
    this.gen++
    this.pending = null
    this.wantYmTrackId = null
    this.wantSpotifyUri = null
    this.spotifyDurationSec = 0
    this.spotifyLastPosMs = 0
    if (this.s.status !== "idle") this.pauseSource()
    this.releaseAudio()
    stopSignal()
    this.emit({ status: "idle", elapsed: 0, preview: null, error: null })
  }

  // Прослушивание песни из базы треков — вне очереди, с выбором конкретного источника
  preview(id: string, requestedSource?: TrackSourceKind) {
    const t = getTracks().byId.get(id)
    if (!t) return
    const source = requestedSource && t.sources[requestedSource]
      ? requestedSource
      : pickTrackSource(t, getSettings().preferSource)
    if (!source) return

    if (this.s.preview?.id === id && this.s.preview.source === source) return this.togglePlay()
    this.stop()
    const item: QueueItem = { id, source }
    this.emit({ preview: item })
    this.startTrack(item)
  }
}

export const player = new Player()
export const usePlayer = () => useSyncExternalStore(player.subscribe, player.getSnapshot)

export function buildQueue(
  tracks: Track[],
  intervals: Interval[],
  shuffle: boolean,
  sourceFilter: TrackSource = "all",
  tags: string[] = [],
  preferred: TrackSourceKind = "yandex",
): QueueItem[] {
  const list = tracks.filter((t) =>
    !isDisliked(t.id)
    && intervals.some((i) => t.bpm >= i.from && t.bpm <= i.to)
    && matchesTrackSource(t, sourceFilter)
    && tags.every((tag) => t.tags?.some((value) => value.toLocaleLowerCase("ru") === tag.toLocaleLowerCase("ru"))),
  )
  if (shuffle) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[list[i], list[j]] = [list[j], list[i]]
    }
  } else {
    list.sort((a, b) => a.bpm - b.bpm || `${a.artist} ${a.title}`.localeCompare(`${b.artist} ${b.title}`, "ru"))
  }

  const items: QueueItem[] = []
  for (const t of list) {
    const src =
      sourceFilter === "yandex" || sourceFilter === "spotify" || sourceFilter === "audio"
        ? sourceFilter
        : pickTrackSource(t, preferred)
    if (src) items.push({ id: t.id, source: src })
  }
  return items
}
