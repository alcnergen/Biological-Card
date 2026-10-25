import BackgroundTasks
import Foundation

/// Uygulama kapalıyken iki yolla eşitler:
/// 1. HealthKit arka plan teslimi: Apple Watch yeni veri yazınca iOS uygulamayı uyandırır.
/// 2. BGAppRefreshTask: birkaç saatte bir yedek eşitleme.
final class BackgroundSync {
    static let shared = BackgroundSync()
    static let taskId = "app.biyokart.sync"
    private var observing = false

    /// application(_:didFinishLaunchingWithOptions:) içinde çağrılmalı
    func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.taskId, using: nil) { task in
            self.handle(task as! BGAppRefreshTask)
        }
    }

    func start() {
        guard Session.token != nil, !observing else { return }
        observing = true
        HealthKitService.shared.startObserving {
            _ = try? await SyncEngine.shared.sync(force: false)
        }
        schedule()
    }

    func stop() {
        observing = false
        HealthKitService.shared.stopObserving()
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.taskId)
    }

    func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: Self.taskId)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 4 * 60 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    private func handle(_ task: BGAppRefreshTask) {
        schedule()
        let work = Task {
            let ok = (try? await SyncEngine.shared.sync(force: false)) != nil
            task.setTaskCompleted(success: ok)
        }
        task.expirationHandler = { work.cancel() }
    }
}
