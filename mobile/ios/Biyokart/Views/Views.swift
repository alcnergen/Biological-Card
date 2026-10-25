import SwiftUI

enum Theme {
    static let accent = Color(red: 1.0, green: 0.54, blue: 0.24)
    static let accent2 = Color(red: 1.0, green: 0.37, blue: 0.34)
    static let background = Color(red: 0.043, green: 0.043, blue: 0.063)
    static let surface = Color(red: 0.082, green: 0.082, blue: 0.118)
    static let muted = Color(white: 0.64)
    static let success = Color(red: 0.24, green: 0.86, blue: 0.59)
    static let gradient = LinearGradient(colors: [Color(red: 1, green: 0.7, blue: 0.24), accent, accent2], startPoint: .topLeading, endPoint: .bottomTrailing)
}

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            switch model.phase {
            case .onboarding: ConnectView()
            case .permissions: PermissionsView()
            case .ready: HomeView()
            }
        }
        .animation(.easeInOut, value: model.phase)
    }
}

// MARK: - Bileşenler

struct PrimaryButton: View {
    let title: String
    var busy = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                if busy { ProgressView().tint(.black) }
                Text(title).font(.headline)
            }
            .frame(maxWidth: .infinity, minHeight: 54)
            .foregroundStyle(Color(red: 0.09, green: 0.04, blue: 0.02))
            .background(Theme.gradient, in: Capsule())
        }
        .disabled(busy)
    }
}

struct Card<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 24))
            .overlay(RoundedRectangle(cornerRadius: 24).stroke(.white.opacity(0.08)))
    }
}

struct ErrorBanner: View {
    let text: String
    var body: some View {
        Label(text, systemImage: "exclamationmark.triangle.fill")
            .font(.subheadline)
            .foregroundStyle(Color(red: 1, green: 0.69, blue: 0.67))
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.red.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
    }
}

struct Logo: View {
    var body: some View {
        HStack(spacing: 10) {
            RoundedRectangle(cornerRadius: 10).fill(Theme.gradient).frame(width: 34, height: 38)
                .overlay(Image(systemName: "waveform.path.ecg").font(.system(size: 17, weight: .bold)).foregroundStyle(.black))
            Text("Biyokart").font(.title3.weight(.heavy))
        }
    }
}

// MARK: - Bağlanma

struct ConnectView: View {
    @EnvironmentObject var model: AppModel
    @State private var useCode = true
    @State private var code = ""
    @State private var email = ""
    @State private var password = ""
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Logo().padding(.top, 24)
                VStack(alignment: .leading, spacing: 10) {
                    Text("Saatinin verisi,\nsenin izninle.").font(.system(size: 34, weight: .heavy))
                    Text("Biyokart, izin verdiğin Apple Sağlık verilerini okur ve hesabına eşitler. Apple Watch'un ölçtüğü nabız, HRV, VO₂ maks ve uyku da dahil. Dosya ya da JSON ile uğraşmana gerek yok.")
                        .foregroundStyle(Theme.muted)
                }

                Picker("Bağlanma yolu", selection: $useCode) {
                    Text("Kodla bağlan").tag(true)
                    Text("E-posta ile giriş").tag(false)
                }
                .pickerStyle(.segmented)

                Card {
                    if useCode {
                        Text("Panelde **Cihazlar › iPhone ve Apple Watch › Bağla** ekranındaki 6 haneli kodu gir.")
                            .font(.subheadline).foregroundStyle(Theme.muted)
                        TextField("000 000", text: $code)
                            .keyboardType(.numberPad)
                            .textContentType(.oneTimeCode)
                            .font(.system(size: 34, weight: .bold, design: .monospaced))
                            .multilineTextAlignment(.center)
                            .focused($focused)
                            .padding(.vertical, 8)
                            .onChange(of: code) { _, v in code = String(v.filter(\.isNumber).prefix(6)) }
                    } else {
                        TextField("E-posta", text: $email)
                            .keyboardType(.emailAddress).textContentType(.username)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .padding(14).background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 14))
                        SecureField("Şifre", text: $password)
                            .textContentType(.password)
                            .padding(14).background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 14))
                    }
                    DisclosureGroup("Sunucu adresi") {
                        TextField("https://…", text: $model.serverText)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .font(.callout.monospaced())
                            .padding(12).background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 12))
                            .padding(.top, 8)
                    }
                    .font(.subheadline).foregroundStyle(Theme.muted)
                }

                if let error = model.error { ErrorBanner(text: error) }

                PrimaryButton(title: "Bağlan", busy: model.isWorking) {
                    focused = false
                    Task {
                        if useCode { await model.connect(code: code) }
                        else { await model.connect(email: email, password: password) }
                    }
                }
                .disabled(useCode ? code.count != 6 : (email.isEmpty || password.isEmpty))
            }
            .padding(24)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

// MARK: - İzinler

struct PermissionsView: View {
    @EnvironmentObject var model: AppModel

