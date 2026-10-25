import Foundation
import Security
import UIKit

/// Cihaz anahtarı Keychain'de, diğer ayarlar UserDefaults'ta tutulur.
enum Session {
    private static let service = "app.biyokart.ios"
    private static let account = "device-token"
    private static let defaults = UserDefaults.standard

    static var token: String? {
        get {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
                kSecReturnData as String: true,
            ]
            var item: CFTypeRef?
            guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
            return String(data: data, encoding: .utf8)
        }
        set {
            let query: [String: Any] = [
                kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: service,
                kSecAttrAccount as String: account,
            ]
            SecItemDelete(query as CFDictionary)
            guard let newValue, let data = newValue.data(using: .utf8) else { return }
            var add = query
            add[kSecValueData as String] = data
            // Arka planda eşitleme kilitli ekranda da çalışabilsin
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(add as CFDictionary, nil)
        }
    }

    static var serverURL: URL {
        get {
            if let s = defaults.string(forKey: "serverURL"), let url = URL(string: s) { return url }
            let fallback = Bundle.main.object(forInfoDictionaryKey: "BiyokartServerURL") as? String ?? "https://biyokart.app"
            return URL(string: fallback)!
        }
        set { defaults.set(newValue.absoluteString, forKey: "serverURL") }
    }

    static var user: SessionUser? {
        get { defaults.data(forKey: "user").flatMap { try? JSONDecoder().decode(SessionUser.self, from: $0) } }
        set { defaults.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: "user") }
    }

    static var lastSyncAt: Date? {
        get { defaults.object(forKey: "lastSyncAt") as? Date }
        set { defaults.set(newValue, forKey: "lastSyncAt") }
    }

    /// Bir sonraki eşitlemenin başlayacağı gün (son birkaç gün her seferinde yeniden gönderilir)
    static var syncedThrough: Date? {
        get { defaults.object(forKey: "syncedThrough") as? Date }
        set { defaults.set(newValue, forKey: "syncedThrough") }
    }

    @MainActor
    static var device: SyncPayload.Device {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        var size = utsname()
        uname(&size)
        let model = withUnsafePointer(to: &size.machine) { $0.withMemoryRebound(to: CChar.self, capacity: 1) { String(cString: $0) } }
        return SyncPayload.Device(name: UIDevice.current.name, model: model, appVersion: version)
    }

    static func clear() {
        token = nil
        user = nil
        lastSyncAt = nil
        syncedThrough = nil
    }
}
