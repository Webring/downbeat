export const PAGE_IDS = ["home", "local", "streaming", "tracks", "repeater", "trainer"] as const
export type PageId = (typeof PAGE_IDS)[number]

const SEGMENT_TO_PAGE: Record<string, PageId> = {
  "": "home",
  local: "local",
  streaming: "streaming",
  tracks: "tracks",
  repeater: "repeater",
  trainer: "trainer",
}

const ROUTE_SUFFIX_RE = /\/(?:local|streaming|tracks|repeater|trainer)\/?$/

export function detectBasePath(pathname: string, configuredBase?: string): string {
  if (configuredBase && configuredBase.startsWith("/")) {
    const clean = configuredBase.replace(/\/+$/, "")
    return clean === "/" ? "" : clean
  }
  const withoutIndex = pathname.replace(/\/index\.html$/i, "")
  const stripped = withoutIndex.replace(ROUTE_SUFFIX_RE, "").replace(/\/+$/, "")
  return stripped === "/" ? "" : stripped
}

export function parseRoute(pathname: string, search: string, hash: string, basePath: string): {
  page: PageId
  migratedFromHash: boolean
} {
  const params = new URLSearchParams(search)
  const queryPage = params.get("page")

  let rel = pathname
  if (basePath && (rel === basePath || rel.startsWith(`${basePath}/`))) {
    rel = rel.slice(basePath.length)
  }
  rel = rel.replace(/\/index\.html$/i, "").replace(/^\/+|\/+$/g, "")

  if (rel in SEGMENT_TO_PAGE && rel !== "") {
    return { page: SEGMENT_TO_PAGE[rel], migratedFromHash: false }
  }

  if (queryPage && queryPage in SEGMENT_TO_PAGE) {
    return { page: SEGMENT_TO_PAGE[queryPage], migratedFromHash: false }
  }

  // Обратная совместимость со старыми ссылками через #hash
  if (hash === "#repeater") return { page: "repeater", migratedFromHash: true }
  if (hash === "#trainer") return { page: "trainer", migratedFromHash: true }
  if (hash === "#tracks") return { page: "tracks", migratedFromHash: true }
  if (/^#bpm=\d+-\d+/.test(hash)) return { page: "streaming", migratedFromHash: true }

  return { page: "home", migratedFromHash: false }
}

export function buildPageHref(
  id: PageId,
  basePath: string,
  query?: Record<string, string | null | undefined>,
  isFileProtocol = false,
): string {
  const params = new URLSearchParams()
  if (isFileProtocol && id !== "home") params.set("page", id)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value != null && value !== "") params.set(key, value)
    }
  }
  const qs = params.toString()
  if (isFileProtocol) return qs ? `?${qs}` : "?"
  const path = id === "home" ? (basePath ? `${basePath}/` : "/") : `${basePath}/${id}`
  return qs ? `${path}?${qs}` : path
}

export function parseBpmIntervalsParam(raw: string | null | undefined): Array<{ from: number; to: number }> | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!/^\d+-\d+(?:,\d+-\d+)*$/.test(trimmed)) return null
  return trimmed.split(",").map((pair) => {
    const [a, b] = pair.split("-").map(Number)
    return { from: Math.min(a, b), to: Math.max(a, b) }
  })
}

export function formatBpmIntervalsParam(list: Array<{ from: number; to: number }>): string {
  return list.map((i) => `${i.from}-${i.to}`).join(",")
}
