export type AudioAuth =
  | { type: "none" }
  | { type: "bearer" }
  | { type: "basic" }
  | { type: "api-key"; header: string }

export type TrackSourceKind = "yandex" | "spotify" | "audio"

export type YandexSource = {
  trackId: string
  albumId: string
}

export type SpotifySource = {
  trackId: string
  cover?: string | null
}

export type AudioSource = {
  url: string
  auth?: AudioAuth
}

export type TrackSources = {
  yandex?: YandexSource
  spotify?: SpotifySource
  audio?: AudioSource
}

export type Track = {
  id: string
  artist: string
  title: string
  bpm: number
  durationMs: number | null
  cover: string | null
  sources: TrackSources
  tags?: string[]
  custom?: boolean
}

export type Library = {
  version: 1
  tracks: Track[]
  tags: Record<string, string[]>
  sources?: Record<string, TrackSources>
}

export type TrackSource = "all" | "yandex" | "spotify" | "audio" | "custom"

export const SOURCE_KINDS: readonly TrackSourceKind[] = ["yandex", "spotify", "audio"]

export function trackSourcesList(track: Pick<Track, "sources"> | undefined): TrackSourceKind[] {
  if (!track) return []
  return SOURCE_KINDS.filter((kind) => Boolean(track.sources[kind]))
}

export function pickTrackSource(
  track: Pick<Track, "sources"> | undefined,
  preferred: TrackSourceKind = "yandex",
): TrackSourceKind | null {
  if (!track) return null
  if (track.sources[preferred]) return preferred
  return trackSourcesList(track)[0] ?? null
}

export function matchesTrackSource(track: Pick<Track, "sources" | "custom">, filter: TrackSource): boolean {
  if (filter === "all") return true
  if (filter === "custom") return Boolean(track.custom)
  return Boolean(track.sources[filter])
}

