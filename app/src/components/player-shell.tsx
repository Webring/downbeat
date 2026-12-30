import { useRef, useState, useSyncExternalStore } from "react"
import { Loader2, Pause, Play, Plus, Repeat1, Search, SkipBack, SkipForward, Timer, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import type { Interval } from "@/lib/settings"
import type { TrackSourceKind } from "@/lib/track-data"
import { getSignalName, playSignal, setCustomSignal, subscribeSignal } from "@/lib/signal"

const fmtTime = (s: number) =>
  isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00"

export type StatusTone = "ok" | "warn" | "error" | "loading" | "idle"

export function StatusDot({ tone, className }: { tone: StatusTone; className?: string }) {
  if (tone === "loading") return <Loader2 className={cn("size-3.5 shrink-0 animate-spin text-muted-foreground", className)} />
  const color =
    tone === "ok"
      ? "bg-emerald-500"
      : tone === "warn"
        ? "bg-amber-500"
        : tone === "error"
          ? "bg-destructive"
          : "bg-muted-foreground/40"
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", color, className)} />
}

// Единая верхняя плашка состояния сабсервиса (используется и в Локальном плеере, и в Стримингах)
export function ServiceStatusBar({ children, actions, className }: {
  children: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-2.5", className)}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">{children}</div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}

// Единая сетка плеера: плашка статуса сверху + липкий сайдбар слева + подборка справа
export function PlayerLayout({ statusBar, sidebar, content }: {
  statusBar?: React.ReactNode
  sidebar: React.ReactNode
  content: React.ReactNode
}) {
  return (
    <div className="space-y-8">
      {statusBar}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <aside className="flex flex-col gap-6 self-start desk:sticky desk:top-16 desk:-mt-4 desk:max-h-[calc(100svh-5rem)] desk:pt-4 desk:pb-6">
          {sidebar}
        </aside>
        <section className="min-w-0">{content}</section>
      </div>
    </div>
  )
}

export function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-3">
      <h2 className="text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">{children}</h2>
      {aside && <span className="shrink-0 text-xs text-muted-foreground">{aside}</span>}
    </div>
  )
}

