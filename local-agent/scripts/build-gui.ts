import { writeFileSync } from "node:fs"
import { resolve } from "node:path"

const entry = resolve(import.meta.dirname, "../src/gui-client.ts")
const out = resolve(import.meta.dirname, "../src/gui-bundle.generated.ts")

const result = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "iife",
  minify: true,
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

const code = await result.outputs[0].text()
writeFileSync(out, `// Автогенерация scripts/build-gui.ts — не редактировать вручную\nexport const GUI_CLIENT_JS = ${JSON.stringify(code)};\n`, "utf8")
console.log(`GUI bundle ready (${Math.round(code.length / 1024)} KB)`)
