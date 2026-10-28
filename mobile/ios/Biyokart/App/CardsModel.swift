import Foundation
import SwiftUI

/// "Bugün" ve "Kartlar" ekranlarının durumu: canlı özet, kayıtlı kartlar ve kart üretimi.
@MainActor
final class CardsModel: ObservableObject {
    enum Generation: Equatable {
        case idle
        case running(JobView)
        case done(JobView)
        case failed(String)
    }

    @Published var summary: Summary?
    @Published var cards: [CardMeta] = []
    @Published var svgs: [String: String] = [:]
    @Published var loading = false
    @Published var error: String?
    @Published var generation: Generation = .idle
    @Published var savedCardId: String?

    private var api: APIClient { APIClient(baseURL: Session.serverURL) }
    private var pollTask: Task<Void, Never>?

    func refresh() async {
        guard let token = Session.token else { return }
        loading = true
        defer { loading = false }
        do {
            async let s = api.summary(token: token)
            async let c = api.cards(token: token)
            summary = try await s
            cards = try await c
            // 7 günlük ölçüm sürüyorsa sabah ve akşam hatırlat; bitince hatırlatmaları kaldır
            await BPReminders.sync(program: summary?.bp?.program)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Elle tansiyon ölçümü kaydeder ve özeti yeniler
    func logBP(sys: Int, dia: Int, pulse: Int?) async throws {
        guard let token = Session.token else { throw APIError(message: String(localized: "Biyokart hesabına bağlı değilsin."), status: 401) }
        try await api.logBP(sys: sys, dia: dia, pulse: pulse, token: token)
        await refresh()
    }

    /// 7 günlük ev ölçümünü başlatır, hatırlatmaları kurar
    func startBPProgram() async {
        guard let token = Session.token else { return }
        do {
            try await api.startBPProgram(token: token)
            await BPReminders.requestPermission()
            await refresh()
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Belirti kaydeder ve özeti yeniler; kullanıcıya gösterilecek sonucu döner
    func logSymptom(type: String, note: String, ecg: Bool) async throws -> SymptomResponse {
        guard let token = Session.token else { throw APIError(message: String(localized: "Biyokart hesabına bağlı değilsin."), status: 401) }
        let res = try await api.logSymptom(type: type, note: note, ecg: ecg, token: token)
        await refresh()
        return res
    }

    func svg(for card: CardMeta) async -> String? {
        if let cached = svgs[card.id] { return cached }
        guard let token = Session.token, let svg = try? await api.cardSVG(id: card.id, token: token) else { return nil }
        svgs[card.id] = svg
        return svg
    }

    func delete(_ card: CardMeta) async {
        guard let token = Session.token else { return }
        do {
            try await api.deleteCard(id: card.id, token: token)
            cards.removeAll { $0.id == card.id }
            svgs[card.id] = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    // MARK: - Kart üretimi

    func generate(kind: CardKind, theme: String) {
        guard let token = Session.token else { return }
        savedCardId = nil
        follow { try await self.api.startJob(type: kind.rawValue, theme: theme, token: token) }
    }

    func regenerate() {
        guard let token = Session.token, case .done(let job) = generation else { return }
        savedCardId = nil
        follow { try await self.api.regenerate(id: job.id, token: token) }
    }

    /// İşi başlatır ve bitene kadar ilerlemeyi izler (üretim birkaç on saniye sürebilir)
    private func follow(_ start: @escaping () async throws -> JobView) {
        pollTask?.cancel()
        pollTask = Task {
            do {
                var job = try await start()
                generation = .running(job)
                while job.status == "running" {
                    try await Task.sleep(nanoseconds: 800_000_000)
                    guard let token = Session.token else { return }
                    job = try await api.job(id: job.id, token: token)
                    generation = .running(job)
                }
                if job.status == "done" {
                    generation = .done(job)
                } else {
                    generation = .failed(job.error ?? String(localized: "Kart üretilemedi."))
                }
            } catch is CancellationError {
                return
            } catch {
                generation = .failed(error.localizedDescription)
            }
        }
    }

    func save() async {
        guard let token = Session.token, case .done(let job) = generation else { return }
        do {
            let card = try await api.save(jobId: job.id, token: token)
            savedCardId = card.id
            if !cards.contains(where: { $0.id == card.id }) { cards.insert(card, at: 0) }
            if let svg = job.result?.svg { svgs[card.id] = svg }
        } catch {
            self.error = error.localizedDescription
        }
    }

    func resetGeneration() {
        pollTask?.cancel()
        generation = .idle
        savedCardId = nil
    }
}
