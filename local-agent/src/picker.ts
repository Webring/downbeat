// Нативный системный выбор папки и открытие браузера (macOS / Windows / Linux)

async function runCmd(cmd: string[]): Promise<{ ok: boolean; stdout: string }> {
  try {
    const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" })
    const stdout = await new Response(proc.stdout).text()
    const code = await proc.exited
    return { ok: code === 0, stdout: stdout.trim() }
  } catch {
    return { ok: false, stdout: "" }
  }
}

export async function pickFolderNative(): Promise<string | null> {
  if (process.platform === "darwin") {
    const res = await runCmd([
      "osascript",
      "-e",
      'POSIX path of (choose folder with prompt "Выберите папку с музыкой")',
    ])
    return res.ok && res.stdout ? res.stdout.replace(/\/+$/, "") : null
  }
  if (process.platform === "win32") {
    const ps = [
      "Add-Type -AssemblyName System.Windows.Forms;",
      "$f = New-Object System.Windows.Forms.FolderBrowserDialog;",
      "$f.Description = 'Выберите папку с музыкой';",
      "if ($f.ShowDialog() -eq 'OK') { [Console]::Out.Write($f.SelectedPath) }",
    ].join(" ")
    const res = await runCmd(["powershell", "-NoProfile", "-STA", "-Command", ps])
    return res.ok && res.stdout ? res.stdout : null
  }
  // Linux: zenity или kdialog
  const zenity = await runCmd(["zenity", "--file-selection", "--directory", "--title=Выберите папку с музыкой"])
  if (zenity.ok && zenity.stdout) return zenity.stdout
  const kdialog = await runCmd(["kdialog", "--getexistingdirectory", process.env.HOME || "/"])
  if (kdialog.ok && kdialog.stdout) return kdialog.stdout
  return null
}

export function openBrowser(url: string) {
  try {
    const cmd =
      process.platform === "darwin"
        ? ["open", url]
        : process.platform === "win32"
          ? ["cmd", "/c", "start", "", url]
          : ["xdg-open", url]
    Bun.spawn(cmd, { stdout: "ignore", stderr: "ignore" })
  } catch {
    /* headless / без браузера — не критично */
  }
}
