import { useEffect } from "react"
import { ThemeMenu } from "@/components/theme-menu"
import { HomePage } from "@/pages/home-page"
import { LocalPlayerPage } from "@/pages/local-player-page"
import { PlayerPage } from "@/pages/player-page"
import { TracksPage } from "@/pages/tracks-page"
import { TrainerPage } from "@/pages/trainer-page"
import { RepeaterPage } from "@/pages/repeater-page"
import { onNavClick, pageHref, usePage, type PageId } from "@/lib/nav"
import { YmWidgetDock } from "@/components/ym-widget-frame"
import { SpotifyWidgetDock } from "@/components/spotify-widget-frame"
import { YmHelpDialog } from "@/components/ym-help-dialog"
import { initSignal } from "@/lib/signal"
import { useSettings } from "@/lib/settings"
import { cn } from "@/lib/utils"

// Главная — меню выбора, а плееры и инструменты живут на отдельных путях (/local, /streaming, /repeater, …)
const PAGES: { id: PageId; label: string }[] = [
  { id: "local", label: "Локальный" },
  { id: "streaming", label: "Стриминги" },
  { id: "tracks", label: "Треки" },
  { id: "repeater", label: "Репитер" },
  { id: "trainer", label: "Тренажёр" },
]

export default function App() {
  const page = usePage()
  const { ymView } = useSettings()
  const streamingSection = page === "streaming" || page === "tracks"
  const compactPadding = page === "repeater" || page === "trainer"
  // Что занимает правый нижний угол: окно виджета или только кнопка — под это отступ у футера
  const cornerWindow = streamingSection && (ymView === "float" || (ymView === "embed" && page !== "streaming"))
  const cornerButton = ymView === "button" && streamingSection

  useEffect(() => {
    initSignal()
  }, [])

  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-3 sm:gap-8 sm:px-6">
          <nav className="flex h-full min-w-0 items-stretch gap-3 overflow-x-auto [scrollbar-width:none] sm:gap-6">
            <a
              href={pageHref("home")}
              onClick={onNavClick("home")}
              className={cn(
                "relative mr-1 flex shrink-0 items-center text-[15px] font-semibold tracking-tight transition-colors sm:mr-2",
                page === "home" ? "text-foreground" : "text-foreground/70 hover:text-foreground",
              )}
            >
              <span className="text-primary">Downbeat</span><span className="sr-only min-[520px]:not-sr-only">&nbsp;Player</span>
              <span className={cn("absolute inset-x-0 -bottom-px h-px bg-foreground transition-opacity", page === "home" ? "opacity-100" : "opacity-0")} />
            </a>
            {PAGES.map((p) => (
              <a
                key={p.id}
                href={pageHref(p.id)}
                onClick={onNavClick(p.id)}
                className={cn(
                  "relative flex shrink-0 items-center text-xs transition-colors min-[380px]:text-sm",
                  page === p.id ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
                <span className={cn("absolute inset-x-0 -bottom-px h-px bg-foreground transition-opacity", page === p.id ? "opacity-100" : "opacity-0")} />
              </a>
            ))}
          </nav>
          <div className="ml-auto shrink-0">
            <ThemeMenu />
          </div>
        </div>
      </header>

      <main className={cn("mx-auto w-full max-w-6xl flex-1 px-6 py-12", compactPadding && "max-sm:px-4 max-sm:py-8")}>
        {page === "home" && <HomePage />}
        {page === "local" && <LocalPlayerPage />}
        {page === "streaming" && <PlayerPage />}
        {page === "repeater" && <RepeaterPage />}
        {page === "tracks" && <TracksPage />}
        <TrainerPage active={page === "trainer"} />
      </main>

      {/* Отступы — чтобы окно виджета или кнопка в углу не закрывали текст */}
      <footer className="mt-auto border-t border-border/60">
        <div
          className={cn(
            "mx-auto max-w-6xl px-6 pt-8 pb-12 text-xs leading-relaxed text-muted-foreground",
            cornerWindow && "pb-40 sm:pb-12 sm:pr-[380px]",
            cornerButton && "pb-20",
          )}
        >
          Downbeat Player — независимый проект и не имеет никакого отношения к ООО «Яндекс» и Spotify. Для раздела
          стримингов используются официальные встраиваемые плееры Яндекс Музыки и Spotify; права на музыку принадлежат
          правообладателям.
        </div>
      </footer>

      {/* Виджеты Яндекс Музыки и Spotify — по одному на всё приложение, чтобы не прерывать звук */}
      <YmWidgetDock />
      <SpotifyWidgetDock />

      {/* Инструкция «как слушать целиком»: показывается только в разделе стримингов */}
      {streamingSection && location.protocol !== "file:" && <YmHelpDialog />}
    </div>
  )
}
