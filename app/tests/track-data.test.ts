import { test } from "node:test"
import assert from "node:assert/strict"
import {
  fadeGain,
  matchesTrackSource,
  normalizeTags,
  parseLibrary,
  parseSpotifyUrl,
  parseTrackUrl,
  parseYandexUrl,
  pickTrackSource,
  serializeLibrary,
  spotifySourceUri,
  spotifySourceUrl,
  trackExternalUrl,
  trackSourcesList,
  validateAuth,
  validateCustomTrack,
  validateTrackSources,
  ymSourceUrl,
} from "../src/lib/track-data.ts"

const yandexLegacy = { id: "123", albumId: "45", source: "yandex", url: "https://music.yandex.ru/album/45/track/123?utm_source=share", title: "Трек", artist: "Артист", bpm: 108, tags: ["разминка"] }
const spotifyLegacy = { id: "spotify:4cOdK2wGLETKBW3PvgPWqT", source: "spotify", url: "https://open.spotify.com/intl-ru/track/4cOdK2wGLETKBW3PvgPWqT?si=abc", title: "Never Gonna Give You Up", artist: "Rick Astley", bpm: 113, cover: "https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02baf89eb11ec7c657805d2da0", tags: ["fast"] }
const audioLegacy = { id: "audio:123-abc", source: "audio", url: "https://example.com/track.mp3", title: "Аудио", bpm: 100, auth: { type: "bearer" } }

const multiSource = {
  id: "31828037",
  artist: "ARTIK & ASTI",
  title: "Держи меня крепче",
  bpm: 80,
  tags: ["slow"],
  sources: {
    yandex: { trackId: "31828037", albumId: "12766066" },
    spotify: { trackId: "2gqcXTXfGqkMTcbLEAvsby", cover: "https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e020fb0d6956d5cf581e2bf173e" },
    audio: { url: "https://example.com/derzhi.mp3", auth: { type: "none" } },
  },
}

test("ссылки ЯМ и iframe приводятся к одному ID и адресу", () => {
  const expected = { id: "123", albumId: "45", url: "https://music.yandex.ru/album/45/track/123" }
  for (const url of [yandexLegacy.url, "https://music.yandex.com/album/45/track/123", "https://music.yandex.ru/iframe/track/123/45", "https://music.yandex.ru/iframe/#track/123/45"]) assert.deepEqual(parseYandexUrl(url), expected)
  for (const url of ["https://music.yandex.ru.evil.com/album/45/track/123", "https://music.yandex.ru/album/45", "https://music.yandex.ru/track/123"]) assert.throws(() => parseYandexUrl(url))
})

test("BPM обязателен, должен быть числом в допустимом диапазоне", () => {
  for (const bpm of [undefined, null, "100", 0, -1, 401, NaN, Infinity]) assert.throws(() => validateCustomTrack({ ...yandexLegacy, bpm }))
  assert.equal(validateCustomTrack({ ...audioLegacy, bpm: 104.5 }).bpm, 104.5)
})

test("теги нормализуются без повторов, сохраняя первый регистр", () => {
  assert.deepEqual(normalizeTags(" Разминка,разминка;  медленный   трек\nлюбимое, "), ["Разминка", "медленный трек", "любимое"])
  assert.throws(() => validateCustomTrack({ ...yandexLegacy, tags: [1] }))
})

test("прямые ссылки запрещают схемы и встроенный логин", () => {
  assert.equal(parseTrackUrl("https://example.com/song.mp3?key=abc").protocol, "https:")
  for (const url of ["javascript:alert(1)", "file:///a.mp3", "data:audio/mp3,a", "https://user:pass@example.com/a.mp3", "/a.mp3"]) assert.throws(() => parseTrackUrl(url))
})

test("песня с несколькими источниками валидируется, выбирает нужный источник и сохраняется в JSON", () => {
  const saved = validateCustomTrack(multiSource)
  assert.deepEqual(trackSourcesList(saved), ["yandex", "spotify", "audio"])
  assert.equal(pickTrackSource(saved, "yandex"), "yandex")
  assert.equal(pickTrackSource(saved, "spotify"), "spotify")
  assert.equal(trackExternalUrl(saved, "yandex"), "https://music.yandex.ru/album/12766066/track/31828037")
  assert.equal(trackExternalUrl(saved, "spotify"), "https://open.spotify.com/track/2gqcXTXfGqkMTcbLEAvsby")
  assert.equal(trackExternalUrl(saved, "audio"), null)
  assert.equal(ymSourceUrl(saved.sources.yandex!), "https://music.yandex.ru/album/12766066/track/31828037")
  assert.equal(spotifySourceUri(saved.sources.spotify!), "spotify:track:2gqcXTXfGqkMTcbLEAvsby")
  assert.equal(spotifySourceUrl(saved.sources.spotify!), "https://open.spotify.com/track/2gqcXTXfGqkMTcbLEAvsby")

  assert.throws(() => validateTrackSources({}))
  assert.throws(() => validateTrackSources(null))
})

