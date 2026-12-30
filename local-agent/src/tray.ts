// Нативный системный трей для Windows через Win32 API (bun:ffi: user32.dll, shell32.dll, kernel32.dll).
// Не запускает powershell.exe / cmd.exe — на Windows 11 не появляется пустое окно Windows Terminal.

import { dlopen, FFIType, JSCallback, ptr, toArrayBuffer, type Pointer } from "bun:ffi"

export type TrayAction =
  | "open-player"
  | "open-gui"
  | "open-token-settings"
  | "pick-folder"
  | "rescan"
  | "copy-token"
  | "quit"

export type TrayState = {
  trackCount: number
  hasToken: boolean
}

export type TrayHandle = {
  updateTip: (trackCount: number) => void
  copyText: (text: string) => boolean
  stop: () => void
}

// Win32 константы (Windows x64)
const WM_NULL = 0x0000
const WM_DESTROY = 0x0002
const WM_CONTEXTMENU = 0x007b
const WM_LBUTTONUP = 0x0202
const WM_RBUTTONUP = 0x0205
const WM_APP = 0x8000
const WM_TRAYICON = WM_APP + 1

const PM_REMOVE = 0x0001
const NIM_ADD = 0x00000000
const NIM_MODIFY = 0x00000001
const NIM_DELETE = 0x00000002
const NIF_MESSAGE = 0x00000001
const NIF_ICON = 0x00000002
const NIF_TIP = 0x00000004

const MF_STRING = 0x0000
const MF_GRAYED = 0x0001
const MF_SEPARATOR = 0x0800

const TPM_RIGHTBUTTON = 0x0002
const TPM_NONOTIFY = 0x0080
const TPM_RETURNCMD = 0x0100

const GMEM_MOVEABLE = 0x0002
const CF_UNICODETEXT = 13
const IDI_APPLICATION = 32512n

const CMD_OPEN_PLAYER = 1001
const CMD_OPEN_GUI = 1002
const CMD_PICK_FOLDER = 1003
const CMD_RESCAN = 1004
const CMD_COPY_TOKEN = 1005
const CMD_OPEN_TOKEN = 1006
const CMD_QUIT = 1099

export const WNDCLASSEXW_SIZE_X64 = 80
export const NOTIFYICONDATAW_SIZE_X64 = 976
export const NOTIFYICONDATAW_V3_SIZE_X64 = 968

export function toUtf16Z(str: string): Buffer {
  return Buffer.from(`${str}\0`, "utf16le")
}

function writeUtf16Fixed(buf: Uint8Array, byteOffset: number, maxChars: number, text: string) {
  const clipped = text.slice(0, Math.max(0, maxChars - 1))
  const encoded = Buffer.from(clipped, "utf16le")
  buf.fill(0, byteOffset, byteOffset + maxChars * 2)
  buf.set(encoded.subarray(0, (maxChars - 1) * 2), byteOffset)
}

export function buildWndClassExW(opts: {
  wndProcPtr: bigint
  hInstance: bigint
  classNamePtr: bigint
}): Uint8Array {
  const buf = new Uint8Array(WNDCLASSEXW_SIZE_X64)
  const view = new DataView(buf.buffer)
  view.setUint32(0, WNDCLASSEXW_SIZE_X64, true)   // cbSize
  view.setUint32(4, 0, true)                       // style
  view.setBigUint64(8, opts.wndProcPtr, true)      // lpfnWndProc
  view.setInt32(16, 0, true)                       // cbClsExtra
  view.setInt32(20, 0, true)                       // cbWndExtra
  view.setBigUint64(24, opts.hInstance, true)      // hInstance
  view.setBigUint64(64, opts.classNamePtr, true)   // lpszClassName
  return buf
}

