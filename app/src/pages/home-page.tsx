import { useEffect, useState } from "react"
import { Activity, ArrowRight, Disc3, HardDrive, ListMusic, Repeat } from "lucide-react"
import { onNavClick, pageHref, type PageId } from "@/lib/nav"
import { normalizeServerUrl } from "@/lib/local-player"
import { useSettings } from "@/lib/settings"
import { cn } from "@/lib/utils"

function MenuCard({
  to,
  icon: Icon,
  title,
  description,
  badge,
  badgeActive,
  footer,
}: {
  to: PageId
  icon: React.ComponentType<{ className?: string }>
  title: string
  description: string
  badge?: string
  badgeActive?: boolean
  footer?: React.ReactNode
}) {
  return (
    <div className="group relative flex flex-col rounded-2xl border bg-card p-6 transition-colors hover:border-foreground/30 hover:bg-muted/30">
      <a
        href={pageHref(to)}
        onClick={onNavClick(to)}
        className="flex flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border bg-background text-foreground">
            <Icon className="size-5" />
          </div>
          {badge && (
            <span
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                badgeActive
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "text-muted-foreground",
              )}
            >
              {badge}
            </span>
          )}
        </div>
        <h3 className="mt-5 flex items-center gap-2 text-lg font-medium tracking-tight">
          {title}
          <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
      </a>
      {footer && <div className="mt-4 border-t pt-3">{footer}</div>}
    </div>
  )
}

export function HomePage() {
  const { localServerUrl } = useSettings()
  const [agentStatus, setAgentStatus] = useState<{ ok: boolean; trackCount: number } | null>(null)

  // Тихая проверка: если локальный агент уже запущен на компьютере, сразу показываем статус
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1500)
    fetch(`${normalizeServerUrl(localServerUrl)}/api/health`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { ok?: boolean; name?: string; trackCount?: number } | null) => {
        if (data?.ok && (data.name === "downbeat-deck" || data.name === "hustle-local-agent")) {
          setAgentStatus({ ok: true, trackCount: data.trackCount ?? 0 })
        }
      })
      .catch(() => { /* агент не запущен — это нормально */ })
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [localServerUrl])

  return (
    <div className="space-y-12">
      <section className="max-w-2xl">
        <p className="text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">Downbeat Player</p>
        <h1 className="mt-3 text-3xl font-medium tracking-tight sm:text-4xl">Тренировочный плеер для хастла</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          Выберите источник музыки или инструмент: локальная коллекция через Downbeat Deck, стриминги, репитер
          фрагментов или тренажёр квадратов.
        </p>
      </section>

      <section>
        <h2 className="mb-4 text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">Плееры</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <MenuCard
            to="local"
            icon={HardDrive}
            title="Управление локальным плеером"
            description="Музыка напрямую с вашего Mac или Windows через Downbeat Deck. Перемотка, громкость, плавное затухание, 90 секунд, обложки и BPM."
            badge={agentStatus?.ok ? `Downbeat Deck · ${agentStatus.trackCount} треков` : "Downbeat Deck"}
            badgeActive={agentStatus?.ok}
          />
          <MenuCard
            to="streaming"
            icon={Disc3}
            title="Плеер из стримингов"
            description="Яндекс Музыка, Spotify и прямые аудиоссылки. Встроенная база треков, интервалы BPM, теги, 90 секунд и Bring the action."
            badge="ЯМ · Spotify · URL"
            footer={
              <a
                href={pageHref("tracks")}
                onClick={onNavClick("tracks")}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ListMusic className="size-3.5" />
                Открыть базу треков и теги
              </a>
            }
          />
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">Инструменты</h2>
        <div className="grid gap-5 md:grid-cols-2">
          <MenuCard
            to="repeater"
            icon={Repeat}
            title="Репитер"
            description="Разметка нескольких фрагментов A–B в своём файле, циклическое повторение связок и обмен проектами .repmus."
          />
          <MenuCard
            to="trainer"
            icon={Activity}
            title="Тренажёр ритма"
            description="Локальный анализ BPM, восьмёрок, квадратов и сильных музыкальных переходов прямо в браузере."
          />
        </div>
      </section>
    </div>
  )
}
