import Foundation
import HealthKit

/// HealthKit'ten yalnızca kullanıcının izin verdiği verileri okur ve günlük özetlere indirger.
/// Apple Watch'un ölçtüğü veriler iPhone'daki Sağlık uygulamasına eşitlendiği için buradan okunur.
final class HealthKitService {
    static let shared = HealthKitService()
    let store = HKHealthStore()

    var isAvailable: Bool { HKHealthStore.isHealthDataAvailable() }

    /// Okunan veri türleri. Sunucudaki izin anahtarlarıyla eşleşir.
    struct Metric {
        let key: String
        let identifier: HKQuantityTypeIdentifier
        let unit: HKUnit
        let options: HKStatisticsOptions
    }

    static let bpm = HKUnit.count().unitDivided(by: .minute())
    static let metrics: [Metric] = [
        Metric(key: "rhr", identifier: .restingHeartRate, unit: bpm, options: .discreteAverage),
        Metric(key: "hrv", identifier: .heartRateVariabilitySDNN, unit: .secondUnit(with: .milli), options: .discreteAverage),
        Metric(key: "vo2", identifier: .vo2Max, unit: HKUnit(from: "ml/kg*min"), options: .discreteAverage),
        Metric(key: "hr", identifier: .heartRate, unit: bpm, options: .discreteAverage),
        Metric(key: "steps", identifier: .stepCount, unit: .count(), options: .cumulativeSum),
        Metric(key: "energy", identifier: .activeEnergyBurned, unit: .kilocalorie(), options: .cumulativeSum),
        Metric(key: "spo2", identifier: .oxygenSaturation, unit: .percent(), options: .discreteAverage),
        Metric(key: "resp", identifier: .respiratoryRate, unit: bpm, options: .discreteAverage),
        Metric(key: "sbp", identifier: .bloodPressureSystolic, unit: .millimeterOfMercury(), options: .discreteAverage),
        Metric(key: "dbp", identifier: .bloodPressureDiastolic, unit: .millimeterOfMercury(), options: .discreteAverage),
    ]

    /// Apple Watch'un ritim bildirimleri: düzensiz ritim (olası AF), düşük ve yüksek nabız;
    /// iOS 26.2 ve sonrasında tansiyon bildirimi (değer taşımaz, yalnızca örüntü uyarısı)
    static let events: [(key: String, type: HKCategoryTypeIdentifier)] = {
        var list: [(key: String, type: HKCategoryTypeIdentifier)] = [
            ("afib", .irregularHeartRhythmEvent),
            ("lowHr", .lowHeartRateEvent),
            ("highHr", .highHeartRateEvent),
        ]
        // Eski iOS sürümlerinde bu tür yoktur; ham adla bakılır ki eski SDK'larla da derlensin
        let htn = HKCategoryTypeIdentifier(rawValue: "HKCategoryTypeIdentifierHypertensionEvent")
        if HKObjectType.categoryType(forIdentifier: htn) != nil { list.append(("htn", htn)) }
        return list
    }()

    var sampleTypes: [HKSampleType] {
        Self.metrics.map { HKQuantityType($0.identifier) }
            + [HKCategoryType(.sleepAnalysis)]
            + Self.events.map { HKCategoryType($0.type) }
    }

    private var readTypes: Set<HKObjectType> {
        var set = Set<HKObjectType>(sampleTypes)
        set.insert(HKCharacteristicType(.dateOfBirth))
        set.insert(HKCharacteristicType(.biologicalSex))
        return set
    }

    /// İzin penceresini gösterir. iOS, gizlilik gereği hangi türlere izin verildiğini uygulamaya söylemez;
    /// bu yüzden hangi verinin geldiğine bakarak "veri gelen" türleri raporlarız.
    func requestAuthorization() async throws {
        try await store.requestAuthorization(toShare: [], read: readTypes)
    }

    func needsAuthorizationPrompt() async -> Bool {
        guard isAvailable else { return false }
        let status = try? await store.statusForAuthorizationRequest(toShare: [], read: readTypes)
        return status == .shouldRequest
    }

    // MARK: - Günlük özetler

    static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func dayKey(_ date: Date) -> String { dayFormatter.string(from: date) }

