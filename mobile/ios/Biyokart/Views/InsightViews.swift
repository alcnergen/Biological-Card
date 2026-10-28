import SwiftUI
import WebKit

// MARK: - Sekmeler

struct MainTabView: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var cards: CardsModel

    var body: some View {
        TabView {
            TodayView()
                .tabItem { Label("Bugün", systemImage: "heart.text.square.fill") }
            CardsView()
                .tabItem { Label("Kartlar", systemImage: "rectangle.stack.fill") }
            HomeView()
                .tabItem { Label("Eşitleme", systemImage: "arrow.triangle.2.circlepath") }
        }
        .task { await cards.refresh() }
        .onChange(of: model.lastSyncAt) { _, _ in Task { await cards.refresh() } }
    }
}

// MARK: - SVG kartı gösterme

/// Sunucunun ürettiği SVG kartı gösterir (SwiftUI SVG'yi doğrudan çizemediği için WebKit kullanılır)
struct SVGView: UIViewRepresentable {
    let svg: String

    func makeUIView(context: Context) -> WKWebView {
        let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.isScrollEnabled = false
        view.isUserInteractionEnabled = false
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        guard context.coordinator.loaded != svg else { return }
        context.coordinator.loaded = svg
        let html = """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;background:transparent}svg{display:block;width:100%;height:auto}</style></head>
        <body>\(svg)</body></html>
        """
        view.loadHTMLString(html, baseURL: nil)
    }

    func makeCoordinator() -> Coordinator { Coordinator() }
    final class Coordinator { var loaded: String? }
}

struct CardImage: View {
    @EnvironmentObject var cards: CardsModel
    let card: CardMeta
    @State private var svg: String?

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 18).fill(Theme.surface)
            if let svg { SVGView(svg: svg) } else { ProgressView() }
        }
        .aspectRatio(4.0 / 5.0, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .task(id: card.id) { svg = await cards.svg(for: card) }
    }
}

// MARK: - Bugün

struct TodayView: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var cards: CardsModel
    @State private var showNewCard = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let s = cards.summary, !s.empty {
                        if let e = s.energy { EnergyCard(energy: e) }
                        BioAgeCard(summary: s)
                        MetricGrid(summary: s)
                        if let findings = s.findings, !findings.isEmpty { FindingsCard(findings: findings) }
                        if let r = s.rhythm { RhythmCard(rhythm: r) }
                        if let b = s.bp { BPCard(bp: b) }
                        PanelShortcuts()
                        if let factors = s.bioAge?.factors, !factors.isEmpty { FactorsCard(factors: factors) }
                        if let insights = s.insights, !insights.isEmpty { InsightsCard(insights: insights) }
                        PrimaryButton(title: "Bu veriden kart oluştur") { showNewCard = true }
                        if let p = s.period {
                            Text("\(s.source ?? String(localized: "Saat")) · son \(p.days) gün · \(s.profile?.sexLabel ?? ""), \(Int(s.profile?.age ?? 0)) yaş\nTahmini değerlerdir, tıbbi teşhis değildir.")
                                .font(.caption).foregroundStyle(Theme.muted)
                        }
                    } else if cards.loading || cards.summary == nil {
                        ProgressView().frame(maxWidth: .infinity, minHeight: 300)
                    } else {
                        EmptyToday()
                    }
                    if let e = cards.error { ErrorBanner(text: e) }
                }
                .padding(20)
                .readableWidth()
            }
            .background(Theme.background)
            .navigationTitle("Bugün")
            .refreshable {
                await model.syncNow()
                await cards.refresh()
            }
            .sheet(isPresented: $showNewCard) { NewCardSheet() }
        }
    }
}

