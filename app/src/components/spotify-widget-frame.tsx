import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react"
import { spotifyWidget } from "@/lib/spotify-widget"
import { usePlayer } from "@/lib/player"
import { useTracks } from "@/lib/tracks"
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
// Инициализируется лениво при запуске трека Spotify или при проверке доступности сервисов.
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
