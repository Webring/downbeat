import { useSyncExternalStore } from "react"
import { localTrackLabel, type LocalHealth, type LocalTrack } from "@hustle/shared/local"
import { getSettings, setSettings, type Interval } from "./settings"
import { fadeGain } from "./track-data"
import { detectBpmFromBlob } from "./bpm-detect"
import { playSignal, stopSignal } from "./signal"
import { isDisliked } from "./marks"
import { claimAudio, registerAudio } from "./focus"

export { localTrackLabel, type LocalHealth, type LocalTrack }

type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error"
type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "changing"

export type LocalPlayerState = {
  connection: ConnectionStatus
  health: LocalHealth | null
  connectionError: string | null
  authRequired: boolean
  rescanning: boolean
  detectingId: string | null
  batchBpm: { done: number; total: number } | null
  tracks: LocalTrack[]
  folders: string[]
  queue: string[]
  qi: number
  status: PlaybackStatus
  time: number
  duration: number
  paused: boolean
  playbackError: string | null
}

const TOKEN_KEY = "hustle-player:local-token"

export function getLocalToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || ""
  } catch {
    return ""
  }
}

export function setLocalToken(value: string) {
  try {
    if (value.trim()) sessionStorage.setItem(TOKEN_KEY, value.trim())
    else sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  if (!trimmed) return "http://127.0.0.1:4123"
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `http://${trimmed}`
}

export function localMarkId(trackId: string): string {
  return `local:${trackId}`
}

function authHeaders(token: string): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {}
}

class LocalPlayer {
  private audio = new Audio()
  private context: AudioContext | null = null
  private gain: GainNode | null = null
  private gen = 0
  private pending: number | null = null
  private cancelBatch = false
  private byId = new Map<string, LocalTrack>()
  private listeners = new Set<() => void>()
  private state: LocalPlayerState = {
    connection: "disconnected",
    health: null,
    connectionError: null,
    authRequired: false,
    rescanning: false,
    detectingId: null,
    batchBpm: null,
    tracks: [],
    folders: [],
    queue: [],
    qi: 0,
    status: "idle",
    time: 0,
    duration: 0,
    paused: true,
    playbackError: null,
  }

  constructor() {
    this.audio.preload = "auto"
    this.audio.crossOrigin = "anonymous"

    this.audio.addEventListener("playing", () => {
      if (this.state.status === "loading" || this.state.status === "paused") {
        this.emit({ status: "playing", playbackError: null })
      }
    })
    this.audio.addEventListener("pause", () => {
      if (this.state.status === "playing") this.emit({ status: "paused" })
    })
    this.audio.addEventListener("loadedmetadata", () => {
      this.emit({ duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0 })
    })
    this.audio.addEventListener("ended", () => {
      if (this.state.status !== "playing") return
      this.advance()
    })
    this.audio.addEventListener("error", () => {
      if (this.state.status === "loading" || this.state.status === "playing") {
        this.emit({ status: "paused", playbackError: "Не удалось воспроизвести локальный аудиофайл. Проверьте подключение к агенту." })
      }
    })

    registerAudio("local-player", () => this.yieldAudio())

    setInterval(() => {
      if (this.state.status === "playing") {
        const time = this.audio.currentTime
        const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : this.state.duration
        this.applyVolume()
        this.emit({ time, duration })
        const cfg = getSettings()
        if (cfg.timed && time >= cfg.timedSec) this.advance()
      }
    }, 200)
  }

  subscribe = (fn: () => void) => (this.listeners.add(fn), () => void this.listeners.delete(fn))
  getSnapshot = () => this.state

  private emit(patch?: Partial<LocalPlayerState>) {
    const next = patch ? { ...this.state, ...patch } : { ...this.state }
    next.paused = next.status !== "playing" && next.status !== "loading"
    this.state = next
    this.listeners.forEach((fn) => fn())
  }

  getTrack(id: string | undefined): LocalTrack | undefined {
    return id ? this.byId.get(id) : undefined
  }

  current(): LocalTrack | undefined {
    return this.byId.get(this.state.queue[this.state.qi])
  }

  audioUrl(id: string): string {
    const base = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    return `${base}/api/tracks/${id}/audio${token ? `?token=${encodeURIComponent(token)}` : ""}`
  }

  coverUrl(track: LocalTrack | undefined): string | null {
    if (!track?.hasCover) return null
    const base = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    return `${base}/api/tracks/${track.id}/cover${token ? `?token=${encodeURIComponent(token)}` : ""}`
  }

