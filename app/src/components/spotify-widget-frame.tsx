import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { Music2, X } from "lucide-react"
import { spotifyWidget } from "@/lib/spotify-widget"
import { useSpotifyIssue } from "@/lib/spotify-status"
import { usePlayer } from "@/lib/player"
import { useTracks } from "@/lib/tracks"
import { useSettings } from "@/lib/settings"
import { usePage } from "@/lib/nav"
import { cn } from "@/lib/utils"

// ---------- Слот внутри карточки плеера ----------
// Плеер монтируется один раз в App, чтобы не перезагружаться при смене страниц,
// а слот только задаёт его координаты внутри карточки.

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

// Единый контейнер встроенного плеера Spotify на всё приложение.
// Работает по тем же 4 режимам (Меню палитры → «Плеер стриминга»), что и виджет Яндекс Музыки:
//   float  — окно в углу;
//   embed  — внутри карточки плеера (на странице «Треки» — в углу);
//   button — плеер скрыт, в углу кнопка «Spotify» для быстрого доступа;
//   hidden — скрыт полностью (при блокировке автозапуска временно показывается, чтобы можно было нажать ▶).
export function SpotifyWidgetDock() {
  const { ymView } = useSettings()
  const p = usePlayer()
  const { byId } = useTracks()
  const issue = useSpotifyIssue()
  const currentSlot = useSlot()
  const page = usePage()
  const hostRef = useRef<HTMLDivElement>(null)
  const dockRef = useRef<HTMLElement>(null)
  const [peekFor, setPeekFor] = useState<string | null>(null)

  const activeId = p.previewId ?? (p.status !== "idle" ? p.queue[p.qi] : null)
  const curTrack = activeId ? byId.get(activeId) : undefined
  const isSpotifyActive = curTrack?.source === "spotify"
  const offPage = (page !== "streaming" && page !== "tracks") || !isSpotifyActive
  const concealed = ymView === "button" || ymView === "hidden"
  const peek = peekFor === ymView || issue === "stuck"
  const hidden = offPage || (concealed && !peek)
  const target = ymView === "embed" && isSpotifyActive ? currentSlot : null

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
    <>
      <aside
        ref={dockRef}
        aria-hidden={hidden}
        className={cn(
          "fixed z-30 overflow-hidden bg-card",
          target
            ? "rounded-xl border"
            : "right-4 bottom-4 w-[min(360px,calc(100vw-2rem))] rounded-xl border shadow-lg",
          hidden && "pointer-events-none opacity-0",
          concealed && "bottom-16",
        )}
      >
        <div ref={hostRef} className="h-[152px] w-full" />
      </aside>

      {ymView === "button" && !offPage && (
        <button
          type="button"
          onClick={() => setPeekFor(peekFor === ymView ? null : ymView)}
          title={peek ? "Скрыть плеер Spotify" : "Показать плеер Spotify (вход в аккаунт, управление)"}
          className="fixed right-4 bottom-4 z-30 flex h-9 items-center gap-2 rounded-full border bg-card/90 px-3.5 text-xs text-muted-foreground shadow-sm backdrop-blur transition-colors hover:text-foreground"
        >
          {peek ? <X className="size-3.5" /> : <Music2 className="size-3.5" />}
          Spotify
        </button>
      )}
    </>
  )
}
