import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react"
import { Activity, Download, ExternalLink, FolderOpen, FolderPlus, Gauge, KeyRound, Loader2, Pencil, RefreshCw, Repeat, SlidersHorizontal, ThumbsDown, ThumbsUp, Trash2, Volume2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Input } from "@/components/ui/input"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  BpmIntervalsSection, BtaOptionRow, NowPlayingCard, OptionRow, PlayerLayout, QueuePanel,
  SectionTitle, ServiceStatusBar, StatusDot, TagFilterSection, type StatusTone,
} from "@/components/player-shell"
import { selectClass } from "@/components/track-dialog"
import { cn } from "@/lib/utils"
import {
  buildLocalQueue, getLocalToken, localMarkId, localPlayer, normalizeServerUrl, useLocalPlayer,
  type LocalTrack,
} from "@/lib/local-player"
import { intervalsToQuery, setSettings, useSettings, type Interval } from "@/lib/settings"
import { navigate, replaceQuery } from "@/lib/nav"
import { normalizeTags } from "@/lib/track-data"
import { toggleMark, useMarks, type Mark } from "@/lib/marks"

const DEFAULT_AGENT_URL = "http://127.0.0.1:4123"
const RELEASES_URL = "https://github.com/Webring/hustle-music/releases/latest"

type DesktopOs = "mac" | "win" | "linux"

function detectOs(): DesktopOs {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : ""
  if (/windows/i.test(ua)) return "win"
  if (/macintosh|mac os/i.test(ua)) return "mac"
  return "linux"
}

const DOWNLOADS: Array<{ id: string; os: DesktopOs; label: string; asset: string; devAsset: string }> = [
  { id: "mac-arm64", os: "mac", label: "macOS (Apple Silicon)", asset: "hustle-local-agent-macos-arm64.app.zip", devAsset: "hustle-local-agent-macos-arm64" },
  { id: "mac-x64", os: "mac", label: "macOS (Intel)", asset: "hustle-local-agent-macos-x64.app.zip", devAsset: "hustle-local-agent-macos-x64" },
  { id: "win-x64", os: "win", label: "Windows (.exe)", asset: "hustle-local-agent-windows-x64.exe", devAsset: "hustle-local-agent-windows-x64.exe" },
  { id: "linux-x64", os: "linux", label: "Linux", asset: "hustle-local-agent-linux-x64", devAsset: "hustle-local-agent-linux-x64" },
]

function LocalMarkButtons({ trackId, mark }: { trackId: string; mark?: Mark }) {
  const mid = localMarkId(trackId)
  const click = (e: React.MouseEvent, m: Mark) => {
    e.stopPropagation()
    if (toggleMark(mid, m) === "dislike") localPlayer.removeFromQueue(trackId)
  }
  const btn = "flex size-7 items-center justify-center rounded-full transition hover:bg-background focus-visible:opacity-100"
  return (
    <div className="flex shrink-0 items-center" onDoubleClick={(e) => e.stopPropagation()}>
      <button
        onClick={(e) => click(e, "like")}
        aria-label={mark === "like" ? "Убрать лайк" : "Лайк"}
        aria-pressed={mark === "like"}
        className={cn(btn, mark === "like" ? "text-primary" : "text-muted-foreground opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 hover:text-foreground")}
      >
        <ThumbsUp className={cn("size-3.5", mark === "like" && "fill-current")} />
      </button>
      <button
        onClick={(e) => click(e, "dislike")}
        aria-label={mark === "dislike" ? "Убрать дизлайк" : "Дизлайк"}
        aria-pressed={mark === "dislike"}
        className={cn(btn, mark === "dislike" ? "text-foreground" : "text-muted-foreground opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 hover:text-foreground")}
      >
        <ThumbsDown className={cn("size-3.5", mark === "dislike" && "fill-current")} />
      </button>
    </div>
  )
}

