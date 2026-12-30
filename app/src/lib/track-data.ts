export type AudioAuth =
  | { type: "none" }
  | { type: "bearer" }
  | { type: "basic" }
  | { type: "api-key"; header: string }

export type TrackSourceKind = "yandex" | "spotify" | "audio"

export type Track = {
  id: string
  albumId: string
  artist: string
  title: string
  bpm: number
  durationMs: number | null
  cover: string | null
  source?: TrackSourceKind
  url?: string
  auth?: AudioAuth
  tags?: string[]
  custom?: boolean
}

export type Library = { version: 1; tracks: Track[]; tags: Record<string, string[]> }
export type TrackSource = "all" | "yandex" | "spotify" | "audio" | "custom"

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

export function spotifyTrackId(track: Pick<Track, "id" | "source" | "url"> | undefined): string | null {
  if (!track || track.source !== "spotify") return null
  if (track.id.startsWith("spotify:")) {
    const id = track.id.slice("spotify:".length)
    if (SPOTIFY_TRACK_ID.test(id)) return id
  }
  if (track.url) {
    try { return parseSpotifyUrl(track.url).trackId } catch { return null }
  }
  return null
}

export function spotifyTrackUri(track: Pick<Track, "id" | "source" | "url"> | undefined): string | null {
  const id = spotifyTrackId(track)
  return id ? `spotify:track:${id}` : null
}

export function spotifyTrackUrl(track: Pick<Track, "id" | "source" | "url"> | undefined): string | null {
  const id = spotifyTrackId(track)
  return id ? `https://open.spotify.com/track/${id}` : null
}

export function matchesTrackSource(track: Pick<Track, "source" | "custom">, source: TrackSource): boolean {
  if (source === "all") return true
  if (source === "custom") return Boolean(track.custom)
  if (source === "audio") return track.source === "audio"
  if (source === "spotify") return track.source === "spotify"
  return !track.source || track.source === "yandex"
}

const VERSION_TAG_RE = /\b(remix|rmx|rework|bootleg|acoustic|unplugged|live|cover|mashup|slowed|sped up|speed up|nightcore|instrumental)\b/gi
const TITLE_NOISE_RE = /\b(original|radio|extended|album|single|clean|explicit|version|edit|remaster(?:ed)?|official|audio|video)\b/gi

function normText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// Ключ для обнаружения одинаковых треков из разных сервисов (например, ЯМ и Spotify).
// Разные версии (remix, acoustic, live, cover) получают разные ключи и не схлопываются.
export function trackDedupeKey(track: Pick<Track, "id" | "artist" | "title">): string {
  const primaryArtist = normText(track.artist.split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bпри уч\.?\b)\s*/i)[0] ?? "")
  const versions = [...new Set((track.title.match(VERSION_TAG_RE) ?? []).map((v) => v.toLowerCase()))].sort().join("+")
  const coreTitle = normText(
    track.title
      .replace(/[([{].*?[)\]}]/g, " ")
      .replace(/\s+[-–—]\s+.*$/, " ")
      .replace(/\s+(?:feat|ft|featuring)\.?\s+.*$/i, " ")
      .replace(TITLE_NOISE_RE, " "),
  )
  if (!primaryArtist || !coreTitle) return `id:${track.id}`
  return `${primaryArtist}::${coreTitle}${versions ? `::${versions}` : ""}`
}

const SOURCE_ORDER: Record<TrackSourceKind, number> = { yandex: 0, spotify: 1, audio: 2 }

export function trackSourceKind(track: Pick<Track, "source">): TrackSourceKind {
  return track.source ?? "yandex"
}

export type SongGroup<T extends Track = Track> = {
  key: string
  primary: T
  variants: T[]
  sources: TrackSourceKind[]
  tags: string[]
  bpm: number
  artist: string
  title: string
}

// Объединяет одинаковые песни из разных стримингов в одну запись с несколькими источниками.
// Треки из одного и того же сервиса или с сильно разным BPM (например, оригинал и быстрый ремикс) не склеиваются.
export function groupTracksBySong<T extends Track>(
  tracks: T[],
  preferred: TrackSourceKind = "yandex",
): SongGroup<T>[] {
  const buckets = new Map<string, Array<{ variants: T[]; sources: Set<TrackSourceKind>; bpm: number }>>()
  const ordered: Array<{ key: string; variants: T[]; sources: Set<TrackSourceKind>; bpm: number }> = []

  for (const t of tracks) {
    const baseKey = trackDedupeKey(t)
    const src = trackSourceKind(t)
    let list = buckets.get(baseKey)
    if (!list) {
      list = []
      buckets.set(baseKey, list)
    }
    const match = list.find((g) => !g.sources.has(src) && Math.abs(g.bpm - t.bpm) <= 5)
    if (match) {
      match.variants.push(t)
      match.sources.add(src)
    } else {
      const entry = { key: list.length ? `${baseKey}#${list.length}` : baseKey, variants: [t], sources: new Set<TrackSourceKind>([src]), bpm: t.bpm }
      list.push(entry)
      ordered.push(entry)
    }
  }

  return ordered.map((entry) => {
    const variants = [...entry.variants].sort(
      (a, b) => SOURCE_ORDER[trackSourceKind(a)] - SOURCE_ORDER[trackSourceKind(b)] || Number(Boolean(b.custom)) - Number(Boolean(a.custom)),
    )
    const primary = variants.find((v) => trackSourceKind(v) === preferred) ?? variants[0]
    const tags = normalizeTags(variants.flatMap((v) => v.tags ?? []))
    return {
      key: entry.key,
      primary,
      variants,
      sources: variants.map(trackSourceKind),
      tags,
      bpm: primary.bpm,
      artist: primary.artist || variants.find((v) => v.artist)?.artist || "",
      title: primary.title,
    }
  })
}

