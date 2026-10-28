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
        // Sunucudaki izin anahtarları: tansiyonun iki değeri "bp" altında toplanır
        let permissionKey = ["sbp": "bp", "dbp": "bp"]
        for metric in HealthKitService.metrics {
            let values = try await health.daily(metric, from: start, to: end)
            if !values.isEmpty { withData.insert(permissionKey[metric.key] ?? metric.key) }
            byKey[metric.key] = values
        }
        if let spo2 = HealthKitService.metrics.first(where: { $0.key == "spo2" }) {
            byKey["spo2Min"] = try await health.daily(spo2, from: start, to: end, option: .discreteMin)
        }
        for event in HealthKitService.events {
            let counts = try await health.dailyEvents(event.type, from: start, to: end)
            if !counts.isEmpty { withData.insert("rhythm") }
            byKey[event.key] = counts
        }
        let nights = try await health.sleepNights(from: calendar.date(byAdding: .hour, value: -12, to: start)!, to: end)

        // Enerji bankası için son 7 günün saatlik nabız, adım ve aktif enerjisi
        let hourlyStart = max(start, calendar.date(byAdding: .day, value: -6, to: calendar.startOfDay(for: end))!)
        var hourly: [String: [Int: HourPayload]] = [:]
        for metric in HealthKitService.metrics where ["hr", "steps", "energy"].contains(metric.key) {
            for (day, hours) in try await health.hourly(metric, from: hourlyStart, to: end) {
                for (h, v) in hours {
                    var item = hourly[day, default: [:]][h] ?? HourPayload(h: h)
                    switch metric.key {
                    case "hr": item.hr = v.rounded()
                    case "steps": item.steps = v.rounded()
                    default: item.energy = v.rounded()
                    }
                    hourly[day, default: [:]][h] = item
                }
            }
        }
        // Ritim takibi için son 90 günün saatlik en düşük nabzı (uyanıkken ve uykuda ayrı değerlendirilir)
        if let hr = HealthKitService.metrics.first(where: { $0.key == "hr" }) {
            let rhythmStart = max(start, calendar.date(byAdding: .day, value: -89, to: calendar.startOfDay(for: end))!)
            for (day, hours) in try await health.hourly(hr, from: rhythmStart, to: end, minimum: true) {
                for (h, v) in hours {
                    var item = hourly[day, default: [:]][h] ?? HourPayload(h: h)
                    item.hrMin = v.rounded()
                    hourly[day, default: [:]][h] = item
                }
            }
        }
        // Tansiyon: tek tek ölçümler (7 günlük ev ölçümü sabah/akşam oturumlarına ayrılır)
        let bpClock: DateFormatter = {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.timeZone = .current
            f.dateFormat = "HH:mm"
            return f
        }()
        var bpReadings: [String: [BPReadingPayload]] = [:]
        for r in try await health.bloodPressureReadings(from: start, to: end) {
            bpReadings[HealthKitService.dayKey(r.date), default: []].append(BPReadingPayload(time: bpClock.string(from: r.date), sys: r.sys.rounded(), dia: r.dia.rounded()))
        }
        let clock: DateFormatter = {
            let f = DateFormatter()
            f.locale = Locale(identifier: "en_US_POSIX")
            f.timeZone = .current
            f.dateFormat = "HH:mm"
            return f
        }()
        if !nights.isEmpty { withData.insert("sleep") }

        var dates = Set<String>()
        byKey.values.forEach { dates.formUnion($0.keys) }
        dates.formUnion(nights.keys)
        dates.formUnion(hourly.keys)
        dates.formUnion(bpReadings.keys)
        let startKey = HealthKitService.dayKey(start)

        let days: [DayPayload] = dates.filter { $0 >= startKey }.sorted().map { date in
            var d = DayPayload(date: date)
            d.resting_hr = byKey["rhr"]?[date]
            d.hrv = byKey["hrv"]?[date]
            d.vo2max = byKey["vo2"]?[date]
            d.hr = byKey["hr"]?[date]
            d.steps = byKey["steps"]?[date]
            d.active_energy = byKey["energy"]?[date]
            // HealthKit oksijeni 0-1 arası oran olarak verir; sunucu yüzdeye çevirir
            d.spo2 = byKey["spo2"]?[date]
            d.spo2_min = byKey["spo2Min"]?[date]
            d.respiratory_rate = byKey["resp"]?[date]
            d.systolic = byKey["sbp"]?[date]
            d.diastolic = byKey["dbp"]?[date]
            d.afib_events = byKey["afib"]?[date]
            d.low_hr_events = byKey["lowHr"]?[date]
            d.high_hr_events = byKey["highHr"]?[date]
            d.hypertension_events = byKey["htn"]?[date]
            d.bp_readings = bpReadings[date]
            if let n = nights[date] {
                let total = n.asleep > 0 ? n.asleep : n.inBed
                d.sleep_min = total.rounded()
                d.deep_min = n.deep.rounded()
                d.rem_min = n.rem.rounded()
                d.awake_min = n.awake.rounded()
                d.wake = n.wake.map { clock.string(from: $0) }
                d.bed = n.bed.map { clock.string(from: $0) }
            }
            if let hours = hourly[date] { d.hours = hours.values.sorted { $0.h < $1.h } }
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