export function normalizeTags(value: string | string[]): string[] {
  const tags = typeof value === "string" ? value.split(/[,;\n]/) : value
  const seen = new Set<string>()
  return tags.map((t) => t.trim().replace(/\s+/g, " ")).filter((t) => {
    const key = t.toLocaleLowerCase("ru")
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function parseTrackUrl(value: string): URL {
  let url: URL
  try { url = new URL(value.trim()) } catch { throw new Error("Укажите полную ссылку, начиная с https://.") }
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Нужна ссылка по http или https.")
  if (url.username || url.password) throw new Error("Укажите логин и пароль в разделе авторизации, отдельно от ссылки.")
  return url
}

export function parseYandexUrl(value: string): { id: string; albumId: string; url: string } {
  const url = parseTrackUrl(value)
  if (!/^(?:next\.)?music\.yandex\.(?:ru|com|by|kz|uz|com\.tr)$/.test(url.hostname)) {
    throw new Error("Нужна ссылка на трек в Яндекс Музыке.")
  }
  const album = url.pathname.match(/^\/album\/(\d+)\/track\/(\d+)\/?$/)
  const embed = url.pathname.match(/^\/iframe\/track\/(\d+)\/(\d+)\/?$/) ?? url.hash.match(/^#track\/(\d+)\/(\d+)\/?$/)
  const id = album?.[2] ?? embed?.[1]
  const albumId = album?.[1] ?? embed?.[2]
  if (!id || !albumId) throw new Error("Скопируйте ссылку на трек с альбомом: music.yandex.ru/album/…/track/….")
  return { id, albumId, url: `https://music.yandex.ru/album/${albumId}/track/${id}` }
}

const SPOTIFY_TRACK_ID = /^[A-Za-z0-9]{22}$/

export function parseSpotifyUrl(value: string): { id: string; trackId: string; albumId: ""; url: string; uri: string } {
  const raw = value.trim()
  const uriMatch = raw.match(/^spotify:track:([A-Za-z0-9]+)$/i)
  if (uriMatch) {
    const trackId = uriMatch[1]
    if (!SPOTIFY_TRACK_ID.test(trackId)) throw new Error("Некорректный ID трека Spotify.")
    return { id: `spotify:${trackId}`, trackId, albumId: "", url: `https://open.spotify.com/track/${trackId}`, uri: `spotify:track:${trackId}` }
  }
  if (/^spotify:(?:album|playlist|artist|episode|show):/i.test(raw)) {
    throw new Error("Поддерживаются ссылки на отдельные треки Spotify (/track/…), а не на альбомы и плейлисты.")
  }
  const url = parseTrackUrl(raw)
  if (!/^(?:open|play)\.spotify\.com$/.test(url.hostname)) {
    throw new Error("Нужна ссылка на трек Spotify (open.spotify.com/track/…) или URI spotify:track:….")
  }
  const path = url.pathname.replace(/^\/intl-[a-z-]+(?=\/)/i, "")
  const match = path.match(/^\/(?:embed\/)?track\/([A-Za-z0-9]+)\/?$/)
  if (!match) {
    if (/^\/(?:embed\/)?(?:album|playlist|artist|episode|show)\//.test(path)) {
      throw new Error("Поддерживаются ссылки на отдельные треки Spotify (/track/…), а не на альбомы и плейлисты.")
    }
    throw new Error("Скопируйте ссылку на трек Spotify: open.spotify.com/track/….")
  }
  const trackId = match[1]
  if (!SPOTIFY_TRACK_ID.test(trackId)) throw new Error("Некорректный ID трека Spotify.")
  return { id: `spotify:${trackId}`, trackId, albumId: "", url: `https://open.spotify.com/track/${trackId}`, uri: `spotify:track:${trackId}` }
}

export function ymSourceUrl(src: YandexSource): string {
  return `https://music.yandex.ru/album/${src.albumId}/track/${src.trackId}`
}

export function spotifySourceUrl(src: SpotifySource): string {
  return `https://open.spotify.com/track/${src.trackId}`
}

export function spotifySourceUri(src: SpotifySource): string {
  return `spotify:track:${src.trackId}`
}

export function trackExternalUrl(track: Pick<Track, "sources"> | undefined, source: TrackSourceKind): string | null {
  if (!track) return null
  if (source === "yandex" && track.sources.yandex) return ymSourceUrl(track.sources.yandex)
  if (source === "spotify" && track.sources.spotify) return spotifySourceUrl(track.sources.spotify)
  return null
}

export function validateBpm(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1 || value > 400) {
    throw new Error("Укажите BPM от 1 до 400.")
  }
  return value
}

export function validateAuth(value: unknown): AudioAuth {
  const auth = value as Partial<AudioAuth> | null
  if (!auth || auth.type === "none") return { type: "none" }
  if (auth.type === "bearer" || auth.type === "basic") return { type: auth.type }
  if (auth.type === "api-key" && "header" in auth && typeof auth.header === "string") {
    const header = auth.header.trim()
    if (!/[\r\n]/.test(auth.header) && /^[a-zA-Z0-9!#$%&'*+.^_`|~-]+$/.test(header) && !/^(?:authorization|cookie|host|origin|referer|content-length|sec-.*|proxy-.*)$/i.test(header)) {
      return { type: "api-key", header }
    }
  }
  throw new Error("Проверьте тип авторизации и название заголовка API key.")
}

export function sanitizeCover(cover: unknown): string | null {
  if (typeof cover !== "string") return null
  if (/^[\w./%-]+$/.test(cover)) return cover
  if (/^https:\/\/[a-z0-9.-]*(?:spotifycdn\.com|scdn\.co)\/[\w./%-]+$/i.test(cover)) return cover
  return null
}

export function validateTrackSources(value: unknown): TrackSources {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Укажите хотя бы один источник трека.")
  }
  const raw = value as Record<string, unknown>
  const sources: TrackSources = {}

  if (raw.yandex !== undefined && raw.yandex !== null) {
    if (typeof raw.yandex !== "object") throw new Error("Некорректный источник Яндекс Музыки.")
    const y = raw.yandex as Record<string, unknown>
    const parsed = parseYandexUrl(
      typeof y.url === "string" ? y.url : `https://music.yandex.ru/album/${y.albumId}/track/${y.trackId}`,
    )
    sources.yandex = { trackId: parsed.id, albumId: parsed.albumId }
  }

  if (raw.spotify !== undefined && raw.spotify !== null) {
    if (typeof raw.spotify !== "object") throw new Error("Некорректный источник Spotify.")
    const s = raw.spotify as Record<string, unknown>
    const input = typeof s.url === "string"
      ? s.url
      : typeof s.trackId === "string"
        ? `spotify:track:${s.trackId}`
        : ""
    const parsed = parseSpotifyUrl(input)
    const cover = sanitizeCover(s.cover)
    sources.spotify = cover ? { trackId: parsed.trackId, cover } : { trackId: parsed.trackId }
  }

  if (raw.audio !== undefined && raw.audio !== null) {
    if (typeof raw.audio !== "object") throw new Error("Некорректная прямая аудиоссылка.")
    const a = raw.audio as Record<string, unknown>
    sources.audio = {
      url: parseTrackUrl(String(a.url ?? "")).href,
      auth: validateAuth(a.auth),
    }
  }

  if (!sources.yandex && !sources.spotify && !sources.audio) {
    throw new Error("Укажите хотя бы один источник трека (Яндекс Музыка, Spotify или прямая ссылка).")
  }
  return sources
}

const VALID_TRACK_ID = /^(?:\d+|spotify:[A-Za-z0-9]{22}|audio:[a-zA-Z0-9-]+|track:[a-zA-Z0-9-]+)$/

// Собираем только известные поля: пароли и токены из чужого JSON не попадают в библиотеку.
// Поддерживает и новый формат (sources: { yandex?, spotify?, audio? }), и старый плоский формат для обратной совместимости.
export function validateCustomTrack(value: unknown): Track {
  if (!value || typeof value !== "object") throw new Error("В JSON найдена некорректная запись трека.")
  const t = value as Record<string, unknown>
  const bpm = validateBpm(t.bpm)
  if (t.tags !== undefined && (!Array.isArray(t.tags) || !t.tags.every((tag) => typeof tag === "string"))) {
    throw new Error("Теги трека должны быть массивом строк.")
  }

  let sources: TrackSources
  let id: string

  if (t.sources && typeof t.sources === "object") {
    sources = validateTrackSources(t.sources)
    const rawId = typeof t.id === "string" ? t.id.trim() : ""
    if (rawId && VALID_TRACK_ID.test(rawId)) {
      id = rawId
    } else if (sources.yandex) {
      id = sources.yandex.trackId
    } else if (sources.spotify) {
      id = `spotify:${sources.spotify.trackId}`
    } else {
      throw new Error("Некорректный ID трека.")
    }
  } else {
    // Обратная совместимость со старыми JSON-экспортами
    const legacySource: TrackSourceKind = t.source === "audio" ? "audio" : t.source === "spotify" ? "spotify" : "yandex"
    if (t.source !== undefined && t.source !== "audio" && t.source !== "yandex" && t.source !== "spotify") {
      throw new Error("Неизвестный источник трека.")
    }
    if (legacySource === "yandex") {
      const link = parseYandexUrl(typeof t.url === "string" ? t.url : `https://music.yandex.ru/album/${t.albumId}/track/${t.id}`)
      id = link.id
      sources = { yandex: { trackId: link.id, albumId: link.albumId } }
    } else if (legacySource === "spotify") {
      const parsed = parseSpotifyUrl(typeof t.url === "string" ? t.url : String(t.id ?? ""))
      id = parsed.id
      const cover = sanitizeCover(t.cover)
      sources = { spotify: cover ? { trackId: parsed.trackId, cover } : { trackId: parsed.trackId } }
    } else {
      id = String(t.id ?? "")
      if (!/^audio:[a-zA-Z0-9-]+$/.test(id)) throw new Error("Некорректный ID аудиотрека.")
      sources = { audio: { url: parseTrackUrl(String(t.url ?? "")).href, auth: validateAuth(t.auth) } }
    }
  }

  const title = typeof t.title === "string" ? t.title.trim() : ""
  if (!title) throw new Error("Укажите название трека.")

  return {
    id,
    artist: typeof t.artist === "string" ? t.artist.trim() : "",
    title,
    bpm,
    durationMs: typeof t.durationMs === "number" && Number.isFinite(t.durationMs) && t.durationMs > 0 ? t.durationMs : null,
    cover: sanitizeCover(t.cover) ?? sources.spotify?.cover ?? null,
    sources,
    tags: normalizeTags((t.tags ?? []) as string[]),
    custom: true,
  }
}

export function parseLibrary(text: string): Library {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error("Не удалось прочитать JSON. Проверьте файл.") }
  if (!data || typeof data !== "object") throw new Error("Нужен JSON библиотеки треков.")
  const d = data as Record<string, unknown>
  if (d.version !== 1 || !Array.isArray(d.tracks) || !d.tags || typeof d.tags !== "object" || Array.isArray(d.tags)) {
    throw new Error("Неподдерживаемый формат библиотеки. Нужен файл, скачанный из этого плеера.")
  }
  const tracks = d.tracks.map(validateCustomTrack)
  if (new Set(tracks.map((t) => t.id)).size !== tracks.length) throw new Error("В JSON повторяются ID треков.")
  const tags: Record<string, string[]> = Object.create(null)
  for (const [id, list] of Object.entries(d.tags)) {
    if (!VALID_TRACK_ID.test(id) || !Array.isArray(list) || !list.every((tag) => typeof tag === "string")) {
      throw new Error("Некорректный список тегов в JSON.")
    }
    tags[id] = normalizeTags(list)
  }
  const sources: Record<string, TrackSources> = Object.create(null)
  if (d.sources !== undefined) {
    if (!d.sources || typeof d.sources !== "object" || Array.isArray(d.sources)) {
      throw new Error("Некорректная карта источников в JSON.")
    }
    for (const [id, src] of Object.entries(d.sources as Record<string, unknown>)) {
      if (!VALID_TRACK_ID.test(id)) throw new Error("Некорректный ID в карте источников.")
      sources[id] = validateTrackSources(src)
    }
  }
  return Object.keys(sources).length ? { version: 1, tracks, tags, sources } : { version: 1, tracks, tags }
}

export const serializeLibrary = (library: Library) => {
  const payload: Library = {
    version: 1,
    tracks: library.tracks.map(validateCustomTrack),
    tags: library.tags,
  }
  if (library.sources && Object.keys(library.sources).length) {
    const cleanSources: Record<string, TrackSources> = {}
    for (const [id, src] of Object.entries(library.sources)) {
      cleanSources[id] = validateTrackSources(src)
    }
    payload.sources = cleanSources
  }
  return JSON.stringify(payload)
}

export function fadeGain(time: number, duration: number, fadeSec: number): number {
  if (!Number.isFinite(duration) || duration <= 0 || fadeSec <= 0) return 1
  return Math.max(0, Math.min(1, (duration - time) / Math.min(fadeSec, duration)))
}
