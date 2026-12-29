import { extname, basename } from "node:path"
import { parseFile } from "music-metadata"
import type { CachedTrackMeta } from "./types"

export const AUDIO_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".webm": "audio/webm",
}

export function isAudioFile(filePath: string): boolean {
  return extname(filePath).toLowerCase() in AUDIO_MIME
}

export function audioMimeType(filePath: string): string {
  return AUDIO_MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream"
}

export function normalizeBpm(value: unknown): number | null {
  if (value == null || value === "") return null
  const num = typeof value === "number" ? value : Number(String(value).replace(",", "."))
  if (!Number.isFinite(num) || num < 1 || num > 400) return null
  return Math.round(num * 10) / 10
}

export function normalizeTags(value: unknown): string[] {
  const list = typeof value === "string"
    ? value.split(/[,;\n]/)
    : Array.isArray(value)
      ? value.filter((x): x is string => typeof x === "string")
      : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of list) {
    const clean = item.trim().replace(/\s+/g, " ")
    const key = clean.toLocaleLowerCase("ru")
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

// Разбор имён вида «01. Artist - Title (118 bpm).mp3» для файлов без ID3-тегов
export function parseFilenameMeta(filePath: string): { artist: string; title: string; bpm: number | null } {
  const raw = basename(filePath, extname(filePath)).replace(/_/g, " ")
  const bpmMatch = raw.match(/(?:\b|[([]\s*)(\d{2,3}(?:[.,]\d)?)\s*bpm\b/i)
  const bpm = bpmMatch ? normalizeBpm(bpmMatch[1]) : null

  const cleaned = raw
    .replace(/\(?\s*\d{2,3}(?:[.,]\d)?\s*bpm\s*\)?/gi, "")
    .replace(/^\s*(?:\d{1,3}\s*[.\-)]\s*)/, "")
    .replace(/\s{2,}/g, " ")
    .trim()

  const sep = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/)
  if (sep) {
    return { artist: sep[1].trim(), title: sep[2].trim(), bpm }
  }
  return { artist: "", title: cleaned || basename(filePath), bpm }
}

export async function readAudioMetadata(filePath: string, size: number, mtimeMs: number): Promise<CachedTrackMeta> {
  const fallback = parseFilenameMeta(filePath)
  try {
    const parsed = await parseFile(filePath, { duration: true, skipCovers: false })
    const common = parsed.common
    const title = common.title?.trim() || fallback.title
    const artist = common.artist?.trim() || common.artists?.filter(Boolean).join(", ") || fallback.artist
    const album = common.album?.trim() || ""
    const bpm = normalizeBpm(common.bpm) ?? fallback.bpm
    const durationMs = parsed.format.duration && Number.isFinite(parsed.format.duration)
      ? Math.round(parsed.format.duration * 1000)
      : null
    const hasCover = Boolean(common.picture?.length)
    return { size, mtimeMs, title, artist, album, bpm, durationMs, hasCover }
  } catch {
    return {
      size,
      mtimeMs,
      title: fallback.title,
      artist: fallback.artist,
      album: "",
      bpm: fallback.bpm,
      durationMs: null,
      hasCover: false,
    }
  }
}

export async function readCoverArt(filePath: string): Promise<{ data: Uint8Array; format: string } | null> {
  try {
    const parsed = await parseFile(filePath, { duration: false, skipCovers: false })
    const pic = parsed.common.picture?.[0]
    if (!pic || !pic.data?.length) return null
    return { data: new Uint8Array(pic.data), format: pic.format || "image/jpeg" }
  } catch {
    return null
  }
}