export function buildNotifyIconDataW(opts: {
  hwnd: bigint
  hIcon: bigint
  tip: string
  callbackMsg?: number
  cbSize?: number
}): Uint8Array {
  const cbSize = opts.cbSize ?? NOTIFYICONDATAW_SIZE_X64
  const buf = new Uint8Array(NOTIFYICONDATAW_SIZE_X64)
  const view = new DataView(buf.buffer)
  view.setUint32(0, cbSize, true)                              // cbSize
  view.setBigUint64(8, opts.hwnd, true)                        // hWnd
  view.setUint32(16, 1, true)                                  // uID
  view.setUint32(20, NIF_MESSAGE | NIF_ICON | NIF_TIP, true)   // uFlags
  view.setUint32(24, opts.callbackMsg ?? WM_TRAYICON, true)    // uCallbackMessage
  view.setBigUint64(32, opts.hIcon, true)                      // hIcon
  writeUtf16Fixed(buf, 40, 128, opts.tip)                      // szTip[128]
  return buf
}

function pointInTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by)
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy)
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay)
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0
  return !(hasNeg && hasPos)
}

// 32x32 32-bit BGRA DIB + 1-bit AND mask для CreateIconFromResourceEx: тёмный круг с белым треугольником Play
export function buildPlayIconDib(size = 32): Uint8Array {
  const headerSize = 40
  const xorSize = size * size * 4
  const maskRowBytes = ((size + 31) >> 5) * 4
  const andSize = size * maskRowBytes
  const buf = new Uint8Array(headerSize + xorSize + andSize)
  const view = new DataView(buf.buffer)

  view.setUint32(0, headerSize, true)       // biSize
  view.setInt32(4, size, true)              // biWidth
  view.setInt32(8, size * 2, true)          // biHeight (XOR + AND)
  view.setUint16(12, 1, true)               // biPlanes
  view.setUint16(14, 32, true)              // biBitCount
  view.setUint32(16, 0, true)               // biCompression = BI_RGB
  view.setUint32(20, xorSize, true)         // biSizeImage

  const center = (size - 1) / 2
  const radius = size * 0.455
  const scale = size / 32
  const ax = 12 * scale, ay = 8.5 * scale
  const bx = 12 * scale, by = 23.5 * scale
  const cx = 24.5 * scale, cy = 16 * scale

  const samples = [0.25, 0.75]
  for (let y = 0; y < size; y++) {
    const dibRow = size - 1 - y // DIB хранится снизу вверх
    for (let x = 0; x < size; x++) {
      let circleHits = 0
      let triHits = 0
      for (const sy of samples) {
        for (const sx of samples) {
          const px = x + sx
          const py = y + sy
          const dx = px - (center + 0.5)
          const dy = py - (center + 0.5)
          if (dx * dx + dy * dy <= radius * radius) {
            circleHits++
            if (pointInTriangle(px, py, ax, ay, bx, by, cx, cy)) triHits++
          }
        }
      }

      const alpha = Math.round((circleHits / 4) * 255)
      const triMix = circleHits > 0 ? triHits / circleHits : 0
      // Фон #18181b (R=24, G=24, B=27), треугольник #ffffff
      const r = Math.round(24 + (255 - 24) * triMix)
      const g = Math.round(24 + (255 - 24) * triMix)
      const b = Math.round(27 + (255 - 27) * triMix)

      const pOff = headerSize + (dibRow * size + x) * 4
      buf[pOff] = b
      buf[pOff + 1] = g
      buf[pOff + 2] = r
      buf[pOff + 3] = alpha

      if (alpha < 128) {
        const mOff = headerSize + xorSize + dibRow * maskRowBytes + (x >> 3)
        buf[mOff] |= 1 << (7 - (x & 7))
      }
    }
  }
  return buf
}

