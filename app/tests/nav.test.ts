import { test } from "node:test"
import assert from "node:assert/strict"
import { buildPageHref, detectBasePath, formatBpmIntervalsParam, parseBpmIntervalsParam, parseRoute } from "../src/lib/route-utils.ts"

test("определяет базовый префикс пути для GitHub Pages и localhost", () => {
  assert.equal(detectBasePath("/hustle-music/repeater", "/hustle-music/"), "/hustle-music")
  assert.equal(detectBasePath("/hustle-music/repeater", "./"), "/hustle-music")
  assert.equal(detectBasePath("/repeater", "/"), "")
  assert.equal(detectBasePath("/", "/"), "")
})

test("строит чистые ссылки вида /hustle-music/repeater с query-параметрами", () => {
  assert.equal(buildPageHref("home", "/hustle-music"), "/hustle-music/")
  assert.equal(buildPageHref("repeater", "/hustle-music"), "/hustle-music/repeater")
  assert.equal(buildPageHref("local", "/hustle-music", { bpm: "92-118" }), "/hustle-music/local?bpm=92-118")
  assert.equal(buildPageHref("streaming", "", { bpm: "95-115,120-125" }), "/streaming?bpm=95-115%2C120-125")
  assert.equal(buildPageHref("repeater", "", undefined, true), "?page=repeater")
})

test("разбирает пути, query-параметры и старые #hash-ссылки", () => {
  assert.deepEqual(parseRoute("/hustle-music/", "", "", "/hustle-music"), { page: "home", migratedFromHash: false })
  assert.deepEqual(parseRoute("/hustle-music/repeater", "", "", "/hustle-music"), { page: "repeater", migratedFromHash: false })
  assert.deepEqual(parseRoute("/hustle-music/local", "?bpm=92-118", "", "/hustle-music"), { page: "local", migratedFromHash: false })
  assert.deepEqual(parseRoute("/hustle-music/streaming", "", "", "/hustle-music"), { page: "streaming", migratedFromHash: false })
  assert.deepEqual(parseRoute("/hustle-music/trainer", "", "", "/hustle-music"), { page: "trainer", migratedFromHash: false })
  assert.deepEqual(parseRoute("/hustle-music/", "", "#repeater", "/hustle-music"), { page: "repeater", migratedFromHash: true })
  assert.deepEqual(parseRoute("/hustle-music/", "", "#bpm=92-118", "/hustle-music"), { page: "streaming", migratedFromHash: true })
  assert.deepEqual(parseRoute("/index.html", "?page=trainer", "", ""), { page: "trainer", migratedFromHash: false })
})

test("парсит и форматирует BPM интервалы из query-строки", () => {
  assert.deepEqual(parseBpmIntervalsParam("92-118,125-120"), [{ from: 92, to: 118 }, { from: 120, to: 125 }])
  assert.equal(formatBpmIntervalsParam([{ from: 92, to: 118 }, { from: 120, to: 125 }]), "92-118,120-125")
  assert.equal(parseBpmIntervalsParam("bad"), null)
  assert.equal(parseBpmIntervalsParam(""), null)
})
