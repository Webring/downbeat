import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import type { AgentConfig, CachedTrackMeta, TrackOverride } from "./types"

export function defaultDataDir(): string {
  const base =
    process.platform === "win32"
      ? process.env.APPDATA || join(homedir(), "AppData", "Roaming")
      : process.platform === "darwin"
        ? join(homedir(), "Library", "Application Support")
        : process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  const primary = join(base, "downbeat-deck")
  const legacy = join(base, "hustle-local-agent")
  // Если у пользователя уже есть данные от старого имени — не теряем папки и BPM
  if (!existsSync(primary) && existsSync(legacy)) return legacy
  return primary
}

export function defaultMusicFolders(): string[] {
  const candidates = [
    resolve(process.cwd(), "music"),
    join(homedir(), "Music"),
  ]
  const found: string[] = []
  for (const dir of candidates) {
    if (existsSync(dir) && !found.includes(dir)) found.push(dir)
  }
  return found
}

function readJson<T>(file: string, fallback: T): T {
  try {
    if (!existsSync(file)) return fallback
    return JSON.parse(readFileSync(file, "utf8")) as T
  } catch {
    return fallback
  }
}

function writeJson(file: string, data: unknown) {
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8")
}

export class AgentStore {
  readonly dataDir: string
  readonly configFile: string
  private readonly overridesFile: string
  private readonly cacheFile: string

  config: AgentConfig
  overrides: Record<string, TrackOverride>
  cache: Record<string, CachedTrackMeta>

  constructor(dataDir = defaultDataDir(), cliFolders?: string[]) {
    this.dataDir = resolve(dataDir)
    mkdirSync(this.dataDir, { recursive: true })
    this.configFile = join(this.dataDir, "config.json")
    this.overridesFile = join(this.dataDir, "overrides.json")
    this.cacheFile = join(this.dataDir, "cache.json")

    const saved = readJson<AgentConfig>(this.configFile, { folders: [] })
    const folders = cliFolders?.length
      ? [...new Set(cliFolders.map((d) => resolve(d)))]
      : saved.folders.length
        ? saved.folders
        : defaultMusicFolders()
    const token = typeof saved.token === "string" && saved.token.trim() ? saved.token.trim() : null

    this.config = { folders, token }
    this.overrides = readJson<Record<string, TrackOverride>>(this.overridesFile, {})
    this.cache = readJson<Record<string, CachedTrackMeta>>(this.cacheFile, {})
  }

  setToken(token: string | null) {
    const clean = typeof token === "string" && token.trim() ? token.trim() : null
    this.config.token = clean
    this.saveConfig()
  }

  saveConfig() {
    writeJson(this.configFile, this.config)
  }

  saveOverrides() {
    writeJson(this.overridesFile, this.overrides)
  }

  saveCache() {
    writeJson(this.cacheFile, this.cache)
  }
}
