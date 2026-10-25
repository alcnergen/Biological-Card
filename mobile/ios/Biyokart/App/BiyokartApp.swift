import SwiftUI
import UIKit

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        BackgroundSync.shared.register()
        // Arka planda HealthKit tarafından uyandırıldığımızda da gözlemciler hemen kurulmalı
        BackgroundSync.shared.start()
        return true
    }
}

@main
struct BiyokartApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var model = AppModel()
    @StateObject private var cards = CardsModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(cards)
                .preferredColorScheme(.dark)
                .tint(Theme.accent)
                .onOpenURL { url in Task { await model.handle(url: url) } }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { Task { await model.handle(url: url) } }
                }
        }
        .onChange(of: scenePhase) { _, phase in
            // Uygulama öne geldiğinde sessizce eşitle
            if phase == .active, model.phase == .ready {
                Task {
                    _ = try? await SyncEngine.shared.sync(force: false)
                    model.lastSyncAt = Session.lastSyncAt
                    await model.refreshStatus()
                }
            }
        }
    }
}