export function OptionRow({ title, hint, checked, onChange, children }: {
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

// Компактная, визуально различимая метка источника трека
const SOURCE_STYLES: Record<TrackSourceKind, { label: string; full: string; active: string; idle: string }> = {
  yandex: {
    label: "ЯМ",
    full: "Яндекс Музыка",
    active: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    idle: "border-border bg-transparent text-muted-foreground hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-amber-700 dark:hover:text-amber-300",
  },
  spotify: {
    label: "Spotify",
    full: "Spotify",
    active: "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    idle: "border-border bg-transparent text-muted-foreground hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-700 dark:hover:text-emerald-300",
  },
  audio: {
    label: "URL",
    full: "Прямая ссылка",
    active: "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300",
    idle: "border-border bg-transparent text-muted-foreground hover:border-sky-500/40 hover:bg-sky-500/10 hover:text-sky-700 dark:hover:text-sky-300",
  },
}

export function SourceBadge({ source, className }: { source?: TrackSourceKind; className?: string }) {
  const kind: TrackSourceKind = source ?? "yandex"
  const cfg = SOURCE_STYLES[kind]
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-md border px-1.5 py-px text-[10px] font-medium leading-tight", cfg.active, className)}>
      {cfg.label}
    </span>
  )
}

// Переключатель источников для одной и той же песни (например, ЯМ и Spotify в одной строке)
export function SourceSwitcher<T extends { id: string; source?: TrackSourceKind }>({
  variants,
  activeId,
  onSelect,
  className,
}: {
  variants: T[]
  activeId?: string
  onSelect: (variant: T) => void
  className?: string
}) {
  if (variants.length <= 1) {
    return variants[0] ? <SourceBadge source={variants[0].source} className={className} /> : null
  }
  return (
    <div
      className={cn("inline-flex shrink-0 items-center gap-1", className)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {variants.map((variant) => {
        const kind: TrackSourceKind = variant.source ?? "yandex"
        const cfg = SOURCE_STYLES[kind]
        const isActive = variant.id === activeId
        return (
          <button
            key={variant.id}
            type="button"
            aria-pressed={isActive}
            title={isActive ? `Выбран источник: ${cfg.full}` : `Включить через ${cfg.full}`}
            onClick={(e) => {
              e.stopPropagation()
              onSelect(variant)
            }}
            className={cn(
              "inline-flex cursor-pointer items-center rounded-md border px-1.5 py-px text-[10px] font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              isActive ? cfg.active : cfg.idle,
            )}
          >
            {cfg.label}
          </button>
        )
      })}
    </div>
  )
}

// Единая карточка воспроизведения для всех сабсервисов плеера
export function NowPlayingCard({
  eyebrow,
  remainingSec,
  cover,
  title,
  artist,
  bpmText,
  emptySubtitle,
  badge,
  headerAction,
  notice,
  error,
  time,
  duration,
  seekable,
  seekStep = 0.1,
  seekDisabledHint,
  onSeek,
  timed,
  timedSec,
  onToggleTimed,
  repeat,
  onToggleRepeat,
  paused,
  disabled,
  onPrev,
  onTogglePlay,
  onNext,
  extra,
  footer,
}: {
  eyebrow: string
  remainingSec: number | null
  cover: string | null
  title?: string
  artist?: string
  bpmText?: string
  emptySubtitle: string
  badge?: React.ReactNode
  headerAction?: React.ReactNode
  notice?: React.ReactNode
  error?: string | null
  time: number
  duration: number
  seekable: boolean
  seekStep?: number
  seekDisabledHint?: string
  onSeek?: (sec: number) => void
  timed: boolean
  timedSec: number
  onToggleTimed: () => void
  repeat: boolean
  onToggleRepeat: () => void
  paused: boolean
  disabled?: boolean
  onPrev: () => void
  onTogglePlay: () => void
  onNext: () => void
  extra?: React.ReactNode
  footer?: React.ReactNode
}) {
  const [seekHint, setSeekHint] = useState(false)
  const seekTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const showSeekHint = () => {
    if (!seekDisabledHint) return
    setSeekHint(true)
    clearTimeout(seekTimer.current)
    seekTimer.current = setTimeout(() => setSeekHint(false), 2500)
  }

  return (
    <section className="rounded-2xl border bg-card p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">{eyebrow}</span>
          {badge}
        </div>
        {remainingSec != null && <span className="text-xs text-muted-foreground tabular">ещё {fmtTime(remainingSec)}</span>}
      </div>

      <div className="mt-3 flex min-h-[3.5rem] items-center gap-3">
        {cover && <img src={cover} alt="" className="size-12 shrink-0 rounded-md object-cover" />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-medium tracking-tight">{title || "—"}</div>
          <div className="mt-0.5 flex text-sm text-muted-foreground">
            {title ? (
              <>
                {artist && <span className="truncate">{artist}</span>}
                {bpmText && <span className="shrink-0 whitespace-pre">{artist ? " · " : ""}{bpmText}</span>}
              </>
            ) : (
              emptySubtitle
            )}
          </div>
        </div>
        {headerAction}
      </div>

      {notice && <div className="mt-4">{notice}</div>}
      {error && <p role="alert" className="mt-4 text-xs text-destructive">{error}</p>}

      {seekable ? (
        <div className="mt-5">
          <Slider
            aria-label="Позиция трека"
            min={0}
            max={duration || 1}
            step={seekStep}
            value={[time]}
            disabled={!duration}
            onValueChange={(v) => onSeek?.((v as number[])[0])}
          />
          <div className="mt-2 flex justify-between text-xs text-muted-foreground tabular">
            <span>{fmtTime(time)}</span>
            <span>{fmtTime(duration)}</span>
          </div>
        </div>
      ) : (
        <div className="mt-5 -my-1.5 cursor-default py-1.5" onPointerDown={showSeekHint}>
          <div className={cn("h-1 overflow-hidden rounded-full transition-colors", seekHint ? "bg-muted-foreground/25" : "bg-muted")}>
            <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${duration ? Math.min(100, (time / duration) * 100) : 0}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-muted-foreground tabular">
            {seekHint && seekDisabledHint ? (
              <span className="w-full truncate text-center animate-in fade-in">{seekDisabledHint}</span>
            ) : (
              <>
                <span>{fmtTime(time)}</span>
                <span>{fmtTime(duration)}</span>
              </>
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between">
        <Button
          variant={timed ? "secondary" : "ghost"}
          size="sm"
          onClick={onToggleTimed}
          aria-pressed={timed}
          title={timed ? `Режим ${timedSec} секунд включён` : `Включить режим ${timedSec} секунд`}
          className={cn("tabular", timed ? "text-primary" : "text-muted-foreground")}
        >
          <Timer /> {timedSec}
        </Button>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={onPrev} disabled={disabled} aria-label="Предыдущий"><SkipBack /></Button>
          <Button size="icon" className="size-12 rounded-full" onClick={onTogglePlay} disabled={disabled} aria-label="Играть / пауза">
            {paused ? <Play className="size-5 translate-x-px" /> : <Pause className="size-5" />}
          </Button>
          <Button variant="ghost" size="icon" onClick={onNext} disabled={disabled} aria-label="Следующий"><SkipForward /></Button>
        </div>
        <Button
          variant={repeat ? "secondary" : "ghost"}
          size="icon-sm"
          onClick={onToggleRepeat}
          aria-pressed={repeat}
          title="Повторять трек"
          aria-label="Повторять трек"
          className={repeat ? "text-primary" : "text-muted-foreground"}
        >
          <Repeat1 />
        </Button>
      </div>

      {extra}
      {footer && <div className="mt-5 border-t pt-4 text-xs leading-relaxed text-muted-foreground">{footer}</div>}
    </section>
  )
}

export function BpmIntervalsSection({ intervals, bounds, onChange, onAdd, onRemove }: {
  intervals: Interval[]
  bounds: [number, number]
  onChange: (index: number, value: Interval) => void
  onAdd: () => void
  onRemove: (index: number) => void
}) {
  return (
    <section>
      <SectionTitle>Темп</SectionTitle>
      <div className="space-y-5">
        {intervals.map((iv, i) => (
          <div key={i} className="group flex items-center gap-4">
            <div className="w-[112px] shrink-0 text-sm whitespace-nowrap tabular">
              <span className="font-medium">{iv.from}</span>
              <span className="text-muted-foreground"> — </span>
              <span className="font-medium">{iv.to}</span>
              <span className="ml-1 text-xs text-muted-foreground">bpm</span>
            </div>
            <Slider
              value={[iv.from, iv.to]}
              min={bounds[0]}
              max={bounds[1]}
              onValueChange={(v) => {
                const [from, to] = v as number[]
                onChange(i, { from, to })
              }}
              className="flex-1"
            />
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => onRemove(i)}
              aria-label="Убрать интервал"
              className={cn("text-muted-foreground", intervals.length <= 1 && "invisible")}
            >
              <X />
            </Button>
          </div>
        ))}
      </div>
      <Button variant="ghost" size="sm" onClick={onAdd} className="mt-3 -ml-2 text-muted-foreground">
        <Plus /> Добавить интервал
      </Button>
    </section>
  )
}

export function TagFilterSection({ availableTags, selectedTags, onChange }: {
  availableTags: string[]
  selectedTags: string[]
  onChange: (next: string[]) => void
}) {
  if (!availableTags.length) return null
  return (
    <section>
      <SectionTitle>Теги</SectionTitle>
      <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
        {availableTags.map((tag) => {
          const key = tag.toLocaleLowerCase("ru")
          const selected = selectedTags.some((t) => t.toLocaleLowerCase("ru") === key)
          return (
            <Button
              key={key}
              size="xs"
              variant={selected ? "secondary" : "outline"}
              aria-pressed={selected}
              onClick={() => onChange(selected ? selectedTags.filter((t) => t.toLocaleLowerCase("ru") !== key) : [...selectedTags, tag])}
            >
              {tag}
            </Button>
          )
        })}
      </div>
      {!!selectedTags.length && (
        <button onClick={() => onChange([])} className="mt-2 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
          Снять выбор тегов
        </button>
      )}
    </section>
  )
}

export function BtaOptionRow({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const signalName = useSyncExternalStore(subscribeSignal, getSignalName)
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <OptionRow
      title="Bring the action"
      hint={signalName ? `Звучит при смене трека · ${signalName}` : "Звучит при смене трека"}
      checked={checked}
      onChange={onChange}
    >
      <div className="mt-1.5 flex gap-3 text-xs">
        <button className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => playSignal()}>
          Прослушать
        </button>
        <button className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => fileRef.current?.click()}>
          {signalName ? "Заменить звук" : "Свой звук"}
        </button>
        {signalName && (
          <button className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setCustomSignal(null)}>
            Сбросить
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) setCustomSignal(f)
            e.target.value = ""
          }}
        />
      </div>
    </OptionRow>
  )
}

export function QueuePanel({
  title,
  aside,
  query,
  onQueryChange,
  searchPlaceholder,
  hasItems,
  emptyState,
  listRef,
  children,
}: {
  title: string
  aside?: React.ReactNode
  query: string
  onQueryChange: (v: string) => void
  searchPlaceholder: string
  hasItems: boolean
  emptyState?: React.ReactNode
  listRef?: React.RefObject<HTMLDivElement | null>
  children: React.ReactNode
}) {
  return (
    <>
      <SectionTitle aside={aside}>{title}</SectionTitle>
      {hasItems && (
        <div className="relative mb-3">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => onQueryChange(e.target.value)} placeholder={searchPlaceholder} className="h-9 pl-9" />
        </div>
      )}
      {emptyState}
      <div ref={listRef} className="-mx-3">{children}</div>
    </>
  )
}
