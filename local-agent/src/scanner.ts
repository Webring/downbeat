import { createHash } from "node:crypto"
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs"
import { basename, extname, join, relative, resolve } from "node:path"
import { isAudioFile, normalizeBpm, normalizeTags, readAudioMetadata } from "./metadata"
import type { AgentStore } from "./store"
import type { IndexedTrack, LocalTrack, TrackOverride } from "./types"

function trackIdFor(folder: string, relPath: string): string {
  const normalized = `${folder}::${relPath.replace(/\\/g, "/")}`
  return createHash("sha256").update(normalized).digest("hex").slice(0, 16)
}

function collectAudioFiles(rootDir: string): string[] {
  const out: string[] = []
  const visited = new Set<string>()

  function walk(dir: string) {
    let real: string
    try {
      real = realpathSync(dir)
    } catch {
      return
    }
    if (visited.has(real)) return
    visited.add(real)

    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile() && isAudioFile(full)) {
        out.push(full)
      }
    }
  }

  walk(rootDir)
  return out
}

export function stripPrivate(track: IndexedTrack): LocalTrack {
  const { filePath: _filePath, ...pub } = track
  void _filePath
  return pub
}

export class LibraryScanner {
  private readonly store: AgentStore
  private tracksMap = new Map<string, IndexedTrack>()
  private tracksList: IndexedTrack[] = []
  scanning = false
  scannedAt: number | null = null

  constructor(store: AgentStore) {
    this.store = store
  }

  get tracks(): IndexedTrack[] {
    return this.tracksList
  }

  getById(id: string): IndexedTrack | undefined {
    return this.tracksMap.get(id)
  }

  get folders(): string[] {
    return this.store.config.folders
  }

  async scan(): Promise<IndexedTrack[]> {
    if (this.scanning) return this.tracksList
    this.scanning = true
    try {
      const nextMap = new Map<string, IndexedTrack>()
      const seenPaths = new Set<string>()
      let cacheDirty = false

      for (const rawFolder of this.store.config.folders) {
        const folder = resolve(rawFolder)
        if (!existsSync(folder)) continue
        const folderLabel = basename(folder) || folder
        const files = collectAudioFiles(folder)

        for (const filePath of files) {
          let realFile = filePath
          try { realFile = realpathSync(filePath) } catch { /* ignore */ }
          if (seenPaths.has(realFile)) continue
          seenPaths.add(realFile)

          let st
          try {
            st = statSync(filePath)
          } catch {
            continue
          }

          const relPath = relative(folder, filePath).replace(/\\/g, "/")
          const id = trackIdFor(folder, relPath)
          const cached = this.store.cache[filePath]
          let meta = cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs ? cached : null
          if (!meta) {
            meta = await readAudioMetadata(filePath, st.size, st.mtimeMs)
            this.store.cache[filePath] = meta
            cacheDirty = true
          }

          const ov = this.store.overrides[id]
          const track: IndexedTrack = {
            id,
            filePath,
            title: ov?.title?.trim() || meta.title,
            artist: ov?.artist !== undefined ? ov.artist.trim() : meta.artist,
            album: meta.album,
            bpm: ov && "bpm" in ov ? normalizeBpm(ov.bpm) : meta.bpm,
            durationMs: meta.durationMs,
            hasCover: meta.hasCover,
            ext: extname(filePath).toLowerCase().slice(1),
            size: st.size,
            mtimeMs: st.mtimeMs,
            folder: folderLabel,
            relativePath: relPath,
            tags: ov?.tags ? normalizeTags(ov.tags) : [],
          }
          nextMap.set(id, track)
        }
      }

      if (cacheDirty) this.store.saveCache()

      this.tracksMap = nextMap
      this.tracksList = [...nextMap.values()].sort((a, b) =>
        (a.bpm ?? 999) - (b.bpm ?? 999)
        || a.artist.localeCompare(b.artist, "ru")
        || a.title.localeCompare(b.title, "ru"),
      )
      this.scannedAt = Date.now()
      return this.tracksList
    } finally {
      this.scanning = false
    }
  }

  updateOverride(id: string, patch: TrackOverride): IndexedTrack | null {
    const existing = this.tracksMap.get(id)
    if (!existing) return null
    const prev = this.store.overrides[id] ?? {}
    const next: TrackOverride = { ...prev }
    if ("title" in patch && typeof patch.title === "string") next.title = patch.title.trim()
    if ("artist" in patch && typeof patch.artist === "string") next.artist = patch.artist.trim()
    if ("bpm" in patch) next.bpm = normalizeBpm(patch.bpm)
    if ("tags" in patch) next.tags = normalizeTags(patch.tags)

    this.store.overrides[id] = next
    this.store.saveOverrides()

    const cached = this.store.cache[existing.filePath]
    const updated: IndexedTrack = {
      ...existing,
      title: next.title || cached?.title || existing.title,
      artist: next.artist !== undefined ? next.artist : existing.artist,
      bpm: "bpm" in next ? next.bpm ?? null : existing.bpm,
      tags: next.tags ?? existing.tags,
    }
    this.tracksMap.set(id, updated)
    this.tracksList = this.tracksList.map((t) => (t.id === id ? updated : t))
    return updated
  }

  async addFolder(dirPath: string): Promise<{ folders: string[]; trackCount: number }> {
    const full = resolve(dirPath.trim())
    if (!existsSync(full) || !statSync(full).isDirectory()) {
      throw new Error(`Папка не найдена: ${full}`)
    }
    if (!this.store.config.folders.includes(full)) {
      this.store.config.folders = [...this.store.config.folders, full]
      this.store.saveConfig()
    }
    await this.scan()
    return { folders: this.store.config.folders, trackCount: this.tracksList.length }
  }

  async removeFolder(dirPath: string): Promise<{ folders: string[]; trackCount: number }> {
    const full = resolve(dirPath.trim())
    this.store.config.folders = this.store.config.folders.filter((f) => resolve(f) !== full)
    this.store.saveConfig()
    await this.scan()
    return { folders: this.store.config.folders, trackCount: this.tracksList.length }
  }
}
