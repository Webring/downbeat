import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { HardDrive, Loader2, RefreshCw, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { localPlayer, useLocalPlayer, type LocalTrack } from "@/lib/local-player"
import { onNavClick, pageHref } from "@/lib/nav"

// Общий диалог выбора трека с компьютера через локальный агент (для Репитера и Тренажёра)
export function LocalTrackPickerDialog({ open, onClose, onPick }: {
  open: boolean
  onClose: () => void
  onPick: (track: LocalTrack, file: File) => void
}) {
  const lp = useLocalPlayer()
  const [q, setQ] = useState("")
  const [loadingId, setLoadingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const query = useDeferredValue(q.trim().toLowerCase())

  useEffect(() => {
    if (open && lp.connection !== "connected") {
      void localPlayer.connect()
    }
  }, [open, lp.connection])

  const visible = useMemo(() => {
    if (!query) return lp.tracks
    return lp.tracks.filter((t) =>
      `${t.artist} ${t.title} ${t.album} ${t.folder} ${t.bpm ?? ""} ${t.tags.join(" ")}`.toLowerCase().includes(query),
    )
  }, [lp.tracks, query])

  const choose = async (t: LocalTrack) => {
    setError(null)
    setLoadingId(t.id)
    try {
      const { track, file } = await localPlayer.fetchTrackFile(t.id)
      onPick(track, file)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить трек с устройства.")
    } finally {
      setLoadingId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Найти трек на устройстве</DialogTitle>
          <DialogDescription>
            Выберите файл из подключённого Downbeat Deck — он сразу откроется для работы.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          {lp.connection !== "connected" ? (
            <div className="rounded-xl border border-dashed p-5 text-center text-xs leading-relaxed text-muted-foreground">
              <HardDrive className="mx-auto size-6 text-muted-foreground" />
              <p className="mt-2.5 text-sm font-medium text-foreground">
                {lp.connection === "connecting" ? "Ищем Downbeat Deck…" : "Downbeat Deck не подключён"}
              </p>
              <p className="mt-1">Запустите Downbeat Deck на компьютере — после этого все ваши треки появятся здесь.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="outline" onClick={() => void localPlayer.connect()} disabled={lp.connection === "connecting"}>
                  <RefreshCw className={lp.connection === "connecting" ? "size-3.5 animate-spin" : "size-3.5"} />
                  Повторить
                </Button>
                <a
                  href={pageHref("local")}
                  onClick={(e) => { onClose(); onNavClick("local")(e) }}
                  className="inline-flex h-8 items-center rounded-lg border bg-foreground px-3 text-xs font-medium text-background"
                >
                  Открыть локальный плеер
                </a>
              </div>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Поиск по названию, артисту, папке или BPM"
                  className="h-9 pl-9"
                  autoFocus
                />
              </div>
              {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
              <div className="max-h-80 overflow-y-auto rounded-xl border divide-y">
                {!visible.length ? (
                  <p className="p-6 text-center text-xs text-muted-foreground">Ничего не нашлось.</p>
                ) : (
                  visible.slice(0, 200).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={loadingId != null}
                      onClick={() => void choose(t)}
                      className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/70 disabled:opacity-50"
                    >
                      <span className="w-10 shrink-0 text-xs text-muted-foreground tabular">{t.bpm ?? "—"}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-foreground/90">{t.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{t.artist || t.folder}</span>
                      </span>
                      {loadingId === t.id && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
                    </button>
                  ))
                )}
              </div>
            </>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Закрыть</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
