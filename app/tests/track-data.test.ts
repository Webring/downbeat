import { test } from "node:test"
import assert from "node:assert/strict"
import { buildAlternativesMap, deduplicateTracks, fadeGain, groupTracksBySong, matchesTrackSource, normalizeTags, parseLibrary, parseSpotifyUrl, parseTrackUrl, parseYandexUrl, serializeLibrary, spotifyTrackId, spotifyTrackUri, trackDedupeKey, validateAuth, validateCustomTrack } from "../src/lib/track-data.ts"

const yandex = { id: "123", albumId: "45", source: "yandex", url: "https://music.yandex.ru/album/45/track/123?utm_source=share", title: "Трек", artist: "Артист", bpm: 108, tags: ["разминка"] }
const spotify = { id: "spotify:4cOdK2wGLETKBW3PvgPWqT", source: "spotify", url: "https://open.spotify.com/intl-ru/track/4cOdK2wGLETKBW3PvgPWqT?si=abc", title: "Never Gonna Give You Up", artist: "Rick Astley", bpm: 113, cover: "https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02baf89eb11ec7c657805d2da0", tags: ["fast"] }
const audio = { id: "audio:123-abc", source: "audio", url: "https://example.com/track.mp3", title: "Аудио", bpm: 100, auth: { type: "bearer" } }

test("ссылки ЯМ и iframe приводятся к одному ID и адресу", () => {
  const expected = { id: "123", albumId: "45", url: "https://music.yandex.ru/album/45/track/123" }
  for (const url of [yandex.url, "https://music.yandex.com/album/45/track/123", "https://music.yandex.ru/iframe/track/123/45", "https://music.yandex.ru/iframe/#track/123/45"]) assert.deepEqual(parseYandexUrl(url), expected)
  for (const url of ["https://music.yandex.ru.evil.com/album/45/track/123", "https://music.yandex.ru/album/45", "https://music.yandex.ru/track/123"]) assert.throws(() => parseYandexUrl(url))
})

test("BPM обязателен, должен быть числом в допустимом диапазоне", () => {
  for (const bpm of [undefined, null, "100", 0, -1, 401, NaN, Infinity]) assert.throws(() => validateCustomTrack({ ...yandex, bpm }))
  assert.equal(validateCustomTrack({ ...audio, bpm: 104.5 }).bpm, 104.5)
})

test("теги нормализуются без повторов, сохраняя первый регистр", () => {
  assert.deepEqual(normalizeTags(" Разминка,разминка;  медленный   трек\nлюбимое, "), ["Разминка", "медленный трек", "любимое"])
  assert.throws(() => validateCustomTrack({ ...yandex, tags: [1] }))
})

test("прямые ссылки запрещают схемы и встроенный логин", () => {
  assert.equal(parseTrackUrl("https://example.com/song.mp3?key=abc").protocol, "https:")
  for (const url of ["javascript:alert(1)", "file:///a.mp3", "data:audio/mp3,a", "https://user:pass@example.com/a.mp3", "/a.mp3"]) assert.throws(() => parseTrackUrl(url))
})

test("компактный JSON сохраняет треки и теги, исключая секреты", () => {
  const library = parseLibrary(JSON.stringify({ version: 1, tracks: [yandex, spotify, { ...audio, token: "do-not-export", auth: { type: "bearer", token: "do-not-export" } }], tags: { "456": ["Техника"], "spotify:15JINEqzVMv3SvJTAXAKED": ["Хастл"] }, credentials: { password: "do-not-export" } }))
  const exported = serializeLibrary(library)
  assert.equal(exported, JSON.stringify(JSON.parse(exported)))
  assert.ok(!exported.includes("do-not-export"))
  assert.deepEqual(parseLibrary(exported), library)
  assert.deepEqual(library.tags["456"], ["Техника"])
  assert.equal(library.tracks[0].url, "https://music.yandex.ru/album/45/track/123")
  assert.equal(library.tracks[1].url, "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT")
  assert.equal(library.tracks[1].cover, spotify.cover)
})

