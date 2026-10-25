import Foundation

/// HealthKit'ten günlük özetleri toplayıp Biyokart'a gönderir.
/// İlk eşitlemede son 6 ay, sonrakilerde son eşitlemeden bu yana (son 3 gün dahil) gönderilir.
actor SyncEngine {
    static let shared = SyncEngine()

    struct Result {
        let days: Int
        let records: Int
    }

    enum SyncError: LocalizedError {
        case notConnected, healthUnavailable
        var errorDescription: String? {
            switch self {
            case .notConnected: return "Biyokart hesabına bağlı değilsin."
            case .healthUnavailable: return "Bu cihazda Apple Sağlık kullanılamıyor."
            }
        }
    }

    private let health = HealthKitService.shared
    private var running = false
    static let historyDays = 180

    /// - Parameter force: false ise son 15 dakikada eşitleme yapıldıysa atlanır (arka plan tetiklemeleri için)
    @discardableResult
    func sync(force: Bool = true) async throws -> Result? {
        guard let token = Session.token else { throw SyncError.notConnected }
        guard health.isAvailable else { throw SyncError.healthUnavailable }
        if !force, let last = Session.lastSyncAt, Date().timeIntervalSince(last) < 15 * 60 { return nil }
        guard !running else { return nil }
        running = true
        defer { running = false }

        let calendar = Calendar.current
        let end = Date()
        let earliest = calendar.date(byAdding: .day, value: -Self.historyDays, to: calendar.startOfDay(for: end))!
        var start = earliest
        if let through = Session.syncedThrough {
            start = max(earliest, calendar.date(byAdding: .day, value: -3, to: calendar.startOfDay(for: through))!)
        }

        var byKey: [String: [String: Double]] = [:]
        var withData = Set<String>()
        for metric in HealthKitService.metrics {
            let values = try await health.daily(metric, from: start, to: end)
            if !values.isEmpty { withData.insert(metric.key) }
            byKey[metric.key] = values
        }
        let nights = try await health.sleepNights(from: calendar.date(byAdding: .hour, value: -12, to: start)!, to: end)
        if !nights.isEmpty { withData.insert("sleep") }

        var dates = Set<String>()
        byKey.values.forEach { dates.formUnion($0.keys) }
        dates.formUnion(nights.keys)
        let startKey = HealthKitService.dayKey(start)

        let days: [DayPayload] = dates.filter { $0 >= startKey }.sorted().map { date in
            var d = DayPayload(date: date)
            d.resting_hr = byKey["rhr"]?[date]
            d.hrv = byKey["hrv"]?[date]
            d.vo2max = byKey["vo2"]?[date]
            d.hr = byKey["hr"]?[date]
            d.steps = byKey["steps"]?[date]
            d.active_energy = byKey["energy"]?[date]
            if let n = nights[date] {
                let total = n.asleep > 0 ? n.asleep : n.inBed
                d.sleep_min = total.rounded()
                d.deep_min = n.deep.rounded()
                d.rem_min = n.rem.rounded()
                d.awake_min = n.awake.rounded()
            }
            return d
        }

        let profile = health.profile()
        if profile.birthDate != nil || profile.sex != nil { withData.insert("profile") }

        let source = await health.primarySourceName()
        let device = await MainActor.run { Session.device }
        let payload = SyncPayload(
            source: source,
            device: device,
            profile: .init(birthDate: profile.birthDate, sex: profile.sex),
            permissions: Array(withData).sorted(),
            days: days
        )
        let api = APIClient(baseURL: Session.serverURL)
        let response = try await api.upload(payload, token: token)
        Session.lastSyncAt = Date()
        Session.syncedThrough = end
        return Result(days: response.days, records: response.records)
    }
}
