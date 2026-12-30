import Cocoa

// Нативный агент для верхнего menu bar macOS (LSUIElement = true: без окна Terminal и без иконки в Dock).
// Запускает рядом лежащий бинарник downbeat-deck-core и управляет им через HTTP API.

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private var statusItem: NSStatusItem!
    private var statusTitleItem: NSMenuItem!
    private var tokenItem: NSMenuItem!
    private var coreProcess: Process?
    private let port = ProcessInfo.processInfo.environment["PORT"] ?? "4123"
    private let playerUrl = "https://webring.github.io/hustle-music/local"
    private var baseUrl: String { "http://127.0.0.1:\(port)" }

    func applicationDidFinishLaunching(_ notification: Notification) {
        startCoreAgent()
        setupStatusBar()
    }

    func applicationWillTerminate(_ notification: Notification) {
        stopCoreAgent()
    }

    private func readActiveToken() -> String? {
        if let env = ProcessInfo.processInfo.environment["HUSTLE_TOKEN"], !env.isEmpty {
            return env
        }
        let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        let candidates = ["downbeat-deck/config.json", "hustle-local-agent/config.json"]
        for rel in candidates {
            if let cfgUrl = appSupport?.appendingPathComponent(rel),
               let data = try? Data(contentsOf: cfgUrl),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let token = json["token"] as? String,
               !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                return token.trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        return nil
    }

    private func guiUrl(hash: String = "") -> URL? {
        if let token = readActiveToken(),
           let encoded = token.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) {
            return URL(string: "\(baseUrl)/?token=\(encoded)\(hash)")
        }
        return URL(string: "\(baseUrl)/\(hash)")
    }

    private func setupStatusBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let button = statusItem.button {
            if let img = NSImage(systemSymbolName: "play.circle.fill", accessibilityDescription: "Downbeat Deck") {
                img.isTemplate = true
                button.image = img
            } else {
                button.title = "▶"
            }
            button.toolTip = "Downbeat Deck"
        }

        let menu = NSMenu()
        menu.delegate = self

        statusTitleItem = NSMenuItem(title: "Downbeat Deck", action: nil, keyEquivalent: "")
        statusTitleItem.isEnabled = false
        menu.addItem(statusTitleItem)
        menu.addItem(NSMenuItem.separator())

        let openPlayerItem = NSMenuItem(title: "Открыть Downbeat Player", action: #selector(openPlayer), keyEquivalent: "")
        openPlayerItem.target = self
        menu.addItem(openPlayerItem)

        let openGuiItem = NSMenuItem(title: "Панель управления (папки, BPM, токен)…", action: #selector(openGui), keyEquivalent: "")
        openGuiItem.target = self
        menu.addItem(openGuiItem)

        let pickFolderItem = NSMenuItem(title: "Выбрать папку с музыкой…", action: #selector(pickFolder), keyEquivalent: "")
        pickFolderItem.target = self
        menu.addItem(pickFolderItem)

        let rescanItem = NSMenuItem(title: "Пересканировать папки", action: #selector(rescan), keyEquivalent: "r")
        rescanItem.target = self
        menu.addItem(rescanItem)

        menu.addItem(NSMenuItem.separator())

        tokenItem = NSMenuItem(title: "Токен доступа: выключен (настроить…)", action: #selector(handleTokenItem), keyEquivalent: "")
        tokenItem.target = self
        menu.addItem(tokenItem)

        menu.addItem(NSMenuItem.separator())

        let quitItem = NSMenuItem(title: "Выход", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    func menuWillOpen(_ menu: NSMenu) {
        tokenItem.title = readActiveToken() != nil
            ? "Скопировать токен доступа"
            : "Токен доступа: выключен (настроить…)"
        refreshHealth()
    }

    private func startCoreAgent() {
        guard let execDir = Bundle.main.executableURL?.deletingLastPathComponent() else { return }
        let coreUrl = execDir.appendingPathComponent("downbeat-deck-core")
        let proc = Process()
        proc.executableURL = coreUrl
        proc.arguments = ["--no-open", "--no-tray", "--port", port]
        proc.standardOutput = FileHandle.nullDevice
        proc.standardError = FileHandle.nullDevice
        proc.terminationHandler = { _ in
            DispatchQueue.main.async {
                NSApplication.shared.terminate(nil)
            }
        }
        do {
            try proc.run()
            coreProcess = proc
        } catch {
            let alert = NSAlert()
            alert.messageText = "Не удалось запустить Downbeat Deck"
            alert.informativeText = error.localizedDescription
            alert.runModal()
            NSApplication.shared.terminate(nil)
        }
    }

    private func stopCoreAgent() {
        if let proc = coreProcess, proc.isRunning {
            proc.terminationHandler = nil
            proc.terminate()
        }
        coreProcess = nil
    }

    private func refreshHealth() {
        guard let url = URL(string: "\(baseUrl)/api/health") else { return }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            guard let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let count = json["trackCount"] as? Int else { return }
            DispatchQueue.main.async {
                self.statusTitleItem.title = "Downbeat Deck · \(count) треков"
            }
        }.resume()
    }

    private func postApi(_ path: String) {
        guard let url = URL(string: "\(baseUrl)\(path)") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        if let token = readActiveToken() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        URLSession.shared.dataTask(with: req) { _, _, _ in
            self.refreshHealth()
        }.resume()
    }

    @objc private func openPlayer() {
        if let url = URL(string: playerUrl) { NSWorkspace.shared.open(url) }
    }

    @objc private func openGui() {
        if let url = guiUrl() { NSWorkspace.shared.open(url) }
    }

    @objc private func handleTokenItem() {
        if let token = readActiveToken() {
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(token, forType: .string)
        } else if let url = guiUrl(hash: "#token") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func pickFolder() {
        postApi("/api/pick-folder")
    }

    @objc private func rescan() {
        postApi("/api/rescan")
    }

    @objc private func quitApp() {
        stopCoreAgent()
        NSApplication.shared.terminate(nil)
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
