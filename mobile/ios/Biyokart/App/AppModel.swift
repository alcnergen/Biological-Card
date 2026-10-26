import Foundation
import SwiftUI
import UIKit

/// Uygulamanın durumu: bağlantı, izin ve eşitleme.
@MainActor
final class AppModel: ObservableObject {
    enum Phase { case onboarding, permissions, ready }

    @Published var phase: Phase = .onboarding
    @Published var user: SessionUser? = Session.user
    @Published var serverText: String = Session.serverURL.absoluteString
    @Published var isWorking = false
    @Published var isSyncing = false
    @Published var lastSyncAt: Date? = Session.lastSyncAt
    @Published var totalDays: Int?
    @Published var panelURL: URL?
    @Published var lastResult: String?
    @Published var error: String?

    init() {
        if Session.token != nil {
            phase = .ready
            Task {
                if await HealthKitService.shared.needsAuthorizationPrompt() { phase = .permissions }
            }
        }
    }

    private var api: APIClient { APIClient(baseURL: Session.serverURL) }

    private func applyServer() -> Bool {
        var text = serverText.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.lowercased().hasPrefix("http") { text = "https://" + text }
        guard let url = URL(string: text), url.host != nil else {
            error = String(localized: "Sunucu adresi geçersiz. Panel › Cihazlar'daki adresi gir.")
            return false
        }
        Session.serverURL = url
        serverText = url.absoluteString
        return true
    }

    /// Tek dokunuş: hesap yoksa sessizce oluştur, ardından Apple'ın sağlık verisi paylaşım onayını göster
    func shareTapped() async {
        error = nil
        if Session.token == nil {
            guard applyServer() else { return }
            isWorking = true
            do {
                let auth = try await api.register(device: Session.device)
                Session.token = auth.token
                Session.user = auth.user
                user = auth.user
            } catch {
                isWorking = false
                self.error = error.localizedDescription
                return
            }
            isWorking = false
        }
        await grantHealthAccess()
    }

    /// Paneldeki QR kod ya da bağlantı: biyokart://bagla?t=…&s=… veya https://alan/bagla?t=…
    func handle(url: URL) async {
        guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
              comps.host == "bagla" || comps.path.hasPrefix("/bagla"),
              let token = comps.queryItems?.first(where: { $0.name == "t" })?.value else { return }
        if let s = comps.queryItems?.first(where: { $0.name == "s" })?.value { serverText = s }
        else if url.scheme == "https", let host = url.host { serverText = "https://\(host)" }
        guard applyServer() else { return }
        isWorking = true
        error = nil
        do {
            let auth = try await api.pair(linkToken: token, device: Session.device)
            // Telefon başka bir hesaba bağlıysa o bağlantı bırakılır (veriler o hesapta kalır)
            if let old = Session.token { try? await api.disconnect(token: old) }
            Session.clear()
            Session.token = auth.token
            Session.user = auth.user
            user = auth.user
            isWorking = false
            // Bağlantıdan gelindiyse doğrudan paylaşım onayını göster
            await grantHealthAccess()
        } catch {
            isWorking = false
            self.error = error.localizedDescription
            phase = Session.token == nil ? .onboarding : phase
        }
    }

    /// Kartları şifre sormadan panelde aç
    func openPanel(to tab: String? = nil) async {
        guard let token = Session.token else { return }
        do {
            let url = try await api.webLogin(token: token, to: tab)
            await UIApplication.shared.open(url)
        } catch {
            self.error = error.localizedDescription
        }
    }

    func connect(code: String) async {
        guard applyServer() else { return }
        await authenticate { try await self.api.pair(code: code.filter(\.isNumber), device: Session.device) }
    }

    func connect(email: String, password: String) async {
        guard applyServer() else { return }
        await authenticate { try await self.api.login(email: email, password: password, device: Session.device) }
    }

    private func authenticate(_ call: @escaping () async throws -> AuthResponse) async {
        isWorking = true
        error = nil
        defer { isWorking = false }
        do {
            let auth = try await call()
            Session.token = auth.token
            Session.user = auth.user
            user = auth.user
            phase = .permissions
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Sağlık izinlerini ister, ardından ilk eşitlemeyi yapar
    func grantHealthAccess() async {
        isWorking = true
        error = nil
        defer { isWorking = false }
        do {
            try await HealthKitService.shared.requestAuthorization()
            BackgroundSync.shared.start()
            phase = .ready
            await syncNow()
        } catch {
            self.error = String(localized: "Sağlık izni alınamadı: \(error.localizedDescription)")
        }
    }

    func syncNow() async {
        guard !isSyncing else { return }
        isSyncing = true
        error = nil
        defer { isSyncing = false }
        do {
            if let r = try await SyncEngine.shared.sync(force: true) {
                lastResult = r.days > 0 ? String(localized: "\(r.days) günlük veri gönderildi.") : String(localized: "Gönderilecek yeni veri yok. Sağlık izinlerini kontrol et.")
            }
            lastSyncAt = Session.lastSyncAt
            await refreshStatus()
        } catch let e as APIError where e.isUnauthorized {
            signOutLocally(message: String(localized: "Bu cihazın bağlantısı panelden kaldırılmış. Yeniden bağlan."))
        } catch {
            self.error = error.localizedDescription
        }
    }

    func refreshStatus() async {
        guard let token = Session.token else { return }
        do {
            let s = try await api.status(token: token)
            user = s.user
            Session.user = s.user
            totalDays = s.health.totalDays
            panelURL = URL(string: s.panel)
        } catch let e as APIError where e.isUnauthorized {
            signOutLocally(message: String(localized: "Bu cihazın bağlantısı panelden kaldırılmış. Yeniden bağlan."))
        } catch {
            // Çevrimdışıyken sessiz kal
        }
    }

    /// Bağlantıyı kes: anahtar sunucuda iptal edilir, gönderilmiş veriler hesapta kalır
    func disconnect() async {
        if let token = Session.token { try? await api.disconnect(token: token) }
        signOutLocally(message: nil)
    }

    private func signOutLocally(message: String?) {
        BackgroundSync.shared.stop()
        Session.clear()
        user = nil
        lastSyncAt = nil
        totalDays = nil
        phase = .onboarding
        error = message
    }
}
