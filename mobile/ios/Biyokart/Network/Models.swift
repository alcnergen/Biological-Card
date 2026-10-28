import Foundation

/// Hesaptaki birleşik veriden canlı hesaplanan özet ("Bugün" ekranı)
struct Summary: Decodable {
    struct Period: Decodable { let from: String; let to: String; let days: Int }
    struct Profile: Decodable { let age: Double; let sexLabel: String; let ageKnown: Bool }
    struct Factor: Decodable, Identifiable { let key: String; let label: String; let years: Double; var id: String { key } }
    struct BioAge: Decodable { let value: Double; let delta: Double; let method: String?; let methodLabel: String?; let factors: [Factor] }
    struct Energy: Decodable {
        struct Status: Decodable { let key: String; let label: String }
        struct Point: Decodable { let t: Double; let level: Double }
        let level: Double
        let start: Double
        let isToday: Bool
        let status: Status
        let wakeAt: String
        let forecast: Double?
        let advice: String
        let timeline: [Point]
    }
    struct Finding: Decodable, Identifiable { let id: String; let severity: String; let area: String; let title: String; let detail: String }
    struct Metrics: Decodable { let rhr: Double?; let hrv: Double?; let vo2: Double?; let sleepH: Double?; let steps: Double? }
    struct Trend: Decodable { let rhr: Double?; let hrv: Double?; let bio: Double? }
    struct Recovery: Decodable { let score: Int; let label: String }
    struct Sleep: Decodable { let score: Int; let avgH: Double? }
    struct Heart: Decodable { let level: String? }
    /// Ritim takibi (bradikardi): yalnızca kullanılıyorsa ya da dikkat gerektiren bir şey varsa gelir
    struct Rhythm: Decodable {
        struct Top: Decodable { let title: String; let level: String }
        struct SymptomType: Decodable, Identifiable, Hashable { let key: String; let label: String; var id: String { key } }
        let level: String
        let status: String
        let threshold: Int
        let top: Top?
        let rhr30: Int?
        let awakeMin14: Int?
        let symptoms90: Int
        let symptomTypes: [SymptomType]
    }

    let empty: Bool
    let message: String?
    let source: String?
    let period: Period?
    let profile: Profile?
    let bioAge: BioAge?
    let metrics: Metrics?
    let trend: Trend?
    let recovery: Recovery?
    let sleep: Sleep?
    let heart: Heart?
    let insights: [String]?
    let findings: [Finding]?
    let energy: Energy?
    let rhythm: Rhythm?
    let bp: BP?

    /// Tansiyon: saat ölçmez; manşetli aletle yapılan ölçümler ve 7 günlük ev ölçümü
    struct BP: Decodable {
        struct Top: Decodable { let title: String; let level: String }
        struct Last: Decodable { let sys: Int; let dia: Int; let date: String }
        struct Program: Decodable {
            struct Today: Decodable { let morning: Int; let evening: Int }
            struct Result: Decodable { let sys: Int; let dia: Int; let `class`: String; let final: Bool }
            let day: Int
            let days: Int
            let complete: Bool
            let startDate: String
            let endDate: String
            let today: Today?
            let result: Result?
        }
        let level: String
        let status: String
        let top: Top?
        let last: Last?
        let program: Program?
        let htnEvents: Int
    }
}

/// Belirti kaydının cevabı: o saatteki nabızla eşleşme
struct SymptomResponse: Decodable {
    struct Symptom: Decodable {
        struct HR: Decodable { let min: Int? }
        let label: String
        let match: String
        let hr: HR
    }
    let symptom: Symptom
}

struct CardMeta: Decodable, Identifiable, Hashable {
    let id: String
    let createdAt: String
    let type: String
    let typeLabel: String
    let title: String
    let headline: String?
    let source: String?

    var date: Date? { ISO8601DateFormatter.withFraction.date(from: createdAt) }
}

struct Dashboard: Decodable { let cards: [CardMeta] }
struct SaveResponse: Decodable { let card: CardMeta }

struct JobView: Decodable, Equatable {
    struct Stage: Decodable, Equatable { let label: String; let state: String }
    struct Result: Decodable, Equatable {
        struct Analysis: Decodable, Equatable { let insights: [String] }
        let type: String
        let typeLabel: String
        let title: String
        let headline: String?
        let svg: String
        let analysis: Analysis
    }
    let id: String
    let status: String
    let error: String?
    let progress: Int
    let etaMs: Int
    let stages: [Stage]
    let result: Result?
    let savedCardId: String?
}

extension ISO8601DateFormatter {
    static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}

/// Kart türleri (sunucudaki türlerle aynı)
enum CardKind: String, CaseIterable, Identifiable {
    case age, heart, sleep, recovery
    var id: String { rawValue }
    var title: String {
        switch self {
        case .age: return String(localized: "Biyolojik yaş")
        case .heart: return String(localized: "Kalp sağlığı")
        case .sleep: return String(localized: "Uyku")
        case .recovery: return String(localized: "Toparlanma")
        }
    }
    var subtitle: String {
        switch self {
        case .age: return String(localized: "VO₂ maks, nabız, HRV ve uykudan tek sayı")
        case .heart: return String(localized: "Dinlenik nabız ve HRV trendi")
        case .sleep: return String(localized: "Evreler, süre ve uyku skoru")
        case .recovery: return String(localized: "Bugün yüklenmeli mi, dinlenmeli mi?")
        }
    }
    var symbol: String {
        switch self {
        case .age: return "clock.fill"
        case .heart: return "heart.fill"
        case .sleep: return "moon.fill"
        case .recovery: return "bolt.fill"
        }
    }
}
