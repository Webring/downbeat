import { useDeferredValue, useMemo, useRef, useState } from "react"
import { Download, Link2, MoreHorizontal, Pause, Pencil, Play, Plus, Search, Tags, Trash2, Upload } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { MarkButtons, OpenInYmButton } from "@/components/mark-buttons"
import { SourceSwitcher } from "@/components/player-shell"
import { selectClass, SourcesDialog, TagsDialog, TrackDialog } from "@/components/track-dialog"
import { cn } from "@/lib/utils"
import { YmNotice } from "@/components/ym-notice"
import { SpotifyNotice } from "@/components/spotify-notice"
import { player, usePlayer } from "@/lib/player"
import { useSettings } from "@/lib/settings"
import { exportLibrary, importLibrary, removeCustomTrack, trackLabel, useTracks, type Track } from "@/lib/tracks"
import { matchesTrackSource, pickTrackSource, trackSourcesList, type TrackSource, type TrackSourceKind } from "@/lib/track-data"
import { setAudioCredentials } from "@/lib/audio-source"
import { useMarks, type Mark } from "@/lib/marks"

type SortKey = "title" | "artist" | "bpm"
type MarkFilter = "all" | Mark

const SOURCE_TABS: { id: TrackSource; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "yandex", label: "Яндекс Музыка" },
  { id: "spotify", label: "Spotify" },
  { id: "audio", label: "По ссылке" },
  { id: "custom", label: "Мои" },
]

const MARK_FILTERS: { id: MarkFilter; label: string }[] = [
  { id: "all", label: "Все оценки" },
  { id: "like", label: "Лайки" },
  { id: "dislike", label: "Дизлайки" },
]

const COLS = "grid-cols-[2rem_3rem_minmax(0,1fr)_auto] gap-x-2.5 sm:grid-cols-[2.25rem_3.5rem_minmax(0,1fr)_7.5rem_7.5rem] sm:gap-x-4"
const tagKey = (tag: string) => tag.toLocaleLowerCase("ru")

function SortButton({ column, sort, onSort, children, className }: {
  column: SortKey; sort: { key: SortKey; dir: 1 | -1 }; onSort: (key: SortKey) => void; children: React.ReactNode; className?: string
}) {
  return (
    <button
      onClick={() => onSort(column)}
      className={cn(
        "text-left text-[11px] font-medium tracking-[0.18em] whitespace-nowrap uppercase transition-colors hover:text-foreground",
        sort.key === column ? "text-foreground" : "text-muted-foreground",
        className,
      )}
    >
      {children}
      <span className="ml-1 inline-block w-2">{sort.key === column ? (sort.dir === 1 ? "↑" : "↓") : ""}</span>
    </button>
  )
}

