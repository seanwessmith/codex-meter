import AppKit
import Foundation

struct AllowanceWindow: Decodable {
    let Used: Double
    let Minutes: Int
    let Reset: Int64
}
struct Allowances: Decodable {
    let Primary: AllowanceWindow?
    let Secondary: AllowanceWindow?
}
struct MeterStatus: Decodable {
    let Active: Int
    let Workers: Int
    let Groups: Int
    let Errors: Int
    let Limits: Allowances
}

final class MeterApp: NSObject, NSApplicationDelegate, NSMenuDelegate {
    private let base = URL(string: "http://127.0.0.1:7331")!
    private let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let menu = NSMenu()
    private let activity = NSMenuItem(title: "Connecting to Codex Meter…", action: nil, keyEquivalent: "")
    private let primary = NSMenuItem(title: "Primary allowance: not reported", action: nil, keyEquivalent: "")
    private let secondary = NSMenuItem(title: "Secondary allowance: not reported", action: nil, keyEquivalent: "")
    private let warning = NSMenuItem(title: "", action: nil, keyEquivalent: "")
    private var timer: Timer?
    private var fetching = false
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 3
        config.timeoutIntervalForResource = 5
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: config)
    }()

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.accessory)
        status.button?.title = "Codex …"
        status.button?.setAccessibilityLabel("Codex Meter, connecting")
        menu.autoenablesItems = false
        menu.delegate = self
        let dashboard = NSMenuItem(title: "Open dashboard", action: #selector(openDashboard), keyEquivalent: "")
        dashboard.target = self
        menu.addItem(dashboard)
        menu.addItem(.separator())
        for item in [activity, primary, secondary, warning] {
            item.isEnabled = false
            menu.addItem(item)
        }
        warning.isHidden = true
        status.menu = menu
        refresh()
        let t = Timer(timeInterval: 5, repeats: true) { [weak self] _ in self?.refresh() }
        t.tolerance = 1
        RunLoop.main.add(t, forMode: .common)
        timer = t
    }

    func menuWillOpen(_ menu: NSMenu) { refresh() }

    @objc private func openDashboard() {
        NSWorkspace.shared.open(base)
    }

    private func allowance(_ name: String, _ window: AllowanceWindow?) -> String {
        guard let window = window else { return "\(name): not reported" }
        let label = window.Minutes > 0 && window.Minutes % 60 == 0 ? "\(window.Minutes / 60)h" : "\(window.Minutes)m"
        let expired = window.Reset > 0 && Date().timeIntervalSince1970 >= Double(window.Reset)
        let used = String(format: "%.0f%% used", window.Used)
        return "\(name) (\(label)): \(used)\(expired ? " · stale" : "")"
    }

    private func refresh() {
        guard !fetching else { return }
        fetching = true
        session.dataTask(with: base.appendingPathComponent("api/menu")) { [weak self] data, response, _ in
            let value: MeterStatus?
            if let http = response as? HTTPURLResponse, http.statusCode == 200, let data = data {
                value = try? JSONDecoder().decode(MeterStatus.self, from: data)
            } else {
                value = nil
            }
            DispatchQueue.main.async { [weak self] in
                guard let self = self else { return }
                self.fetching = false
                self.update(value)
            }
        }.resume()
    }

    private func update(_ value: MeterStatus?) {
        guard let value = value else {
            status.button?.title = "Codex —"
            status.button?.setAccessibilityLabel("Codex Meter, unavailable")
            activity.title = "Server unavailable or indexing"
            primary.title = "Primary allowance: unavailable"
            secondary.title = "Secondary allowance: unavailable"
            warning.isHidden = true
            return
        }
        status.button?.title = "Codex \(value.Active)"
        status.button?.setAccessibilityLabel("Codex Meter, \(value.Active) active agents")
        activity.title = "\(value.Active) active · \(value.Workers) workers · \(value.Groups) sessions"
        primary.title = allowance("Primary", value.Limits.Primary)
        secondary.title = allowance("Secondary", value.Limits.Secondary)
        warning.title = "Session scan issues: \(value.Errors)"
        warning.isHidden = value.Errors == 0
    }
}

let app = NSApplication.shared
let delegate = MeterApp()
app.delegate = delegate
app.run()
