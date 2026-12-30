// Нативный системный выбор папки и открытие браузера (macOS / Windows / Linux).
// На Windows открытие ссылок идёт через ShellExecuteW (без cmd.exe), а выбор папки — с windowsHide: true.

import { spawn } from "node:child_process"
import { dlopen, FFIType, ptr } from "bun:ffi"
import { toUtf16Z } from "./tray"

function runCmdHidden(cmd: string, args: string[]): Promise<{ ok: boolean; stdout: string }> {
  return new Promise((resolve) => {
    try {
      const child = spawn(cmd, args, {
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      })
      let out = ""
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => { out += chunk })
      child.on("error", () => resolve({ ok: false, stdout: "" }))
      child.on("close", (code) => resolve({ ok: code === 0, stdout: out.trim() }))
    } catch {
      resolve({ ok: false, stdout: "" })
    }
  })
}

export async function pickFolderNative(): Promise<string | null> {
  if (process.platform === "darwin") {
    const res = await runCmdHidden("osascript", [
      "-e",
      'POSIX path of (choose folder with prompt "Выберите папку с музыкой")',
    ])
    return res.ok && res.stdout ? res.stdout.replace(/\/+$/, "") : null
  }
  if (process.platform === "win32") {
    const ps = [
      "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
      "Add-Type -AssemblyName System.Windows.Forms;",
      "[System.Windows.Forms.Application]::EnableVisualStyles();",
      "$owner = New-Object System.Windows.Forms.Form;",
      "$owner.TopMost = $true;",
      "$f = New-Object System.Windows.Forms.FolderBrowserDialog;",
      "$f.Description = 'Выберите папку с музыкой';",
      "if ($f.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($f.SelectedPath) };",
      "$owner.Dispose();",
    ].join(" ")
    const encoded = Buffer.from(ps, "utf16le").toString("base64")
    const res = await runCmdHidden("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-STA", "-EncodedCommand", encoded,
    ])
    return res.ok && res.stdout ? res.stdout : null
  }
  // Linux: zenity или kdialog
  const zenity = await runCmdHidden("zenity", ["--file-selection", "--directory", "--title=Выберите папку с музыкой"])
  if (zenity.ok && zenity.stdout) return zenity.stdout
  const kdialog = await runCmdHidden("kdialog", ["--getexistingdirectory", process.env.HOME || "/"])
  if (kdialog.ok && kdialog.stdout) return kdialog.stdout
  return null
}

let cachedShellExecute: ((url: string) => boolean) | null = null

function openBrowserWindows(url: string): boolean {
  try {
    if (!cachedShellExecute) {
      const shell32 = dlopen("shell32.dll", {
        ShellExecuteW: {
          args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.i32],
          returns: FFIType.ptr,
        },
      })
      const verb = toUtf16Z("open")
      cachedShellExecute = (target: string) => {
        const tBuf = toUtf16Z(target)
        const res = shell32.symbols.ShellExecuteW(null, ptr(verb), ptr(tBuf), null, null, 5 /* SW_SHOW */)
        return Number(res ?? 0) > 32
      }
    }
    return cachedShellExecute(url)
  } catch {
    return false
  }
}

export function openBrowser(url: string) {
  try {
    if (process.platform === "win32") {
      if (openBrowserWindows(url)) return
      spawn("explorer.exe", [url], { windowsHide: true, detached: true, stdio: "ignore" }).unref()
      return
    }
    const cmd = process.platform === "darwin" ? "open" : "xdg-open"
    spawn(cmd, [url], { detached: true, stdio: "ignore" }).unref()
  } catch {
    /* headless / без браузера — не критично */
  }
}
