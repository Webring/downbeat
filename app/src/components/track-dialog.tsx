import { useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  getTracks, hasCustomSourcesOverride, saveCustomTrack, setTrackSources, setTrackTags,
  type AudioAuth, type Track, type TrackSources,
} from "@/lib/tracks"
import { audioHeaders, getAudioCredentials, setAudioCredentials } from "@/lib/audio-source"
import {
  normalizeTags, parseSpotifyUrl, parseTrackUrl, parseYandexUrl, spotifySourceUrl,
  validateAuth, validateBpm, ymSourceUrl,
} from "@/lib/track-data"
import { fetchSpotifyOEmbed } from "@/lib/spotify-widget"
import { player } from "@/lib/player"

export const selectClass = "h-9 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

function SourcesFields({
  id,
  ymUrl,
  setYmUrl,
  onYmBlur,
  spUrl,
  setSpUrl,
  onSpBlur,
  fetchingSp,
  audioUrl,
  setAudioUrl,
  authType,
  setAuthType,
  header,
  setHeader,
  token,
  setToken,
  username,
  setUsername,
  password,
  setPassword,
}: {
  id: string
  ymUrl: string
  setYmUrl: (v: string) => void
  onYmBlur?: () => void
  spUrl: string
  setSpUrl: (v: string) => void
  onSpBlur?: () => void
  fetchingSp: boolean
  audioUrl: string
  setAudioUrl: (v: string) => void
  authType: AudioAuth["type"]
  setAuthType: (v: AudioAuth["type"]) => void
  header: string
  setHeader: (v: string) => void
  token: string
  setToken: (v: string) => void
  username: string
  setUsername: (v: string) => void
  password: string
  setPassword: (v: string) => void
}) {
  return (
    <div className="space-y-3 rounded-xl border bg-muted/20 p-3.5">
      <div>
        <div className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">Источники песни</div>
        <p className="mt-0.5 text-xs text-muted-foreground">Заполните один или несколько — можно будет переключаться между ними прямо в плеере.</p>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-ym`} className="text-xs font-medium">Яндекс Музыка</label>
        <Input
          id={`${id}-ym`}
          type="url"
          value={ymUrl}
          onChange={(e) => setYmUrl(e.target.value)}
          onBlur={onYmBlur}
          placeholder="https://music.yandex.ru/album/…/track/…"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-sp`} className="text-xs font-medium">Spotify</label>
        <Input
          id={`${id}-sp`}
          type="text"
          value={spUrl}
          onChange={(e) => setSpUrl(e.target.value)}
          onBlur={onSpBlur}
          placeholder="https://open.spotify.com/track/… или spotify:track:…"
        />
        {fetchingSp && <p className="text-xs text-muted-foreground">Подгружаем название и обложку из Spotify…</p>}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-audio`} className="text-xs font-medium">Прямая ссылка на аудиофайл</label>
        <Input
          id={`${id}-audio`}
          type="url"
          value={audioUrl}
          onChange={(e) => setAudioUrl(e.target.value)}
          placeholder="https://example.com/music/track.mp3"
        />
        {audioUrl.trim() && (
          <div className="mt-2 space-y-2.5 rounded-lg border bg-background p-3">
            <div className="space-y-1">
              <label htmlFor={`${id}-auth`} className="text-xs font-medium">Авторизация аудиоссылки</label>
              <select id={`${id}-auth`} className={selectClass} value={authType} onChange={(e) => setAuthType(e.target.value as AudioAuth["type"])}>
                <option value="none">Без авторизации</option>
                <option value="bearer">Bearer token</option>
                <option value="basic">Basic — логин и пароль</option>
                <option value="api-key">API key в заголовке</option>
              </select>
            </div>
            {authType === "api-key" && (
              <div className="space-y-1">
                <label htmlFor={`${id}-header`} className="text-xs">Название заголовка</label>
                <Input id={`${id}-header`} value={header} onChange={(e) => setHeader(e.target.value)} required />
              </div>
            )}
            {(authType === "bearer" || authType === "api-key") && (
              <div className="space-y-1">
                <label htmlFor={`${id}-token`} className="text-xs">{authType === "bearer" ? "Токен" : "API key"}</label>
                <Input id={`${id}-token`} type="password" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} />
              </div>
            )}
            {authType === "basic" && (
              <>
                <div className="space-y-1">
                  <label htmlFor={`${id}-username`} className="text-xs">Логин</label>
                  <Input id={`${id}-username`} autoComplete="off" required value={username} onChange={(e) => setUsername(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`${id}-password`} className="text-xs">Пароль</label>
                  <Input id={`${id}-password`} type="password" autoComplete="off" required value={password} onChange={(e) => setPassword(e.target.value)} />
                </div>
              </>
            )}
            {authType !== "none" && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Токен и пароль хранятся только в этой вкладке и не входят в JSON.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function buildSourcesFromInputs(params: {
  ymUrl: string
  spUrl: string
  spCover: string | null
  audioUrl: string
  authType: AudioAuth["type"]
  header: string
  token: string
  username: string
  password: string
}): { sources: TrackSources; audioAuth?: AudioAuth; audioCreds?: { token?: string; username?: string; password?: string } } {
  const sources: TrackSources = {}
  if (params.ymUrl.trim()) {
    const parsed = parseYandexUrl(params.ymUrl)
    sources.yandex = { trackId: parsed.id, albumId: parsed.albumId }
  }
  if (params.spUrl.trim()) {
    const parsed = parseSpotifyUrl(params.spUrl)
    sources.spotify = params.spCover ? { trackId: parsed.trackId, cover: params.spCover } : { trackId: parsed.trackId }
  }
  let audioAuth: AudioAuth | undefined
  let audioCreds: { token?: string; username?: string; password?: string } | undefined
  if (params.audioUrl.trim()) {
    audioAuth = validateAuth({ type: params.authType, header: params.header })
    audioCreds = params.authType === "basic" ? { username: params.username, password: params.password } : { token: params.token }
    if (audioAuth.type !== "none") audioHeaders(audioAuth, audioCreds)
    sources.audio = { url: parseTrackUrl(params.audioUrl).href, auth: audioAuth }
  }
  if (!sources.yandex && !sources.spotify && !sources.audio) {
    throw new Error("Укажите хотя бы один источник: Яндекс Музыка, Spotify или прямую аудиоссылку.")
  }
  return { sources, audioAuth, audioCreds }
}

export function TrackDialog({ track, onClose }: { track?: Track; onClose: () => void }) {
  const id = useId()
  const [ymUrl, setYmUrl] = useState(track?.sources.yandex ? ymSourceUrl(track.sources.yandex) : "")
  const [spUrl, setSpUrl] = useState(track?.sources.spotify ? spotifySourceUrl(track.sources.spotify) : "")
  const [audioUrl, setAudioUrl] = useState(track?.sources.audio?.url ?? "")
  const [title, setTitle] = useState(track?.title ?? "")
  const [artist, setArtist] = useState(track?.artist ?? "")
  const [bpm, setBpm] = useState(track ? String(track.bpm) : "")
  const [tags, setTags] = useState(track?.tags?.join(", ") ?? "")
  const [spCover, setSpCover] = useState<string | null>(track?.sources.spotify?.cover ?? null)
  const [fetchingSp, setFetchingSp] = useState(false)
  const metaAbort = useRef<AbortController | null>(null)
  const [authType, setAuthType] = useState<AudioAuth["type"]>(track?.sources.audio?.auth?.type ?? "none")
  const [header, setHeader] = useState(track?.sources.audio?.auth?.type === "api-key" ? track.sources.audio.auth.header : "X-API-Key")
  const initialCreds = track ? getAudioCredentials(track.id) : {}
  const [token, setToken] = useState(initialCreds.token ?? "")
  const [username, setUsername] = useState(initialCreds.username ?? "")
  const [password, setPassword] = useState(initialCreds.password ?? "")
  const [error, setError] = useState<string | null>(null)

  const fillFromYm = () => {
    if (track || !ymUrl.trim()) return
    try {
      const parsed = parseYandexUrl(ymUrl)
      const known = getTracks().byId.get(parsed.id)
      if (known) {
        if (!title.trim()) setTitle(known.title)
        if (!artist.trim()) setArtist(known.artist)
        if (!bpm.trim()) setBpm(String(known.bpm))
        if (!tags.trim() && known.tags?.length) setTags(known.tags.join(", "))
      }
    } catch { /* проверим при сохранении */ }
  }

  const fillFromSp = async () => {
    if (!spUrl.trim()) return
    try {
      const parsed = parseSpotifyUrl(spUrl)
      metaAbort.current?.abort()
      const controller = new AbortController()
      metaAbort.current = controller
      setFetchingSp(true)
      const meta = await fetchSpotifyOEmbed(parsed.url, controller.signal)
      if (controller.signal.aborted) return
      if (meta) {
        if (!title.trim()) setTitle(meta.title)
        if (meta.thumbnailUrl) setSpCover(meta.thumbnailUrl)
      }
    } catch { /* проверим при сохранении */ }
    finally { setFetchingSp(false) }
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    try {
      const { sources, audioAuth, audioCreds } = buildSourcesFromInputs({
        ymUrl, spUrl, spCover, audioUrl, authType, header, token, username, password,
      })
      const known = sources.yandex ? getTracks().byId.get(sources.yandex.trackId) : undefined
      const fallbackTitle = sources.yandex
        ? `Трек ЯМ ${sources.yandex.trackId}`
        : sources.spotify
          ? `Трек Spotify ${sources.spotify.trackId.slice(0, 8)}`
          : new URL(sources.audio!.url).pathname.split("/").filter(Boolean).at(-1) || "Аудиотрек"

      const nextId = track?.id
        ?? (sources.yandex
          ? sources.yandex.trackId
          : sources.spotify
            ? `spotify:${sources.spotify.trackId}`
            : `audio:${crypto.randomUUID()}`)

      const saved = saveCustomTrack({
        id: nextId,
        artist: artist.trim(),
        title: title.trim() || known?.title || fallbackTitle,
        bpm: validateBpm(Number(bpm)),
        durationMs: known?.durationMs ?? track?.durationMs ?? null,
        cover: known?.cover ?? track?.cover ?? sources.spotify?.cover ?? null,
        sources,
        tags: normalizeTags(tags),
        custom: true,
      }, track?.id)

      setAudioCredentials(saved.id, audioAuth && audioAuth.type !== "none" ? audioCreds ?? null : null)
      if (track && track.id !== saved.id) {
        player.forgetTrack(track.id)
        setAudioCredentials(track.id, null)
      } else if (
        track?.sources.audio
        && player.current()?.id === track.id
        && (
          track.sources.audio.url !== saved.sources.audio?.url
          || JSON.stringify(track.sources.audio.auth) !== JSON.stringify(saved.sources.audio?.auth)
          || JSON.stringify(initialCreds) !== JSON.stringify(audioCreds ?? {})
        )
      ) {
        player.stop()
      }
      onClose()
    } catch (e) { setError(e instanceof Error ? e.message : "Не удалось сохранить трек.") }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{track ? "Изменить трек" : "Добавить трек"}</DialogTitle>
            <DialogDescription>Укажите название, BPM и один или несколько источников этой песни.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <SourcesFields
              id={id}
              ymUrl={ymUrl}
              setYmUrl={setYmUrl}
              onYmBlur={fillFromYm}
              spUrl={spUrl}
              setSpUrl={setSpUrl}
              onSpBlur={() => void fillFromSp()}
              fetchingSp={fetchingSp}
              audioUrl={audioUrl}
              setAudioUrl={setAudioUrl}
              authType={authType}
              setAuthType={setAuthType}
              header={header}
              setHeader={setHeader}
              token={token}
              setToken={setToken}
              username={username}
              setUsername={setUsername}
              password={password}
              setPassword={setPassword}
            />
            <div className="space-y-1.5">
              <label htmlFor={`${id}-title`} className="text-sm font-medium">Название</label>
              <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="Необязательно — можно подписать трек" />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <div className="space-y-1.5">
                <label htmlFor={`${id}-artist`} className="text-sm font-medium">Артист</label>
                <Input id={`${id}-artist`} value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={300} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${id}-bpm`} className="text-sm font-medium">BPM *</label>
                <Input id={`${id}-bpm`} type="number" min={1} max={400} step="any" required value={bpm} onChange={(e) => setBpm(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-tags`} className="text-sm font-medium">Теги</label>
              <Input id={`${id}-tags`} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="разминка, медленный, любимое" />
              <p className="text-xs text-muted-foreground">Через запятую, необязательно.</p>
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" type="button" onClick={onClose}>Отмена</Button>
            <Button type="submit">{track ? "Сохранить" : "Добавить"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// Ручное добавление / редактирование источников для любой песни из базы (например, привязать Spotify к треку ЯМ)
export function SourcesDialog({ track, onClose }: { track: Track; onClose: () => void }) {
  const id = useId()
  const [ymUrl, setYmUrl] = useState(track.sources.yandex ? ymSourceUrl(track.sources.yandex) : "")
  const [spUrl, setSpUrl] = useState(track.sources.spotify ? spotifySourceUrl(track.sources.spotify) : "")
  const [spCover, setSpCover] = useState<string | null>(track.sources.spotify?.cover ?? null)
  const [fetchingSp, setFetchingSp] = useState(false)
  const [audioUrl, setAudioUrl] = useState(track.sources.audio?.url ?? "")
  const [authType, setAuthType] = useState<AudioAuth["type"]>(track.sources.audio?.auth?.type ?? "none")
  const [header, setHeader] = useState(track.sources.audio?.auth?.type === "api-key" ? track.sources.audio.auth.header : "X-API-Key")
  const initialCreds = getAudioCredentials(track.id)
  const [token, setToken] = useState(initialCreds.token ?? "")
  const [username, setUsername] = useState(initialCreds.username ?? "")
  const [password, setPassword] = useState(initialCreds.password ?? "")
  const [error, setError] = useState<string | null>(null)
  const canReset = !track.custom && hasCustomSourcesOverride(track.id)

  const fillFromSp = async () => {
    if (!spUrl.trim()) return
    try {
      const parsed = parseSpotifyUrl(spUrl)
      setFetchingSp(true)
      const meta = await fetchSpotifyOEmbed(parsed.url)
      if (meta?.thumbnailUrl) setSpCover(meta.thumbnailUrl)
    } catch { /* проверим при сохранении */ }
    finally { setFetchingSp(false) }
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    try {
      const { sources, audioAuth, audioCreds } = buildSourcesFromInputs({
        ymUrl, spUrl, spCover, audioUrl, authType, header, token, username, password,
      })
      setTrackSources(track.id, sources)
      setAudioCredentials(track.id, audioAuth && audioAuth.type !== "none" ? audioCreds ?? null : null)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить источники.")
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Источники трека</DialogTitle>
            <DialogDescription>{track.artist ? `${track.artist} — ` : ""}{track.title}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <SourcesFields
              id={id}
              ymUrl={ymUrl}
              setYmUrl={setYmUrl}
              spUrl={spUrl}
              setSpUrl={setSpUrl}
              onSpBlur={() => void fillFromSp()}
              fetchingSp={fetchingSp}
              audioUrl={audioUrl}
              setAudioUrl={setAudioUrl}
              authType={authType}
              setAuthType={setAuthType}
              header={header}
              setHeader={setHeader}
              token={token}
              setToken={setToken}
              username={username}
              setUsername={setUsername}
              password={password}
              setPassword={setPassword}
            />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </DialogBody>
          <DialogFooter className="flex-wrap">
            {canReset && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto text-muted-foreground"
                onClick={() => {
                  setTrackSources(track.id, null)
                  setAudioCredentials(track.id, null)
                  onClose()
                }}
              >
                Сбросить
              </Button>
            )}
            <Button variant="ghost" type="button" onClick={onClose}>Отмена</Button>
            <Button type="submit">Сохранить</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TagsDialog({ track, onClose }: { track: Track; onClose: () => void }) {
  const id = useId()
  const [tags, setTags] = useState(track.tags?.join(", ") ?? "")
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form className="flex min-h-0 flex-col" onSubmit={(e) => { e.preventDefault(); setTrackTags(track.id, tags); onClose() }}>
          <DialogHeader>
            <DialogTitle>Теги трека</DialogTitle>
            <DialogDescription>{track.artist ? `${track.artist} — ` : ""}{track.title}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-1.5">
            <label htmlFor={id} className="text-sm font-medium">Теги через запятую</label>
            <Input id={id} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="разминка, медленный, любимое" />
            <p className="text-xs text-muted-foreground">Чтобы снять все теги, оставьте поле пустым.</p>
          </DialogBody>
          <DialogFooter><Button variant="ghost" type="button" onClick={onClose}>Отмена</Button><Button type="submit">Сохранить</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
