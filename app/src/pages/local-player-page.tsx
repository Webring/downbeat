import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react"
import {
  CheckCircle2, CircleAlert, FolderOpen, FolderPlus, Loader2, Pause, Pencil, Play, Plus,
  RefreshCw, Repeat1, Search, SkipBack, SkipForward, ThumbsDown, ThumbsUp, Timer, Trash2, Volume2, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Separator } from "@/components/ui/separator"
import { Input } from "@/components/ui/input"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { selectClass } from "@/components/track-dialog"
import { cn } from "@/lib/utils"
import {
  buildLocalQueue, getLocalToken, localMarkId, localPlayer, localTrackLabel, useLocalPlayer,
  type LocalTrack,
} from "@/lib/local-player"
import { intervalsToQuery, setSettings, useSettings, type Interval } from "@/lib/settings"
import { replaceQuery } from "@/lib/nav"
import { normalizeTags } from "@/lib/track-data"
import { toggleMark, useMarks, type Mark } from "@/lib/marks"
import { getSignalName, playSignal, setCustomSignal, subscribeSignal } from "@/lib/signal"

const fmt = (s: number) => (isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00")

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between">
      <h2 className="text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">{children}</h2>
      {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
    </div>
  )
}

function IntervalRow({ value, bounds, onChange, onRemove }: {
  value: Interval
  bounds: [number, number]
  onChange: (v: Interval) => void
  onRemove?: () => void
}) {
  return (
    <div className="group flex items-center gap-4">
      <div className="w-[112px] shrink-0 text-sm whitespace-nowrap tabular">
        <span className="font-medium">{value.from}</span>
        <span className="text-muted-foreground"> — </span>
        <span className="font-medium">{value.to}</span>
        <span className="ml-1 text-xs text-muted-foreground">bpm</span>
      </div>
      <Slider
        value={[value.from, value.to]}
        min={bounds[0]}
        max={bounds[1]}
        onValueChange={(v) => {
          const [from, to] = v as number[]
          onChange({ from, to })
        }}
        className="flex-1"
      />
      <Button
        variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Убрать интервал"
        className={cn("text-muted-foreground", !onRemove && "invisible")}
      >
        <X />
      </Button>
    </div>
  )
}