    /// Bir metrik için gün gün istatistik. Adım gibi toplamlarda HealthKit iPhone ve
    /// Apple Watch kayıtlarını kendisi tekilleştirir.
    func daily(_ metric: Metric, from start: Date, to end: Date, option: HKStatisticsOptions? = nil) async throws -> [String: Double] {
        let options = option ?? metric.options
        let type = HKQuantityType(metric.identifier)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        return try await withCheckedThrowingContinuation { continuation in
            let query = HKStatisticsCollectionQuery(
                quantityType: type,
                quantitySamplePredicate: predicate,
                options: options,
                anchorDate: Calendar.current.startOfDay(for: start),
                intervalComponents: DateComponents(day: 1)
            )
            query.initialResultsHandler = { _, results, error in
                if let error {
                    // İzin yoksa ya da veri yoksa boş dön; izin durumunu HealthKit gizler
                    if let hk = error as? HKError, hk.code == .errorNoData || hk.code == .errorAuthorizationDenied {
                        continuation.resume(returning: [:])
                    } else {
                        continuation.resume(throwing: error)
                    }
                    return
                }
                var out: [String: Double] = [:]
                results?.enumerateStatistics(from: start, to: end) { stats, _ in
                    let quantity: HKQuantity?
                    if options.contains(.cumulativeSum) { quantity = stats.sumQuantity() }
                    else if options.contains(.discreteMin) { quantity = stats.minimumQuantity() }
                    else { quantity = stats.averageQuantity() }
                    if let quantity { out[Self.dayKey(stats.startDate)] = quantity.doubleValue(for: metric.unit) }
                }
                continuation.resume(returning: out)
            }
            store.execute(query)
        }
    }

    struct BPReading { let date: Date; let sys: Double; let dia: Double }