  // ---------- связь с локальным агентом ----------
  async connect(rawUrl?: string, rawToken?: string): Promise<boolean> {
    const url = normalizeServerUrl(rawUrl ?? getSettings().localServerUrl)
    const token = rawToken !== undefined ? rawToken.trim() : getLocalToken()
    setSettings({ localServerUrl: url })
    if (rawToken !== undefined) setLocalToken(token)

    this.emit({ connection: "connecting", connectionError: null })
    try {
      const healthRes = await fetch(`${url}/api/health`)
      if (!healthRes.ok) throw new Error(`Downbeat Deck ответил кодом ${healthRes.status}.`)
      const health = (await healthRes.json()) as LocalHealth
      if (!health.ok || (health.name !== "downbeat-deck" && health.name !== "hustle-local-agent")) {
        throw new Error("По этому адресу работает другой сервис, не Downbeat Deck.")
      }

      const tracksRes = await fetch(`${url}/api/tracks`, { headers: authHeaders(token) })
      if (tracksRes.status === 401) {
        this.emit({
          connection: "error",
          health,
          authRequired: true,
          connectionError: `Downbeat Deck требует токен доступа. Скопируйте его через иконку в трее («Скопировать токен доступа») или в панели управления (${url}).`,
        })
        return false
      }
      if (!tracksRes.ok) throw new Error(`Не удалось получить список треков (HTTP ${tracksRes.status}).`)
      const data = (await tracksRes.json()) as { tracks: LocalTrack[]; folders: string[] }
      this.setLibrary(data.tracks, data.folders, health)
      return true
    } catch (err) {
      const msg = err instanceof TypeError
        ? `Не удалось подключиться к ${url}. Запустите Downbeat Deck на компьютере.`
        : err instanceof Error
          ? err.message
          : "Ошибка подключения к Downbeat Deck."
      this.emit({ connection: "error", connectionError: msg })
      return false
    }
  }

  private setLibrary(tracks: LocalTrack[], folders: string[], health: LocalHealth | null) {
    this.byId = new Map(tracks.map((t) => [t.id, t]))
    this.emit({
      connection: "connected",
      health: health ? { ...health, trackCount: tracks.length, folders } : this.state.health,
      connectionError: null,
      authRequired: health?.authRequired ?? false,
      tracks,
      folders,
    })
  }

  async rescan(): Promise<void> {
    const url = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    this.emit({ rescanning: true, connectionError: null })
    try {
      const res = await fetch(`${url}/api/rescan`, { method: "POST", headers: authHeaders(token) })
      if (!res.ok) throw new Error(`Пересканирование не удалось (HTTP ${res.status}).`)
      await this.connect(url, token)
    } catch (err) {
      this.emit({ connectionError: err instanceof Error ? err.message : "Не удалось пересканировать папки." })
    } finally {
      this.emit({ rescanning: false })
    }
  }

  async pickFolder(): Promise<boolean> {
    const url = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    const res = await fetch(`${url}/api/pick-folder`, { method: "POST", headers: authHeaders(token) })
    const body = (await res.json()) as { cancelled?: boolean; error?: string }
    if (!res.ok) throw new Error(body.error || "Не удалось открыть диалог выбора папки.")
    if (body.cancelled) return false
    await this.connect(url, token)
    return true
  }