test("ссылки и URI Spotify приводятся к единому ID и адресу", () => {
  const expected = {
    id: "spotify:4cOdK2wGLETKBW3PvgPWqT",
    trackId: "4cOdK2wGLETKBW3PvgPWqT",
    albumId: "",
    url: "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
    uri: "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
  }
  for (const input of [
    "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
    "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=123456",
    "https://open.spotify.com/intl-ru/track/4cOdK2wGLETKBW3PvgPWqT?si=abc",
    "https://open.spotify.com/embed/track/4cOdK2wGLETKBW3PvgPWqT",
    "https://play.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
    "spotify:track:4cOdK2wGLETKBW3PvgPWqT",
  ]) {
    assert.deepEqual(parseSpotifyUrl(input), expected)
  }
  for (const bad of [
    "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M",
    "https://open.spotify.com/album/1DFixLWuPkv3KT3TnV35m3",
    "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
    "https://open.spotify.com/track/shortid",
    "https://evil.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
  ]) {
    assert.throws(() => parseSpotifyUrl(bad))
  }
  const saved = validateCustomTrack(spotify)
  assert.equal(spotifyTrackId(saved), "4cOdK2wGLETKBW3PvgPWqT")
  assert.equal(spotifyTrackUri(saved), "spotify:track:4cOdK2wGLETKBW3PvgPWqT")
  assert.equal(validateCustomTrack({ ...spotify, cover: "https://evil.example.com/a.jpg" }).cover, null)
})

test("фильтр источников различает ЯМ, Spotify, аудиофайлы и свои треки", () => {
  const ymBuiltin = { source: undefined, custom: false }
  const ymCustom = { source: "yandex" as const, custom: true }
  const spCustom = { source: "spotify" as const, custom: true }
  const auCustom = { source: "audio" as const, custom: true }
  assert.equal(matchesTrackSource(ymBuiltin, "yandex"), true)
  assert.equal(matchesTrackSource(ymCustom, "yandex"), true)
  assert.equal(matchesTrackSource(spCustom, "yandex"), false)
  assert.equal(matchesTrackSource(auCustom, "yandex"), false)
  assert.equal(matchesTrackSource(spCustom, "spotify"), true)
  assert.equal(matchesTrackSource(ymBuiltin, "spotify"), false)
  assert.equal(matchesTrackSource(auCustom, "audio"), true)
  assert.equal(matchesTrackSource(spCustom, "audio"), false)
  assert.equal(matchesTrackSource(spCustom, "custom"), true)
  assert.equal(matchesTrackSource(ymBuiltin, "custom"), false)
  assert.equal(matchesTrackSource(spCustom, "all"), true)
})

test("группировка песен объединяет разные источники одной песни, но разделяет ремиксы и разный BPM", () => {
  const base = { albumId: "1", durationMs: 200_000, cover: null }
  const ymOrig = { ...base, id: "1", artist: "Eminem, Rihanna", title: "Love The Way You Lie (feat. Rihanna)", bpm: 87, source: "yandex" as const, tags: ["slow"] }
  const spOrig = { ...base, id: "spotify:15JINEqzVMv3SvJTAXAKED", artist: "Eminem", title: "Love The Way You Lie - Radio Edit", bpm: 87, source: "spotify" as const, tags: ["хит"] }
  const ymRemix1 = { ...base, id: "2", artist: "Portugal. The Man, Lido", title: "Feel It Still (Lido Remix)", bpm: 79, source: "yandex" as const }
  const ymRemix2 = { ...base, id: "3", artist: "Portugal. The Man, Ofenbach", title: "Feel It Still (Ofenbach Remix)", bpm: 125, source: "yandex" as const }
  const ymAnastacia = { ...base, id: "4", artist: "Anastacia", title: "Absolutely Positively", bpm: 101, source: "yandex" as const }
  const spAnastaciaRemix = { ...base, id: "spotify:2222222222222222222222", artist: "Anastacia, Moto Blanco", title: "Absolutely Positively - Moto Blanco Radio", bpm: 127, source: "spotify" as const }
  const ymArmin = { ...base, id: "5", artist: "Armin van Buuren", title: "I Need You (Filatov & Karas Remix)", bpm: 122, source: "yandex" as const }
  const spArmin = { ...base, id: "spotify:3333333333333333333333", artist: "Armin van Buuren", title: "I Need You - Filatov & Karas Remix", bpm: 122, source: "spotify" as const }

  const all = [ymOrig, spOrig, ymRemix1, ymRemix2, ymAnastacia, spAnastaciaRemix, ymArmin, spArmin]
  const groupsYm = groupTracksBySong(all, "yandex")
  // 8 записей -> 6 песен: Eminem (2 источника), Armin (2 источника), и 4 отдельные
  assert.equal(groupsYm.length, 6)
  const eminem = groupsYm.find((g) => g.primary.id === "1")!
  assert.deepEqual(eminem.sources, ["yandex", "spotify"])
  assert.deepEqual(eminem.tags, ["slow", "хит"])

  const armin = groupsYm.find((g) => g.primary.id === "5")!
  assert.deepEqual(armin.sources, ["yandex", "spotify"])

  // При предпочтении Spotify primary становится Spotify, но порядок кнопок остаётся [yandex, spotify]
  const groupsSp = groupTracksBySong(all, "spotify")
  const eminemSp = groupsSp.find((g) => g.variants.some((v) => v.id === "1"))!
  assert.equal(eminemSp.primary.id, spOrig.id)
  assert.deepEqual(eminemSp.sources, ["yandex", "spotify"])

  const alts = buildAlternativesMap(all)
  assert.equal(alts.get("1")?.length, 2)
  assert.equal(alts.get(spOrig.id)?.length, 2)
  assert.equal(alts.get("4")?.length, 1)
})

