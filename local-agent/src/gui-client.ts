import { analyze, sampleRate } from "@hustle/shared/rhythm"
import type { LocalTrack } from "@hustle/shared/local"

// Клиентский скрипт встроенного GUI локального агента.
// Переиспользует общий алгоритм анализа BPM из @hustle/shared/rhythm.

const WEB_APP = "https://webring.github.io/hustle-music"

type TokenInfo = {
  enabled: boolean
  token: string | null
  lockedByCli: boolean
  configPath: string
}

type State = {
  tracks: LocalTrack[]
  folders: string[]
  tokenInfo: TokenInfo
  needsAuth: boolean
  q: string
  onlyNoBpm: boolean
  detectingId: string | null
  batchActive: boolean
  batchDone: number
  batchTotal: number
  stopBatch: boolean
  message: string
}

const state: State = {
  tracks: [],
  folders: [],
  tokenInfo: { enabled: false, token: null, lockedByCli: false, configPath: "" },
  needsAuth: false,
  q: "",
  onlyNoBpm: false,
  detectingId: null,
  batchActive: false,
  batchDone: 0,
  batchTotal: 0,
  stopBatch: false,
  message: "",
}

let activeToken = new URLSearchParams(location.search).get("token") || ""

const syncUrlToken = (token: string) => {
  activeToken = token
  const url = new URL(location.href)
  if (token) url.searchParams.set("token", token)
  else url.searchParams.delete("token")
  history.replaceState(null, "", url.pathname + url.search + url.hash)
}

const headers = (json = false): HeadersInit => ({
  ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
})
const withToken = (url: string) => (activeToken ? `${url}?token=${encodeURIComponent(activeToken)}` : url)

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const fmtDur = (ms: number | null) => {
  if (!ms || !Number.isFinite(ms)) return "—"
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

function setMsg(text: string, isError = false) {
  state.message = text
  const el = $<HTMLDivElement>("msg")
  el.textContent = text
  el.className = text ? `msg ${isError ? "err" : "ok"}` : "msg hidden"
}

async function detectBpmForTrack(trackId: string): Promise<{ bpm: number; weak: boolean }> {
  const res = await fetch(withToken(`/api/tracks/${trackId}/audio`), { headers: headers() })
  if (!res.ok) throw new Error(`Не удалось загрузить аудио (${res.status})`)
  const bytes = await res.arrayBuffer()
  const ctx = new OfflineAudioContext(1, 1, sampleRate)
  const buf = await ctx.decodeAudioData(bytes)
  const mono = new Float32Array(buf.length)
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += ch[i] / buf.numberOfChannels
  }
  const result = analyze(mono)
  const bpm = Math.round(result.grid.bpm)
  const patch = await fetch(`/api/tracks/${trackId}`, {
    method: "PATCH",
    headers: headers(true),
    body: JSON.stringify({ bpm }),
  })
  if (!patch.ok) throw new Error("Не удалось сохранить BPM")
  const updated = (await patch.json()) as LocalTrack
  state.tracks = state.tracks.map((t) => (t.id === trackId ? updated : t))
  return { bpm, weak: result.weak }
}

async function loadAll() {
  const [tracksRes, tokenRes] = await Promise.all([
    fetch("/api/tracks", { headers: headers() }),
    fetch("/api/token", { headers: headers() }),
  ])

  if (tracksRes.status === 401 || tokenRes.status === 401) {
    state.needsAuth = true
    render()
    return
  }

  if (!tracksRes.ok) {
    setMsg("Не удалось получить список треков.", true)
    return
  }

  state.needsAuth = false
  const data = (await tracksRes.json()) as { tracks: LocalTrack[]; folders: string[] }
  state.tracks = data.tracks
  state.folders = data.folders
  if (tokenRes.ok) {
    state.tokenInfo = (await tokenRes.json()) as TokenInfo
  }
  render()
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c))
}

function renderTokenSection() {
  const info = state.tokenInfo
  const badge = $<HTMLSpanElement>("token-badge")
  const offBox = $<HTMLDivElement>("token-off-box")
  const onBox = $<HTMLDivElement>("token-on-box")
  const valInput = $<HTMLInputElement>("token-value")
  const regenBtn = $<HTMLButtonElement>("token-regen")
  const disableBtn = $<HTMLButtonElement>("token-disable")
  const hint = $<HTMLParagraphElement>("token-hint")

  if (info.enabled && info.token) {
    badge.textContent = info.lockedByCli ? "Включён (--token)" : "Включён"
    badge.className = "badge on"
    offBox.classList.add("hidden")
    onBox.classList.remove("hidden")
    valInput.value = info.token
    regenBtn.disabled = info.lockedByCli
    disableBtn.disabled = info.lockedByCli
    hint.textContent = info.lockedByCli
      ? "Токен задан параметром запуска --token. Чтобы изменить или отключить его, перезапустите агент без --token."
      : "Вставьте этот токен в Hustle Player → «Локальный плеер» → «Настройки». Токен также можно скопировать из меню иконки в трее."
  } else {
    badge.textContent = "Выключен"
    badge.className = "badge"
    offBox.classList.remove("hidden")
    onBox.classList.add("hidden")
  }
}