    private let items: [(String, String, String)] = [
        ("heart.fill", "Dinlenik nabız ve nabız", "Kalp sağlığı ve toparlanma"),
        ("waveform.path.ecg", "Kalp atış hızı değişkenliği (HRV)", "Stres ve toparlanma"),
        ("lungs.fill", "VO₂ maks", "Kardiyo kapasite ve biyolojik yaş"),
        ("bed.double.fill", "Uyku evreleri", "Uyku skoru"),
        ("figure.walk", "Adım ve aktif enerji", "Günlük hareket"),
        ("person.fill", "Doğum tarihi ve cinsiyet", "Yaşına göre karşılaştırma"),
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Logo().padding(.top, 24)
                if let user = model.user {
                    Label("\(user.email) hesabına bağlandın", systemImage: "checkmark.circle.fill")
                        .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.success)
                }
                VStack(alignment: .leading, spacing: 10) {
                    Text("Hangi verileri okuyalım?").font(.system(size: 30, weight: .heavy))
                    Text("Bir sonraki ekranda Apple Sağlık her veri türü için ayrı ayrı izin ister. Sadece istediklerini açabilirsin; kartlar izin verdiğin verilerle üretilir.")
                        .foregroundStyle(Theme.muted)
                }
                Card {
                    ForEach(items, id: \.1) { icon, title, sub in
                        HStack(spacing: 14) {
                            Image(systemName: icon).foregroundStyle(Theme.accent).frame(width: 28)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(title).font(.subheadline.weight(.semibold))
                                Text(sub).font(.caption).foregroundStyle(Theme.muted)
                            }
                        }
                    }
                }
                Text("Veriler yalnızca senin Biyokart hesabına gönderilir. İzinleri istediğin an Ayarlar › Sağlık › Veri Erişimi ve Aygıtlar › Biyokart'tan değiştirebilirsin; izin verilmeyen veri okunmaz.")
                    .font(.footnote).foregroundStyle(Theme.muted)
                if let error = model.error { ErrorBanner(text: error) }
                PrimaryButton(title: "Sağlık verilerine erişime izin ver", busy: model.isWorking) {
                    Task { await model.grantHealthAccess() }
                }
            }
            .padding(24)
        }
    }
}

// MARK: - Ana ekran

struct HomeView: View {
    @EnvironmentObject var model: AppModel
    @State private var confirmDisconnect = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack {
                    Logo()
                    Spacer()
                    if let user = model.user {
                        Text(String(user.name.prefix(1)))
                            .font(.headline.weight(.heavy)).foregroundStyle(.black)
                            .frame(width: 40, height: 40).background(Theme.gradient, in: Circle())
                    }
                }
                .padding(.top, 12)

                Card {
                    HStack {
                        Circle().fill(Theme.success).frame(width: 9, height: 9)
                        Text("Eşitleme açık").font(.subheadline.weight(.bold)).foregroundStyle(Theme.success)
                        Spacer()
                        if model.isSyncing { ProgressView() }
                    }
                    Text(model.totalDays.map { "\($0) günlük veri" } ?? "Hesabın").font(.system(size: 34, weight: .heavy))
                    if let last = model.lastSyncAt {
                        Text("Son eşitleme \(last.formatted(.relative(presentation: .named)))").foregroundStyle(Theme.muted)
                    } else {
                        Text("Henüz eşitlenmedi").foregroundStyle(Theme.muted)
                    }
                    if let r = model.lastResult { Text(r).font(.footnote).foregroundStyle(Theme.muted) }
                    PrimaryButton(title: model.isSyncing ? "Eşitleniyor…" : "Şimdi eşitle", busy: model.isSyncing) {
                        Task { await model.syncNow() }
                    }
                }

                if let error = model.error { ErrorBanner(text: error) }

                Card {
                    Text("Nasıl çalışır?").font(.headline)
                    Text("Apple Watch yeni ölçüm yazdığında iOS uygulamayı arka planda uyandırır ve veriler kendiliğinden gönderilir. Uygulamayı açık tutman gerekmez.")
                        .font(.subheadline).foregroundStyle(Theme.muted)
                    if let panel = model.panelURL {
                        Link(destination: panel) { Label("Kartlarını panelde gör", systemImage: "arrow.up.right.square") }
                            .font(.subheadline.weight(.semibold))
                    }
                }

                Card {
                    Text("İzinler").font(.headline)
                    Text("Hangi verilerin okunacağını Sağlık uygulamasından değiştirebilirsin. İzni kaldırdığın veri artık okunmaz ve gönderilmez.")
                        .font(.subheadline).foregroundStyle(Theme.muted)
                    Link(destination: URL(string: "x-apple-health://")!) { Label("Sağlık uygulamasını aç", systemImage: "heart.text.square") }
                        .font(.subheadline.weight(.semibold))
                    Button(role: .destructive) { confirmDisconnect = true } label: {
                        Label("Bağlantıyı kes", systemImage: "xmark.circle").font(.subheadline.weight(.semibold))
                    }
                }

                if let user = model.user {
                    Text("\(user.email) · \(Session.serverURL.host ?? "")").font(.caption).foregroundStyle(Theme.muted)
                }
            }
            .padding(20)
        }
        .refreshable { await model.syncNow() }
        .task { await model.refreshStatus() }
        .confirmationDialog("Bağlantı kesilsin mi?", isPresented: $confirmDisconnect, titleVisibility: .visible) {
            Button("Bağlantıyı kes", role: .destructive) { Task { await model.disconnect() } }
        } message: {
            Text("Bu iPhone artık veri göndermez. Daha önce gönderilen veriler hesabında kalır; silmek için paneli kullan.")
        }
    }
}
