import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { ListMusic } from "lucide-react"
import { Button } from "@/components/ui/button"
import { MarkButtons, OpenInYmButton } from "@/components/mark-buttons"
import { YmWidgetSlot } from "@/components/ym-widget-frame"
import { YmNotice } from "@/components/ym-notice"
import { SpotifyWidgetSlot } from "@/components/spotify-widget-frame"
import { SpotifyNotice } from "@/components/spotify-notice"
import { StreamingServicesDialog, StreamingWelcomeBanner } from "@/components/streaming-status-bar"
import {
  BpmIntervalsSection, BtaOptionRow, NowPlayingCard, OptionRow, PlayerLayout, QueuePanel,
  SectionTitle, SourceBadge, SourceSwitcher, TagFilterSection,
} from "@/components/player-shell"
import { selectClass } from "@/components/track-dialog"
import { getGroupMark, useMarks } from "@/lib/marks"
import { cn } from "@/lib/utils"
import { buildQueue, player, usePlayer } from "@/lib/player"
import { intervalsToQuery, setSettings, useSettings, type Interval } from "@/lib/settings"
import { onNavClick, pageHref, replaceQuery } from "@/lib/nav"
import { coverUrl, useTracks } from "@/lib/tracks"
import { normalizeTags, type Track, type TrackSource } from "@/lib/track-data"

const signature = (
  intervals: Interval[],
  shuffle: boolean,
  source: TrackSource,
  preferSource: "yandex" | "spotify",
  tags: string[],
  tracks: Track[],
) => JSON.stringify([intervals, shuffle, source, preferSource, tags, tracks.map((t) => [t.id, t.bpm, t.tags, t.custom, t.source])])

let lastBuilt: string | null = null // переживает переключение страниц