function render() {
  const authGate = $<HTMLElement>("auth-gate")
  const mainPanels = $<HTMLDivElement>("main-panels")
  if (state.needsAuth) {
    authGate.classList.remove("hidden")
    mainPanels.classList.add("hidden")
    $<HTMLSpanElement>("stats").textContent = "Требуется токен доступа"
    return
  }
  authGate.classList.add("hidden")
  mainPanels.classList.remove("hidden")

  renderTokenSection()

  const noBpmCount = state.tracks.filter((t) => t.bpm == null).length
  $<HTMLSpanElement>("stats").textContent = `Треков: ${state.tracks.length} · Без BPM: ${noBpmCount} · Папок: ${state.folders.length}`

  const batchBtn = $<HTMLButtonElement>("batch-bpm")
  if (state.batchActive) {
    batchBtn.textContent = `Остановить (${state.batchDone}/${state.batchTotal})`
    batchBtn.disabled = false
  } else {
    batchBtn.textContent = noBpmCount ? `Определить BPM (${noBpmCount})` : "Все BPM определены"
    batchBtn.disabled = noBpmCount === 0
  }

  const foldersEl = $<HTMLDivElement>("folders")
  foldersEl.innerHTML = state.folders.length
    ? state.folders.map((dir) => `
      <div class="folder-row">
        <code>${escapeHtml(dir)}</code>
        <button class="btn ghost" data-rm-folder="${escapeHtml(dir)}">Убрать</button>
      </div>`).join("")
    : '<p class="muted">Папки пока не выбраны. Нажмите «Выбрать папку…».</p>'

  const q = state.q.trim().toLowerCase()
  const visible = state.tracks.filter((t) => {
    if (state.onlyNoBpm && t.bpm != null) return false
    if (!q) return true
    return `${t.artist} ${t.title} ${t.folder} ${t.bpm ?? ""}`.toLowerCase().includes(q)
  })

  const tbody = $<HTMLTableSectionElement>("tracks-body")
  if (!visible.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="muted empty">${state.tracks.length ? "Ничего не нашлось" : "Аудиофайлы не найдены"}</td></tr>`
    return
  }

  tbody.innerHTML = visible.slice(0, 300).map((t) => {
    const busy = state.detectingId === t.id
    return `
      <tr>
        <td class="track-cell">
          <div class="t-title">${escapeHtml(t.title)}</div>
          <div class="t-sub">${escapeHtml(t.artist || t.folder)} · ${fmtDur(t.durationMs)}</div>
        </td>
        <td class="bpm-cell">
          <input class="bpm-input" type="number" min="1" max="400" step="0.5" value="${t.bpm ?? ""}" placeholder="—" data-bpm-id="${t.id}" />
        </td>
        <td class="act-cell">
          <button class="btn sm" data-detect="${t.id}" ${busy || state.batchActive ? "disabled" : ""}>${busy ? "Анализ…" : "Определить BPM"}</button>
        </td>
        <td class="links-cell">
          <a class="link" href="${WEB_APP}/repeater?localTrack=${t.id}" target="_blank" rel="noreferrer">Репитер</a>
          <a class="link" href="${WEB_APP}/trainer?localTrack=${t.id}" target="_blank" rel="noreferrer">Тренажёр</a>
        </td>
      </tr>`
  }).join("")
}

// ---------- события ----------
$<HTMLFormElement>("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>("auth-token-input")
  const val = input.value.trim()
  if (!val) return
  syncUrlToken(val)
  setMsg("")
  await loadAll()
  if (state.needsAuth) setMsg("Неверный токен доступа.", true)
})

async function updateToken(action: "generate" | "disable") {
  const res = await fetch("/api/token", {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify({ action }),
  })
  const data = (await res.json()) as TokenInfo & { error?: string }
  if (!res.ok) {
    setMsg(data.error || "Не удалось изменить настройки токена.", true)
    return
  }
  state.tokenInfo = data
  syncUrlToken(data.token || "")
  renderTokenSection()
  setMsg(data.enabled ? "Токен доступа создан и сохранён. Скопируйте его для подключения." : "Защита по токену отключена.")
}

$<HTMLButtonElement>("token-enable").addEventListener("click", () => void updateToken("generate"))
$<HTMLButtonElement>("token-regen").addEventListener("click", () => {
  if (!confirm("Создать новый токен? Старый перестанет работать.")) return
  void updateToken("generate")
})
$<HTMLButtonElement>("token-disable").addEventListener("click", () => {
  if (!confirm("Отключить авторизацию по токену?")) return
  void updateToken("disable")
})
$<HTMLButtonElement>("token-copy").addEventListener("click", async () => {
  const token = state.tokenInfo.token
  if (!token) return
  try {
    await navigator.clipboard.writeText(token)
    setMsg("Токен скопирован в буфер обмена.")
  } catch {
    const input = $<HTMLInputElement>("token-value")
    input.select()
    document.execCommand("copy")
    setMsg("Токен скопирован.")
  }
})

$<HTMLButtonElement>("pick-folder").addEventListener("click", async () => {
  setMsg("Открываем диалог выбора папки…")
  const res = await fetch("/api/pick-folder", { method: "POST", headers: headers() })
  const data = (await res.json()) as { cancelled?: boolean; error?: string; path?: string }
  if (!res.ok) {
    setMsg(data.error || "Не удалось открыть системный диалог — введите путь вручную.", true)
    return
  }
  if (data.cancelled) {
    setMsg("")
    return
  }
  setMsg(`Добавлена папка: ${data.path}`)
  await loadAll()
})

$<HTMLFormElement>("add-folder-form").addEventListener("submit", async (e) => {
  e.preventDefault()
  const input = $<HTMLInputElement>("folder-input")
  const path = input.value.trim()
  if (!path) return
  const res = await fetch("/api/folders", {
    method: "POST",
    headers: headers(true),
    body: JSON.stringify({ path }),
  })
  const data = (await res.json()) as { error?: string }
  if (!res.ok) {
    setMsg(data.error || "Не удалось добавить папку.", true)
    return
  }
  input.value = ""
  setMsg("Папка добавлена.")
  await loadAll()
})

$<HTMLDivElement>("folders").addEventListener("click", async (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-rm-folder]")
  if (!btn) return
  const path = btn.dataset.rmFolder!
  await fetch("/api/folders", { method: "DELETE", headers: headers(true), body: JSON.stringify({ path }) })
  setMsg("Папка убрана.")
  await loadAll()
})

$<HTMLButtonElement>("rescan").addEventListener("click", async () => {
  setMsg("Сканируем папки…")
  await fetch("/api/rescan", { method: "POST", headers: headers() })
  await loadAll()
  setMsg("Сканирование завершено.")
})

$<HTMLButtonElement>("shutdown").addEventListener("click", async () => {
  if (!confirm("Остановить локальный сервер Hustle Local Agent?")) return
  await fetch("/api/shutdown", { method: "POST", headers: headers() }).catch(() => {})
  document.body.innerHTML = '<main class="wrap"><h1>Агент остановлен</h1><p class="muted">Эту вкладку можно закрыть.</p></main>'
})

$<HTMLInputElement>("search").addEventListener("input", (e) => {
  state.q = (e.target as HTMLInputElement).value
  render()
})

$<HTMLInputElement>("only-no-bpm").addEventListener("change", (e) => {
  state.onlyNoBpm = (e.target as HTMLInputElement).checked
  render()
})

$<HTMLButtonElement>("batch-bpm").addEventListener("click", async () => {
  if (state.batchActive) {
    state.stopBatch = true
    return
  }
  const targets = state.tracks.filter((t) => t.bpm == null)
  if (!targets.length) return
  state.batchActive = true
  state.stopBatch = false
  state.batchDone = 0
  state.batchTotal = targets.length
  render()
  for (const t of targets) {
    if (state.stopBatch) break
    state.detectingId = t.id
    render()
    try {
      await detectBpmForTrack(t.id)
    } catch { /* пропускаем битые файлы */ }
    state.batchDone++
    render()
  }
  state.batchActive = false
  state.detectingId = null
  setMsg(`Готово: определено BPM для ${state.batchDone} из ${state.batchTotal} треков.`)
  render()
})

$<HTMLTableSectionElement>("tracks-body").addEventListener("click", async (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-detect]")
  if (!btn || state.detectingId || state.batchActive) return
  const id = btn.dataset.detect!
  state.detectingId = id
  render()
  try {
    const { bpm, weak } = await detectBpmForTrack(id)
    setMsg(weak ? `BPM оценён приблизительно: ${bpm} (слабый пульс, можно поправить вручную).` : `Определён и сохранён BPM: ${bpm}`)
  } catch (err) {
    setMsg(err instanceof Error ? err.message : "Не удалось определить BPM.", true)
  } finally {
    state.detectingId = null
    render()
  }
})

$<HTMLTableSectionElement>("tracks-body").addEventListener("change", async (e) => {
  const input = (e.target as HTMLElement).closest<HTMLInputElement>("[data-bpm-id]")
  if (!input) return
  const id = input.dataset.bpmId!
  const bpm = input.value.trim() === "" ? null : Number(input.value)
  const res = await fetch(`/api/tracks/${id}`, {
    method: "PATCH",
    headers: headers(true),
    body: JSON.stringify({ bpm }),
  })
  if (res.ok) {
    const updated = (await res.json()) as LocalTrack
    state.tracks = state.tracks.map((t) => (t.id === id ? updated : t))
    setMsg("BPM сохранён.")
    render()
  }
})

void loadAll()