private struct EmptyToday: View {
    @EnvironmentObject var model: AppModel
    var body: some View {
        Card {
            Image(systemName: "applewatch.radiowaves.left.and.right").font(.largeTitle).foregroundStyle(Theme.accent)
            Text("Verilerin geliyor").font(.title3.weight(.bold))
            Text("Sağlık verilerin eşitlendiğinde biyolojik yaşın, toparlanman ve uykun burada görünecek. Paylaşım izni verdiğinden emin ol.")
                .font(.subheadline).foregroundStyle(Theme.muted)
            PrimaryButton(title: "Şimdi eşitle", busy: model.isSyncing) { Task { await model.syncNow() } }
        }
    }
}

struct Ring: View {
    let progress: Double
    var color: Color = Theme.accent
    var width: CGFloat = 14
    var body: some View {
        ZStack {
            Circle().stroke(.white.opacity(0.08), lineWidth: width)
            Circle().trim(from: 0, to: max(0.02, min(1, progress)))
                .stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.easeOut(duration: 0.9), value: progress)
        }
    }
}

private func recoveryColor(_ score: Int) -> Color {
    score >= 70 ? Theme.success : score >= 45 ? Color(red: 1, green: 0.76, blue: 0.4) : Theme.accent2
}

private struct BioAgeCard: View {
    let summary: Summary
    var body: some View {
        let b = summary.bioAge!
        let age = summary.profile?.age ?? 35
        let delta = Int(b.delta.rounded())
        Card {
            HStack(spacing: 22) {
                ZStack {
                    Ring(progress: b.value / (age + 15), width: 16)
                    VStack(spacing: 0) {
                        Text("\(Int(b.value.rounded()))").font(.system(size: 48, weight: .heavy)).monospacedDigit()
                        Text("biyolojik yaş").font(.caption).foregroundStyle(Theme.muted)
                    }
                }
                .frame(width: 140, height: 140)
                VStack(alignment: .leading, spacing: 8) {
                    Text(delta < 0 ? String(localized: "Bedenin takviminden \(-delta) yaş genç") : delta > 0 ? String(localized: "Takviminden \(delta) yaş önde") : String(localized: "Takviminle aynı ritimde"))
                        .font(.headline)
                    Text("Takvim yaşı \(Int(age))").font(.subheadline).foregroundStyle(Theme.muted)
                    Text(b.method == "phenoage" ? String(localized: "Kan değerleriyle (PhenoAge)") : String(localized: "Saat verisiyle tahmin"))
                        .font(.caption.weight(.semibold)).foregroundStyle(Theme.accent)
                    if let t = summary.trend?.bio, abs(t) >= 0.5 {
                        Label(t < 0 ? String(localized: "Dönem başına göre \(String(format: "%.1f", -t)) yıl gençleşti") : String(localized: "Dönem başına göre \(String(format: "%.1f", t)) yıl arttı"),
                              systemImage: t < 0 ? "arrow.down.right" : "arrow.up.right")
                            .font(.caption.weight(.semibold)).foregroundStyle(t < 0 ? Theme.success : Theme.accent)
                    }
                }
            }
        }
    }
}

private struct MetricGrid: View {
    let summary: Summary
    var body: some View {
        let m = summary.metrics
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 12) {
            if let r = summary.recovery {
                Tile(title: "Toparlanma", value: r.score.formatted(.percent), note: r.label, ring: Double(r.score) / 100, color: recoveryColor(r.score))
            }
            if let rhr = m?.rhr {
                let t = summary.trend?.rhr
                Tile(title: "Dinlenik nabız", value: "\(Int(rhr)) bpm", note: t.map { $0 < 0 ? "▼ \(String(format: "%.1f", -$0)) bpm" : "▲ \(String(format: "%.1f", $0)) bpm" } ?? String(localized: "30 gün ortalaması"), color: Theme.accent2)
            }
            if let hrv = m?.hrv {
                Tile(title: "HRV", value: "\(Int(hrv)) ms", note: summary.heart?.level.map { String(localized: "Kardiyo: \($0)") } ?? String(localized: "30 gün ortalaması"), color: Color(red: 0.61, green: 0.55, blue: 1))
            }
            if let sl = summary.sleep, let h = sl.avgH {
                Tile(title: "Uyku", value: String(localized: "\(Int(h)) sa \(Int((h - floor(h)) * 60)) dk"), note: String(localized: "Skor \(sl.score)"), ring: Double(sl.score) / 100, color: Color(red: 0.61, green: 0.55, blue: 1))
            }
        }
    }
}

