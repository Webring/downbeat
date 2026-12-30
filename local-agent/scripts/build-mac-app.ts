import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

// Собирает полноценный macOS .app bundle (LSUIElement = true — живёт в menu bar без Terminal и Dock)
// и упаковывает в .zip. Запускается на macOS (локально или в GitHub Actions).
//   bun run scripts/build-mac-app.ts arm64
//   bun run scripts/build-mac-app.ts x64

const arch = process.argv[2] === "x64" ? "x64" : "arm64"
const bunTarget = arch === "x64" ? "bun-darwin-x64" : "bun-darwin-arm64"
const swiftTarget = arch === "x64" ? "x86_64-apple-macos13.0" : "arm64-apple-macos13.0"

const root = resolve(import.meta.dirname, "..")
const distDir = resolve(root, "dist")
const appDir = resolve(distDir, "Hustle Local Agent.app")
const contentsDir = resolve(appDir, "Contents")
const macosDir = resolve(contentsDir, "MacOS")
const zipPath = resolve(distDir, `hustle-local-agent-macos-${arch}.app.zip`)

function run(cmd: string[], cwd = root) {
  const proc = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" })
  if (proc.exitCode !== 0) {
    throw new Error(`Command failed (${proc.exitCode}): ${cmd.join(" ")}`)
  }
}

rmSync(appDir, { recursive: true, force: true })
rmSync(zipPath, { force: true })
mkdirSync(macosDir, { recursive: true })

// 1. Встраиваемый GUI + ядро агента
run(["bun", "run", "build:gui"])
run([
  "bun", "build", "--compile",
  `--target=${bunTarget}`,
  "src/index.ts",
  "--outfile", resolve(macosDir, "hustle-local-agent-core"),
])

// 2. Нативный menu bar wrapper на Swift (AppKit NSStatusBar)
run([
  "swiftc", "-O",
  "-target", swiftTarget,
  "-framework", "Cocoa",
  "macos/tray.swift",
  "-o", resolve(macosDir, "HustleLocalAgent"),
])

// 3. Info.plist с LSUIElement = true (только иконка в menu bar, без окна Terminal и без Dock)
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Hustle Local Agent</string>
  <key>CFBundleDisplayName</key>
  <string>Hustle Local Agent</string>
  <key>CFBundleIdentifier</key>
  <string>io.github.webring.hustle-local-agent</string>
  <key>CFBundleVersion</key>
  <string>1.2.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.2.0</string>
  <key>CFBundleExecutable</key>
  <string>HustleLocalAgent</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`
writeFileSync(resolve(contentsDir, "Info.plist"), plist, "utf8")

// 4. Упаковываем .app в zip (ditto сохраняет права и атрибуты macOS)
run(["ditto", "-c", "-k", "--keepParent", appDir, zipPath], distDir)
console.log(`Built macOS menu bar app: ${zipPath}`)
