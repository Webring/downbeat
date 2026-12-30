import { useSyncExternalStore } from "react"
import builtinDb from "@/data/tracks.json"
import {
  normalizeTags, parseLibrary, serializeLibrary, validateCustomTrack, validateTrackSources,
  type Library, type Track, type TrackSourceKind, type TrackSources,
} from "./track-data"
import { setAudioCredentials } from "./audio-source"

export type { AudioAuth, Track, TrackSource, TrackSourceKind, TrackSources } from "./track-data"

// Единая встроенная база песен: у каждой песни явно указаны её источники (ЯМ, Spotify и т.д.).
// Пользователь может вручную добавлять/менять источники как у своих, так и у встроенных треков.

const KEY = "hustle-player:library:v1"
const listeners = new Set<() => void>()
let warning: string | null = null
let library: Library = (() => {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return parseLibrary(saved)
  } catch {
    warning = "Не удалось восстановить библиотеку из браузера. Можно импортировать сохранённый JSON."
  }
  return { version: 1, tracks: [], tags: {} }
})()

const builtinById = new Map<string, Track>((builtinDb as Track[]).map((t) => [t.id, t]))

function snapshot() {
  const byId = new Map<string, Track>(builtinById)
  for (const t of library.tracks) byId.set(t.id, t)
  if (library.sources) {
    for (const [id, sources] of Object.entries(library.sources)) {
      const t = byId.get(id)
      if (t) {
        const cover = t.cover ?? sources.spotify?.cover ?? null
        byId.set(id, { ...t, sources, cover })
      }
    }
  }
  for (const [id, tags] of Object.entries(library.tags)) {
    const t = byId.get(id)
    if (t) byId.set(id, { ...t, tags })
  }
  return { status: "ready" as const, tracks: [...byId.values()], byId, warning }
}
let state = snapshot()

function save(next: Library) {
  try {
    localStorage.setItem(KEY, serializeLibrary(next))
    warning = null
  } catch {
    warning = "Браузер не сохранил изменения. Они доступны до обновления страницы — скачайте JSON."
  }
  library = next
  state = snapshot()
  listeners.forEach((fn) => fn())
}

export function saveCustomTrack(value: Track, previousId?: string) {
  const track = validateCustomTrack(value)
  const duplicate = library.tracks.find(
    (t) =>
      t.id !== previousId
      && (t.id === track.id || (Boolean(track.sources.audio) && t.sources.audio?.url === track.sources.audio?.url)),
  )
  if (duplicate) throw new Error("Этот трек уже добавлен. Найдите его в списке и выберите «Изменить трек».")
  const tags = { ...library.tags }
  delete tags[track.id]
  const sources = library.sources ? { ...library.sources } : undefined
  if (sources) delete sources[track.id]
  save({
    ...library,
    tracks: [...library.tracks.filter((t) => t.id !== previousId), track],
    tags,
    ...(sources && Object.keys(sources).length ? { sources } : { sources: undefined }),
  })
  return track
}

export function removeCustomTrack(id: string) {
  save({ ...library, tracks: library.tracks.filter((t) => t.id !== id) })
}

export function setTrackSources(id: string, nextSources: TrackSources | null) {
  if (library.tracks.some((t) => t.id === id)) {
    if (!nextSources) return
    const valid = validateTrackSources(nextSources)
    save({
      ...library,
      tracks: library.tracks.map((t) => (t.id === id ? { ...t, sources: valid, cover: t.cover ?? valid.spotify?.cover ?? null } : t)),
    })
    return
  }
  const sources = { ...(library.sources ?? {}) }
  if (!nextSources) {
    delete sources[id]
  } else {
    sources[id] = validateTrackSources(nextSources)
  }
  save({ ...library, sources: Object.keys(sources).length ? sources : undefined })
}

export function hasCustomSourcesOverride(id: string): boolean {
  return Boolean(library.sources?.[id])
}

export function getBuiltinTrack(id: string): Track | undefined {
  return builtinById.get(id)
}

export function setTrackTags(id: string, value: string) {
  const tags = normalizeTags(value)
  if (library.tracks.some((t) => t.id === id)) {
    save({ ...library, tracks: library.tracks.map((t) => (t.id === id ? { ...t, tags } : t)) })
  } else {
    save({ ...library, tags: { ...library.tags, [id]: tags } })
  }
}

export function importLibrary(text: string) {
  const incoming = parseLibrary(text)
  const tracks = new Map(library.tracks.map((t) => [t.id, t]))
  for (const track of incoming.tracks) {
    const previous = tracks.get(track.id)
    if (
      !previous
      || previous.sources.audio?.url !== track.sources.audio?.url
      || JSON.stringify(previous.sources.audio?.auth) !== JSON.stringify(track.sources.audio?.auth)
    ) {
      setAudioCredentials(track.id, null)
    }
    tracks.set(track.id, track)
  }
  const tags = { ...library.tags, ...incoming.tags }
  for (const track of incoming.tracks) delete tags[track.id]
  const sources = { ...(library.sources ?? {}), ...(incoming.sources ?? {}) }
  for (const track of incoming.tracks) delete sources[track.id]
  save({
    version: 1,
    tracks: [...tracks.values()],
    tags,
    ...(Object.keys(sources).length ? { sources } : {}),
  })
  return incoming.tracks.length + Object.keys(incoming.sources ?? {}).length
}

export const exportLibrary = () => serializeLibrary(library)

export const getTracks = () => state
export const useTracks = () => useSyncExternalStore(
  (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
  () => state,
)

export const trackLabel = (t?: Track) => (t ? (t.artist ? `${t.artist} — ${t.title}` : t.title) : "")

export const coverUrl = (t: Track | undefined, size = 100, activeSource?: TrackSourceKind | null) => {
  if (!t) return null
  const raw = (activeSource === "spotify" ? t.sources.spotify?.cover : undefined) ?? t.cover ?? t.sources.spotify?.cover
  if (!raw) return null
  if (raw.startsWith("https://")) return raw
  return `https://${raw.replace("%%", `${size}x${size}`)}`
}