private struct Tile: View {
    let title: LocalizedStringKey
    let value: String
    let note: String
    var ring: Double?
    var color: Color = Theme.accent
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title).font(.caption.weight(.semibold)).foregroundStyle(Theme.muted)
                Spacer()
                if let ring { Ring(progress: ring, color: color, width: 5).frame(width: 22, height: 22) }
            }
            Text(value).font(.system(size: 24, weight: .heavy)).monospacedDigit().minimumScaleFactor(0.7).lineLimit(1)
            Text(note).font(.caption).foregroundStyle(color).lineLimit(2)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(.white.opacity(0.08)))
    }
}

private struct FactorsCard: View {
    let factors: [Summary.Factor]
    var body: some View {
        Card {
            Text("Neler etkiliyor").font(.headline)
            ForEach(factors) { f in
                HStack {
                    Text(f.label).font(.subheadline)
                    Spacer()
                    Text(String(localized: "\(f.years > 0 ? "+" : "")\(String(format: "%.1f", f.years)) yıl"))
                        .font(.subheadline.weight(.bold)).monospacedDigit()
                        .foregroundStyle(f.years <= 0 ? Theme.success : Color(red: 1, green: 0.76, blue: 0.4))
                }
            }
        }
    }
}

/// Enerji bankası: pil göstergesi, gün içi eğri ve öneri
private struct EnergyCard: View {
    let energy: Summary.Energy
    private var color: Color {
        energy.level >= 50 ? Theme.success : energy.level >= 25 ? Color(red: 0.98, green: 0.70, blue: 0.10) : Color(red: 0.82, green: 0.23, blue: 0.23)
    }
    var body: some View {
        Card {
            HStack {
                Text("Enerji bankası").font(.headline)
                Spacer()
                Text(energy.status.label).font(.subheadline.weight(.bold)).foregroundStyle(Theme.muted)
            }
            HStack(spacing: 14) {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 10).stroke(.white.opacity(0.35), lineWidth: 2)
                        RoundedRectangle(cornerRadius: 7).fill(color)
                            .frame(width: max(6, (geo.size.width - 8) * energy.level / 100))
                            .padding(4)
                    }
                }
                .frame(height: 44)
                Text(Int(energy.level).formatted(.percent)).font(.system(size: 34, weight: .heavy)).monospacedDigit()
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Enerji yüzde \(Int(energy.level)), \(energy.status.label)")
            EnergyLine(points: energy.timeline).frame(height: 70)
            Text(String(localized: "\(energy.wakeAt)'de \(Int(energy.start).formatted(.percent)) ile uyandın") + (energy.forecast.map { String(localized: " · 22:00'de tahminen \(Int($0).formatted(.percent))") } ?? ""))
                .font(.footnote).foregroundStyle(Theme.muted)
            Text(energy.advice).font(.subheadline)
        }
    }
}

private struct EnergyLine: View {
    let points: [Summary.Energy.Point]

    private func path(in size: CGSize) -> Path {
        var p = Path()
        guard let first = points.first, let last = points.last, last.t > first.t else { return p }
        func pt(_ e: Summary.Energy.Point) -> CGPoint {
            CGPoint(x: (e.t - first.t) / (last.t - first.t) * size.width, y: (1 - e.level / 100) * size.height)
        }
        p.move(to: pt(first))
        for e in points.dropFirst() { p.addLine(to: pt(e)) }
        return p
    }

    var body: some View {
        GeometryReader { geo in
            path(in: geo.size)
                .stroke(Color(red: 0.22, green: 0.53, blue: 0.90), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
        }
    }
}

/// Kılavuz eşiklerine göre bulgular: şiddet simge + yazıyla, yalnızca renge dayanmaz
private struct FindingsCard: View {
    let findings: [Summary.Finding]

