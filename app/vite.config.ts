import fs from "fs"
import path from "path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, loadEnv, type Plugin } from "vite"
import { viteSingleFile } from "vite-plugin-singlefile"

// npm run build      — обычная сборка в dist/
// npm run build:html — всё приложение одним файлом ../index.html
//                      (JS, CSS, шрифты, звук сигнала и база треков внутри)
// Dev-сервер по https, если есть сертификаты в .cert/ (key.pem, cert.pem; в git не попадают).
// Необязательные настройки dev-сервера — в .env.local:
//   DEV_HOSTS=myhost.local,other.host  — открывать dev-сервер по этим именам
//   DEV_POLL=1                          — следить за файлами опросом (сетевые диски, WSL)
const certDir = path.resolve(import.meta.dirname, ".cert")
const https = fs.existsSync(path.join(certDir, "key.pem"))
  ? { key: fs.readFileSync(path.join(certDir, "key.pem")), cert: fs.readFileSync(path.join(certDir, "cert.pem")) }
  : undefined

const SPA_ROUTES = ["local", "streaming", "tracks", "repeater", "trainer"]

// Для GitHub Pages и обычного статического хостинга: кладём копию index.html в каждый
// маршрут (/repeater/index.html, /local/index.html, …) и в 404.html, чтобы прямые
// ссылки вида /downbeat/repeater открывались с HTTP 200 без #hash.
function spaRoutesPlugin(): Plugin {
  return {
    name: "spa-routes",
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, "dist")
      const indexHtml = path.join(distDir, "index.html")
      if (!fs.existsSync(indexHtml)) return
      const content = fs.readFileSync(indexHtml)
      fs.writeFileSync(path.join(distDir, "404.html"), content)
      for (const route of SPA_ROUTES) {
        const dir = path.join(distDir, route)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, "index.html"), content)
      }
    },
  }
}

// В dev-режиме отдаём локально собранные бинарники агента из ../local-agent/dist по /downloads/*
function localDownloadsDevPlugin(): Plugin {
  const distDir = path.resolve(import.meta.dirname, "..", "local-agent", "dist")
  return {
    name: "local-downloads-dev",
    configureServer(server) {
      server.middlewares.use("/downloads", (req, res, next) => {
        const name = path.basename((req.url || "").split("?")[0])
        if (!/^(?:downbeat-deck|hustle-local-agent)-[a-z0-9-]+(?:\.app\.zip|\.exe)?$/.test(name)) return next()
        const filePath = path.join(distDir, name)
        if (!fs.existsSync(filePath)) return next()
        const stat = fs.statSync(filePath)
        res.setHeader("Content-Type", "application/octet-stream")
        res.setHeader("Content-Disposition", `attachment; filename="${name}"`)
        res.setHeader("Content-Length", String(stat.size))
        fs.createReadStream(filePath).pipe(res)
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const single = mode === "single"
  const env = loadEnv(mode, import.meta.dirname, "DEV_")
  const base = single ? "./" : (process.env.VITE_BASE || "/")
  return {
    base,
    server: {
      https,
      host: "0.0.0.0",
      allowedHosts: env.DEV_HOSTS ? env.DEV_HOSTS.split(",") : [],
      fs: { allow: [path.resolve(import.meta.dirname, "..")] },
      // На сетевых дисках события об изменении файлов приходят не всегда,
      // и Tailwind отдаёт устаревший CSS. Опрос файлов надёжнее.
      watch: env.DEV_POLL ? { usePolling: true, interval: 300 } : undefined,
    },
    plugins: [
      react(),
      tailwindcss(),
      ...(single ? [viteSingleFile({ removeViteModuleLoader: true })] : [spaRoutesPlugin(), localDownloadsDevPlugin()]),
    ],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "./src"),
        "@hustle/shared/rhythm": path.resolve(import.meta.dirname, "../packages/shared/src/rhythm.ts"),
        "@hustle/shared/local": path.resolve(import.meta.dirname, "../packages/shared/src/local.ts"),
      },
      dedupe: ["react", "react-dom"],
    },
    // Зависимости собираем заранее: иначе Vite пересобирает их на лету, и после
    // перезапуска dev-сервера в браузере оказываются две копии React.
    optimizeDeps: {
      include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "@base-ui/react", "@base-ui/react/dialog", "lucide-react", "fflate", "class-variance-authority", "clsx", "tailwind-merge"],
    },
    // база треков (~220 КБ) встроена в бандл, поэтому порог предупреждения выше стандартного
    build: single
      ? { outDir: "dist-html", assetsInlineLimit: Number.MAX_SAFE_INTEGER, chunkSizeWarningLimit: 5000 }
      : { chunkSizeWarningLimit: 1000 },
  }
})
