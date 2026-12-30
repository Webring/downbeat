// Системный трей для Windows через встроенный System.Windows.Forms.NotifyIcon (PowerShell STA).
// Не требует сторонних DLL/бинарников и работает прямо из одного скомпилированного .exe (--windows-hide-console).

export type TrayAction = "open-player" | "open-gui" | "pick-folder" | "rescan" | "quit"

export type TrayHandle = {
  stop: () => void
}

function buildWindowsTrayScript(initialTracks: number): string {
  const tip = `Hustle Local Agent (${initialTracks} треков)`
  // Используем чистый C#-подобный PowerShell без внешних .ico: рисуем 32x32 круг с треугольником Play
  return `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$bmp = New-Object System.Drawing.Bitmap 32, 32
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 24, 24, 27))
$fg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$g.FillEllipse($bg, 1, 1, 30, 30)
$pts = [System.Drawing.Point[]]@(
  (New-Object System.Drawing.Point 12, 9),
  (New-Object System.Drawing.Point 12, 23),
  (New-Object System.Drawing.Point 24, 16)
)
$g.FillPolygon($fg, $pts)
$g.Dispose()
$icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $icon
$tray.Text = '${tip.replace(/'/g, "''")}'
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$titleItem = $menu.Items.Add('Hustle Local Agent')
$titleItem.Enabled = $false
$menu.Items.Add('-') | Out-Null

$mPlayer = $menu.Items.Add('Открыть Hustle Player')
$mPlayer.add_Click({ [Console]::Out.WriteLine('open-player'); [Console]::Out.Flush() })

$mGui = $menu.Items.Add('Папки и BPM...')
$mGui.add_Click({ [Console]::Out.WriteLine('open-gui'); [Console]::Out.Flush() })

$mPick = $menu.Items.Add('Выбрать папку с музыкой...')
$mPick.add_Click({ [Console]::Out.WriteLine('pick-folder'); [Console]::Out.Flush() })

$mRescan = $menu.Items.Add('Пересканировать')
$mRescan.add_Click({ [Console]::Out.WriteLine('rescan'); [Console]::Out.Flush() })

$menu.Items.Add('-') | Out-Null

$mQuit = $menu.Items.Add('Выход')
$mQuit.add_Click({
  $tray.Visible = $false
  $tray.Dispose()
  [Console]::Out.WriteLine('quit')
  [Console]::Out.Flush()
  [System.Windows.Forms.Application]::Exit()
})

$tray.ContextMenuStrip = $menu
$tray.add_DoubleClick({ [Console]::Out.WriteLine('open-gui'); [Console]::Out.Flush() })

$tray.BalloonTipTitle = 'Hustle Local Agent'
$tray.BalloonTipText = 'Работает в трее. Нажмите правой кнопкой для управления.'
$tray.ShowBalloonTip(2500)

# Следим за закрытием stdin от родительского процесса, чтобы иконка исчезла сразу при остановке агента
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 500
$stdinTask = [Console]::In.ReadLineAsync()
$timer.add_Tick({
  if ($stdinTask.IsCompleted) {
    $line = $stdinTask.Result
    if ($null -eq $line -or $line -eq 'exit') {
      $timer.Stop()
      $tray.Visible = $false
      $tray.Dispose()
      [System.Windows.Forms.Application]::Exit()
    } else {
      $stdinTask = [Console]::In.ReadLineAsync()
    }
  }
})
$timer.Start()

[System.Windows.Forms.Application]::Run()
`
}

export function encodePowerShellUtf16(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64")
}

export function startWindowsTray(
  initialTracks: number,
  onAction: (action: TrayAction) => void,
): TrayHandle | null {
  if (process.platform !== "win32") return null
  try {
    const encoded = encodePowerShellUtf16(buildWindowsTrayScript(initialTracks))
    const proc = Bun.spawn(
      ["powershell", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-STA", "-EncodedCommand", encoded],
      { stdin: "pipe", stdout: "pipe", stderr: "ignore" },
    )

    void (async () => {
      const reader = proc.stdout.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let nl
          while ((nl = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, nl).trim() as TrayAction
            buffer = buffer.slice(nl + 1)
            if (line) onAction(line)
          }
        }
      } catch {
        /* процесс завершён */
      }
    })()

    return {
      stop() {
        try {
          proc.stdin.write("exit\n")
          proc.stdin.end()
        } catch {
          /* ignore */
        }
        setTimeout(() => {
          try { proc.kill() } catch { /* ignore */ }
        }, 700)
      },
    }
  } catch {
    return null
  }
}