test("компактный JSON сохраняет треки, ручные источники и теги, исключая секреты и поддерживая старый формат", () => {
  const library = parseLibrary(JSON.stringify({
    version: 1,
    tracks: [
      yandexLegacy,
      spotifyLegacy,
      { ...audioLegacy, token: "do-not-export", auth: { type: "bearer", token: "do-not-export" } },
      multiSource,
    ],
    tags: { "456": ["Техника"], "spotify:15JINEqzVMv3SvJTAXAKED": ["Хастл"] },
    sources: {
      "456": {
        yandex: { trackId: "456", albumId: "789" },
        spotify: { trackId: "15JINEqzVMv3SvJTAXAKED" },
      },
    },
    credentials: { password: "do-not-export" },
  }))
  const exported = serializeLibrary(library)
  assert.equal(exported, JSON.stringify(JSON.parse(exported)))
  assert.ok(!exported.includes("do-not-export"))
  assert.deepEqual(parseLibrary(exported), library)
  assert.deepEqual(library.tags["456"], ["Техника"])
  assert.deepEqual(library.tracks[0].sources.yandex, { trackId: "123", albumId: "45" })
  assert.equal(library.tracks[1].sources.spotify?.trackId, "4cOdK2wGLETKBW3PvgPWqT")
  assert.equal(library.tracks[1].cover, spotifyLegacy.cover)
  assert.deepEqual(trackSourcesList(library.tracks[3]), ["yandex", "spotify", "audio"])
  assert.equal(library.sources?.["456"]?.spotify?.trackId, "15JINEqzVMv3SvJTAXAKED")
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
  assert.equal(validateCustomTrack({ ...spotifyLegacy, cover: "https://evil.example.com/a.jpg" }).cover, null)
})

test("фильтр источников различает ЯМ, Spotify, аудиофайлы, мульти-источники и свои треки", () => {
  const ymOnly = { sources: { yandex: { trackId: "1", albumId: "2" } }, custom: false }
  const spOnly = { sources: { spotify: { trackId: "4cOdK2wGLETKBW3PvgPWqT" } }, custom: true }
  const both = { sources: { yandex: { trackId: "1", albumId: "2" }, spotify: { trackId: "4cOdK2wGLETKBW3PvgPWqT" } }, custom: false }
  const auOnly = { sources: { audio: { url: "https://example.com/a.mp3" } }, custom: true }

  assert.equal(matchesTrackSource(ymOnly, "yandex"), true)
  assert.equal(matchesTrackSource(ymOnly, "spotify"), false)
  assert.equal(matchesTrackSource(spOnly, "spotify"), true)
  assert.equal(matchesTrackSource(spOnly, "yandex"), false)
  assert.equal(matchesTrackSource(both, "yandex"), true)
  assert.equal(matchesTrackSource(both, "spotify"), true)
  assert.equal(matchesTrackSource(both, "audio"), false)
  assert.equal(matchesTrackSource(auOnly, "audio"), true)
  assert.equal(matchesTrackSource(spOnly, "custom"), true)
  assert.equal(matchesTrackSource(ymOnly, "custom"), false)
  assert.equal(matchesTrackSource(both, "all"), true)
})

test("невалидный импорт и дубли ID отклоняются целиком", () => {
  for (const json of [
    "not json",
    "[]",
    "null",
    JSON.stringify({ version: 2, tracks: [], tags: {} }),
    JSON.stringify({ version: 1, tracks: [yandexLegacy, yandexLegacy], tags: {} }),
    JSON.stringify({ version: 1, tracks: [yandexLegacy, { ...audioLegacy, bpm: 0 }], tags: {} }),
    JSON.stringify({ version: 1, tracks: [], tags: { "123": "wrong" } }),
    JSON.stringify({ version: 1, tracks: [], tags: {}, sources: { "123": {} } }),
  ]) {
    assert.throws(() => parseLibrary(json))
  }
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