test("дедупликация стримингов убирает повторы между сервисами, но не склеивает ремиксы", () => {
  const ymOrig = { id: "1", artist: "Eminem, Rihanna", title: "Love The Way You Lie (feat. Rihanna)", source: "yandex" as const, custom: false }
  const spOrig = { id: "spotify:15JINEqzVMv3SvJTAXAKED", artist: "Eminem", title: "Love The Way You Lie - Radio Edit", source: "spotify" as const, custom: true }
  const spRemix = { id: "spotify:abc1234567890123456789", artist: "Eminem", title: "Love The Way You Lie (Club Remix)", source: "spotify" as const, custom: true }

  assert.equal(trackDedupeKey(ymOrig), trackDedupeKey(spOrig))
  assert.notEqual(trackDedupeKey(ymOrig), trackDedupeKey(spRemix))

  const preferYm = deduplicateTracks([ymOrig, spOrig, spRemix], "yandex")
  assert.deepEqual(preferYm.map((t) => t.id), [ymOrig.id, spRemix.id])

  const preferSp = deduplicateTracks([ymOrig, spOrig, spRemix], "spotify")
  assert.deepEqual(preferSp.map((t) => t.id), [spOrig.id, spRemix.id])
})

test("невалидный импорт и дубли ID отклоняются целиком", () => {
  for (const json of ["not json", "[]", "null", JSON.stringify({ version: 2, tracks: [], tags: {} }), JSON.stringify({ version: 1, tracks: [yandex, yandex], tags: {} }), JSON.stringify({ version: 1, tracks: [yandex, { ...audio, bpm: 0 }], tags: {} }), JSON.stringify({ version: 1, tracks: [], tags: { "123": "wrong" } })]) assert.throws(() => parseLibrary(json))
})

test("API key требует корректный заголовок", () => {
  assert.deepEqual(validateAuth({ type: "api-key", header: "X-API-Key" }), { type: "api-key", header: "X-API-Key" })
  for (const header of ["", "bad header", "X-Key\r\n", "Authorization", "Cookie", "Sec-Test"]) assert.throws(() => validateAuth({ type: "api-key", header }))
})

test("затухание покрывает конец, короткие треки и неизвестную длительность", () => {
  assert.equal(fadeGain(92, 100, 5), 1)
  assert.equal(fadeGain(97.5, 100, 5), 0.5)
  assert.equal(fadeGain(100, 100, 5), 0)
  assert.equal(fadeGain(101, 100, 5), 0)
  assert.equal(fadeGain(0, 2, 5), 1)
  assert.equal(fadeGain(1, 2, 5), 0.5)
  assert.equal(fadeGain(1, NaN, 5), 1)
  assert.equal(fadeGain(100, 100, 0), 1)
  assert.equal(fadeGain(88, Math.min(180, 90), 5), 0.4)
})
