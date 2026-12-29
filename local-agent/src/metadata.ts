import { extname } from "node:path"
import { parseFile } from "music-metadata"
import { normalizeBpm, normalizeTags, parseFilenameMeta } from "@hustle/shared/local"
import type { CachedTrackMeta } from "./types"

export { normalizeBpm, normalizeTags, parseFilenameMeta }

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