function OptionRow({ title, hint, checked, onChange, children }: {
  title: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
  children?: React.ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-6 py-3">
      <div className="min-w-0">
        <div className="text-sm">{title}</div>
        {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
        {children}
      </div>
      <Switch aria-label={title} checked={checked} onCheckedChange={(v) => onChange(v)} className="mt-0.5" />
    </div>
  )
}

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
            <DialogTitle>Метаданные локального трека</DialogTitle>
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
              <p className="text-xs text-muted-foreground">Сохраняется в локальном агенте (сам аудиофайл не изменяется).</p>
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

export function LocalPlayerPage() {
  const s = useSettings()
  const lp = useLocalPlayer()
  const marks = useMarks()
  const signalName = useSyncExternalStore(subscribeSignal, getSignalName)
  const [serverInput, setServerInput] = useState(s.localServerUrl)
  const [tokenInput, setTokenInput] = useState(() => getLocalToken())
  const [showSetup, setShowSetup] = useState(false)
  const [newFolder, setNewFolder] = useState("")
  const [folderError, setFolderError] = useState<string | null>(null)
  const [folderBusy, setFolderBusy] = useState(false)
  const [selectedFolder, setSelectedFolder] = useState("")
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [q, setQ] = useState("")
  const [editing, setEditing] = useState<LocalTrack | null>(null)
  const [builtSig, setBuiltSig] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Автоподключение при первом входе в раздел
  useEffect(() => {
    if (lp.connection === "disconnected") {
      void localPlayer.connect()
    }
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

  // Как только подключились и получили треки — сразу собираем первую подборку
  useEffect(() => {
    if (lp.connection === "connected" && builtSig == null) {
      build(false)
    }
  }, [lp.connection, lp.tracks.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = builtSig != null && builtSig !== currentSig
  const active = lp.status !== "idle"
  const cur = active ? localPlayer.getTrack(lp.queue[lp.qi]) : localPlayer.getTrack(lp.queue[lp.qi])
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

  const query = useDeferredValue(q.trim().toLowerCase())
  const visible = useMemo(() => {
    const all = lp.queue.map((id, i) => ({ id, i }))
    if (!query) return all
    return all.filter(({ id }) => {
      const t = localPlayer.getTrack(id)
      return t && `${t.artist} ${t.title} ${t.album} ${t.folder} ${t.bpm ?? ""} ${t.tags.join(" ")}`.toLowerCase().includes(query)
    })
  }, [lp.queue, query])

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    const ok = await localPlayer.connect(serverInput, tokenInput)
    if (ok) setBuiltSig(null)
  }

  const handleAddFolder = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newFolder.trim()) return
    setFolderError(null)
    setFolderBusy(true)
    try {
      await localPlayer.addFolder(newFolder)
      setNewFolder("")
      setBuiltSig(null)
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
      setBuiltSig(null)
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : "Не удалось убрать папку.")
    } finally {
      setFolderBusy(false)
    }
  }

  const expandedSetup = showSetup || lp.connection !== "connected"

  return (
    <div className="space-y-8">
      {/* ---------- Панель подключения к локальному агенту ---------- */}
      <section className="rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {lp.connection === "connected" && <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
            {lp.connection === "connecting" && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
            {(lp.connection === "error" || lp.connection === "disconnected") && <CircleAlert className="size-4 shrink-0 text-muted-foreground" />}
            <div className="min-w-0">
              <div className="text-sm font-medium">
                {lp.connection === "connected"
                  ? `Локальный агент подключён · ${lp.tracks.length} треков`
                  : lp.connection === "connecting"
                    ? "Подключаемся к локальному агенту…"
                    : "Локальный агент не подключён"}
              </div>
              <div className="truncate text-xs text-muted-foreground">
                {lp.health ? `${s.localServerUrl} · ${lp.health.platform} · папок: ${lp.folders.length}` : s.localServerUrl}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {lp.connection === "connected" && (
              <Button variant="outline" size="sm" onClick={() => void localPlayer.rescan()} disabled={lp.rescanning}>
                <RefreshCw className={cn("size-3.5", lp.rescanning && "animate-spin")} />
                Пересканировать
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => setShowSetup((v) => !v)}>
              <FolderOpen className="size-3.5" />
              {expandedSetup && lp.connection === "connected" ? "Скрыть настройки" : "Сервер и папки"}
            </Button>
          </div>
        </div>

        {expandedSetup && (
          <div className="mt-4 space-y-4 border-t pt-4">
            <form onSubmit={handleConnect} className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-56 space-y-1">
                <label className="text-xs text-muted-foreground">Адрес локального агента</label>
                <Input value={serverInput} onChange={(e) => setServerInput(e.target.value)} placeholder="http://127.0.0.1:4123" />
              </div>
              <div className="w-full space-y-1 sm:w-48">
                <label className="text-xs text-muted-foreground">Токен (если задан)</label>
                <Input type="password" value={tokenInput} onChange={(e) => setTokenInput(e.target.value)} placeholder="необязательно" autoComplete="off" />
              </div>
              <Button type="submit" disabled={lp.connection === "connecting"}>Подключиться</Button>
            </form>

            {lp.connectionError && (
              <p role="alert" className="text-xs text-destructive">{lp.connectionError}</p>
            )}

            {lp.connection === "connected" ? (
              <div className="space-y-2.5">
                <div className="text-xs font-medium text-muted-foreground">Папки с музыкой на компьютере</div>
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
                <form onSubmit={handleAddFolder} className="flex flex-wrap gap-2">
                  <Input
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                    placeholder="Например: /Users/name/Music или C:\Users\name\Music"
                    className="h-8 flex-1 text-xs"
                  />
                  <Button type="submit" size="sm" variant="outline" disabled={folderBusy}>
                    <FolderPlus className="size-3.5" /> Добавить папку
                  </Button>
                </form>
                {folderError && <p role="alert" className="text-xs text-destructive">{folderError}</p>}
              </div>
            ) : (
              <div className="rounded-xl border bg-muted/40 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <div className="font-medium text-foreground">Как запустить локальный агент (Bun + TypeScript)</div>
                <p className="mt-1">Запустите на своём Mac или Windows из папки <code className="rounded bg-background px-1 py-0.5">local-agent</code> (или скомпилированный бинарник):</p>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-background p-2.5 font-mono text-[11px] text-foreground">
{`cd local-agent
bun install
bun run start --dir ~/Music`}
                </pre>
                <p className="mt-2">Для сборки бинарников без установки Bun: <code className="rounded bg-background px-1 py-0.5">bun run build:mac-arm64</code> или <code className="rounded bg-background px-1 py-0.5">bun run build:win-x64</code>.</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* ---------- Основная сетка: плеер + настройки | подборка ---------- */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <aside className="flex flex-col gap-6 self-start desk:sticky desk:top-16 desk:-mt-4 desk:max-h-[calc(100svh-5rem)] desk:pt-4 desk:pb-6">
          <section className="rounded-2xl border bg-card p-6">
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">Локальный плеер</span>
              {remaining != null && <span className="text-xs text-muted-foreground tabular">ещё {fmt(remaining)}</span>}
            </div>

            <div className="mt-3 flex min-h-[3.5rem] items-center gap-3">
              {cover && <img src={cover} alt="" className="size-12 shrink-0 rounded-md object-cover" />}
              <div className="min-w-0 flex-1">
                <div className="truncate text-xl font-medium tracking-tight">{cur?.title || "—"}</div>
                <div className="mt-0.5 flex items-center text-sm text-muted-foreground">
                  {cur ? (
                    <>
                      {cur.artist && <span className="truncate">{cur.artist}</span>}
                      <span className="shrink-0 whitespace-pre">
                        {cur.artist ? " · " : ""}
                        {cur.bpm != null ? `${cur.bpm} bpm` : "BPM не указан"}
                      </span>
                    </>
                  ) : (
                    "Подключите локальный агент"
                  )}
                </div>
              </div>
              {cur && (
                <Button variant="ghost" size="icon-sm" onClick={() => setEditing(cur)} aria-label="Изменить метаданные" title="Изменить BPM и теги">
                  <Pencil className="size-3.5 text-muted-foreground" />
                </Button>
              )}
            </div>

            {lp.playbackError && <p role="alert" className="mt-3 text-xs text-destructive">{lp.playbackError}</p>}

            <div className="mt-5">
              <Slider
                aria-label="Позиция трека"
                min={0}
                max={lp.duration || 1}
                step={0.1}
                value={[lp.time]}
                disabled={!lp.duration}
                onValueChange={(v) => localPlayer.seek((v as number[])[0])}
              />
              <div className="mt-2 flex justify-between text-xs text-muted-foreground tabular">
                <span>{fmt(lp.time)}</span>
                <span>{fmt(lp.duration)}</span>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <Button
                variant={s.timed ? "secondary" : "ghost"} size="sm" onClick={() => setSettings({ timed: !s.timed })}
                aria-pressed={s.timed} title={s.timed ? `Режим ${s.timedSec} секунд включён` : `Включить режим ${s.timedSec} секунд`}
                className={cn("tabular", s.timed ? "text-primary" : "text-muted-foreground")}
              >
                <Timer /> {s.timedSec}
              </Button>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" onClick={() => localPlayer.prev()} disabled={!lp.queue.length} aria-label="Предыдущий"><SkipBack /></Button>
                <Button size="icon" className="size-12 rounded-full" onClick={() => localPlayer.togglePlay()} disabled={!lp.queue.length} aria-label="Играть / пауза">
                  {lp.paused ? <Play className="size-5 translate-x-px" /> : <Pause className="size-5" />}
                </Button>
                <Button variant="ghost" size="icon" onClick={() => localPlayer.next()} disabled={!lp.queue.length} aria-label="Следующий"><SkipForward /></Button>
              </div>
              <Button
                variant={s.repeat ? "secondary" : "ghost"} size="icon-sm" onClick={() => setSettings({ repeat: !s.repeat })}
                aria-pressed={s.repeat} title="Повторять трек" aria-label="Повторять трек"
                className={s.repeat ? "text-primary" : "text-muted-foreground"}
              >
                <Repeat1 />
              </Button>
            </div>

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

            <Separator className="my-5" />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Файлы стримятся напрямую с вашего устройства с поддержкой перемотки, громкости и плавного затухания.
            </p>
          </section>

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

              {!!availableTags.length && (
                <section>
                  <SectionTitle>Теги</SectionTitle>
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                    {availableTags.map((tag) => {
                      const selected = selectedTags.some((t) => t.toLocaleLowerCase("ru") === tag.toLocaleLowerCase("ru"))
                      return (
                        <Button
                          key={tag.toLocaleLowerCase("ru")}
                          size="xs"
                          variant={selected ? "secondary" : "outline"}
                          aria-pressed={selected}
                          onClick={() => setSelectedTags(selected ? selectedTags.filter((t) => t.toLocaleLowerCase("ru") !== tag.toLocaleLowerCase("ru")) : [...selectedTags, tag])}
                        >
                          {tag}
                        </Button>
                      )
                    })}
                  </div>
                </section>
              )}

              <section>
                <SectionTitle>Темп</SectionTitle>
                <div className="space-y-5">
                  {s.intervals.map((iv, i) => (
                    <IntervalRow
                      key={i}
                      value={iv}
                      bounds={bounds}
                      onChange={(v) => setInterval_(i, v)}
                      onRemove={s.intervals.length > 1 ? () => setSettings((st) => ({ intervals: st.intervals.filter((_, j) => j !== i) })) : undefined}
                    />
                  ))}
                </div>
                <Button variant="ghost" size="sm" onClick={addInterval} className="mt-3 -ml-2 text-muted-foreground">
                  <Plus /> Добавить интервал
                </Button>
              </section>

              <section>
                <SectionTitle>Параметры</SectionTitle>
                <div className="divide-y">
                  <OptionRow title="Включать треки без BPM" hint="Показывать файлы, в тегах которых не указан темп." checked={s.localIncludeNoBpm} onChange={(v) => setSettings({ localIncludeNoBpm: v })} />
                  <OptionRow title="Случайный порядок" checked={s.shuffle} onChange={(v) => setSettings({ shuffle: v })} />
                  <OptionRow title="Плавное завершение" hint="Затухание перед концом трека или 90-секундной границей." checked={s.fadeOut} onChange={(v) => setSettings({ fadeOut: v })}>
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
                  <OptionRow
                    title="Bring the action"
                    hint={signalName ? `Звучит при смене трека · ${signalName}` : "Звучит при смене трека"}
                    checked={s.bta}
                    onChange={(v) => setSettings({ bta: v })}
                  >
                    <div className="mt-1.5 flex gap-3 text-xs">
                      <button className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => playSignal()}>Прослушать</button>
                      <button className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => fileRef.current?.click()}>{signalName ? "Заменить звук" : "Свой звук"}</button>
                      {signalName && <button className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setCustomSignal(null)}>Сбросить</button>}
                      <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setCustomSignal(f); e.target.value = "" }} />
                    </div>
                  </OptionRow>
                </div>
              </section>
            </div>
          </div>
        </aside>

        {/* ---------- Правая колонка: локальная подборка ---------- */}
        <section className="min-w-0">
          <SectionTitle aside={lp.queue.length ? `${query ? `${visible.length} из ` : ""}${lp.queue.length}` : undefined}>Локальная подборка</SectionTitle>
          {lp.connection !== "connected" && (
            <p className="text-sm text-muted-foreground">Подключитесь к локальному агенту выше, чтобы увидеть треки с вашего устройства.</p>
          )}
          {lp.connection === "connected" && !lp.queue.length && (
            <p className="text-sm text-muted-foreground">
              {lp.tracks.length ? "Под эти интервалы BPM ничего не нашлось. Попробуйте расширить диапазон или включить треки без BPM." : "В выбранных папках пока не найдено аудиофайлов."}
            </p>
          )}
          {lp.queue.length > 0 && (
            <div className="relative mb-3">
              <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по названию, артисту, папке, тегу" className="h-9 pl-9" />
            </div>
          )}
          {query && !visible.length && <p className="text-sm text-muted-foreground">В подборке ничего не нашлось.</p>}
          <div ref={listRef} className="-mx-3">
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
                    "group flex w-full cursor-pointer items-center gap-2 rounded-lg py-1.5 pr-1.5 pl-3 text-left text-sm transition-colors outline-none hover:bg-muted/70 focus-visible:bg-muted/70 sm:gap-4",
                    isCur && "bg-muted",
                  )}
                >
                  <span className={cn("w-10 shrink-0 text-xs tabular sm:w-14", isCur ? "text-primary" : "text-muted-foreground")}>
                    {t.bpm != null ? <>{t.bpm}<span className="hidden sm:inline"> bpm</span></> : "—"}
                  </span>
                  <span className={cn("min-w-0 flex-1 py-1", isCur ? "font-medium" : "text-foreground/85")}>
                    <span className="hidden truncate sm:block">{localTrackLabel(t)}</span>
                    <span className="block truncate sm:hidden">{t.title}</span>
                    {t.artist && <span className="block truncate text-xs font-normal text-muted-foreground sm:hidden">{t.artist}</span>}
                    {!!t.tags.length && (
                      <span className="mt-0.5 flex flex-wrap gap-1">
                        {t.tags.map((tag) => (
                          <span key={tag} className="rounded bg-muted px-1.5 py-px text-[10px] font-normal text-muted-foreground">{tag}</span>
                        ))}
                      </span>
                    )}
                  </span>
                  {isCur && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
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
          </div>
        </section>
      </div>

      {editing && <EditLocalTrackDialog track={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
