import { useState } from "react"
import { ExternalLink, RefreshCw, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useYmWidget, YM_ORIGIN, ymWidget } from "@/lib/ym-widget"
import { useYmIssue } from "@/lib/ym-status"
import { openYmHelp } from "@/lib/ym-help"
import { SPOTIFY_ORIGIN, spotifyWidget, useSpotifyWidget } from "@/lib/spotify-widget"
import { useSpotifyIssue } from "@/lib/spotify-status"

const DISMISS_KEY = "hustle-player:streaming-banner-dismissed"

function isBannerDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1"
  } catch {
    return false
  }
}

function dismissBanner() {
  try {
    localStorage.setItem(DISMISS_KEY, "1")
  } catch {
    /* ignore */
  }
}

function useServiceDiagnostics() {
  const ym = useYmWidget()
  const ymIssue = useYmIssue()
  const sp = useSpotifyWidget()
  const spIssue = useSpotifyIssue()

  const ymNet = !ymWidget.supported
    ? "нужен http/https"
    : ymIssue === "insecure"
      ? "нужен https или localhost"
      : ymIssue === "unreachable"
        ? "не отвечает (проверьте интернет, VPN или блокировщик)"
        : ym.ready
          ? "сайт отвечает"
          : "проверка…"

  const ymPlayback = ymIssue === "preview"
    ? "отрывки по 30 сек — нужен вход с Плюсом и сторонние cookie"
    : "определится при запуске трека (до старта браузер не видит вход)"

  const spNet = sp.status === "unsupported"
    ? "нужен http/https"
    : spIssue === "insecure"
      ? "нужен https или localhost"
      : sp.status === "checking"
        ? "проверка…"
        : sp.status === "blocked" || spIssue === "unreachable"
          ? "не отвечает (проверьте интернет, VPN или блокировщик)"
          : sp.status === "ready"
            ? "сайт отвечает"
            : "ещё не проверялся"

  const spPlayback = spIssue === "preview" || sp.playbackMode === "preview"
    ? "отрывки по 30 сек — нужен вход в Spotify Premium и сторонние cookie"
    : sp.playbackMode === "full"
      ? "полные треки (подписка распознана)"
      : "определится при запуске трека (до старта браузер не видит вход)"

  const busy = (!ym.ready && ymIssue == null && ymWidget.supported) || sp.status === "checking"

  const checkAll = () => {
    ymWidget.recheck()
    spotifyWidget.checkAvailability()
  }

  return { ymNet, ymPlayback, spNet, spPlayback, busy, checkAll }
}

// Закрываемая вводная плашка при заходе в Стриминги: не висит постоянно,
// когда пользователь её закрыл, и не вводит в заблуждение зелёными точками до старта трека.
export function StreamingWelcomeBanner({ onOpenDialog }: { onOpenDialog: () => void }) {
  const [dismissed, setDismissed] = useState(isBannerDismissed)
  if (dismissed) return null

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-xs leading-relaxed">
      <p className="min-w-0 flex-1 text-muted-foreground">
        <span className="font-medium text-foreground">Яндекс Музыка и Spotify.</span>{" "}
        Для полных треков нужен вход с подпиской в этом браузере. Если сервис не открывается в вашей сети — проверьте доступность.
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            ymWidget.recheck()
            spotifyWidget.checkAvailability()
            onOpenDialog()
          }}
        >
          Проверить сервисы
        </Button>
        <button
          type="button"
          aria-label="Скрыть подсказку"
          onClick={() => {
            dismissBanner()
            setDismissed(true)
          }}
          className="flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}

export function StreamingServicesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { ymNet, ymPlayback, spNet, spPlayback, busy, checkAll } = useServiceDiagnostics()

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Проверка сервисов</DialogTitle>
          <DialogDescription>
            Проверка показывает, открываются ли сайты сервисов в вашей сети. Наличие подписки (полные треки или отрывки по 30 сек) браузер раскрывает только после запуска трека.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="rounded-xl border p-3.5 text-xs leading-relaxed">
            <div className="text-sm font-medium text-foreground">Яндекс Музыка</div>
            <dl className="mt-2 space-y-1 text-muted-foreground">
              <div><dt className="inline font-medium text-foreground/80">Сеть: </dt><dd className="inline">{ymNet}</dd></div>
              <div><dt className="inline font-medium text-foreground/80">Режим: </dt><dd className="inline">{ymPlayback}</dd></div>
            </dl>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
              <a href={YM_ORIGIN} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4">
                Войти в Яндекс Музыку <ExternalLink className="size-3" />
              </a>
              <button
                type="button"
                onClick={() => { onClose(); openYmHelp() }}
                className="font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Инструкция по cookie
              </button>
            </div>
          </div>

          <div className="rounded-xl border p-3.5 text-xs leading-relaxed">
            <div className="text-sm font-medium text-foreground">Spotify</div>
            <dl className="mt-2 space-y-1 text-muted-foreground">
              <div><dt className="inline font-medium text-foreground/80">Сеть: </dt><dd className="inline">{spNet}</dd></div>
              <div><dt className="inline font-medium text-foreground/80">Режим: </dt><dd className="inline">{spPlayback}</dd></div>
            </dl>
            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
              <a href={SPOTIFY_ORIGIN} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4">
                Войти в Spotify <ExternalLink className="size-3" />
              </a>
            </div>
          </div>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={checkAll} disabled={busy}>
            <RefreshCw className={busy ? "size-3.5 animate-spin" : "size-3.5"} />
            Проверить сеть ещё раз
          </Button>
          <Button onClick={onClose}>Готово</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
