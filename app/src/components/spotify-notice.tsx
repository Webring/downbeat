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
    text: "Откройте сайт по защищённому адресу https или на localhost.",
    tone: "error",
  },
  unreachable: {
    title: "Spotify не отвечает",
    text: "Не удалось подключиться к Spotify. Проверьте интернет, VPN (если сервис недоступен в регионе) и блокировщик рекламы.",
    tone: "error",
    action: { label: "Проверить снова", onClick: () => spotifyWidget.checkAvailability() },
  },
  stuck: {
    title: "Трек Spotify не запустился сам",
    text: "Браузер ограничил автозапуск. Нажмите ▶ прямо в плеере Spotify один раз — дальше переключение заработает само.",
    tone: "info",
    close: "clear",
  },
  preview: {
    title: "В Spotify играют отрывки по 30 секунд",
    text: "Чтобы слушать целиком, войдите в Spotify Premium в этом браузере и разрешите сторонние cookie для open.spotify.com.",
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