    private func style(_ severity: String) -> (String, String, Color) {
        switch severity {
        case "urgent": return (String(localized: "Acil"), "exclamationmark.triangle.fill", Color(red: 0.82, green: 0.23, blue: 0.23))
        case "consult": return (String(localized: "Hekime danış"), "exclamationmark.triangle.fill", Color(red: 0.93, green: 0.51, blue: 0.35))
        case "watch": return (String(localized: "İzle"), "eye.fill", Color(red: 0.98, green: 0.70, blue: 0.10))
        default: return (String(localized: "Bilgi"), "info.circle.fill", Theme.muted)
        }
    }

    var body: some View {
        Card {
            Text("Klinik bulgular").font(.headline)
            ForEach(findings) { f in
                let st = style(f.severity)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Image(systemName: st.1).foregroundStyle(st.2).font(.caption)
                        Text(st.0).font(.caption.weight(.bold))
                        Text(f.title).font(.subheadline.weight(.semibold))
                    }
                    Text(f.detail).font(.footnote).foregroundStyle(Theme.muted)
                }
            }
            Text("Tıbbi tanı değildir. Acil belirtilerde 112'yi ara.").font(.caption2).foregroundStyle(Theme.muted)
        }
    }
}

/// Tansiyon: saat ölçmez. 7 günlük ev ölçümünün durumu, elle ölçüm ekleme ve paneldeki ayrıntılar
private struct BPCard: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var cards: CardsModel
    let bp: Summary.BP
    @State private var showAdd = false

    private var color: Color {
        switch bp.level {
        case "urgent": return Color(red: 0.82, green: 0.23, blue: 0.23)
        case "consult": return Color(red: 0.93, green: 0.51, blue: 0.35)
        case "watch": return Color(red: 0.98, green: 0.70, blue: 0.10)
        default: return Theme.success
        }
    }

    var body: some View {
        Card {
            HStack {
                Text("Tansiyon").font(.headline)
                Spacer()
                Text(bp.status).font(.caption.weight(.bold)).foregroundStyle(color)
            }
            if let top = bp.top { Text(top.title).font(.subheadline.weight(.semibold)) }
            if let p = bp.program {
                if p.complete {
                    Text("7 günlük ölçüm tamamlandı").font(.subheadline)
                } else {
                    Text("7 günlük ölçüm · gün \(p.day)/\(p.days)").font(.subheadline.weight(.semibold))
                    if let t = p.today {
                        HStack(spacing: 14) {
                            session(String(localized: "Sabah"), t.morning)
                            session(String(localized: "Akşam"), t.evening)
                        }
                    }
                }
                if let r = p.result {
                    Text("Ortalama \(r.sys)/\(r.dia) mmHg").font(.title3.weight(.heavy)).monospacedDigit()
                }
            } else if let last = bp.last {
                Text("Son ölçüm \(last.sys)/\(last.dia) mmHg").font(.subheadline).foregroundStyle(Theme.muted)
            } else {
                Text("Saat tansiyon ölçmez. Manşetli bir aletle 7 gün sabah ve akşam ölçüp ortalamaya bakmak en güvenilir yoldur.")
                    .font(.subheadline).foregroundStyle(Theme.muted)
            }
            HStack(spacing: 10) {
                if bp.program == nil || bp.program?.complete == true {
                    Button { Task { await cards.startBPProgram() } } label: {
                        Text("7 günlük ölçümü başlat").frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent).tint(Theme.accent)
                } else {
                    Button { showAdd = true } label: {
                        Label("Ölçüm ekle", systemImage: "plus.circle.fill").frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.borderedProminent).tint(Theme.accent)
                }
                Button { Task { await model.openPanel(to: "tansiyon") } } label: {
                    Text("Ayrıntılar ve rapor").frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
            }
            .font(.subheadline.weight(.semibold))
            Text("Bluetooth'lu aletlerin ölçümleri Sağlık'tan kendiliğinden gelir.").font(.caption2).foregroundStyle(Theme.muted)
        }
        .sheet(isPresented: $showAdd) { BPSheet() }
    }

    private func session(_ label: String, _ n: Int) -> some View {
        Label("\(label) \(min(n, 2))/2", systemImage: n >= 2 ? "checkmark.circle.fill" : "circle")
            .font(.caption.weight(.semibold))
            .foregroundStyle(n >= 2 ? Theme.success : Theme.muted)
    }
}

