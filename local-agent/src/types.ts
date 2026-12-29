export type LocalTrack = {
  id: string
  title: string
  artist: string
  album: string
  bpm: number | null
  durationMs: number | null
  hasCover: boolean
  ext: string
  size: number
  mtimeMs: number
  folder: string
  relativePath: string
  tags: string[]
}

export type IndexedTrack = LocalTrack & {
  filePath: string
}

export type TrackOverride = {
  title?: string
  artist?: string
  bpm?: number | null
  tags?: string[]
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
}

export type HealthResponse = {
  ok: true
  name: "hustle-local-agent"
  version: string
  platform: string
  host: string
  port: number
  authRequired: boolean
  folders: string[]
  trackCount: number
  scanning: boolean
  scannedAt: number | null
}