export function TracksPage() {
  const { tracks, warning } = useTracks()
  const { preferSource } = useSettings()
  const p = usePlayer()
  const marks = useMarks()
  const [q, setQ] = useState("")
  const [source, setSource] = useState<TrackSource>("all")
  const [markFilter, setMarkFilter] = useState<MarkFilter>("all")
  const [tag, setTag] = useState("")
  const [editing, setEditing] = useState<Track | "new" | null>(null)
  const [editingSources, setEditingSources] = useState<Track | null>(null)
  const [tagging, setTagging] = useState<Track | null>(null)
  const [deleting, setDeleting] = useState<Track | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "bpm", dir: 1 })
  const query = useDeferredValue(q.trim().toLowerCase())

  const allTags = useMemo(() => {
    const tags = new Map<string, string>()
    for (const t of tracks) for (const value of t.tags ?? []) if (!tags.has(tagKey(value))) tags.set(tagKey(value), value)
    return [...tags.values()].sort((a, b) => a.localeCompare(b, "ru"))
  }, [tracks])
  const activeTag = tag === "__untagged" || allTags.some((t) => tagKey(t) === tag) ? tag : ""

  const sourceCounts = useMemo(() => ({
    all: tracks.length,
    yandex: tracks.filter((t) => matchesTrackSource(t, "yandex")).length,
    spotify: tracks.filter((t) => matchesTrackSource(t, "spotify")).length,
    audio: tracks.filter((t) => matchesTrackSource(t, "audio")).length,
    custom: tracks.filter((t) => t.custom).length,
  }), [tracks])

  const rows = useMemo(() => {
    const list = tracks.filter(
      (t) => matchesTrackSource(t, source)
        && (markFilter === "all" || marks[t.id] === markFilter)
        && (!query || `${t.artist} ${t.title} ${t.bpm} ${t.tags?.join(" ") ?? ""}`.toLowerCase().includes(query))
        && (!activeTag || (activeTag === "__untagged" ? !t.tags?.length : t.tags?.some((value) => tagKey(value) === activeTag))),
    )
    const { key, dir } = sort
    return list.sort((a, b) => (key === "bpm" ? a.bpm - b.bpm : a[key].localeCompare(b[key], "ru")) * dir)
  }, [tracks, source, markFilter, query, sort, marks, activeTag])

  const playingItem = p.preview ?? (p.status !== "idle" ? p.queue[p.qi] : null)
  const list = useMemo(
    () => rows.slice(0, 600).map((t) => {
      const isCur = playingItem?.id === t.id
      const activeSrc: TrackSourceKind =
        (isCur && playingItem?.source && t.sources[playingItem.source] ? playingItem.source : null)
        ?? (source === "yandex" || source === "spotify" || source === "audio" ? source : null)
        ?? pickTrackSource(t, preferSource)
        ?? "yandex"
      return (
        <TrackRow
          key={t.id}
          track={t}
          activeSource={activeSrc}
          isCurrent={isCur}
          paused={p.paused}
          mark={marks[t.id]}
          onEdit={setEditing}
          onEditSources={setEditingSources}
          onTags={setTagging}
          onDelete={setDeleting}
          onTag={(value) => setTag(tagKey(value))}
        />
      )
    }),
    [rows, playingItem, source, preferSource, p.paused, marks],
  )
  const onSort = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key && s.dir === 1 ? -1 : 1 }))

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportLibrary()], { type: "application/json" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "downbeat-tracks.json"
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">Треки</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {rows.length === tracks.length ? `Всего ${tracks.length}` : `Показано ${rows.length} из ${tracks.length}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => importRef.current?.click()}><Upload /> Импорт JSON</Button>
          <Button variant="outline" size="sm" onClick={download}><Download /> Экспорт JSON</Button>
          <Button size="sm" onClick={() => setEditing("new")}><Plus /> Добавить трек</Button>
        </div>
      </div>

      <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={async (e) => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (!file) return
        setError(null)
        setMessage(null)
        try {
          const text = await file.text()
          const previous = player.current()
          const added = importLibrary(text)
          const next = player.current()
          if (
            previous
            && (
              previous.sources.audio?.url !== next?.sources.audio?.url
              || JSON.stringify(previous.sources.audio?.auth) !== JSON.stringify(next?.sources.audio?.auth)
            )
          ) {
            player.stop()
          }
          setMessage(`Импортировано записей: ${added}.`)
        } catch (err) {
          setError(err instanceof Error ? err.message : "Не удалось импортировать JSON.")
        }
      }} />

      <div className="mb-4 flex flex-wrap gap-1.5">
        {SOURCE_TABS.map((tab) => {
          const active = source === tab.id
          return (
            <button
              key={tab.id}
              onClick={() => setSource(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
                active
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{tab.label}</span>
              <span className={cn("tabular", active ? "text-background/80" : "text-muted-foreground")}>{sourceCounts[tab.id]}</span>
            </button>
          )
        })}
      </div>

      <div className="mb-5 flex flex-wrap gap-2.5">
        <div className="relative min-w-0 flex-1 basis-60">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по названию, артисту, BPM или тегу" aria-label="Поиск треков" className="h-9 pl-9" />
        </div>
        <select aria-label="Фильтр по оценке" className={cn(selectClass, "w-full sm:w-40")} value={markFilter} onChange={(e) => setMarkFilter(e.target.value as MarkFilter)}>
          {MARK_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <select aria-label="Фильтр по тегу" className={cn(selectClass, "w-full sm:w-48")} value={activeTag} onChange={(e) => setTag(e.target.value)}>
          <option value="">Все теги</option>
          <option value="__untagged">Без тегов</option>
          {allTags.map((value) => <option key={tagKey(value)} value={tagKey(value)}>{value}</option>)}
        </select>
      </div>

      {warning && <p role="status" className="mb-4 rounded-lg border p-3 text-sm">{warning}</p>}
      {message && <p role="status" className="mb-4 text-sm text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
      {p.activeSource === "spotify" ? <SpotifyNotice className="mb-4" /> : p.activeSource !== "audio" && <YmNotice className="mb-4" />}
      {p.error && <p role="alert" className="mb-4 text-sm text-destructive">{p.error}</p>}

      <div className={cn("grid items-end border-b px-3 pb-2.5", COLS)}>
        <span />
        <SortButton column="bpm" sort={sort} onSort={onSort}>BPM</SortButton>
        <div className="flex items-center gap-4">
          <SortButton column="title" sort={sort} onSort={onSort}>Трек</SortButton>
          <SortButton column="artist" sort={sort} onSort={onSort} className="hidden sm:inline">Артист</SortButton>
        </div>
        <span className="hidden text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase sm:block">Источники</span>
        <span />
      </div>

      <div>{list}</div>
      {rows.length > 600 && <p className="px-3 py-3 text-xs text-muted-foreground">Показаны первые 600 треков — уточните поиск или фильтр.</p>}
      {!rows.length && (
        <p className="px-3 py-8 text-sm text-muted-foreground">
          {source === "spotify" && !query
            ? "Треков со ссылкой Spotify пока нет. Нажмите «Добавить трек» или добавьте Spotify в меню «Источники»."
            : source === "custom" && !query
              ? "Своих треков пока нет. Добавьте трек из Яндекс Музыки, Spotify или по ссылке."
              : "Ничего не нашлось."}
        </p>
      )}

      {editing && <TrackDialog track={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} />}
      {editingSources && <SourcesDialog track={editingSources} onClose={() => setEditingSources(null)} />}
      {tagging && <TagsDialog track={tagging} onClose={() => setTagging(null)} />}
      {deleting && (
        <Dialog open onOpenChange={(open) => !open && setDeleting(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Удалить трек?</DialogTitle><DialogDescription>{trackLabel(deleting)}</DialogDescription></DialogHeader>
            <DialogBody>Трек будет удалён из вашей библиотеки в этом браузере.</DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setDeleting(null)}>Отмена</Button>
              <Button variant="destructive" onClick={() => {
                player.forgetTrack(deleting.id)
                removeCustomTrack(deleting.id)
                setAudioCredentials(deleting.id, null)
                setDeleting(null)
              }}>Удалить</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

function TrackRow({ track: t, activeSource, isCurrent: isCur, paused, mark, onEdit, onEditSources, onTags, onDelete, onTag }: {
  track: Track
  activeSource: TrackSourceKind
  isCurrent: boolean
  paused: boolean
  mark?: Mark
  onEdit: (track: Track) => void
  onEditSources: (track: Track) => void
  onTags: (track: Track) => void
  onDelete: (track: Track) => void
  onTag: (tag: string) => void
}) {
  const disliked = mark === "dislike"
  const sources = trackSourcesList(t)
  return (
    <div
      onDoubleClick={() => player.preview(t.id, activeSource)}
      className={cn(
        "group grid items-center border-b border-border/60 px-3 py-2 text-sm transition-colors",
        COLS,
        isCur ? "bg-muted" : "hover:bg-muted/50",
      )}
    >
      <button
        onClick={() => player.preview(t.id, activeSource)}
        aria-label={isCur && !paused ? "Пауза" : "Прослушать"}
        className={cn(
          "flex size-7 items-center justify-center rounded-full transition-opacity hover:bg-background",
          isCur ? "text-primary opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        {isCur && !paused ? <Pause className="size-3.5" /> : <Play className="size-3.5 translate-x-px" />}
      </button>

      <span className={cn("text-xs tabular", isCur ? "font-medium text-primary" : "text-muted-foreground")}>{t.bpm}</span>

      <div className={cn("min-w-0", disliked && "opacity-60")}>
        <div className={cn("truncate", isCur ? "font-medium text-foreground" : "text-foreground/90")}>{t.title}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="truncate">{t.artist || "Без исполнителя"}</span>
          <SourceSwitcher
            sources={sources}
            activeSource={activeSource}
            onSelect={(src) => player.preview(t.id, src)}
            className="sm:hidden"
          />
          {!!t.tags?.length && (
            <span className="flex flex-wrap gap-1" onDoubleClick={(e) => e.stopPropagation()}>
              {t.tags.map((tag) => (
                <button
                  key={tagKey(tag)}
                  onClick={() => onTag(tag)}
                  title={`Показать тег: ${tag}`}
                  className="max-w-full truncate rounded bg-muted px-1.5 py-px text-[10px] text-muted-foreground hover:text-foreground"
                >
                  {tag}
                </button>
              ))}
            </span>
          )}
        </div>
      </div>

      <div className="hidden sm:flex sm:items-center">
        <SourceSwitcher
          sources={sources}
          activeSource={activeSource}
          onSelect={(src) => player.preview(t.id, src)}
        />
      </div>

      <div className="flex items-center justify-end">
        <OpenInYmButton track={t} source={activeSource} />
        <MarkButtons id={t.id} mark={mark} />
        <div onDoubleClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger aria-label={`Действия: ${trackLabel(t)}`} className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => onEditSources(t)}><Link2 /> Источники</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onTags(t)}><Tags /> Изменить теги</DropdownMenuItem>
              {t.custom && <DropdownMenuItem onClick={() => onEdit(t)}><Pencil /> Изменить трек</DropdownMenuItem>}
              {t.custom && <DropdownMenuItem variant="destructive" onClick={() => onDelete(t)}><Trash2 /> Удалить трек</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  )
}