    /// Tek tek tansiyon ölçümleri (manşetli aletlerin Sağlık'a yazdığı büyük/küçük tansiyon çiftleri)
    func bloodPressureReadings(from start: Date, to end: Date) async throws -> [BPReading] {
        guard let type = HKObjectType.correlationType(forIdentifier: .bloodPressure) else { return [] }
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        return try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(sampleType: type, predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, error in
                if let error, (error as? HKError)?.code != .errorNoData && (error as? HKError)?.code != .errorAuthorizationDenied {
                    continuation.resume(throwing: error)
                    return
                }
                let mmHg = HKUnit.millimeterOfMercury()
                let out: [BPReading] = (samples as? [HKCorrelation] ?? []).compactMap { c in
                    let sys = c.objects(for: HKQuantityType(.bloodPressureSystolic)).first as? HKQuantitySample
                    let dia = c.objects(for: HKQuantityType(.bloodPressureDiastolic)).first as? HKQuantitySample
                    guard let sys, let dia else { return nil }
                    return BPReading(date: c.startDate, sys: sys.quantity.doubleValue(for: mmHg), dia: dia.quantity.doubleValue(for: mmHg))
                }
                continuation.resume(returning: out)
            }
            store.execute(query)
        }
    }

    /// Bir bildirim türünün gün gün sayısı
    func dailyEvents(_ type: HKCategoryTypeIdentifier, from start: Date, to end: Date) async throws -> [String: Double] {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        return try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(sampleType: HKCategoryType(type), predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, error in
                if let error, (error as? HKError)?.code != .errorNoData {
                    continuation.resume(throwing: error)
                    return
                }
                var out: [String: Double] = [:]
                for s in samples ?? [] { out[Self.dayKey(s.startDate), default: 0] += 1 }
                continuation.resume(returning: out)
            }
            store.execute(query)
        }
    }

    /// Saatlik istatistik (enerji bankası ve ritim takibi için): gün → saat → değer
    /// - Parameter minimum: ortalama yerine saatin en düşük değeri (ritim takibinde nabız için)
    func hourly(_ metric: Metric, from start: Date, to end: Date, minimum: Bool = false) async throws -> [String: [Int: Double]] {
        let type = HKQuantityType(metric.identifier)
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        return try await withCheckedThrowingContinuation { continuation in
            let query = HKStatisticsCollectionQuery(
                quantityType: type,
                quantitySamplePredicate: predicate,
                options: minimum ? .discreteMin : metric.options,
                anchorDate: Calendar.current.startOfDay(for: start),
                intervalComponents: DateComponents(hour: 1)
            )
            query.initialResultsHandler = { _, results, error in
                if let error {
                    if let hk = error as? HKError, hk.code == .errorNoData || hk.code == .errorAuthorizationDenied {
                        continuation.resume(returning: [:])
                    } else {
                        continuation.resume(throwing: error)
                    }
                    return
                }
                var out: [String: [Int: Double]] = [:]
                results?.enumerateStatistics(from: start, to: end) { stats, _ in
                    let quantity = minimum ? stats.minimumQuantity() : metric.options.contains(.cumulativeSum) ? stats.sumQuantity() : stats.averageQuantity()
                    guard let quantity else { return }
                    let hour = Calendar.current.component(.hour, from: stats.startDate)
                    out[Self.dayKey(stats.startDate), default: [:]][hour] = quantity.doubleValue(for: metric.unit)
                }
                continuation.resume(returning: out)
            }
            store.execute(query)
        }
    }

    struct SleepNight {
        var deep = 0.0, rem = 0.0, core = 0.0, awake = 0.0, inBed = 0.0
        var bed: Date?
        var wake: Date?
        var asleep: Double { deep + rem + core }
    }

    /// Uyku örneklerini uyanılan güne göre gruplar. iPhone ("yatakta") ve Apple Watch (evreler)
    /// aynı geceyi ayrı ayrı yazabildiği için her gece en çok uyku kaydeden kaynak seçilir.
    func sleepNights(from start: Date, to end: Date) async throws -> [String: SleepNight] {
        let predicate = HKQuery.predicateForSamples(withStart: start, end: end)
        let samples: [HKCategorySample] = try await withCheckedThrowingContinuation { continuation in
            let query = HKSampleQuery(sampleType: HKCategoryType(.sleepAnalysis), predicate: predicate, limit: HKObjectQueryNoLimit, sortDescriptors: nil) { _, samples, error in
                if let error, (error as? HKError)?.code != .errorNoData {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume(returning: (samples as? [HKCategorySample]) ?? [])
                }
            }
            store.execute(query)
        }
        var bySource: [String: [String: SleepNight]] = [:]
        for s in samples {
            guard let value = HKCategoryValueSleepAnalysis(rawValue: s.value) else { continue }
            let minutes = s.endDate.timeIntervalSince(s.startDate) / 60
            guard minutes > 0, minutes < 24 * 60 else { continue }
            // 18:00'den sonra biten uyku parçası ertesi sabahın uykusudur
            let endHour = Calendar.current.component(.hour, from: s.endDate)
            let day = Self.dayKey(endHour >= 18 ? s.endDate.addingTimeInterval(86400) : s.endDate)
            let source = s.sourceRevision.source.bundleIdentifier
            var night = bySource[day, default: [:]][source, default: SleepNight()]
            switch value {
            case .asleepDeep, .asleepREM, .asleepCore, .asleepUnspecified:
                if value == .asleepDeep { night.deep += minutes } else if value == .asleepREM { night.rem += minutes } else { night.core += minutes }
                night.bed = min(night.bed ?? s.startDate, s.startDate)
                night.wake = max(night.wake ?? s.endDate, s.endDate)
            case .awake: night.awake += minutes
            case .inBed: night.inBed += minutes
            @unknown default: break
            }
            bySource[day, default: [:]][source] = night
        }
        return bySource.compactMapValues { nights in
            nights.values.max { ($0.asleep > 0 ? $0.asleep : $0.inBed) < ($1.asleep > 0 ? $1.asleep : $1.inBed) }
        }
    }

    /// Profil bilgisi (izin verildiyse): doğum tarihi ve biyolojik cinsiyet
    func profile() -> (birthDate: String?, sex: String?) {
        var birth: String?
        if let c = try? store.dateOfBirthComponents(), let y = c.year, let m = c.month, let d = c.day {
            birth = String(format: "%04d-%02d-%02d", y, m, d)
        }
        var sex: String?
        switch (try? store.biologicalSex())?.biologicalSex {
        case .some(.female): sex = "f"
        case .some(.male): sex = "m"
        default: sex = nil
        }
        return (birth, sex)
    }

    /// Verinin Apple Watch'tan mı yoksa yalnızca iPhone'dan mı geldiğini anlamak için
    /// en son nabız örneğinin cihaz türüne bakar.
    func primarySourceName() async -> String {
        await withCheckedContinuation { continuation in
            let sort = NSSortDescriptor(key: HKSampleSortIdentifierEndDate, ascending: false)
            let query = HKSampleQuery(sampleType: HKQuantityType(.heartRate), predicate: nil, limit: 20, sortDescriptors: [sort]) { _, samples, _ in
                let fromWatch = (samples ?? []).contains { ($0.sourceRevision.productType ?? "").hasPrefix("Watch") }
                continuation.resume(returning: fromWatch ? "Apple Watch" : "iPhone")
            }
            store.execute(query)
        }
    }

    // MARK: - Arka planda eşitleme

    /// Yeni veri geldiğinde (örn. Apple Watch eşitlendiğinde) uygulamayı arka planda uyandırır.
    func startObserving(onChange: @escaping () async -> Void) {
        for type in sampleTypes {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { _, completion, error in
                guard error == nil else { completion(); return }
                Task {
                    await onChange()
                    completion()
                }
            }
            store.execute(query)
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { _, _ in }
        }
    }

    func stopObserving() {
        store.disableAllBackgroundDelivery { _, _ in }
    }
}
