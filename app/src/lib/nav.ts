import { useSyncExternalStore, type MouseEvent } from "react"
import { buildPageHref, detectBasePath, parseRoute, type PageId } from "./route-utils"

export type { PageId } from "./route-utils"

const isFile = typeof location !== "undefined" && location.protocol === "file:"
const configuredBase = typeof import.meta !== "undefined" ? (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL : "/"
const BASE_PATH = typeof location !== "undefined" && !isFile ? detectBasePath(location.pathname, configuredBase) : ""

function readCurrentRoute(): PageId {
  if (typeof location === "undefined") return "home"
  return parseRoute(location.pathname, location.search, location.hash, BASE_PATH).page
}

let page: PageId = "home"
if (typeof location !== "undefined") {
  const initial = parseRoute(location.pathname, location.search, location.hash, BASE_PATH)
  page = initial.page
  if (initial.migratedFromHash && !isFile) {
    const params = new URLSearchParams(location.search)
    const legacyBpm = location.hash.match(/^#bpm=(\d+-\d+(?:,\d+-\d+)*)$/)
    if (legacyBpm && !params.has("bpm")) params.set("bpm", legacyBpm[1])
    const clean = buildPageHref(initial.page, BASE_PATH, Object.fromEntries(params.entries()), false)
    history.replaceState(null, "", clean)
  }
}

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((fn) => fn())
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    const next = readCurrentRoute()
    if (next !== page) {
      page = next
      emit()
    }
  })
}

export function pageHref(id: PageId, query?: Record<string, string | null | undefined>): string {
  return buildPageHref(id, BASE_PATH, query, isFile)
}

export function navigate(next: PageId, query?: Record<string, string | null | undefined>) {
  const target = pageHref(next, query)
  if (typeof history !== "undefined" && !isFile) {
    const current = `${location.pathname}${location.search}`
    if (current !== target) history.pushState(null, "", target)
  }
  if (page !== next) {
    page = next
    emit()
  }
  if (typeof window !== "undefined") window.scrollTo({ top: 0 })
}

export function setPage(next: PageId) {
  navigate(next)
}

export function onNavClick(id: PageId, query?: Record<string, string | null | undefined>) {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(id, query)
  }
}

// Обновление query-параметров текущей страницы без #hash и без смены пути.
export function replaceQuery(updates: Record<string, string | null | undefined>) {
  if (typeof location === "undefined" || typeof history === "undefined" || isFile) return
  const params = new URLSearchParams(location.search)
  for (const [k, v] of Object.entries(updates)) {
    if (v == null || v === "") params.delete(k)
    else params.set(k, v)
  }
  const qs = params.toString()
  const next = qs ? `${location.pathname}?${qs}` : location.pathname
  if (`${location.pathname}${location.search}` !== next || location.hash) {
    history.replaceState(null, "", next)
  }
}

export function usePage() {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => page,
  )
}
