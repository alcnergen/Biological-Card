import Foundation

struct APIError: LocalizedError {
    let message: String
    let status: Int
    var errorDescription: String? { message }
    var isUnauthorized: Bool { status == 401 }
}

struct SessionUser: Codable, Equatable {
    let name: String
    let email: String?
}

struct AuthResponse: Decodable {
    let token: String
    let user: SessionUser
}

struct DeviceStatus: Decodable {
    struct Health: Decodable {
        let totalDays: Int
        let from: String?
        let to: String?
    }
    let user: SessionUser
    let health: Health
    let panel: String
}

struct IngestResponse: Decodable {
    let ok: Bool
    let days: Int
    let records: Int
}

/// Bir saatin özeti (enerji bankası için)
struct HourPayload: Encodable {
    let h: Int
    var hr: Double?
    var hrMin: Double?
    var steps: Double?
    var energy: Double?
}

/// Sunucuya gönderilen günlük özet. Boş alanlar JSON'a yazılmaz.
struct DayPayload: Encodable {
    let date: String
    var resting_hr: Double?
    var hrv: Double?
    var vo2max: Double?
    var hr: Double?
    var steps: Double?
    var active_energy: Double?
    var sleep_min: Double?
    var deep_min: Double?
    var rem_min: Double?
    var awake_min: Double?
    var spo2: Double?
    var spo2_min: Double?
    var respiratory_rate: Double?
    var systolic: Double?
    var diastolic: Double?
    var afib_events: Double?
    var low_hr_events: Double?
    var high_hr_events: Double?
    var hypertension_events: Double?
    var bp_readings: [BPReadingPayload]?
    var wake: String?
    var bed: String?
    var hours: [HourPayload]?
}

/// Tek tansiyon ölçümü: yerel saat ("07:20"), büyük ve küçük tansiyon
struct BPReadingPayload: Encodable {
    let time: String
    let sys: Double
    let dia: Double
}

struct SyncPayload: Encodable {
    struct Device: Encodable {
        let platform = "ios"
        let name: String
        let model: String
        let appVersion: String
    }
    struct Profile: Encodable {
        let birthDate: String?
        let sex: String?
    }
    let source: String
    let device: Device
    let profile: Profile
    let permissions: [String]
    let days: [DayPayload]
}

/// Biyokart sunucusunun cihaz uçları: giriş, kodla eşleşme, durum ve veri gönderimi.
struct APIClient {
    let baseURL: URL

    func login(email: String, password: String, device: SyncPayload.Device) async throws -> AuthResponse {
        try await send("/api/device/login", method: "POST", body: [
            "email": email, "password": password, "platform": "ios",
            "deviceName": device.name, "appVersion": device.appVersion,
        ])
    }

    func pair(code: String, device: SyncPayload.Device) async throws -> AuthResponse {
        try await send("/api/device/pair", method: "POST", body: [
            "code": code, "platform": "ios", "deviceName": device.name, "appVersion": device.appVersion,
        ])
    }

    /// Hiçbir şey sormadan hesap oluşturur; kullanıcı yalnızca paylaşım onayını verir
    func register(device: SyncPayload.Device) async throws -> AuthResponse {
        try await send("/api/device/register", method: "POST", body: [
            "platform": "ios", "deviceName": device.name, "appVersion": device.appVersion,
        ])
    }

    /// Paneldeki QR kodun içindeki tek kullanımlık anahtarla eşleş
    func pair(linkToken: String, device: SyncPayload.Device) async throws -> AuthResponse {
        try await send("/api/device/pair", method: "POST", body: [
            "token": linkToken, "platform": "ios", "deviceName": device.name, "appVersion": device.appVersion,
        ])
    }

    /// Panele şifresiz geçiş için 5 dakikalık giriş bağlantısı
    /// - Parameter to: panelde açılacak sekme (saglik, beslenme, kartlar)
    func webLogin(token: String, to: String? = nil) async throws -> URL {
        let res: [String: String] = try await send("/api/device/web-login", method: "POST", body: to.map { ["to": $0] }, token: token)
        guard let s = res["url"], let url = URL(string: s) else { throw APIError(message: String(localized: "Panel bağlantısı alınamadı."), status: 0) }
        return url
    }

    func status(token: String) async throws -> DeviceStatus {
        try await send("/api/device/me", method: "GET", body: nil, token: token)
    }

    func disconnect(token: String) async throws {
        let _: [String: Bool] = try await send("/api/device/me", method: "DELETE", body: nil, token: token)
    }