/// Elle tansiyon ölçümü (Bluetooth'suz aletler için)
struct BPSheet: View {
    @EnvironmentObject var cards: CardsModel
    @Environment(\.dismiss) private var dismiss
    @State private var sys = ""
    @State private var dia = ""
    @State private var pulse = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Büyük (sistolik)", text: $sys).keyboardType(.numberPad)
                    TextField("Küçük (diastolik)", text: $dia).keyboardType(.numberPad)
                    TextField("Nabız (isteğe bağlı)", text: $pulse).keyboardType(.numberPad)
                } footer: {
                    Text("5 dakika oturduktan sonra, kolun kalp hizasındayken ölç. Bir dakika sonra ikinci ölçümü de ekle.")
                }
                if let error { Section { Text(error).foregroundStyle(.red) } }
            }
            .navigationTitle("Ölçüm ekle")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Kapat") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Kaydet") { Task { await save() } }.disabled(busy || Int(sys) == nil || Int(dia) == nil)
                }
            }
        }
    }

    private func save() async {
        guard let s = Int(sys), let d = Int(dia) else { return }
        busy = true
        defer { busy = false }
        do {
            try await cards.logBP(sys: s, dia: d, pulse: Int(pulse))
            dismiss()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Ritim takibi (bradikardi): durum, tek dokunuşla belirti kaydı ve paneldeki ayrıntılar
private struct RhythmCard: View {
    @EnvironmentObject var model: AppModel
    let rhythm: Summary.Rhythm
    @State private var showLog = false

    private var color: Color {
        switch rhythm.level {
        case "urgent": return Color(red: 0.82, green: 0.23, blue: 0.23)
        case "consult": return Color(red: 0.93, green: 0.51, blue: 0.35)
        case "watch": return Color(red: 0.98, green: 0.70, blue: 0.10)
        default: return Theme.success
        }
    }

    var body: some View {
        Card {
            HStack {
                Text("Ritim takibi").font(.headline)
                Spacer()
                Label(rhythm.status, systemImage: rhythm.level == "ok" ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                    .font(.caption.weight(.bold)).foregroundStyle(color)
            }
            if let top = rhythm.top { Text(top.title).font(.subheadline.weight(.semibold)) }
            HStack(spacing: 18) {
                if let r = rhythm.rhr30 { stat(String(localized: "Dinlenik"), "\(r)") }
                if let a = rhythm.awakeMin14 { stat(String(localized: "Uyanıkken en düşük"), "\(a)") }
                stat(String(localized: "Belirti, 90 gün"), "\(rhythm.symptoms90)")
            }
            HStack(spacing: 10) {
                Button { showLog = true } label: {
                    Label("Belirti kaydet", systemImage: "plus.circle.fill").frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.borderedProminent).tint(Theme.accent)
                Button { Task { await model.openPanel(to: "ritim") } } label: {
                    Text("Ayrıntılar ve rapor").frame(maxWidth: .infinity, minHeight: 44)
                }
                .buttonStyle(.bordered)
            }
            .font(.subheadline.weight(.semibold))
        }
        .sheet(isPresented: $showLog) { SymptomSheet(types: rhythm.symptomTypes) }
    }

    private func stat(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.title3.weight(.heavy)).monospacedDigit()
            Text(label).font(.caption2).foregroundStyle(Theme.muted)
        }
    }
}

/// Belirti kaydı: zaman şimdi; o saatteki nabızla eşleşme sunucuda yapılır
struct SymptomSheet: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var cards: CardsModel
    @Environment(\.dismiss) private var dismiss
    let types: [Summary.Rhythm.SymptomType]
    @State private var selected: String?
    @State private var note = ""
    @State private var ecg = false
    @State private var busy = false
    @State private var result: String?
    @State private var error: String?

    private var urgent: Bool { ["syncope", "presyncope", "chestPain"].contains(selected ?? "") }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let result {
                        Label(result, systemImage: "checkmark.circle.fill").font(.headline).foregroundStyle(Theme.success)
                        Text("Belirtiyi kardiyoloğuna gösterebilmen için panelde ve raporda saklanır.").font(.subheadline).foregroundStyle(Theme.muted)
                        PrimaryButton(title: "Tamam") { dismiss() }
                    } else {
                        Text("Ne hissettin?").font(.title3.weight(.bold))
                        ForEach(types) { t in
                            Button { selected = t.key } label: {
                                HStack {
                                    Text(t.label).font(.body)
                                    Spacer()
                                    if selected == t.key { Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.accent) }
                                }
                                .padding(14)
                                .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(selected == t.key ? Theme.accent : .white.opacity(0.08)))
                            }
                            .buttonStyle(.plain)
                        }
                        if urgent {
                            ErrorBanner(text: String(localized: "Şu an bayıldıysan, bayılacak gibiysen ya da göğüs ağrın varsa önce 112'yi ara."))
                        }
                        Toggle("Saatimde EKG kaydı aldım", isOn: $ecg).font(.subheadline)
                        TextField("Not (isteğe bağlı)", text: $note)
                            .padding(14).background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 14))
                        Text("Zaman şimdi olarak kaydedilir. Mümkünse saatinde EKG uygulamasıyla 30 saniyelik kayıt al.")
                            .font(.caption).foregroundStyle(Theme.muted)
                        if let error { ErrorBanner(text: error) }
                        PrimaryButton(title: "Kaydet", busy: busy) { Task { await save() } }
                            .disabled(selected == nil)
                    }
                }
                .padding(20)
                .readableWidth()
            }
            .background(Theme.background)
            .navigationTitle("Belirti kaydet")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Kapat") { dismiss() } } }
        }
    }

    private func save() async {
        guard let selected else { return }
        busy = true
        defer { busy = false }
        do {
            let res = try await cards.logSymptom(type: selected, note: note, ecg: ecg)
            if let hr = res.symptom.hr.min {
                result = String(localized: "Kaydedildi · o saatte en düşük nabız \(hr) bpm")
            } else {
                result = String(localized: "Kaydedildi. Nabız verisi eşitlenince eşleşecek.")
            }
            // Son saatin nabzı henüz gelmemiş olabilir: eşitle, eşleşme sunucuda güncellenir
            Task { await model.syncNow(); await cards.refresh() }
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Kan tahlili ve beslenme koçu web panelinde: şifresiz geçişle ilgili sekmeyi açar
private struct PanelShortcuts: View {
    @EnvironmentObject var model: AppModel
    @EnvironmentObject var cards: CardsModel
    var body: some View {
        VStack(spacing: 12) {
            shortcut("Ask Biyokart · verilerini sor", symbol: "sparkles", tab: "sor")
            if cards.summary?.bp == nil {
                shortcut("Tansiyon · 7 günlük ev ölçümü", symbol: "heart.text.square", tab: "tansiyon")
            }
            if cards.summary?.rhythm == nil {
                shortcut("Ritim takibi · belirti günlüğü", symbol: "waveform.path.ecg", tab: "ritim")
            }
            HStack(spacing: 12) {
                shortcut("Kan tahlili ekle", symbol: "testtube.2", tab: "tahlil")
                shortcut("Beslenme ve diyetisyen", symbol: "fork.knife", tab: "beslenme")
            }
        }
    }
    private func shortcut(_ title: LocalizedStringKey, symbol: String, tab: String) -> some View {
        Button { Task { await model.openPanel(to: tab) } } label: {
            VStack(alignment: .leading, spacing: 8) {
                Image(systemName: symbol).foregroundStyle(Theme.accent).font(.title3)
                Text(title).font(.subheadline.weight(.bold)).foregroundStyle(.white).multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 20))
        }
        .buttonStyle(.plain)
    }
}

private struct InsightsCard: View {
    let insights: [String]
    var body: some View {
        Card {
            Text("Yorumlar").font(.headline)
            ForEach(insights, id: \.self) { text in
                HStack(alignment: .top, spacing: 10) {
                    Circle().fill(Theme.accent).frame(width: 6, height: 6).padding(.top, 7)
                    Text(text).font(.subheadline)
                }
            }
        }
    }
}

// MARK: - Kartlar

struct CardsView: View {
    @EnvironmentObject var cards: CardsModel
    @State private var showNewCard = false

    var body: some View {
        NavigationStack {
            ScrollView {
                if cards.cards.isEmpty && !cards.loading {
                    Card {
                        Text("Henüz kartın yok").font(.title3.weight(.bold))
                        Text("Saatinin verisinden ilk kartını oluştur; biyolojik yaş, kalp, uyku ya da toparlanma.").foregroundStyle(Theme.muted)
                        PrimaryButton(title: "İlk kartını oluştur") { showNewCard = true }
                    }
                    .padding(20)
                    .readableWidth()
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 160), spacing: 14)], spacing: 18) {
                        ForEach(cards.cards) { card in
                            NavigationLink(value: card) {
                                VStack(alignment: .leading, spacing: 6) {
                                    CardImage(card: card)
                                    Text(card.title).font(.subheadline.weight(.semibold)).lineLimit(1)
                                    Text(card.date?.formatted(.relative(presentation: .named)) ?? card.typeLabel)
                                        .font(.caption).foregroundStyle(Theme.muted)
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(20)
                    .readableWidth(1000)
                }
            }
            .background(Theme.background)
            .navigationTitle("Kartlar")
            .navigationDestination(for: CardMeta.self) { CardDetailView(card: $0) }
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { showNewCard = true } label: { Image(systemName: "plus.circle.fill").font(.title2) }
                        .accessibilityLabel("Yeni kart")
                }
            }
            .refreshable { await cards.refresh() }
            .sheet(isPresented: $showNewCard) { NewCardSheet() }
        }
    }
}

