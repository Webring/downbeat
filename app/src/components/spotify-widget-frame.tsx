import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { CheckCircle2, CircleAlert, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { spotifyWidget, useSpotifyWidget } from "@/lib/spotify-widget"
import { usePlayer } from "@/lib/player"
import { useTracks } from "@/lib/tracks"
import { usePage } from "@/lib/nav"
import { cn } from "@/lib/utils"

// ---------- Слот внутри карточки плеера ----------
// Как и у виджета ЯМ, сам iframe монтируется один раз в App, чтобы не перезагружаться
// при переключении вкладок, а слот только задаёт координаты.

let slot: HTMLElement | null = null
const slotListeners = new Set<() => void>()
const setSlot = (el: HTMLElement | null) => {
  slot = el
  slotListeners.forEach((fn) => fn())
}
const useSlot = () =>
  useSyncExternalStore(
    (fn) => (slotListeners.add(fn), () => void slotListeners.delete(fn)),
    () => slot,
  )

export function SpotifyWidgetSlot({ className }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    setSlot(ref.current)
    return () => setSlot(null)
  }, [])
  return <div ref={ref} className={cn("h-[154px]", className)} />
}

// Единый контейнер Spotify Embed на всё приложение.
// Инициализируется лениво (когда запускается трек Spotify или пользователь нажал проверку).
// Пока играет трек Spotify, виджет виден (в карточке плеера или в правом нижнем углу) —
// это требуется политикой Spotify Embed и позволяет кликнуть Play/Вход при необходимости.
export function SpotifyWidgetDock() {
  const p = usePlayer()
  const { byId } = useTracks()
  const currentSlot = useSlot()
  const page = usePage()
  const hostRef = useRef<HTMLDivElement>(null)
  const dockRef = useRef<HTMLElement>(null)

  const activeId = p.previewId ?? (p.status !== "idle" ? p.queue[p.qi] : null)
  const curTrack = activeId ? byId.get(activeId) : undefined
  const isSpotifyActive = curTrack?.source === "spotify"
  const offPage = page !== "streaming" && page !== "tracks"
  const visible = !offPage && isSpotifyActive
  const target = visible ? currentSlot : null

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    spotifyWidget.attach(host)
    return () => spotifyWidget.detach(host)
  }, [])

  useLayoutEffect(() => {
    const el = dockRef.current
    if (!el) return
    if (!target) {
      el.removeAttribute("style")
      return
    }
    const place = () => {
      const r = target.getBoundingClientRect()
      Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, right: "auto", bottom: "auto" })
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(target)
    ro.observe(document.body)
    addEventListener("scroll", place, true)
    addEventListener("resize", place)
    return () => {
      ro.disconnect()
      removeEventListener("scroll", place, true)
      removeEventListener("resize", place)
      el.removeAttribute("style")
    }
  }, [target])

  return (
    <aside
      ref={dockRef}
      aria-hidden={!visible}
      className={cn(
        "fixed z-30 overflow-hidden bg-card",
        target
          ? "rounded-xl border"
          : "right-4 bottom-4 w-[min(360px,calc(100vw-2rem))] rounded-xl border shadow-lg",
        !visible && "pointer-events-none opacity-0",
      )}
    >
      <div ref={hostRef} className="h-[152px] w-full" />
    </aside>
  )
}

// ---------- Проверка доступности Spotify iframe в браузере ----------
export function SpotifyIframeCheck({ className, compact = false }: { className?: string; compact?: boolean }) {
  const sp = useSpotifyWidget()

  const statusText =
    sp.status === "ready"
      ? `Spotify iframe работает${sp.latencyMs != null ? ` (${sp.latencyMs} мс)` : ""}`
      : sp.status === "checking"
        ? "Проверяем загрузку Spotify iframe…"
        : sp.status === "blocked"
          ? "Spotify iframe заблокирован или недоступен"
          : sp.status === "unsupported"
            ? "Spotify iframe недоступен из локального файла (нужен http/https)"
            : "Проверка Spotify iframe ещё не запускалась"

  const playbackLabel =
    sp.playbackMode === "full"
      ? "полные треки (Premium)"
      : sp.playbackMode === "preview"
        ? "отрывки 30 сек (нужен вход с Premium и сторонние cookie)"
        : "определится при запуске трека"

  return (
    <div className={cn("rounded-xl border bg-muted/40 p-3 text-xs leading-relaxed", className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 font-medium text-foreground">
          {sp.status === "ready" && <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />}
          {sp.status === "checking" && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
          {(sp.status === "blocked" || sp.status === "unsupported") && <CircleAlert className="size-4 shrink-0 text-destructive" />}
          <span className="truncate">{statusText}</span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={sp.status === "checking" || sp.status === "unsupported"}
          onClick={() => spotifyWidget.checkAvailability()}
          className="shrink-0"
        >
          <RefreshCw className={cn("size-3", sp.status === "checking" && "animate-spin")} />
          {sp.status === "idle" ? "Проверить" : "Повторить"}
        </Button>
      </div>

      {sp.errorReason && <p className="mt-1.5 text-destructive">{sp.errorReason}</p>}

      {!compact && (
        <ul className="mt-2 space-y-1 text-muted-foreground">
          <li>Защищённая страница (HTTPS / localhost): {sp.secureContext ? "да" : "нет — DRM не сработает"}</li>
          <li>Поддержка DRM в браузере (Encrypted Media): {sp.emeSupported ? "да" : "не обнаружена"}</li>
          <li>Режим воспроизведения: {playbackLabel}</li>
        </ul>
      )}
      {compact && (
        <p className="mt-1.5 text-muted-foreground">
          {sp.status === "ready"
            ? `DRM: ${sp.emeSupported ? "да" : "нет"} · Режим: ${playbackLabel}.`
            : "Нажмите «Проверить», чтобы убедиться, что браузер и сеть загружают плеер open.spotify.com."}
        </p>
      )}
    </div>
  )
}
