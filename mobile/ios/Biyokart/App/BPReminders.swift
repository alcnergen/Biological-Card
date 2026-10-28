import Foundation
import UserNotifications

/// 7 günlük ev ölçümü sırasında sabah ve akşam yerel hatırlatma.
/// Hatırlatmalar programın kalan günleri için kurulur, program bitince ya da durdurulunca kaldırılır.
enum BPReminders {
    private static let prefix = "bp-reminder-"
    private static let times = [(hour: 7, minute: 30, morning: true), (hour: 20, minute: 30, morning: false)]

    static func requestPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    static func sync(program: Summary.BP.Program?) async {
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
        center.removePendingNotificationRequests(withIdentifiers: pending)
        guard let program, !program.complete else { return }
        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }

        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        guard let start = f.date(from: program.startDate) else { return }
        let calendar = Calendar.current
        let now = Date()
        for dayIndex in 0..<program.days {
            guard let day = calendar.date(byAdding: .day, value: dayIndex, to: start) else { continue }
            for t in times {
                guard let at = calendar.date(bySettingHour: t.hour, minute: t.minute, second: 0, of: day), at > now else { continue }
                // Bugünün bu oturumunda iki ölçüm zaten yapıldıysa hatırlatma
                if calendar.isDateInToday(at), let today = program.today, (t.morning ? today.morning : today.evening) >= 2 { continue }
                let content = UNMutableNotificationContent()
                content.title = String(localized: "Tansiyon ölçme zamanı")
                content.body = t.morning
                    ? String(localized: "Sabah ölçümü: ilaçtan ve kahvaltıdan önce, 5 dakika oturup bir dakika arayla iki kez ölç.")
                    : String(localized: "Akşam ölçümü: yemekten önce, 5 dakika oturup bir dakika arayla iki kez ölç.")
                content.sound = .default
                let comps = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: at)
                let request = UNNotificationRequest(identifier: "\(prefix)\(f.string(from: day))-\(t.morning ? "m" : "e")", content: content,
                                                    trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false))
                try? await center.add(request)
            }
        }
    }
}
