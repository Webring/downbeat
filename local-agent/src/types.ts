import type { LocalHealth, LocalTrack, TrackOverride } from "@hustle/shared/local"

export type { LocalHealth, LocalTrack, TrackOverride }

export type IndexedTrack = LocalTrack & {
  filePath: string
}

export type CachedTrackMeta = {
  size: number
  mtimeMs: number
  title: string
  artist: string
  album: string
  bpm: number | null
  durationMs: number | null
  hasCover: boolean
}

export type AgentConfig = {
  folders: string[]
  token?: string | null
}

export type HealthResponse = LocalHealth