function EditLocalTrackDialog({ track, onClose }: { track: LocalTrack; onClose: () => void }) {
  const id = useId()
  const [title, setTitle] = useState(track.title)
  const [artist, setArtist] = useState(track.artist)
  const [bpm, setBpm] = useState(track.bpm != null ? String(track.bpm) : "")
  const [tags, setTags] = useState(track.tags.join(", "))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const parsedBpm = bpm.trim() === "" ? null : Number(bpm)
    if (parsedBpm != null && (!Number.isFinite(parsedBpm) || parsedBpm < 1 || parsedBpm > 400)) {
      setError("Укажите BPM от 1 до 400 или оставьте пустым.")
      return
    }
    setSaving(true)
    try {
      await localPlayer.updateTrackMeta(track.id, {
        title: title.trim() || track.title,
        artist: artist.trim(),
        bpm: parsedBpm,
        tags: normalizeTags(tags),
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Метаданные трека</DialogTitle>
            <DialogDescription className="truncate">{track.relativePath}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor={`${id}-title`} className="text-sm font-medium">Название</label>
              <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
              <div className="space-y-1.5">
                <label htmlFor={`${id}-artist`} className="text-sm font-medium">Артист</label>
                <Input id={`${id}-artist`} value={artist} onChange={(e) => setArtist(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${id}-bpm`} className="text-sm font-medium">BPM</label>
                <Input id={`${id}-bpm`} type="number" min={1} max={400} step="any" value={bpm} onChange={(e) => setBpm(e.target.value)} placeholder="—" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-tags`} className="text-sm font-medium">Теги</label>
              <Input id={`${id}-tags`} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="разминка, медленный, турнир" />
              <p className="text-xs text-muted-foreground">Сохраняется локально — сам аудиофайл не меняется.</p>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Отмена</Button>
            <Button type="submit" disabled={saving}>{saving ? "Сохранение…" : "Сохранить"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function LocalAgentDialog({ open, onClose, onLibraryChanged }: {
  open: boolean
  onClose: () => void
  onLibraryChanged: () => void
}) {
  const s = useSettings()
  const lp = useLocalPlayer()
  const [serverInput, setServerInput] = useState(s.localServerUrl)
  const [tokenInput, setTokenInput] = useState(() => getLocalToken())
  const [showTokenField, setShowTokenField] = useState(() => Boolean(getLocalToken()))
  const [newFolder, setNewFolder] = useState("")
  const [folderError, setFolderError] = useState<string | null>(null)
  const [folderBusy, setFolderBusy] = useState(false)

  const agentPanelUrl = normalizeServerUrl(serverInput)
  const tokenFieldVisible = showTokenField || lp.authRequired || Boolean(tokenInput.trim())

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    const ok = await localPlayer.connect(serverInput, tokenInput)
    if (ok) onLibraryChanged()
  }

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFolder.trim()) return
    setFolderError(null)
    setFolderBusy(true)
    try {
      await localPlayer.addFolder(newFolder)
      setNewFolder("")
      onLibraryChanged()
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : "Не удалось добавить папку.")
    } finally {
      setFolderBusy(false)
    }
  }

  const handleRemoveFolder = async (dir: string) => {
    setFolderError(null)
    setFolderBusy(true)
    try {
      await localPlayer.removeFolder(dir)
      onLibraryChanged()
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : "Не удалось убрать папку.")
    } finally {
      setFolderBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Подключение локального агента</DialogTitle>
          <DialogDescription>
            По умолчанию плеер ищет агент на <code className="rounded bg-muted px-1 py-0.5 text-xs">127.0.0.1:4123</code>.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-5">
          <form onSubmit={handleConnect} className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-muted-foreground">Адрес сервера</label>
                {serverInput !== DEFAULT_AGENT_URL && (
                  <button
                    type="button"
                    onClick={() => setServerInput(DEFAULT_AGENT_URL)}
                    className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Стандартный порт
                  </button>
                )}
              </div>
              <Input value={serverInput} onChange={(e) => setServerInput(e.target.value)} placeholder={DEFAULT_AGENT_URL} />
            </div>

            {tokenFieldVisible ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-muted-foreground">
                    Токен доступа {lp.authRequired ? "(требуется)" : "(необязательно)"}
                  </label>
                  <a
                    href={`${agentPanelUrl}/#token`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Где взять токен?
                    <ExternalLink className="size-3" />
                  </a>
                </div>
                <Input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Вставьте токен из панели агента или трея"
                  autoComplete="off"
                />
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Создать или скопировать токен можно в{" "}
                  <a href={`${agentPanelUrl}/#token`} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
                    панели агента
                  </a>{" "}
                  или через иконку в трее → «Скопировать токен доступа».
                </p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <span>На этом компьютере токен не нужен.</span>
                <button
                  type="button"
                  onClick={() => setShowTokenField(true)}
                  className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 hover:opacity-80"
                >
                  <KeyRound className="size-3" />
                  Ввести токен
                </button>
              </div>
            )}

            {lp.connectionError && <p role="alert" className="text-xs text-destructive">{lp.connectionError}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={lp.connection === "connecting"}>
                {lp.connection === "connecting" ? "Подключение…" : lp.connection === "connected" ? "Переподключить" : "Подключиться"}
              </Button>
              {lp.connection === "connected" && (
                <>
                  <Button type="button" variant="outline" size="sm" onClick={() => void localPlayer.rescan().then(onLibraryChanged)} disabled={lp.rescanning}>
                    <RefreshCw className={cn("size-3.5", lp.rescanning && "animate-spin")} />
                    Пересканировать
                  </Button>
                  <a
                    href={`${agentPanelUrl}/${tokenInput.trim() ? `?token=${encodeURIComponent(tokenInput.trim())}` : ""}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <ExternalLink className="size-3.5" />
                    Панель агента
                  </a>
                </>
              )}
            </div>
          </form>

          {lp.connection === "connected" ? (
            <div className="space-y-2.5 border-t pt-4">
              <div className="text-xs font-medium text-muted-foreground">Папки с музыкой ({lp.folders.length})</div>
              {lp.folders.length ? (
                <div className="space-y-1.5">
                  {lp.folders.map((dir) => (
                    <div key={dir} className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-1.5 text-xs">
                      <span className="truncate font-mono">{dir}</span>
                      <Button variant="ghost" size="icon-xs" onClick={() => void handleRemoveFolder(dir)} disabled={folderBusy} aria-label="Убрать папку">
                        <Trash2 className="size-3.5 text-muted-foreground" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Папки ещё не добавлены — укажите путь ниже.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={folderBusy}
                  onClick={async () => {
                    setFolderError(null)
                    setFolderBusy(true)
                    try {
                      const picked = await localPlayer.pickFolder()
                      if (picked) onLibraryChanged()
                    } catch (err) {
                      setFolderError(err instanceof Error ? err.message : "Не удалось открыть выбор папки.")
                    } finally {
                      setFolderBusy(false)
                    }
                  }}
                >
                  <FolderOpen className="size-3.5" /> Выбрать папку…
                </Button>
              </div>
              <form onSubmit={handleAddFolder} className="flex gap-2">
                <Input
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  placeholder="Или вставьте путь: /Users/name/Music"
                  className="h-8 flex-1 text-xs"
                />
                <Button type="submit" size="sm" variant="outline" disabled={folderBusy}>
                  <FolderPlus className="size-3.5" /> Добавить
                </Button>
              </form>
              {folderError && <p role="alert" className="text-xs text-destructive">{folderError}</p>}
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border bg-muted/40 p-4 text-xs leading-relaxed text-muted-foreground">
              <div className="text-sm font-medium text-foreground">Скачайте и запустите приложение</div>
              <p>Работает тихо в трее (menu bar на macOS / трей на Windows) без открытого терминала и без установки дополнительных программ.</p>
              <div className="flex flex-wrap gap-2 pt-0.5">
                {[...DOWNLOADS]
                  .sort((a, b) => Number(b.os === detectOs()) - Number(a.os === detectOs()))
                  .map((item) => (
                    <a
                      key={item.id}
                      href={import.meta.env.DEV ? `/downloads/${item.devAsset}` : `${RELEASES_URL}/download/${item.asset}`}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                        item.os === detectOs()
                          ? "border-foreground bg-foreground text-background hover:opacity-90"
                          : "bg-background text-foreground hover:bg-muted",
                      )}
                    >
                      <Download className="size-3.5" />
                      {item.label}
                    </a>
                  ))}
              </div>
              <p className="text-[11px]">
                Все версии и инструкции по первому запуску на macOS/Windows — на{" "}
                <a href={RELEASES_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
                  странице релизов GitHub
                </a>.
              </p>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button onClick={onClose}>Закрыть</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function LocalPlayerPage() {
  const s = useSettings()
  const lp = useLocalPlayer()
  const marks = useMarks()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selectedFolder, setSelectedFolder] = useState("")
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [q, setQ] = useState("")
  const [editing, setEditing] = useState<LocalTrack | null>(null)
  const [builtSig, setBuiltSig] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // По умолчанию сразу проверяем стандартный локалхост и порт
  useEffect(() => {
    if (lp.connection === "disconnected") void localPlayer.connect()
  }, [lp.connection])

  const folderNames = useMemo(
    () => [...new Set(lp.tracks.map((t) => t.folder))].sort((a, b) => a.localeCompare(b, "ru")),
    [lp.tracks],
  )
  const availableTags = useMemo(
    () => normalizeTags([...selectedTags, ...lp.tracks.flatMap((t) => t.tags)]).sort((a, b) => a.localeCompare(b, "ru")),
    [lp.tracks, selectedTags],
  )

  const bounds = useMemo<[number, number]>(() => {
    const bpms = lp.tracks.map((t) => t.bpm).filter((x): x is number => x != null)
    const all = [...bpms, ...s.intervals.flatMap((i) => [i.from, i.to])]
    return all.length ? [Math.min(70, Math.floor(Math.min(...all))), Math.max(130, Math.ceil(Math.max(...all)))] : [70, 140]
  }, [lp.tracks, s.intervals])

  const currentSig = useMemo(
    () => JSON.stringify([s.intervals, s.shuffle, s.localIncludeNoBpm, selectedFolder, selectedTags, lp.tracks.map((t) => [t.id, t.bpm, t.tags])]),
    [s.intervals, s.shuffle, s.localIncludeNoBpm, selectedFolder, selectedTags, lp.tracks],
  )

  const build = (syncUrl = true) => {
    const ids = buildLocalQueue(lp.tracks, s.intervals, s.shuffle, s.localIncludeNoBpm, selectedFolder, selectedTags)
    localPlayer.setQueue(ids)
    setBuiltSig(currentSig)
    if (syncUrl) replaceQuery({ bpm: intervalsToQuery(s.intervals) })
  }

  useEffect(() => {
    if (lp.connection === "connected" && builtSig == null) build(false)
  }, [lp.connection, lp.tracks.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = builtSig != null && builtSig !== currentSig
  const active = lp.status !== "idle"
  const cur = localPlayer.getTrack(lp.queue[lp.qi])
  const cover = localPlayer.coverUrl(cur)
  const remaining = s.timed && active ? Math.max(0, s.timedSec - lp.time) : null

  useEffect(() => {
    listRef.current?.querySelector("[data-current]")?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [lp.qi, active])

  const setInterval_ = (i: number, v: Interval) => setSettings((st) => ({ intervals: st.intervals.map((x, j) => (j === i ? v : x)) }))
  const addInterval = () => setSettings((st) => {
    const last = st.intervals[st.intervals.length - 1] ?? { from: 100, to: 110 }
    return { intervals: [...st.intervals, { from: Math.max(bounds[0], last.from - 1), to: Math.min(bounds[1], last.to + 1) }] }
  })
  const removeInterval = (i: number) => setSettings((st) => ({ intervals: st.intervals.filter((_, j) => j !== i) }))

  const query = useDeferredValue(q.trim().toLowerCase())
  const missingBpmIds = useMemo(() => lp.tracks.filter((t) => t.bpm == null).map((t) => t.id), [lp.tracks])
  const visible = useMemo(() => {
    const all = lp.queue.map((id, i) => ({ id, i }))
    if (!query) return all
    return all.filter(({ id }) => {
      const t = localPlayer.getTrack(id)
      return t && `${t.artist} ${t.title} ${t.album} ${t.folder} ${t.bpm ?? ""} ${t.tags.join(" ")}`.toLowerCase().includes(query)
    })
  }, [lp.queue, query])

  const statusTone: StatusTone =
    lp.connection === "connected" ? "ok" : lp.connection === "connecting" ? "loading" : "error"

  const statusLabel =
    lp.connection === "connected"
      ? `подключён · ${lp.tracks.length} треков`
      : lp.connection === "connecting"
        ? "поиск на localhost:4123…"
        : "нет соединения"

  const statusBar = (
    <ServiceStatusBar
      actions={
        <Button variant={lp.connection === "connected" ? "ghost" : "outline"} size="xs" onClick={() => setSettingsOpen(true)}>
          <SlidersHorizontal className="size-3" />
          {lp.connection === "connected" ? "Настройки" : "Подключить"}
        </Button>
      }
    >
      <span className="inline-flex items-center gap-2">
        <StatusDot tone={statusTone} />
        <span className="font-medium text-foreground">Локальный агент</span>
        <span className="text-muted-foreground">{statusLabel}</span>
      </span>
    </ServiceStatusBar>
  )

  const sidebar = (
    <>
      <NowPlayingCard
        eyebrow="Локальный плеер"
        remainingSec={remaining}
        cover={cover}
        title={cur?.title}
        artist={cur?.artist}
        bpmText={cur ? (cur.bpm != null ? `${cur.bpm} bpm` : "BPM не указан") : undefined}
        emptySubtitle="Запустите агент на компьютере"
        headerAction={
          cur && (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={lp.detectingId != null || lp.batchBpm != null}
                onClick={() => void localPlayer.detectAndSaveBpm(cur.id)}
                aria-label="Определить BPM"
                title="Определить и запомнить BPM"
              >
                {lp.detectingId === cur.id ? <Loader2 className="size-3.5 animate-spin text-primary" /> : <Gauge className="size-3.5 text-muted-foreground" />}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => navigate("repeater", { localTrack: cur.id })}
                aria-label="Открыть в репитере"
                title="Отправить в репитер"
              >
                <Repeat className="size-3.5 text-muted-foreground" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => navigate("trainer", { localTrack: cur.id })}
                aria-label="Открыть в тренажёре"
                title="Отправить в тренажёр ритма"
              >
                <Activity className="size-3.5 text-muted-foreground" />
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={() => setEditing(cur)} aria-label="Изменить метаданные" title="Изменить BPM и теги">
                <Pencil className="size-3.5 text-muted-foreground" />
              </Button>
            </div>
          )
        }
        error={lp.playbackError}
        time={lp.time}
        duration={lp.duration}
        seekable
        onSeek={(sec) => localPlayer.seek(sec)}
        timed={s.timed}
        timedSec={s.timedSec}
        onToggleTimed={() => setSettings({ timed: !s.timed })}
        repeat={s.repeat}
        onToggleRepeat={() => setSettings({ repeat: !s.repeat })}
        paused={lp.paused}
        disabled={!lp.queue.length}
        onPrev={() => localPlayer.prev()}
        onTogglePlay={() => localPlayer.togglePlay()}
        onNext={() => localPlayer.next()}
        extra={
          <div className="mt-4 flex items-center gap-3">
            <Volume2 className="size-4 shrink-0 text-muted-foreground" />
            <Slider
              aria-label="Громкость"
              min={0}
              max={100}
              step={1}
              value={[s.vol]}
              onValueChange={(v) => localPlayer.setVolume((v as number[])[0])}
              className="flex-1"
            />
            <span className="w-8 text-right text-xs text-muted-foreground tabular">{s.vol}%</span>
          </div>
        }
      />

      <div className="shrink-0">
        <Button size="lg" variant={dirty ? "default" : "outline"} onClick={() => build(true)} disabled={lp.connection !== "connected"} className="h-11 w-full">
          Подобрать треки
        </Button>
        {dirty && <p className="mt-2 text-center text-xs text-muted-foreground">Настройки изменились — подберите треки заново</p>}
      </div>

      <div className="min-h-0 flex-1 [scrollbar-width:thin] desk:-mr-4 desk:overflow-y-auto desk:pr-4">
        <div className="flex flex-col gap-8 border-t pt-6">
          {folderNames.length > 1 && (
            <section>
              <SectionTitle>Папка</SectionTitle>
              <select aria-label="Папка подборки" className={selectClass} value={selectedFolder} onChange={(e) => setSelectedFolder(e.target.value)}>
                <option value="">Все папки</option>
                {folderNames.map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
            </section>
          )}

          <TagFilterSection availableTags={availableTags} selectedTags={selectedTags} onChange={setSelectedTags} />

          <BpmIntervalsSection
            intervals={s.intervals}
            bounds={bounds}
            onChange={setInterval_}
            onAdd={addInterval}
            onRemove={removeInterval}
          />

          <section>
            <SectionTitle>Параметры</SectionTitle>
            <div className="divide-y">
              <OptionRow title="Треки без BPM" hint="Включать файлы без указанного темпа" checked={s.localIncludeNoBpm} onChange={(v) => setSettings({ localIncludeNoBpm: v })} />
              <OptionRow title="Случайный порядок" checked={s.shuffle} onChange={(v) => setSettings({ shuffle: v })} />
              <OptionRow title="Плавное завершение" hint="Затухание к концу трека или 90-й секунде" checked={s.fadeOut} onChange={(v) => setSettings({ fadeOut: v })}>
                {s.fadeOut && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    Затухание за
                    <Input
                      aria-label="Длительность затухания"
                      type="number"
                      min={1}
                      max={30}
                      value={s.fadeSec}
                      onChange={(e) => {
                        const value = Number(e.target.value)
                        if (Number.isFinite(value) && value >= 1 && value <= 30) setSettings({ fadeSec: value })
                      }}
                      className="h-7 w-16"
                    />
                    сек.
                  </label>
                )}
              </OptionRow>
              <BtaOptionRow checked={s.bta} onChange={(v) => setSettings({ bta: v })} />
            </div>
          </section>
        </div>
      </div>
    </>
  )

  const content = (
    <QueuePanel
      title="Подборка"
      aside={
        <div className="flex items-center gap-3">
          {lp.connection === "connected" && (lp.batchBpm || missingBpmIds.length > 0) && (
            <button
              type="button"
              onClick={() => (lp.batchBpm ? localPlayer.stopBatchBpm() : void localPlayer.detectMissingBpms(missingBpmIds))}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {lp.batchBpm ? (
                <>
                  <Loader2 className="size-3 animate-spin" />
                  Остановить ({lp.batchBpm.done}/{lp.batchBpm.total})
                </>
              ) : (
                <>
                  <Gauge className="size-3" />
                  Определить BPM ({missingBpmIds.length})
                </>
              )}
            </button>
          )}
          {lp.queue.length > 0 && <span>{query ? `${visible.length} из ` : ""}{lp.queue.length}</span>}
        </div>
      }
      query={q}
      onQueryChange={setQ}
      searchPlaceholder="Поиск по названию, артисту, папке, тегу"
      hasItems={lp.queue.length > 0}
      listRef={listRef}
      emptyState={
        lp.connection !== "connected" ? (
          <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
            <p>Локальный агент не отвечает на стандартном порте <code className="rounded bg-muted px-1 py-0.5 text-xs">127.0.0.1:4123</code>.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setSettingsOpen(true)}>
              Как запустить и подключить
            </Button>
          </div>
        ) : !lp.queue.length ? (
          <p className="text-sm text-muted-foreground">
            {lp.tracks.length ? "Под эти интервалы ничего не нашлось." : "В выбранных папках пока нет аудиофайлов."}
          </p>
        ) : query && !visible.length ? (
          <p className="text-sm text-muted-foreground">В подборке ничего не нашлось.</p>
        ) : null
      }
    >
      {visible.slice(0, 600).map(({ id, i }) => {
        const t = localPlayer.getTrack(id)
        if (!t) return null
        const isCur = active && i === lp.qi
        return (
          <div
            key={id}
            role="button"
            tabIndex={0}
            data-current={isCur || undefined}
            onClick={() => localPlayer.playAt(i)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), localPlayer.playAt(i))}
            className={cn(
              "group flex w-full cursor-pointer items-center gap-3 rounded-lg py-2 pr-2 pl-3 text-left text-sm transition-colors outline-none hover:bg-muted/70 focus-visible:bg-muted/70",
              isCur && "bg-muted",
            )}
          >
            <span className={cn("w-11 shrink-0 text-xs tabular", isCur ? "font-medium text-primary" : "text-muted-foreground")}>
              {t.bpm != null ? t.bpm : "—"}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate", isCur ? "font-medium text-foreground" : "text-foreground/90")}>{t.title}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate">{t.artist || t.folder}</span>
                {t.tags.slice(0, 2).map((tag) => (
                  <span key={tag} className="shrink-0 rounded bg-muted px-1.5 py-px text-[10px]">{tag}</span>
                ))}
              </span>
            </span>
            {isCur && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
            <button
              type="button"
              disabled={lp.detectingId != null || lp.batchBpm != null}
              onClick={(e) => { e.stopPropagation(); void localPlayer.detectAndSaveBpm(t.id) }}
              aria-label="Определить BPM"
              title="Определить и запомнить BPM"
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-background hover:text-foreground focus-visible:opacity-100 disabled:opacity-40",
                lp.detectingId === t.id ? "opacity-100 text-primary" : "opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100",
              )}
            >
              {lp.detectingId === t.id ? <Loader2 className="size-3.5 animate-spin" /> : <Gauge className="size-3.5" />}
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); navigate("repeater", { localTrack: t.id }) }}
              aria-label="Отправить в репитер"
              title="Отправить в репитер"
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition group-hover:opacity-100 pointer-coarse:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
            >
              <Repeat className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); navigate("trainer", { localTrack: t.id }) }}
              aria-label="Отправить в тренажёр"
              title="Отправить в тренажёр ритма"
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition group-hover:opacity-100 pointer-coarse:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
            >
              <Activity className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setEditing(t) }}
              aria-label="Изменить BPM и теги"
              title="Изменить BPM и теги"
              className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground opacity-0 transition group-hover:opacity-100 pointer-coarse:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100"
            >
              <Pencil className="size-3.5" />
            </button>
            <LocalMarkButtons trackId={t.id} mark={marks[localMarkId(t.id)]} />
          </div>
        )
      })}
      {visible.length > 600 && <p className="px-3 py-2 text-xs text-muted-foreground">…и ещё {visible.length - 600}</p>}
    </QueuePanel>
  )

  return (
    <>
      <PlayerLayout statusBar={statusBar} sidebar={sidebar} content={content} />
      <LocalAgentDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} onLibraryChanged={() => setBuiltSig(null)} />
      {editing && <EditLocalTrackDialog track={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