    func upload(_ payload: SyncPayload, token: String) async throws -> IngestResponse {
        try await send("/api/ingest", method: "POST", encodable: payload, token: token)
    }

    // MARK: -

    private func send<T: Decodable>(_ path: String, method: String, body: [String: String]? = nil, token: String? = nil) async throws -> T {
        try await send(path, method: method, encodable: body, token: token)
    }

    private func send<T: Decodable, B: Encodable>(_ path: String, method: String, encodable: B?, token: String?) async throws -> T {
        let data = try await raw(path, method: method, body: try encodable.map { try JSONEncoder().encode($0) }, token: token)
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// Uygulamanın görüntülendiği dil: "tr" ya da "en" (diğer bütün diller İngilizce)
    static var appLanguage: String {
        Bundle.main.preferredLocalizations.first?.hasPrefix("tr") == true ? "tr" : "en"
    }

    private func raw(_ path: String, method: String, body: Data? = nil, token: String?) async throws -> Data {
        guard let url = URL(string: path, relativeTo: baseURL) else { throw APIError(message: String(localized: "Sunucu adresi geçersiz."), status: 0) }
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        // Sunucu hata mesajlarını, bulguları ve önerileri uygulamanın dilinde döndürür
        request.setValue(Self.appLanguage, forHTTPHeaderField: "X-Biyokart-Lang")
        request.setValue(TimeZone.current.identifier, forHTTPHeaderField: "X-Biyokart-TZ")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await URLSession.shared.data(for: request)
        } catch {
            throw APIError(message: String(localized: "Sunucuya ulaşılamadı. İnternet bağlantını kontrol et."), status: 0)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let message = (try? JSONDecoder().decode([String: String].self, from: data))?["error"] ?? String(localized: "Beklenmeyen bir hata oluştu (\(status)).")
            throw APIError(message: message, status: status)
        }
        return data
    }

    // MARK: - Uygulama içi ekranlar

    func summary(token: String) async throws -> Summary {
        try await send("/api/device/summary", method: "GET", body: nil, token: token)
    }

    /// Ritim takibi: belirti kaydı (zaman şimdi; nabızla eşleşme sunucuda yapılır)
    func logSymptom(type: String, note: String, ecg: Bool, token: String) async throws -> SymptomResponse {
        struct Body: Encodable { let type: String; let note: String; let ecg: Bool; let at: String }
        let at = ISO8601DateFormatter().string(from: Date())
        return try await send("/api/device/rhythm/symptoms", method: "POST", encodable: Body(type: type, note: note, ecg: ecg, at: at), token: token)
    }

    /// Elle tansiyon ölçümü (zaman şimdi)
    func logBP(sys: Int, dia: Int, pulse: Int?, token: String) async throws {
        struct Body: Encodable { let sys: Int; let dia: Int; let pulse: Int?; let at: String }
        let body = Body(sys: sys, dia: dia, pulse: pulse, at: ISO8601DateFormatter().string(from: Date()))
        _ = try await raw("/api/device/bp/readings", method: "POST", body: try JSONEncoder().encode(body), token: token)
    }

    /// 7 günlük ev ölçümünü başlatır
    func startBPProgram(token: String) async throws {
        _ = try await raw("/api/device/bp/program", method: "POST", token: token)
    }

    func cards(token: String) async throws -> [CardMeta] {
        let res: Dashboard = try await send("/api/device/dashboard", method: "GET", body: nil, token: token)
        return res.cards
    }

    func cardSVG(id: String, token: String) async throws -> String {
        let data = try await raw("/api/device/cards/\(id)/svg", method: "GET", token: token)
        return String(decoding: data, as: UTF8.self)
    }

    func deleteCard(id: String, token: String) async throws {
        _ = try await raw("/api/device/cards/\(id)", method: "DELETE", token: token)
    }

    /// Hesaptaki saat verisinden kart üretimini başlatır
    func startJob(type: String, theme: String, token: String) async throws -> JobView {
        try await send("/api/device/jobs?type=\(type)&theme=\(theme)", method: "POST", encodable: ["account": true], token: token)
    }

    func job(id: String, token: String) async throws -> JobView {
        try await send("/api/device/jobs/\(id)", method: "GET", body: nil, token: token)
    }

    func regenerate(id: String, token: String) async throws -> JobView {
        try await send("/api/device/jobs/\(id)/regenerate", method: "POST", encodable: [String: String](), token: token)
    }

    func save(jobId: String, token: String) async throws -> CardMeta {
        let res: SaveResponse = try await send("/api/device/jobs/\(jobId)/save", method: "POST", encodable: [String: String](), token: token)
        return res.card
    }
}