export function PlayerPage() {
  const s = useSettings()
  const p = usePlayer()
  const { tracks, byId, alternativesById, status } = useTracks()
  const [built, setBuilt] = useState(lastBuilt)
  const [servicesOpen, setServicesOpen] = useState(false)
  const [q, setQ] = useState("")
  const marks = useMarks()
  const listRef = useRef<HTMLDivElement>(null)

  const currentSignature = useMemo(
    () => signature(s.intervals, s.shuffle, s.trackSource, s.preferSource, s.tags, tracks),
    [s.intervals, s.shuffle, s.trackSource, s.preferSource, s.tags, tracks],
  )
  const availableTags = useMemo(
    () => normalizeTags([...s.tags, ...tracks.flatMap((t) => t.tags ?? [])]).sort((a, b) => a.localeCompare(b, "ru")),
    [tracks, s.tags],
  )

  const bounds = useMemo<[number, number]>(() => {
    const all = [...tracks.map((t) => t.bpm), ...s.intervals.flatMap((i) => [i.from, i.to])]
    return all.length ? [Math.min(...all), Math.max(...all)] : [70, 130]
  }, [tracks, s.intervals])

  const build = (syncUrl = true) => {
    player.setQueue(
      buildQueue(tracks, s.intervals, s.shuffle, s.trackSource, s.tags, {
        dedupe: true,
        preferred: s.preferSource,
      }),
    )
    lastBuilt = currentSignature
    setBuilt(lastBuilt)
    if (syncUrl) replaceQuery({ bpm: intervalsToQuery(s.intervals) })
  }

  useEffect(() => {
    if (status === "ready" && lastBuilt == null) build(false)
  }, [status]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = built != null && built !== currentSignature
  const active = p.status !== "idle" && p.previewId == null
  const cur = active ? byId.get(p.queue[p.qi]) : p.previewId != null ? byId.get(p.previewId) : byId.get(p.queue[p.qi])
  const curVariants = cur ? (alternativesById.get(cur.id) ?? [cur]) : []
  const direct = cur?.source === "audio"
  const spotify = cur?.source === "spotify"
  const seekable = direct || spotify
  const remaining = s.timed && active ? Math.max(0, s.timedSec - p.elapsed) : null

  useEffect(() => {
    listRef.current?.querySelector("[data-current]")?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [p.qi, active])

  const setInterval_ = (i: number, v: Interval) => setSettings((st) => ({ intervals: st.intervals.map((x, j) => (j === i ? v : x)) }))
  const addInterval = () => setSettings((st) => {
    const last = st.intervals[st.intervals.length - 1] ?? { from: 100, to: 110 }
    return { intervals: [...st.intervals, { from: Math.max(bounds[0], last.from - 1), to: Math.min(bounds[1], last.to + 1) }] }
  })
  const removeInterval = (i: number) => setSettings((st) => ({ intervals: st.intervals.filter((_, j) => j !== i) }))

  const queueBpm = useMemo(() => {
    const b = p.queue.map((id) => byId.get(id)?.bpm).filter((x): x is number => x != null)
    return b.length ? `${Math.min(...b)}–${Math.max(...b)} bpm` : ""
  }, [p.queue, byId])

  const query = useDeferredValue(q.trim().toLowerCase())
  const visible = useMemo(() => {
    const all = p.queue.map((id, i) => ({ id, i }))
    if (!query) return all
    return all.filter(({ id }) => {
      const t = byId.get(id)
      if (!t) return false
      const alts = alternativesById.get(id) ?? [t]
      const tags = alts.flatMap((v) => v.tags ?? []).join(" ")
      return `${t.artist} ${t.title} ${t.bpm} ${tags}`.toLowerCase().includes(query)
    })
  }, [p.queue, byId, alternativesById, query])

  const showSourceBadge = s.trackSource === "all" || s.trackSource === "custom"

  const queueJsx = useMemo(
    () =>
      visible.slice(0, 600).map(({ id, i }) => {
        const t = byId.get(id)
        if (!t) return null
        const isCur = active && i === p.qi
        const variants = alternativesById.get(id) ?? [t]
        const ids = variants.map((v) => v.id)
        const groupTags = normalizeTags(variants.flatMap((v) => v.tags ?? []))
        return (
          <div
            key={`${i}:${id}`}
            role="button"
            tabIndex={0}
            data-current={isCur || undefined}
            onClick={() => player.playAt(i)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), player.playAt(i))}
            className={cn(
              "group flex w-full cursor-pointer items-center gap-3 rounded-lg py-2 pr-2 pl-3 text-left text-sm transition-colors outline-none hover:bg-muted/70 focus-visible:bg-muted/70",
              isCur && "bg-muted",
            )}
          >
            <span className={cn("w-11 shrink-0 text-xs tabular", isCur ? "font-medium text-primary" : "text-muted-foreground")}>
              {t.bpm}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate", isCur ? "font-medium text-foreground" : "text-foreground/90")}>{t.title}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate">{t.artist || "Без исполнителя"}</span>
                {groupTags.slice(0, 2).map((tag) => (
                  <span key={tag} className="shrink-0 rounded bg-muted px-1.5 py-px text-[10px]">{tag}</span>
                ))}
              </span>
            </span>
            {variants.length > 1 ? (
              <SourceSwitcher
                variants={variants}
                activeId={t.id}
                onSelect={(variant) => player.switchVariant(i, variant.id)}
              />
            ) : (
              showSourceBadge && <SourceBadge source={t.source} />
            )}
            {isCur && <span className="size-1.5 shrink-0 rounded-full bg-primary" />}
            <OpenInYmButton track={t} />
            <MarkButtons id={id} ids={ids} mark={getGroupMark(marks, ids)} />
          </div>
        )
      }),
    [visible, p.qi, active, byId, alternativesById, marks, showSourceBadge],
  )

  const sidebar = (
    <>
      <NowPlayingCard
        eyebrow={p.previewId != null ? "Прослушивание" : "Стриминги"}
        badge={
          cur ? (
            curVariants.length > 1 ? (
              <SourceSwitcher
                variants={curVariants}
                activeId={cur.id}
                onSelect={(variant) => player.switchCurrentVariant(variant.id)}
              />
            ) : (
              <SourceBadge source={cur.source} />
            )
          ) : undefined
        }
        remainingSec={remaining}
        cover={coverUrl(cur, 100)}
        title={cur?.title}
        artist={cur?.artist}
        bpmText={cur ? `${cur.bpm} bpm` : undefined}
        emptySubtitle="Ничего не играет"
        notice={
          spotify || s.trackSource === "spotify"
            ? <SpotifyNotice />
            : !direct
              ? <YmNotice />
              : undefined
        }
        error={p.error}
        time={p.time}
        duration={p.duration}
        seekable={seekable}
        seekStep={spotify ? 1 : 0.1}
        seekDisabledHint="Перемотка недоступна в Яндекс Музыке"
        onSeek={(sec) => player.seek(sec)}
        timed={s.timed}
        timedSec={s.timedSec}
        onToggleTimed={() => setSettings({ timed: !s.timed })}
        repeat={s.repeat}
        onToggleRepeat={() => setSettings({ repeat: !s.repeat })}
        paused={p.paused}
        disabled={!p.queue.length && p.previewId == null}
        onPrev={() => player.prev()}
        onTogglePlay={() => player.togglePlay()}
        onNext={() => player.next()}
        extra={
          <>
            {s.ymView === "embed" && spotify && <SpotifyWidgetSlot className="mt-5" />}
            {s.ymView === "embed" && !direct && !spotify && <YmWidgetSlot className="mt-5" />}
          </>
        }
        footer={
          <div className="flex items-center justify-between gap-3">
            <span>Полные треки — при входе в аккаунт с подпиской.</span>
            <a
              href={pageHref("tracks")}
              onClick={onNavClick("tracks")}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground underline underline-offset-4"
            >
              <ListMusic className="size-3.5" /> Треки
            </a>
          </div>
        }
      />

      <div className="shrink-0">
        <Button size="lg" variant={dirty ? "default" : "outline"} onClick={() => build(true)} disabled={status !== "ready"} className="h-11 w-full">
          Подобрать треки
        </Button>
        {dirty && <p className="mt-2 text-center text-xs text-muted-foreground">Настройки или библиотека изменились — подберите треки заново</p>}
      </div>

      <div className="min-h-0 flex-1 [scrollbar-width:thin] desk:-mr-4 desk:overflow-y-auto desk:pr-4">
        <div className="flex flex-col gap-8 border-t pt-6">
          <section>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">Сервис</h2>
              <button
                type="button"
                onClick={() => setServicesOpen(true)}
                className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Проверить доступность
              </button>
            </div>
            <select aria-label="Источник подборки" className={selectClass} value={s.trackSource} onChange={(e) => setSettings({ trackSource: e.target.value as TrackSource })}>
              <option value="all">Все сервисы</option>
              <option value="yandex">Яндекс Музыка</option>
              <option value="spotify">Spotify</option>
              <option value="audio">По прямой ссылке</option>
              <option value="custom">Мои треки</option>
            </select>
            {(s.trackSource === "all" || s.trackSource === "custom") && (
              <div className="mt-3 flex items-center justify-between gap-4 border-t pt-3">
                <span className="text-xs text-muted-foreground">По умолчанию при совпадении</span>
                <select
                  aria-label="Предпочтительный сервис"
                  className="h-8 rounded-lg border border-input bg-background px-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  value={s.preferSource}
                  onChange={(e) => setSettings({ preferSource: e.target.value as "yandex" | "spotify" })}
                >
                  <option value="yandex">Яндекс Музыка</option>
                  <option value="spotify">Spotify</option>
                </select>
              </div>
            )}
          </section>

          <TagFilterSection availableTags={availableTags} selectedTags={s.tags} onChange={(tags) => setSettings({ tags })} />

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
              <OptionRow title="Случайный порядок" checked={s.shuffle} onChange={(v) => setSettings({ shuffle: v })} />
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
      aside={p.queue.length ? `${query ? `${visible.length} из ` : ""}${p.queue.length} · ${queueBpm}` : undefined}
      query={q}
      onQueryChange={setQ}
      searchPlaceholder="Поиск по названию, артисту, BPM или тегу"
      hasItems={p.queue.length > 0}
      listRef={listRef}
      emptyState={
        status === "ready" && !p.queue.length ? (
          <p className="text-sm text-muted-foreground">Под эти настройки ничего не нашлось.</p>
        ) : query && !visible.length ? (
          <p className="text-sm text-muted-foreground">В подборке ничего не нашлось.</p>
        ) : null
      }
    >
      {queueJsx}
      {visible.length > 600 && <p className="px-3 py-2 text-xs text-muted-foreground">…и ещё {visible.length - 600}</p>}
    </QueuePanel>
  )

  return (
    <>
      <PlayerLayout
        statusBar={<StreamingWelcomeBanner onOpenDialog={() => setServicesOpen(true)} />}
        sidebar={sidebar}
        content={content}
      />
      <StreamingServicesDialog open={servicesOpen} onClose={() => setServicesOpen(false)} />
    </>
  )
}
