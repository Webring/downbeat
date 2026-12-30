import { test } from "node:test"
import assert from "node:assert/strict"
import { detectSpotifyPreview, detectSpotifyTrackEnded } from "../src/lib/spotify-status.ts"

test("распознавание 30-секундных отрывков и полных треков Spotify по duration", () => {
  assert.equal(detectSpotifyPreview(0), "unknown")
  assert.equal(detectSpotifyPreview(29_700), "preview")
  assert.equal(detectSpotifyPreview(30_000), "preview")
  assert.equal(detectSpotifyPreview(30_000, 210_000), "preview")
  // Если сам трек короткий (например, 28 сек), не считаем это ошибкой превью
  assert.equal(detectSpotifyPreview(28_000, 28_000), "unknown")
  assert.equal(detectSpotifyPreview(185_000), "full")
  assert.equal(detectSpotifyPreview(212_000, 212_000), "full")
})

test("определение завершения трека Spotify по playback_update", () => {
  // Трек дошёл до конца и встал на паузу
  assert.equal(
    detectSpotifyTrackEnded(
      { positionMs: 179_500, durationMs: 180_000, playing: true },
      { positionMs: 180_000, durationMs: 180_000, isPaused: true },
    ),
    true,
  )
  // Трек дошёл до конца и сбросил позицию в 0
  assert.equal(
    detectSpotifyTrackEnded(
      { positionMs: 179_000, durationMs: 180_000, playing: true },
      { positionMs: 0, durationMs: 180_000, isPaused: true },
    ),
    true,
  )
  // Обычная пауза в середине трека — не окончание
  assert.equal(
    detectSpotifyTrackEnded(
      { positionMs: 45_000, durationMs: 180_000, playing: true },
      { positionMs: 45_000, durationMs: 180_000, isPaused: true },
    ),
    false,
  )
  // Уже был на паузе у конца — повторное событие не вызывает двойной переход
  assert.equal(
    detectSpotifyTrackEnded(
      { positionMs: 180_000, durationMs: 180_000, playing: false },
      { positionMs: 180_000, durationMs: 180_000, isPaused: true },
    ),
    false,
  )
})
