import { useSyncExternalStore } from "react"
import type { TrackSource } from "./track-data"
import { formatBpmIntervalsParam, parseBpmIntervalsParam } from "./route-utils"

export type Interval = { from: number; to: number }

export type Settings = {
  intervals: Interval[]
  shuffle: boolean
  timed: boolean // режим «90 секунд»
  timedSec: number
  repeat: boolean
  bta: boolean // Bring the action при смене трека
  vol: number
  trackSource: TrackSource
  dedupe: boolean // не дублировать одинаковые треки из разных стримингов
  preferSource: "yandex" | "spotify" // какой сервис предпочесть при совпадении треков
  tags: string[]
  fadeOut: boolean
  fadeSec: number
  ymView: YmView // как показывать виджет Яндекс Музыки
  localServerUrl: string // адрес локального агента Bun+TS
  localIncludeNoBpm: boolean // включать локальные треки без тега BPM
}

// float — окно в углу, embed — внутри карточки плеера,
// button — виджет скрыт, в углу кнопка «Яндекс Музыка»; hidden — скрыт полностью
export const YM_VIEWS = ["float", "embed", "button", "hidden"] as const
export type YmView = (typeof YM_VIEWS)[number]

const DEFAULTS: Settings = {
  intervals: [{ from: 92, to: 118 }],
  shuffle: true,
  timed: false,
  timedSec: 90,
  repeat: false,
  bta: true,
  vol: 90,
  trackSource: "all",
  dedupe: true,
  preferSource: "yandex",
  tags: [],
  fadeOut: true,
  fadeSec: 5,
  ymView: "button",
  localServerUrl: "http://127.0.0.1:4123",
  localIncludeNoBpm: true,
}

const KEY = "hustle-player:settings"

// Интервалы в query-параметре: ?bpm=92-118,91-119 — ссылкой можно поделиться подборкой
function intervalsFromUrl(): Interval[] | null {
  if (typeof location === "undefined") return null
  const fromQuery = parseBpmIntervalsParam(new URLSearchParams(location.search).get("bpm"))
  if (fromQuery?.length) return fromQuery
  const legacyHash = location.hash.match(/^#bpm=(\d+-\d+(?:,\d+-\d+)*)$/)
  return legacyHash ? parseBpmIntervalsParam(legacyHash[1]) : null
}

export const intervalsToQuery = (list: Interval[]) => formatBpmIntervalsParam(list)

function load(): Settings {
  let saved: Partial<Settings> = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || "{}")
  } catch {
    /* приватный режим и т.п. */
  }
  const s = { ...DEFAULTS, ...saved }
  if (!YM_VIEWS.includes(s.ymView)) s.ymView = DEFAULTS.ymView // режим из старой версии
  if (!["all", "yandex", "spotify", "audio", "custom"].includes(s.trackSource)) s.trackSource = "all"
  if (typeof s.dedupe !== "boolean") s.dedupe = true
  if (s.preferSource !== "yandex" && s.preferSource !== "spotify") s.preferSource = "yandex"
  if (!Array.isArray(s.tags) || !s.tags.every((tag) => typeof tag === "string")) s.tags = []
  if (!Number.isFinite(s.fadeSec) || s.fadeSec < 1 || s.fadeSec > 30) s.fadeSec = 5
  if (typeof s.localServerUrl !== "string" || !s.localServerUrl.trim()) s.localServerUrl = DEFAULTS.localServerUrl
  if (typeof s.localIncludeNoBpm !== "boolean") s.localIncludeNoBpm = DEFAULTS.localIncludeNoBpm

  if (typeof location !== "undefined") {
    const serverParam = new URLSearchParams(location.search).get("server")
    if (serverParam && /^https?:\/\//i.test(serverParam.trim())) {
      s.localServerUrl = serverParam.trim().replace(/\/+$/, "")
    }
  }

  const fromUrl = intervalsFromUrl()
  if (fromUrl?.length) s.intervals = fromUrl
  return s
}

let state = load()
const listeners = new Set<() => void>()

export const getSettings = () => state
export function setSettings(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) }
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* не страшно */
  }
  listeners.forEach((fn) => fn())
}
export function useSettings() {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    () => state,
  )
}
