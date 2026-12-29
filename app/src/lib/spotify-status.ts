import { useSyncExternalStore } from "react"

// Проблемы со Spotify Embed (iframe), которые определяем по поведению виджета:
//   insecure    — страница открыта по http (не localhost): DRM (encrypted-media) не работает
//   unreachable — скрипт или iframe Spotify не загрузился (блокировщик, сеть, нужен VPN)
//   stuck       — попросили играть, но воспроизведение не началось (автозапуск заблокирован браузером)
//   preview     — виджет отдал длительность ~30 сек: нет входа в Spotify Premium или режутся сторонние cookie
export type SpotifyIssue = "insecure" | "unreachable" | "stuck" | "preview"

export type SpotifyPlaybackMode = "unknown" | "full" | "preview"

export type SpotifyIframeStatus = "idle" | "checking" | "ready" | "blocked" | "unsupported"

const PRIORITY: SpotifyIssue[] = ["insecure", "unreachable", "stuck", "preview"]

const active = new Set<SpotifyIssue>()
const dismissed = new Set<SpotifyIssue>()
const timers = new Map<SpotifyIssue, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()
let current: SpotifyIssue | null = null

function update() {
  current = PRIORITY.find((i) => active.has(i)) ?? null
  listeners.forEach((fn) => fn())
}

export function raiseSpotifyIssue(issue: SpotifyIssue, ttlMs?: number) {
  if (dismissed.has(issue)) return
  clearTimeout(timers.get(issue))
  if (ttlMs) timers.set(issue, setTimeout(() => clearSpotifyIssue(issue), ttlMs))
  if (active.has(issue)) return
  active.add(issue)
  update()
}

export function clearSpotifyIssue(issue: SpotifyIssue) {
  clearTimeout(timers.get(issue))
  timers.delete(issue)
  if (!active.delete(issue)) return
  update()
}

export function dismissSpotifyIssue(issue: SpotifyIssue) {
  dismissed.add(issue)
  clearSpotifyIssue(issue)
}

export function resetSpotifyDismissed(issue?: SpotifyIssue) {
  if (issue) dismissed.delete(issue)
  else dismissed.clear()
}

export const useSpotifyIssue = () =>
  useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => current,
  )

// Spotify Embed сразу присылает duration (в миллисекундах) в playback_update.
// У отрывков без Premium/cookie длительность ~29–30 сек, у обычных треков — 2–5 минут.
export function detectSpotifyPreview(durationMs: number, expectedDurationMs?: number | null): SpotifyPlaybackMode {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return "unknown"
  if (durationMs > 45_000) return "full"
  if (durationMs <= 31_500 && (!expectedDurationMs || expectedDurationMs > 45_000)) return "preview"
  return "unknown"
}

// У Spotify IFrame API нет отдельного события «ended» — определяем завершение трека
// по переходу из воспроизведения в паузу рядом с концом (или сбросу позиции в 0 после конца).
export function detectSpotifyTrackEnded(
  prev: { positionMs: number; durationMs: number; playing: boolean },
  next: { positionMs: number; durationMs: number; isPaused: boolean },
): boolean {
  if (!prev.playing || !next.isPaused) return false
  const duration = next.durationMs > 0 ? next.durationMs : prev.durationMs
  if (!Number.isFinite(duration) || duration <= 0) return false
  if (next.positionMs >= duration - 600) return true
  if (prev.positionMs >= duration - 1800 && next.positionMs <= 500) return true
  return false
}

export function isBrowserSecureContext(): boolean {
  if (typeof window === "undefined") return true
  if (location.protocol !== "http:" && location.protocol !== "https:") return true
  return window.isSecureContext
}

export function isEmeSupported(): boolean {
  if (typeof navigator === "undefined") return false
  return typeof navigator.requestMediaKeySystemAccess === "function"
}

if (typeof window !== "undefined" && !isBrowserSecureContext()) {
  raiseSpotifyIssue("insecure")
}
