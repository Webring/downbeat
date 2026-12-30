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

export type TrackOverride = {
  title?: string
  artist?: string
  bpm?: number | null
  tags?: string[]
}

export type LocalHealth = {
  ok: true
  name: "downbeat-deck" | "hustle-local-agent"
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

export function parseFilenameMeta(filePath: string): { artist: string; title: string; bpm: number | null } {
  const base = filePath.replace(/^.*[/\\]/, "")
  const withoutExt = base.replace(/\.[^.]+$/, "")
  const raw = withoutExt.replace(/_/g, " ")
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
  return { artist: "", title: cleaned || base, bpm }
}

export function localTrackLabel(t?: Pick<LocalTrack, "artist" | "title">): string {
  if (!t) return ""
  return t.artist ? `${t.artist} — ${t.title}` : t.title
}