struct CardDetailView: View {
    @EnvironmentObject var cards: CardsModel
    @Environment(\.dismiss) private var dismiss
    let card: CardMeta
    @State private var confirmDelete = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                CardImage(card: card)
                Text(card.typeLabel.uppercased()).font(.caption.weight(.bold)).foregroundStyle(Theme.accent)
                Text(card.title).font(.title2.weight(.heavy))
                if let d = card.date { Text(d.formatted(date: .long, time: .shortened)).foregroundStyle(Theme.muted) }
                Button(role: .destructive) { confirmDelete = true } label: { Label("Kartı sil", systemImage: "trash") }
            }
            .padding(20)
            .readableWidth()
        }
        .background(Theme.background)
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Kart silinsin mi?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Sil", role: .destructive) { Task { await cards.delete(card); dismiss() } }
        }
    }
}

// MARK: - Yeni kart

struct NewCardSheet: View {
    @EnvironmentObject var cards: CardsModel
    @Environment(\.dismiss) private var dismiss
    @State private var kind: CardKind = .age
    @State private var theme = "auto"

    private let themes: [(String, LocalizedStringKey, Color)] = [
        ("auto", "Otomatik", Theme.accent),
        ("amber", "Kehribar", Color(red: 1, green: 0.54, blue: 0.24)),
        ("coral", "Mercan", Color(red: 1, green: 0.37, blue: 0.34)),
        ("violet", "Gece moru", Color(red: 0.55, green: 0.49, blue: 1)),
        ("mint", "Nane", Color(red: 0.24, green: 0.86, blue: 0.59)),
    ]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    switch cards.generation {
                    case .idle: picker
                    case .running(let job): running(job)
                    case .done(let job): result(job)
                    case .failed(let message):
                        ErrorBanner(text: message)
                        PrimaryButton(title: "Tekrar dene") { cards.generate(kind: kind, theme: theme) }
                    }
                }
                .padding(20)
                .readableWidth()
            }
            .background(Theme.background)
            .navigationTitle("Yeni kart")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Kapat") { dismiss() } }
            }
        }
        .onDisappear { cards.resetGeneration() }
        .interactiveDismissDisabled({ if case .running = cards.generation { return true } else { return false } }())
    }

    private var picker: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Hangi hikâyeyi anlatalım?").font(.title2.weight(.heavy))
            ForEach(CardKind.allCases) { k in
                Button { kind = k } label: {
                    HStack(spacing: 14) {
                        Image(systemName: k.symbol).foregroundStyle(Theme.accent).frame(width: 28)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(k.title).font(.headline)
                            Text(k.subtitle).font(.caption).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        if kind == k { Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.accent) }
                    }
                    .padding(16)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 18))
                    .overlay(RoundedRectangle(cornerRadius: 18).stroke(kind == k ? Theme.accent : .white.opacity(0.08), lineWidth: kind == k ? 2 : 1))
                }
                .buttonStyle(.plain)
            }
            Text("Renk").font(.headline)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    ForEach(themes, id: \.0) { item in
                        let (key, label, color) = item
                        Button { theme = key } label: {
                            HStack(spacing: 6) { Circle().fill(color).frame(width: 18, height: 18); Text(label).font(.subheadline) }
                                .padding(.horizontal, 12).padding(.vertical, 8)
                                .background(theme == key ? .white.opacity(0.12) : .white.opacity(0.04), in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            PrimaryButton(title: "Kartı üret") { cards.generate(kind: kind, theme: theme) }
            Text("Kart, hesabındaki saat verisinden üretilir.").font(.caption).foregroundStyle(Theme.muted)
        }
    }

    private func running(_ job: JobView) -> some View {
        VStack(spacing: 22) {
            ZStack {
                Ring(progress: Double(job.progress) / 100, width: 12)
                VStack(spacing: 2) {
                    Text(job.progress.formatted(.percent)).font(.system(size: 40, weight: .heavy)).monospacedDigit()
                    if job.etaMs > 0 { Text("~\(job.etaMs / 1000 + 1) sn").font(.caption).foregroundStyle(Theme.muted) }
                }
            }
            .frame(width: 180, height: 180)
            .padding(.top, 20)
            Text("Kartın üretiliyor").font(.title3.weight(.bold))
            VStack(alignment: .leading, spacing: 12) {
                ForEach(job.stages, id: \.label) { stage in
                    HStack(spacing: 12) {
                        Group {
                            switch stage.state {
                            case "done": Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.success)
                            case "active": ProgressView().controlSize(.small)
                            default: Image(systemName: "circle").foregroundStyle(Theme.muted)
                            }
                        }
                        .frame(width: 22)
                        Text(stage.label).font(.subheadline).foregroundStyle(stage.state == "pending" ? Theme.muted : .white)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func result(_ job: JobView) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            if let r = job.result {
                SVGView(svg: r.svg)
                    .aspectRatio(4.0 / 5.0, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 18))
                Text(r.title).font(.title2.weight(.heavy))
                InsightsCard(insights: r.analysis.insights)
            }
            if cards.savedCardId != nil {
                Label("Kartlarına kaydedildi", systemImage: "checkmark.circle.fill").foregroundStyle(Theme.success).font(.headline)
            } else {
                PrimaryButton(title: "Kaydet") { Task { await cards.save() } }
            }
            Button { cards.regenerate() } label: {
                Label("Yeniden üret", systemImage: "arrow.clockwise").frame(maxWidth: .infinity, minHeight: 48)
            }
            .buttonStyle(.bordered)
        }
    }
}
