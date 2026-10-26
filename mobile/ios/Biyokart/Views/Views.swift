import SwiftUI

extension View {
    /// iPad'de içerik ortada okunur bir genişlikte kalır; iPhone'da hiçbir şey değişmez
    func readableWidth(_ max: CGFloat = 720) -> some View {
        frame(maxWidth: max).frame(maxWidth: .infinity)
    }
}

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
            case .onboarding, .permissions: WelcomeView()
            case .ready: MainTabView()
            }
        }
        .animation(.easeInOut, value: model.phase)
    }
}

// MARK: - Bileşenler

struct PrimaryButton: View {
    let title: LocalizedStringKey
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

/// "Zaten hesabım var" sayfası: panelden alınan kodla ya da e-posta ile bağlanma (QR okutulamıyorsa)
struct ConnectView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss
    @State private var useCode = true
    @State private var code = ""
    @State private var email = ""
    @State private var password = ""
    @FocusState private var focused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text("Zaten hesabım var").font(.system(size: 28, weight: .heavy)).padding(.top, 24)
                Text("En kolayı paneldeki QR kodu telefonunun kamerasıyla okutmak. Okutamıyorsan kodla ya da e-postanla bağlan.")
                    .foregroundStyle(Theme.muted)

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
                        if model.error == nil { dismiss() }
                    }
                }
                .disabled(useCode ? code.count != 6 : (email.isEmpty || password.isEmpty))
            }
            .padding(24)
            .readableWidth()
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

// MARK: - Tek dokunuşla paylaşım

/// İlk ekran. Tek iş: kullanıcıdan sağlık verisini paylaşma onayı almak.
struct WelcomeView: View {
    @EnvironmentObject var model: AppModel
    @State private var showConnect = false

    private let items: [(String, LocalizedStringKey)] = [
        ("heart.fill", "Dinlenik nabız ve nabız"),
        ("waveform.path.ecg", "HRV ve ritim bildirimleri"),
        ("drop.fill", "Tansiyon ve kan oksijeni"),
        ("lungs.fill", "VO₂ maks"),
        ("bed.double.fill", "Uyku evreleri"),
        ("figure.walk", "Adım ve aktif enerji"),
        ("person.fill", "Doğum tarihi ve cinsiyet"),
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Logo().padding(.top, 24)
                VStack(alignment: .leading, spacing: 10) {
                    Text("Saatinin verisi,\ntek dokunuşla.").font(.system(size: 34, weight: .heavy))
                    Text("Paylaşmayı onayla; Apple Watch ve iPhone'unun Sağlık verileri Biyokart'a kendiliğinden eşitlensin, geçmiş 6 ay dahil. Dosya, kod ya da şifre yok.")
                        .foregroundStyle(Theme.muted)
                }
                if let user = model.user, let email = user.email {
                    Label("\(email) hesabına bağlanacak", systemImage: "link")
                        .font(.subheadline.weight(.semibold)).foregroundStyle(Theme.success)
                }
                Card {
                    Text("Paylaşılacak veriler").font(.headline)
                    ForEach(items, id: \.0) { item in
                        Label(item.1, systemImage: item.0).font(.subheadline)
                    }
                    Text("Bir sonraki ekranda Apple hangi verilerin paylaşılacağını tek tek sorar; istemediğini kapatabilirsin.")
                        .font(.caption).foregroundStyle(Theme.muted)
                }
                if let error = model.error { ErrorBanner(text: error) }
                PrimaryButton(title: "Verilerimi Biyokart ile paylaş", busy: model.isWorking) {
                    Task { await model.shareTapped() }
                }
                Text("Veriler yalnızca senin Biyokart hesabına gönderilir. Paylaşımı istediğin an Ayarlar › Sağlık › Veri Erişimi ve Aygıtlar › Biyokart'tan kapatabilirsin.")
                    .font(.footnote).foregroundStyle(Theme.muted)
                if model.user == nil {
                    Button("Zaten hesabım var") { showConnect = true }
                        .font(.subheadline.weight(.semibold))
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(24)
            .readableWidth()
        }
        .sheet(isPresented: $showConnect) {
            ConnectView().environmentObject(model).presentationDetents([.large])
        }
    }
}

// MARK: - Ana ekran

/// "Eşitleme" sekmesi: bağlantı durumu, izinler ve elle eşitleme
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
                    Text(model.totalDays.map { String(localized: "\($0) günlük veri") } ?? String(localized: "Hesabın")).font(.system(size: 34, weight: .heavy))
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
                    Button { Task { await model.openPanel() } } label: {
                        Label("Kartlarını panelde gör", systemImage: "arrow.up.right.square")
                    }
                    .font(.subheadline.weight(.semibold))
                    if model.user?.email == nil {
                        Text("Hesabın bu telefona bağlı. Başka cihazdan da girmek istersen panelde e-posta ekleyebilirsin.")
                            .font(.caption).foregroundStyle(Theme.muted)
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

                Text([model.user?.email, Session.serverURL.host].compactMap { $0 }.joined(separator: " · "))
                    .font(.caption).foregroundStyle(Theme.muted)
            }
            .padding(20)
            .readableWidth()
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
