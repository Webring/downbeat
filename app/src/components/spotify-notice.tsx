import { CircleAlert, Info, X } from "lucide-react"
import { clearSpotifyIssue, dismissSpotifyIssue, useSpotifyIssue, type SpotifyIssue } from "@/lib/spotify-status"
import { SPOTIFY_ORIGIN, spotifyWidget } from "@/lib/spotify-widget"
import { cn } from "@/lib/utils"

type Action = { label: string; href?: string; onClick?: () => void }

type Message = {
  title: string
  text: string
  tone: "error" | "info"
  action?: Action
  secondary?: Action
  close?: "dismiss" | "clear"
}

const MESSAGES: Record<SpotifyIssue, Message> = {
  insecure: {
    title: "Spotify не заиграет по http",
    text: "Встроенный плеер Spotify использует защищённый поток (DRM) и работает только на https или localhost.",
    tone: "error",
  },
  unreachable: {
    title: "Spotify iframe не загрузился",
    text: "Браузер или сеть не открыли open.spotify.com. Проверьте интернет, VPN (если Spotify недоступен в регионе) и отключите блокировщик сторонних фреймов для этого сайта.",
    tone: "error",
    action: { label: "Проверить снова", onClick: () => spotifyWidget.checkAvailability() },
  },
  stuck: {
    title: "Трек Spotify не запустился автоматически",
    text: "Браузер мог заблокировать автозапуск внутри iframe. Нажмите ▶ прямо в виджете Spotify один раз — дальше переключение будет работать само.",
    tone: "info",
    close: "clear",
  },
  preview: {
    title: "В Spotify играют отрывки по 30 секунд",
    text: "Для полных треков нужен вход в Spotify Premium в этом же браузере и разрешённые сторонние cookie для open.spotify.com (в Safari отключите «Предотвращать межсайтовое отслеживание»).",
    tone: "info",
    action: { label: "Войти в Spotify", href: SPOTIFY_ORIGIN },
    close: "dismiss",
  },
}

export function SpotifyNotice({ className }: { className?: string }) {
  const issue = useSpotifyIssue()
  if (!issue) return null
  const m = MESSAGES[issue]
  const Icon = m.tone === "error" ? CircleAlert : Info
  const link = "font-medium underline underline-offset-4 hover:text-foreground"

  return (
    <div
      role={m.tone === "error" ? "alert" : "status"}
      className={cn(
        "flex gap-3 rounded-xl border p-3.5 text-xs leading-relaxed",
        m.tone === "error" ? "border-destructive/30 bg-destructive/5" : "bg-muted/60",
        className,
      )}
    >
      <Icon className={cn("mt-px size-4 shrink-0", m.tone === "error" ? "text-destructive" : "text-muted-foreground")} />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-foreground">{m.title}</div>
        <p className="mt-0.5 text-muted-foreground">{m.text}</p>
        {m.action && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            {[m.action, m.secondary].map((a) =>
              !a ? null : a.href ? (
                <a key={a.label} href={a.href} target="_blank" rel="noreferrer" className={link}>{a.label}</a>
              ) : (
                <button key={a.label} type="button" onClick={a.onClick} className={link}>{a.label}</button>
              ),
            )}
          </div>
        )}
      </div>
      {m.close && (
        <button
          type="button"
          onClick={() => (m.close === "dismiss" ? dismissSpotifyIssue(issue) : clearSpotifyIssue(issue))}
          aria-label="Закрыть"
          className="-mt-1 -mr-1 flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  )
}