export function formatTracksCount(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return `${n} трек`
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} трека`
  return `${n} треков`
}

export function startWindowsTray(
  getState: () => TrayState,
  onAction: (action: TrayAction) => void,
): TrayHandle | null {
  if (process.platform !== "win32") return null

  try {
    const user32 = dlopen("user32.dll", {
      RegisterClassExW: { args: [FFIType.ptr], returns: FFIType.u16 },
      RegisterWindowMessageW: { args: [FFIType.ptr], returns: FFIType.u32 },
      CreateWindowExW: {
        args: [
          FFIType.u32, FFIType.ptr, FFIType.ptr, FFIType.u32,
          FFIType.i32, FFIType.i32, FFIType.i32, FFIType.i32,
          FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr,
        ],
        returns: FFIType.ptr,
      },
      DestroyWindow: { args: [FFIType.ptr], returns: FFIType.i32 },
      DefWindowProcW: { args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.i64], returns: FFIType.i64 },
      PeekMessageW: { args: [FFIType.ptr, FFIType.ptr, FFIType.u32, FFIType.u32, FFIType.u32], returns: FFIType.i32 },
      TranslateMessage: { args: [FFIType.ptr], returns: FFIType.i32 },
      DispatchMessageW: { args: [FFIType.ptr], returns: FFIType.i64 },
      PostMessageW: { args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.i64], returns: FFIType.i32 },
      SetForegroundWindow: { args: [FFIType.ptr], returns: FFIType.i32 },
      GetCursorPos: { args: [FFIType.ptr], returns: FFIType.i32 },
      CreatePopupMenu: { args: [], returns: FFIType.ptr },
      AppendMenuW: { args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.ptr], returns: FFIType.i32 },
      TrackPopupMenu: {
        args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.i32, FFIType.ptr, FFIType.ptr],
        returns: FFIType.u32,
      },
      DestroyMenu: { args: [FFIType.ptr], returns: FFIType.i32 },
      CreateIconFromResourceEx: {
        args: [FFIType.ptr, FFIType.u32, FFIType.i32, FFIType.u32, FFIType.i32, FFIType.i32, FFIType.u32],
        returns: FFIType.ptr,
      },
      LoadIconW: { args: [FFIType.ptr, FFIType.u64], returns: FFIType.ptr },
      DestroyIcon: { args: [FFIType.ptr], returns: FFIType.i32 },
      OpenClipboard: { args: [FFIType.ptr], returns: FFIType.i32 },
      EmptyClipboard: { args: [], returns: FFIType.i32 },
      SetClipboardData: { args: [FFIType.u32, FFIType.ptr], returns: FFIType.ptr },
      CloseClipboard: { args: [], returns: FFIType.i32 },
    })

    const shell32 = dlopen("shell32.dll", {
      Shell_NotifyIconW: { args: [FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
    })

    const kernel32 = dlopen("kernel32.dll", {
      GetModuleHandleW: { args: [FFIType.ptr], returns: FFIType.ptr },
      GlobalAlloc: { args: [FFIType.u32, FFIType.u64], returns: FFIType.ptr },
      GlobalLock: { args: [FFIType.ptr], returns: FFIType.ptr },
      GlobalUnlock: { args: [FFIType.ptr], returns: FFIType.i32 },
      GlobalFree: { args: [FFIType.ptr], returns: FFIType.ptr },
    })

    let pendingMenu = false
    let pendingReAdd = false
    let stopped = false

    const taskbarCreatedStr = toUtf16Z("TaskbarCreated")
    const taskbarCreatedMsg = user32.symbols.RegisterWindowMessageW(ptr(taskbarCreatedStr))

    // Держим сильную ссылку на callback до самого stop(), чтобы GC не освободил указатель
    const wndProc = new JSCallback(
      (hwnd: Pointer, uMsg: number, wParam: bigint, lParam: bigint): bigint => {
        if (uMsg === WM_TRAYICON) {
          const ev = Number(lParam & 0xffffn)
          if (ev === WM_RBUTTONUP || ev === WM_LBUTTONUP || ev === WM_CONTEXTMENU) {
            pendingMenu = true
          }
          return 0n
        }
        if (taskbarCreatedMsg !== 0 && uMsg === taskbarCreatedMsg) {
          pendingReAdd = true
          return 0n
        }
        if (uMsg === WM_DESTROY) {
          return 0n
        }
        return user32.symbols.DefWindowProcW(hwnd, uMsg, wParam, lParam)
      },
      {
        args: [FFIType.ptr, FFIType.u32, FFIType.u64, FFIType.i64],
        returns: FFIType.i64,
      },
    )

    if (!wndProc.ptr) {
      wndProc.close()
      return null
    }

    const hInstance = kernel32.symbols.GetModuleHandleW(null)
    const classNameBuf = toUtf16Z(`HustleLocalAgentTray_${process.pid}`)
    const windowNameBuf = toUtf16Z("Hustle Local Agent")
    const wcBuf = buildWndClassExW({
      wndProcPtr: BigInt(wndProc.ptr),
      hInstance: BigInt(hInstance ?? 0),
      classNamePtr: BigInt(ptr(classNameBuf)),
    })

    const atom = user32.symbols.RegisterClassExW(ptr(wcBuf))
    if (!atom) {
      wndProc.close()
      return null
    }

    // Невидимое top-level окно (dwStyle = 0 без WS_VISIBLE): не видно на панели задач,
    // но корректно работает с SetForegroundWindow и TrackPopupMenu.
    const hwnd = user32.symbols.CreateWindowExW(
      0,
      ptr(classNameBuf),
      ptr(windowNameBuf),
      0,
      0, 0, 0, 0,
      null, null, hInstance, null,
    )
    if (!hwnd) {
      wndProc.close()
      return null
    }

    const iconDib = buildPlayIconDib(32)
    let ownIcon = true
    let hIcon = user32.symbols.CreateIconFromResourceEx(ptr(iconDib), iconDib.byteLength, 1, 0x00030000, 32, 32, 0)
    if (!hIcon) {
      ownIcon = false
      hIcon = user32.symbols.LoadIconW(null, IDI_APPLICATION)
    }

    let activeCbSize = NOTIFYICONDATAW_SIZE_X64
    let nidBuf = buildNotifyIconDataW({
      hwnd: BigInt(hwnd),
      hIcon: BigInt(hIcon ?? 0),
      tip: `Hustle Local Agent (${formatTracksCount(getState().trackCount)})`,
      cbSize: activeCbSize,
    })

    const addTrayIcon = (): boolean => {
      if (shell32.symbols.Shell_NotifyIconW(NIM_ADD, ptr(nidBuf)) !== 0) return true
      activeCbSize = NOTIFYICONDATAW_V3_SIZE_X64
      nidBuf = buildNotifyIconDataW({
        hwnd: BigInt(hwnd),
        hIcon: BigInt(hIcon ?? 0),
        tip: `Hustle Local Agent (${formatTracksCount(getState().trackCount)})`,
        cbSize: activeCbSize,
      })
      return shell32.symbols.Shell_NotifyIconW(NIM_ADD, ptr(nidBuf)) !== 0
    }

    if (!addTrayIcon()) {
      if (ownIcon && hIcon) user32.symbols.DestroyIcon(hIcon)
      user32.symbols.DestroyWindow(hwnd)
      wndProc.close()
      return null
    }

    const msgBuf = new Uint8Array(48) // sizeof(MSG) на x64 = 48
    const msgPtr = ptr(msgBuf)
    const ptBuf = new Uint8Array(8)
    const ptView = new DataView(ptBuf.buffer)
    const ptPtr = ptr(ptBuf)

    const showPopupMenu = () => {
      const hMenu = user32.symbols.CreatePopupMenu()
      if (!hMenu) return

      const st = getState()
      const hold: Buffer[] = []
      const addItem = (flags: number, id: number, label?: string) => {
        if (label == null) {
          user32.symbols.AppendMenuW(hMenu, flags, BigInt(id), null)
        } else {
          const b = toUtf16Z(label)
          hold.push(b)
          user32.symbols.AppendMenuW(hMenu, flags, BigInt(id), ptr(b))
        }
      }

      addItem(MF_STRING | MF_GRAYED, 0, `Hustle Local Agent · ${formatTracksCount(st.trackCount)}`)
      addItem(MF_SEPARATOR, 0)
      addItem(MF_STRING, CMD_OPEN_PLAYER, "Открыть Hustle Player")
      addItem(MF_STRING, CMD_OPEN_GUI, "Панель управления (папки, BPM, токен)…")
      addItem(MF_STRING, CMD_PICK_FOLDER, "Выбрать папку с музыкой…")
      addItem(MF_STRING, CMD_RESCAN, "Пересканировать папки")
      addItem(MF_SEPARATOR, 0)
      if (st.hasToken) {
        addItem(MF_STRING, CMD_COPY_TOKEN, "Скопировать токен доступа")
      } else {
        addItem(MF_STRING, CMD_OPEN_TOKEN, "Токен доступа: выключен (настроить…)")
      }
      addItem(MF_SEPARATOR, 0)
      addItem(MF_STRING, CMD_QUIT, "Выход")

      user32.symbols.GetCursorPos(ptPtr)
      const x = ptView.getInt32(0, true)
      const y = ptView.getInt32(4, true)

      user32.symbols.SetForegroundWindow(hwnd)
      const cmd = user32.symbols.TrackPopupMenu(
        hMenu,
        TPM_RIGHTBUTTON | TPM_NONOTIFY | TPM_RETURNCMD,
        x, y, 0, hwnd, null,
      )
      // Обязательно по KB135788, чтобы меню закрывалось при клике мимо
      user32.symbols.PostMessageW(hwnd, WM_NULL, 0n, 0n)
      user32.symbols.DestroyMenu(hMenu)
      hold.length = 0

      if (cmd === CMD_OPEN_PLAYER) onAction("open-player")
      else if (cmd === CMD_OPEN_GUI) onAction("open-gui")
      else if (cmd === CMD_PICK_FOLDER) onAction("pick-folder")
      else if (cmd === CMD_RESCAN) onAction("rescan")
      else if (cmd === CMD_COPY_TOKEN) onAction("copy-token")
      else if (cmd === CMD_OPEN_TOKEN) onAction("open-token-settings")
      else if (cmd === CMD_QUIT) onAction("quit")
    }

    const timer = setInterval(() => {
      if (stopped) return
      let drained = 0
      while (drained < 64 && user32.symbols.PeekMessageW(msgPtr, null, 0, 0, PM_REMOVE) !== 0) {
        drained++
        user32.symbols.TranslateMessage(msgPtr)
        user32.symbols.DispatchMessageW(msgPtr)
      }
      if (pendingReAdd) {
        pendingReAdd = false
        addTrayIcon()
      }
      if (pendingMenu) {
        pendingMenu = false
        showPopupMenu()
      }
    }, 40)

    const copyText = (text: string): boolean => {
      try {
        const bytes = toUtf16Z(text)
        const hMem = kernel32.symbols.GlobalAlloc(GMEM_MOVEABLE, BigInt(bytes.byteLength))
        if (!hMem) return false
        const locked = kernel32.symbols.GlobalLock(hMem)
        if (!locked) {
          kernel32.symbols.GlobalFree(hMem)
          return false
        }
        new Uint8Array(toArrayBuffer(locked, 0, bytes.byteLength)).set(bytes)
        kernel32.symbols.GlobalUnlock(hMem)

        if (!user32.symbols.OpenClipboard(hwnd)) {
          kernel32.symbols.GlobalFree(hMem)
          return false
        }
        user32.symbols.EmptyClipboard()
        const placed = user32.symbols.SetClipboardData(CF_UNICODETEXT, hMem)
        user32.symbols.CloseClipboard()
        if (!placed) {
          kernel32.symbols.GlobalFree(hMem)
          return false
        }
        return true
      } catch {
        return false
      }
    }

    const updateTip = (trackCount: number) => {
      if (stopped) return
      nidBuf = buildNotifyIconDataW({
        hwnd: BigInt(hwnd),
        hIcon: BigInt(hIcon ?? 0),
        tip: `Hustle Local Agent (${formatTracksCount(trackCount)})`,
        cbSize: activeCbSize,
      })
      shell32.symbols.Shell_NotifyIconW(NIM_MODIFY, ptr(nidBuf))
    }

    const keepAlive = [wndProc, classNameBuf, windowNameBuf, wcBuf, taskbarCreatedStr, iconDib]

    const stop = () => {
      if (stopped) return
      stopped = true
      clearInterval(timer)
      try { shell32.symbols.Shell_NotifyIconW(NIM_DELETE, ptr(nidBuf)) } catch { /* ignore */ }
      try { if (ownIcon && hIcon) user32.symbols.DestroyIcon(hIcon) } catch { /* ignore */ }
      try { user32.symbols.DestroyWindow(hwnd) } catch { /* ignore */ }
      try { wndProc.close() } catch { /* ignore */ }
      keepAlive.length = 0
    }

    return { updateTip, copyText, stop }
  } catch {
    return null
  }
}
