import { useState } from "react"
import { ExternalLink, RefreshCw, SlidersHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ServiceStatusBar, StatusDot, type StatusTone } from "@/components/player-shell"
import { useYmWidget, YM_ORIGIN, ymWidget } from "@/lib/ym-widget"
import { useYmIssue } from "@/lib/ym-status"
import { openYmHelp } from "@/lib/ym-help"
import { SPOTIFY_ORIGIN, spotifyWidget, useSpotifyWidget } from "@/lib/spotify-widget"
import { useSpotifyIssue } from "@/lib/spotify-status"

type ServiceInfo = {
  tone: StatusTone
  short: string
  detail: string
}

function useYandexServiceInfo(): ServiceInfo {
  const ym = useYmWidget()
  const issue = useYmIssue()

  if (!ymWidget.supported) {
    return { tone: "error", short: "нужен http/https", detail: "Откройте сайт по http или https, а не из локального файла." }
  }
  if (issue === "insecure") {
    return { tone: "error", short: "нужен https", detail: "Яндекс Музыка воспроизводит треки только на https или localhost." }
  }
  if (issue === "unreachable") {
    return { tone: "error", short: "недоступна", detail: "Нет ответа от music.yandex.ru. Проверьте интернет, VPN или блокировщик." }
  }
  if (issue === "preview") {
    return { tone: "warn", short: "отрывки 30 сек", detail: "Войдите в Яндекс Музыку с Плюсом и разрешите сторонние cookie." }
  }
  if (ym.ready) {
    return { tone: "ok", short: "доступна", detail: "Сервис отвечает и готов к воспроизведению." }
  }
  return { tone: "loading", short: "проверка…", detail: "Подключаемся к плееру Яндекс Музыки…" }
}

function useSpotifyServiceInfo(): ServiceInfo {
  const sp = useSpotifyWidget()
  const issue = useSpotifyIssue()

  if (sp.status === "unsupported") {
    return { tone: "error", short: "нужен http/https", detail: "Откройте сайт по http или https, а не из локального файла." }
  }
  if (issue === "insecure") {
    return { tone: "error", short: "нужен https", detail: "Spotify работает только на https или localhost." }
  }
  if (sp.status === "checking") {
    return { tone: "loading", short: "проверка…", detail: "Проверяем доступность Spotify в вашем браузере…" }
  }
  if (sp.status === "blocked" || issue === "unreachable") {
    return { tone: "error", short: "недоступен", detail: "Spotify не отвечает. Проверьте интернет, VPN или блокировщик рекламы." }
  }
  if (issue === "preview" || sp.playbackMode === "preview") {
    return { tone: "warn", short: "отрывки 30 сек", detail: "Для полных треков войдите в Spotify Premium и разрешите сторонние cookie." }
  }
  if (sp.status === "ready") {
    return {
      tone: "ok",
      short: sp.playbackMode === "full" ? "полные треки" : "доступен",
      detail: sp.playbackMode === "full"
        ? "Spotify доступен, воспроизводятся полные треки."
        : "Spotify доступен и готов к работе. Полные треки — при входе в Spotify Premium.",
    }
  }
  return { tone: "idle", short: "не проверен", detail: "Нажмите «Проверить», чтобы убедиться, что Spotify открывается в вашей сети." }
}

export function StreamingStatusBar() {
  const ym = useYandexServiceInfo()
  const sp = useSpotifyServiceInfo()
  const [open, setOpen] = useState(false)

  const checkAll = () => {
    ymWidget.recheck()
    spotifyWidget.checkAvailability()
  }

  const busy = ym.tone === "loading" || sp.tone === "loading"

  return (
    <>
      <ServiceStatusBar
        actions={
          <>
            <Button variant="outline" size="xs" onClick={checkAll} disabled={busy}>
              <RefreshCw className={busy ? "size-3 animate-spin" : "size-3"} />
              Проверить
            </Button>
            <Button variant="ghost" size="xs" onClick={() => setOpen(true)}>
              <SlidersHorizontal className="size-3" />
              Сервисы
            </Button>
          </>
        }
      >
        <span className="inline-flex items-center gap-2">
          <StatusDot tone={ym.tone} />
          <span className="font-medium text-foreground">Яндекс Музыка</span>
          <span className="text-muted-foreground">{ym.short}</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <StatusDot tone={sp.tone} />
          <span className="font-medium text-foreground">Spotify</span>
          <span className="text-muted-foreground">{sp.short}</span>
        </span>
      </ServiceStatusBar>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Доступность стримингов</DialogTitle>
            <DialogDescription>
              Проверьте, какие сервисы отвечают в вашем браузере и выполнен ли вход для полных треков.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="rounded-xl border p-3.5 text-xs leading-relaxed">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <StatusDot tone={ym.tone} />
                  Яндекс Музыка
                </span>
                <span className="text-muted-foreground">{ym.short}</span>
              </div>
              <p className="mt-1.5 text-muted-foreground">{ym.detail}</p>
              <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
                <a href={YM_ORIGIN} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4">
                  Открыть Яндекс Музыку <ExternalLink className="size-3" />
                </a>
                <button
                  type="button"
                  onClick={() => { setOpen(false); openYmHelp() }}
                  className="font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                  Инструкция по входу и cookie
                </button>
              </div>
            </div>

            <div className="rounded-xl border p-3.5 text-xs leading-relaxed">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <StatusDot tone={sp.tone} />
                  Spotify
                </span>
                <span className="text-muted-foreground">{sp.short}</span>
              </div>
              <p className="mt-1.5 text-muted-foreground">{sp.detail}</p>
              <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
                <a href={SPOTIFY_ORIGIN} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4">
                  Открыть Spotify <ExternalLink className="size-3" />
                </a>
              </div>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={checkAll} disabled={busy}>
              <RefreshCw className={busy ? "size-3.5 animate-spin" : "size-3.5"} />
              Проверить сервисы
            </Button>
            <Button onClick={() => setOpen(false)}>Готово</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