  async addFolder(path: string): Promise<void> {
    const url = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    const res = await fetch(`${url}/api/folders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ path }),
    })
    const body = (await res.json()) as { error?: string }
    if (!res.ok) throw new Error(body.error || `Ошибка добавления папки (HTTP ${res.status}).`)
    await this.connect(url, token)
  }

  async removeFolder(path: string): Promise<void> {
    const url = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    const res = await fetch(`${url}/api/folders`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ path }),
    })
    const body = (await res.json()) as { error?: string }
    if (!res.ok) throw new Error(body.error || `Ошибка удаления папки (HTTP ${res.status}).`)
    await this.connect(url, token)
  }

  async updateTrackMeta(id: string, patch: { title?: string; artist?: string; bpm?: number | null; tags?: string[] }): Promise<LocalTrack> {
    const url = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    const res = await fetch(`${url}/api/tracks/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify(patch),
    })
    const body = (await res.json()) as LocalTrack & { error?: string }
    if (!res.ok) throw new Error(body.error || `Не удалось сохранить метаданные (HTTP ${res.status}).`)
    this.byId.set(id, body)
    this.emit({ tracks: this.state.tracks.map((t) => (t.id === id ? body : t)) })
    return body
  }

  // Загрузка локального трека как File для передачи в Репитер и Тренажёр
  async fetchTrackFile(id: string): Promise<{ track: LocalTrack; file: File }> {
    const url = normalizeServerUrl(getSettings().localServerUrl)
    const token = getLocalToken()
    let track = this.byId.get(id)
    if (!track) {
      const metaRes = await fetch(`${url}/api/tracks/${id}`, { headers: authHeaders(token) })
      if (!metaRes.ok) throw new Error("Трек не найден в локальном агенте. Проверьте, что агент запущен.")
      track = (await metaRes.json()) as LocalTrack
      this.byId.set(track.id, track)
    }
    const audioRes = await fetch(this.audioUrl(id), { headers: authHeaders(token) })
    if (!audioRes.ok) throw new Error(`Не удалось загрузить аудиофайл (HTTP ${audioRes.status}).`)
    const blob = await audioRes.blob()
    const baseName = localTrackLabel(track) || track.title || track.id
    const safeName = baseName.replace(/[/\\:*?"<>|]/g, "_")
    const fileName = track.ext ? `${safeName}.${track.ext}` : safeName
    const file = new File([blob], fileName, { type: blob.type || "audio/mpeg", lastModified: track.mtimeMs })
    return { track, file }
  }

  // Определение BPM трека через общий анализатор @hustle/shared/rhythm + сохранение в агенте
  async detectAndSaveBpm(id: string): Promise<{ bpm: number; weak: boolean }> {
    this.emit({ detectingId: id })
    try {
      const { file } = await this.fetchTrackFile(id)
      const result = await detectBpmFromBlob(file)
      await this.updateTrackMeta(id, { bpm: result.bpm })
      return result
    } finally {
      if (this.state.detectingId === id) this.emit({ detectingId: null })
    }
  }

  async detectMissingBpms(ids: string[]): Promise<void> {
    if (!ids.length || this.state.batchBpm) return
    this.cancelBatch = false
    this.emit({ batchBpm: { done: 0, total: ids.length } })
    let done = 0
    try {
      for (const id of ids) {
        if (this.cancelBatch) break
        try {
          await this.detectAndSaveBpm(id)
        } catch {
          /* пропускаем нечитаемые файлы */
        }
        done++
        this.emit({ batchBpm: { done, total: ids.length } })
      }
    } finally {
      this.emit({ batchBpm: null, detectingId: null })
    }
  }

  stopBatchBpm() {
    this.cancelBatch = true
  }

  // ---------- воспроизведение ----------
  private unlockAudio() {
    if (!this.context) {
      this.context = new AudioContext()
      this.gain = this.context.createGain()
      this.context.createMediaElementSource(this.audio).connect(this.gain).connect(this.context.destination)
    }
    return this.context.resume()
  }

  private applyVolume() {
    if (!this.gain || !this.context) return
    const cfg = getSettings()
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.state.duration
    const limit = cfg.timed ? Math.min(dur || cfg.timedSec, cfg.timedSec) : dur
    const fade = cfg.fadeOut ? fadeGain(this.audio.currentTime, limit, cfg.fadeSec) : 1
    this.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, cfg.vol / 100)) * fade, this.context.currentTime, 0.04)
  }

  setVolume(vol: number) {
    setSettings({ vol: Math.max(0, Math.min(100, Math.round(vol))) })
    this.applyVolume()
  }

  private async startCurrent() {
    const track = this.current()
    if (!track) return this.stop()
    const gen = ++this.gen
    claimAudio("local-player")
    this.audio.pause()
    this.emit({
      status: "loading",
      time: 0,
      duration: track.durationMs ? track.durationMs / 1000 : 0,
      playbackError: null,
    })
    try {
      await this.unlockAudio()
      if (gen !== this.gen) return
      this.audio.src = this.audioUrl(track.id)
      this.audio.currentTime = 0
      this.gain?.gain.setValueAtTime(Math.max(0, Math.min(1, getSettings().vol / 100)), this.context!.currentTime)
      await this.audio.play()
    } catch (err) {
      if (gen !== this.gen) return
      const msg = err instanceof DOMException && err.name === "NotAllowedError"
        ? "Нажмите «Играть» ещё раз, чтобы браузер разрешил звук."
        : "Не удалось включить локальный трек."
      this.emit({ status: "paused", playbackError: msg })
    }
  }

  private async changeTo(i: number) {
    const g = ++this.gen
    this.pending = i
    this.emit({ status: "changing" })
    this.audio.pause()
    if (getSettings().bta) await playSignal()
    if (g !== this.gen) return
    this.pending = null
    this.emit({ qi: i })
    void this.startCurrent()
  }

  private switchTo(i: number) {
    this.gen++
    this.pending = null
    stopSignal()
    this.emit({ qi: i })
    void this.startCurrent()
  }

  private advance() {
    if (this.state.status !== "playing") return
    const n = this.state.queue.length
    if (!n) return this.stop()
    void this.changeTo(getSettings().repeat ? this.state.qi : (this.state.qi + 1) % n)
  }

  private yieldAudio() {
    if (this.state.status === "changing") return this.stop()
    if (this.state.status === "playing" || this.state.status === "loading") {
      this.gen++
      this.audio.pause()
      this.emit({ status: "paused" })
    }
  }

  setQueue(ids: string[]) {
    const wasPlaying = this.state.status !== "idle"
    const curId = this.state.queue[this.state.qi]
    const keep = wasPlaying ? ids.indexOf(curId) : -1
    if (keep >= 0) return this.emit({ queue: ids, qi: keep })
    this.stop()
    this.emit({ queue: ids, qi: 0 })
  }

  togglePlay() {
    if (this.state.status === "idle") {
      if (!this.state.queue.length) return
      return void this.startCurrent()
    }
    if (this.state.status === "changing" && this.pending != null) return this.switchTo(this.pending)
    if (this.state.status === "paused") {
      claimAudio("local-player")
      if (!this.audio.src) return void this.startCurrent()
      this.emit({ status: "loading", playbackError: null })
      void this.unlockAudio()
        .then(() => {
          this.applyVolume()
          return this.audio.play()
        })
        .catch(() => this.emit({ status: "paused", playbackError: "Не удалось продолжить воспроизведение." }))
    } else {
      this.gen++
      this.audio.pause()
      this.emit({ status: "paused" })
    }
  }

  playAt(i: number) {
    if (this.state.status === "idle") {
      this.emit({ qi: i })
      return void this.startCurrent()
    }
    this.switchTo(i)
  }

  next() {
    const n = this.state.queue.length
    if (!n) return
    if (this.state.status === "idle") return this.emit({ qi: (this.state.qi + 1) % n })
    this.switchTo(this.pending ?? (this.state.qi + 1) % n)
  }

  prev() {
    const n = this.state.queue.length
    if (!n) return
    if ((this.state.status === "playing" || this.state.status === "paused") && this.state.time > 3) {
      return this.seek(0)
    }
    if (this.state.status === "idle") return this.emit({ qi: (this.state.qi - 1 + n) % n })
    this.switchTo((this.state.qi - 1 + n) % n)
  }

  seek(time: number) {
    const dur = Number.isFinite(this.audio.duration) ? this.audio.duration : this.state.duration
    if (!dur) return
    const clamped = Math.max(0, Math.min(time, dur))
    this.audio.currentTime = clamped
    this.emit({ time: clamped })
    this.applyVolume()
  }

  removeFromQueue(trackId: string) {
    const idx = this.state.queue.indexOf(trackId)
    if (idx < 0) return
    const queue = this.state.queue.filter((x) => x !== trackId)
    const isCur = idx === this.state.qi && this.state.status !== "idle"
    let qi = idx < this.state.qi ? this.state.qi - 1 : this.state.qi
    if (this.pending != null && idx < this.pending) this.pending--
    if (!queue.length) {
      this.stop()
      return this.emit({ queue, qi: 0 })
    }
    if (qi >= queue.length) qi = 0
    if (this.pending != null && this.pending >= queue.length) this.pending = 0
    this.emit({ queue, qi })
    if (isCur) this.switchTo(qi)
  }

  stop() {
    this.gen++
    this.pending = null
    this.audio.pause()
    this.audio.removeAttribute("src")
    this.audio.load()
    stopSignal()
    this.emit({ status: "idle", time: 0, duration: 0, playbackError: null })
  }
}

export const localPlayer = new LocalPlayer()
export const useLocalPlayer = () => useSyncExternalStore(localPlayer.subscribe, localPlayer.getSnapshot)

export function buildLocalQueue(
  tracks: LocalTrack[],
  intervals: Interval[],
  shuffle: boolean,
  includeNoBpm: boolean,
  folder = "",
  tags: string[] = [],
): string[] {
  const list = tracks.filter((t) => {
    if (isDisliked(localMarkId(t.id))) return false
    if (folder && t.folder !== folder) return false
    if (t.bpm == null) {
      if (!includeNoBpm) return false
    } else if (!intervals.some((i) => t.bpm! >= i.from && t.bpm! <= i.to)) {
      return false
    }
    if (!tags.every((tag) => t.tags.some((v) => v.toLocaleLowerCase("ru") === tag.toLocaleLowerCase("ru")))) {
      return false
    }
    return true
  })

  if (shuffle) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[list[i], list[j]] = [list[j], list[i]]
    }
  } else {
    list.sort((a, b) => (a.bpm ?? 999) - (b.bpm ?? 999) || localTrackLabel(a).localeCompare(localTrackLabel(b), "ru"))
  }
  return list.map((t) => t.id)
}