export function buildAlternativesMap<T extends Track>(tracks: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const group of groupTracksBySong(tracks)) {
    for (const v of group.variants) map.set(v.id, group.variants)
  }
  return map
}

export function deduplicateTracks<T extends Pick<Track, "id" | "artist" | "title" | "source" | "custom"> & { bpm?: number }>(
  tracks: T[],
  preferred: TrackSourceKind = "yandex",
): T[] {
  const rank = (t: T): number => {
    const src: TrackSourceKind = t.source ?? "yandex"
    if (src === preferred) return 0
    if (src === "yandex") return 1
    if (src === "spotify") return 2
    return 3
  }
  const bestByKey = new Map<string, T>()
  for (const t of tracks) {
    const key = trackDedupeKey(t)
    const prev = bestByKey.get(key)
    if (!prev || rank(t) < rank(prev) || (rank(t) === rank(prev) && Boolean(t.custom) && !prev.custom)) {
      bestByKey.set(key, t)
    }
  }
  const chosen = new Set(bestByKey.values())
  return tracks.filter((t) => chosen.has(t))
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

function sanitizeCover(cover: unknown): string | null {
  if (typeof cover !== "string") return null
  if (/^[\w./%-]+$/.test(cover)) return cover
  if (/^https:\/\/[a-z0-9.-]*(?:spotifycdn\.com|scdn\.co)\/[\w./%-]+$/i.test(cover)) return cover
  return null
}

// Собираем только известные поля: пароли и токены из чужого JSON не попадают в библиотеку.
export function validateCustomTrack(value: unknown): Track {
  if (!value || typeof value !== "object") throw new Error("В JSON найдена некорректная запись трека.")
  const t = value as Record<string, unknown>
  const bpm = validateBpm(t.bpm)
  if (t.tags !== undefined && (!Array.isArray(t.tags) || !t.tags.every((tag) => typeof tag === "string"))) {
    throw new Error("Теги трека должны быть массивом строк.")
  }
  const source: TrackSourceKind = t.source === "audio" ? "audio" : t.source === "spotify" ? "spotify" : "yandex"
  if (t.source !== undefined && t.source !== "audio" && t.source !== "yandex" && t.source !== "spotify") {
    throw new Error("Неизвестный источник трека.")
  }
  let link: { id: string; albumId: string; url: string }
  if (source === "yandex") {
    link = parseYandexUrl(typeof t.url === "string" ? t.url : `https://music.yandex.ru/album/${t.albumId}/track/${t.id}`)
  } else if (source === "spotify") {
    const parsed = parseSpotifyUrl(typeof t.url === "string" ? t.url : String(t.id ?? ""))
    link = { id: parsed.id, albumId: "", url: parsed.url }
  } else {
    link = { url: parseTrackUrl(String(t.url ?? "")).href, albumId: "", id: String(t.id ?? "") }
    if (!/^audio:[a-zA-Z0-9-]+$/.test(link.id)) throw new Error("Некорректный ID аудиотрека.")
  }
  const title = typeof t.title === "string" ? t.title.trim() : ""
  if (!title) throw new Error("Укажите название трека.")
  return {
    ...link, source, custom: true, title,
    artist: typeof t.artist === "string" ? t.artist.trim() : "",
    bpm, tags: normalizeTags((t.tags ?? []) as string[]),
    durationMs: typeof t.durationMs === "number" && Number.isFinite(t.durationMs) && t.durationMs > 0 ? t.durationMs : null,
    cover: sanitizeCover(t.cover),
    ...(source === "audio" ? { auth: validateAuth(t.auth) } : {}),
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
    if (!/^(?:\d+|spotify:[A-Za-z0-9]{22})$/.test(id) || !Array.isArray(list) || !list.every((tag) => typeof tag === "string")) throw new Error("Некорректный список тегов в JSON.")
    tags[id] = normalizeTags(list)
  }
  return { version: 1, tracks, tags }
}

export const serializeLibrary = (library: Library) => JSON.stringify({
  version: 1,
  tracks: library.tracks.map(validateCustomTrack),
  tags: library.tags,
})

export function fadeGain(time: number, duration: number, fadeSec: number): number {
  if (!Number.isFinite(duration) || duration <= 0 || fadeSec <= 0) return 1
  return Math.max(0, Math.min(1, (duration - time) / Math.min(fadeSec, duration)))
}
