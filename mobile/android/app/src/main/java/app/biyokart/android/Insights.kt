package app.biyokart.android

import android.annotation.SuppressLint
import android.app.Application
import android.content.Intent
import android.net.Uri
import android.text.format.DateUtils
import android.webkit.WebView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.time.Instant

private val BgColor = Color(0xFF0B0B10)
private val SurfaceColor = Color(0xFF15151E)
private val AccentColor = Color(0xFFFF8A3D)
private val CoralColor = Color(0xFFFF5E57)
private val VioletColor = Color(0xFF9C8CFF)
private val MutedColor = Color(0xFFA3A1AD)
private val SuccessColor = Color(0xFF3DDC97)
private val WarningColor = Color(0xFFFFC266)

enum class CardKind(val key: String, val title: String, val subtitle: String, val icon: ImageVector) {
    Age("age", "Biyolojik yaş", "VO₂ maks, nabız, HRV ve uykudan tek sayı", Icons.Filled.Schedule),
    Heart("heart", "Kalp sağlığı", "Dinlenik nabız ve HRV trendi", Icons.Filled.Favorite),
    Sleep("sleep", "Uyku", "Evreler, süre ve uyku skoru", Icons.Filled.Bedtime),
    Recovery("recovery", "Toparlanma", "Bugün yüklenmeli mi, dinlenmeli mi?", Icons.Filled.Bolt),
}

sealed interface Generation {
    data object Idle : Generation
    data class Running(val job: JSONObject) : Generation
    data class Done(val job: JSONObject) : Generation
    data class Failed(val message: String) : Generation
}

/** "Bugün" ve "Kartlar" ekranlarının durumu */
class InsightsViewModel(app: Application) : AndroidViewModel(app) {
    private val prefs = Prefs(app)
    private val api get() = Api(prefs.server)

    var summary by mutableStateOf<JSONObject?>(null)
    var cards by mutableStateOf<List<JSONObject>>(emptyList())
    var loading by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var generation by mutableStateOf<Generation>(Generation.Idle)
    var savedCardId by mutableStateOf<String?>(null)
    private val svgs = mutableStateMapOf<String, String>()
    private var poll: Job? = null

    fun refresh() = viewModelScope.launch {
        val token = prefs.token ?: return@launch
        loading = true
        try {
            summary = api.summary(token)
            cards = api.cards(token)
            error = null
        } catch (e: Exception) {
            error = e.message
        } finally { loading = false }
    }

    fun svg(id: String): String? = svgs[id]

    fun loadSvg(id: String) = viewModelScope.launch {
        if (svgs.containsKey(id)) return@launch
        val token = prefs.token ?: return@launch
        runCatching { api.cardSvg(id, token) }.onSuccess { svgs[id] = it }
    }

    fun delete(id: String) = viewModelScope.launch {
        val token = prefs.token ?: return@launch
        try {
            api.deleteCard(id, token)
            cards = cards.filter { it.getString("id") != id }
            svgs.remove(id)
        } catch (e: Exception) { error = e.message }
    }

    fun generate(kind: CardKind, theme: String) {
        val token = prefs.token ?: return
        savedCardId = null
        follow { api.startJob(kind.key, theme, token) }
    }

    fun regenerate() {
        val token = prefs.token ?: return
        val job = (generation as? Generation.Done)?.job ?: return
        savedCardId = null
        follow { api.regenerate(job.getString("id"), token) }
    }

    /** İşi başlatır ve bitene kadar izler (üretim birkaç on saniye sürebilir) */
    private fun follow(start: suspend () -> JSONObject) {
        poll?.cancel()
        poll = viewModelScope.launch {
            try {
                var job = start()
                generation = Generation.Running(job)
                while (job.getString("status") == "running") {
                    delay(800)
                    val token = prefs.token ?: return@launch
                    job = api.job(job.getString("id"), token)
                    generation = Generation.Running(job)
                }
                generation = if (job.getString("status") == "done") Generation.Done(job)
                else Generation.Failed(job.optString("error").ifEmpty { "Kart üretilemedi." })
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                generation = Generation.Failed(e.message ?: "Kart üretilemedi.")
            }
        }
    }

    fun save() = viewModelScope.launch {
        val token = prefs.token ?: return@launch
        val job = (generation as? Generation.Done)?.job ?: return@launch
        try {
            val card = api.save(job.getString("id"), token)
            val id = card.getString("id")
            savedCardId = id
            if (cards.none { it.getString("id") == id }) cards = listOf(card) + cards
            job.optJSONObject("result")?.optString("svg")?.let { svgs[id] = it }
        } catch (e: Exception) { error = e.message }
    }

    fun resetGeneration() {
        poll?.cancel()
        generation = Generation.Idle
        savedCardId = null
    }
}

// --- Ortak bileşenler ---------------------------------------------------------------------

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun SvgView(svg: String, modifier: Modifier = Modifier) {
    // Sunucunun ürettiği SVG kartı WebView ile çizilir (Compose SVG'yi doğrudan çizemez)
    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                setBackgroundColor(0)
                settings.javaScriptEnabled = false
                isVerticalScrollBarEnabled = false
                isHorizontalScrollBarEnabled = false
                isClickable = false
                isFocusable = false
            }
        },
        update = { view ->
            if (view.tag != svg) {
                view.tag = svg
                val html = "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
                    "<style>html,body{margin:0;background:transparent}svg{display:block;width:100%;height:auto}</style></head><body>$svg</body></html>"
                view.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
            }
        },
    )
}

@Composable
fun Ring(progress: Float, color: Color, stroke: Dp, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val w = stroke.toPx()
        val inset = w / 2
        val size = androidx.compose.ui.geometry.Size(this.size.width - w, this.size.height - w)
        val topLeft = androidx.compose.ui.geometry.Offset(inset, inset)
        drawArc(Color.White.copy(alpha = 0.08f), 0f, 360f, false, topLeft, size, style = Stroke(w))
        drawArc(color, -90f, 360f * progress.coerceIn(0.02f, 1f), false, topLeft, size, style = Stroke(w, cap = StrokeCap.Round))
    }
}

@Composable
private fun Panel(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(SurfaceColor, RoundedCornerShape(24.dp))
            .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(24.dp)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

@Composable
private fun BigButton(text: String, onClick: () -> Unit) {
    Button(onClick = onClick, modifier = Modifier.fillMaxWidth().height(54.dp), shape = CircleShape,
        colors = ButtonDefaults.buttonColors(containerColor = AccentColor, contentColor = Color(0xFF160B05))) {
        Text(text, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

private fun JSONObject.num(key: String): Double? = if (has(key) && !isNull(key)) optDouble(key) else null
private fun recoveryColor(score: Int) = if (score >= 70) SuccessColor else if (score >= 45) WarningColor else CoralColor

// --- Sekmeler ---------------------------------------------------------------------------------

private enum class Tab(val label: String, val icon: ImageVector) {
    Today("Bugün", Icons.Filled.MonitorHeart),
    Cards("Kartlar", Icons.Filled.ViewAgenda),
    Sync("Eşitleme", Icons.Filled.Sync),
}

@Composable
fun MainTabs(main: MainViewModel, syncTab: @Composable () -> Unit) {
    val vm: InsightsViewModel = viewModel()
    var tab by remember { mutableStateOf(Tab.Today) }
    var openCard by remember { mutableStateOf<JSONObject?>(null) }
    var newCard by remember { mutableStateOf(false) }
    LaunchedEffect(main.lastSyncAt) { vm.refresh() }

    Scaffold(
        containerColor = BgColor,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        bottomBar = {
            NavigationBar(containerColor = SurfaceColor) {
                Tab.entries.forEach { t ->
                    NavigationBarItem(selected = tab == t, onClick = { tab = t; openCard = null },
                        icon = { Icon(t.icon, null) }, label = { Text(t.label) },
                        colors = NavigationBarItemDefaults.colors(selectedIconColor = AccentColor, selectedTextColor = AccentColor, indicatorColor = AccentColor.copy(alpha = 0.15f)))
                }
            }
        },
    ) { padding ->
        Box(Modifier.padding(padding)) {
            when {
                newCard -> NewCardScreen(vm, onClose = { vm.resetGeneration(); newCard = false })
                openCard != null -> CardDetailScreen(vm, openCard!!, onBack = { openCard = null })
                tab == Tab.Today -> TodayScreen(vm, main, onNewCard = { newCard = true })
                tab == Tab.Cards -> CardsScreen(vm, onOpen = { openCard = it }, onNewCard = { newCard = true })
                else -> syncTab()
            }
        }
    }
}

// --- Bugün ------------------------------------------------------------------------------------

@Composable
private fun TodayScreen(vm: InsightsViewModel, main: MainViewModel, onNewCard: () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text("Bugün", fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
        val s = vm.summary
        when {
            s == null -> Box(Modifier.fillMaxWidth().height(300.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(color = AccentColor) }
            s.optBoolean("empty") -> Panel {
                Icon(Icons.Filled.Watch, null, tint = AccentColor, modifier = Modifier.size(36.dp))
                Text("Verilerin geliyor", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Text("Sağlık verilerin eşitlendiğinde biyolojik yaşın, toparlanman ve uykun burada görünecek. Paylaşım izni verdiğinden emin ol.", color = MutedColor)
                BigButton(if (main.syncing) "Eşitleniyor…" else "Şimdi eşitle") { main.syncNow() }
            }
            else -> {
                s.optJSONObject("energy")?.let { EnergyPanel(it) }
                BioAge(s)
                Metrics(s)
                s.optJSONArray("findings")?.takeIf { it.length() > 0 }?.let { Findings(it) }
                PanelShortcuts(main)
                s.optJSONObject("bioAge")?.optJSONArray("factors")?.takeIf { it.length() > 0 }?.let { arr ->
                    Panel {
                        Text("Neler etkiliyor", color = Color.White, fontWeight = FontWeight.Bold)
                        for (i in 0 until arr.length()) {
                            val f = arr.getJSONObject(i)
                            val y = f.optDouble("years")
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(f.optString("label"), color = Color.White, fontSize = 15.sp)
                                Text(String.format("%s%.1f yıl", if (y > 0) "+" else "", y), color = if (y <= 0) SuccessColor else WarningColor, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                s.optJSONArray("insights")?.let { Insights(List(it.length()) { i -> it.getString(i) }) }
                BigButton("Bu veriden kart oluştur", onNewCard)
                val p = s.optJSONObject("period")
                val prof = s.optJSONObject("profile")
                Text("${s.optString("source")} · son ${p?.optInt("days")} gün · ${prof?.optString("sexLabel")}, ${prof?.optInt("age")} yaş\nTahmini değerlerdir, tıbbi teşhis değildir.",
                    color = MutedColor, fontSize = 12.sp)
            }
        }
        vm.error?.let { Text(it, color = Color(0xFFFFB0AB)) }
    }
}

/** Enerji bankası: pil göstergesi, gün içi eğri ve öneri */
@Composable
private fun EnergyPanel(e: JSONObject) {
    val level = e.optDouble("level").toFloat()
    val color = if (level >= 50) SuccessColor else if (level >= 25) WarningColor else CoralColor
    val points = e.optJSONArray("timeline")?.let { arr -> List(arr.length()) { i -> arr.getJSONObject(i).let { it.optDouble("t").toFloat() to it.optDouble("level").toFloat() } } }.orEmpty()
    Panel {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Enerji bankası", color = Color.White, fontWeight = FontWeight.Bold)
            Text(e.optJSONObject("status")?.optString("label").orEmpty(), color = MutedColor, fontWeight = FontWeight.Bold)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Box(Modifier.weight(1f).height(44.dp).border(2.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(10.dp)).padding(4.dp)) {
                Box(Modifier.fillMaxHeight().fillMaxWidth((level / 100f).coerceIn(0.03f, 1f)).background(color, RoundedCornerShape(7.dp)))
            }
            Text("%${level.toInt()}", color = Color.White, fontSize = 32.sp, fontWeight = FontWeight.ExtraBold)
        }
        if (points.size > 1) {
            Canvas(Modifier.fillMaxWidth().height(70.dp)) {
                val t0 = points.first().first
                val t1 = points.last().first.coerceAtLeast(t0 + 1f)
                val pts = points.map { (t, v) -> androidx.compose.ui.geometry.Offset((t - t0) / (t1 - t0) * size.width, (1f - v / 100f) * size.height) }
                for (i in 1 until pts.size) drawLine(Color(0xFF3987E5), pts[i - 1], pts[i], strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round)
            }
        }
        val forecast = e.optDouble("forecast").takeIf { !it.isNaN() }
        Text("${e.optString("wakeAt")}'de %${e.optDouble("start").toInt()} ile uyandın" + (forecast?.let { " · 22:00'de tahminen %${it.toInt()}" } ?: ""), color = MutedColor, fontSize = 13.sp)
        Text(e.optString("advice"), color = Color.White, fontSize = 15.sp)
    }
}

/** Kılavuz eşiklerine göre bulgular: şiddet simge + yazıyla, yalnızca renge dayanmaz */
@Composable
private fun Findings(arr: org.json.JSONArray) {
    Panel {
        Text("Klinik bulgular", color = Color.White, fontWeight = FontWeight.Bold)
        for (i in 0 until arr.length()) {
            val f = arr.getJSONObject(i)
            val (label, color, icon) = when (f.optString("severity")) {
                "urgent" -> Triple("Acil", Color(0xFFD03B3B), Icons.Filled.Warning)
                "consult" -> Triple("Hekime danış", Color(0xFFEC835A), Icons.Filled.Warning)
                "watch" -> Triple("İzle", Color(0xFFFAB219), Icons.Filled.Visibility)
                else -> Triple("Bilgi", MutedColor, Icons.Filled.Info)
            }
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(icon, null, tint = color, modifier = Modifier.size(16.dp))
                    Text(label, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    Text(f.optString("title"), color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                }
                Text(f.optString("detail"), color = MutedColor, fontSize = 13.sp)
            }
        }
        Text("Tıbbi tanı değildir. Acil belirtilerde 112'yi ara.", color = MutedColor, fontSize = 11.sp)
    }
}

/** Kan tahlili ve beslenme koçu web panelinde: şifresiz geçişle ilgili sekmeyi açar */
@Composable
private fun PanelShortcuts(main: MainViewModel) {
    val ctx = LocalContext.current
    fun open(tab: String) = main.openPanel(tab) { url -> ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    Column(
        Modifier.fillMaxWidth().background(SurfaceColor, RoundedCornerShape(20.dp))
            .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp)).clickable { open("sor") }.padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(Icons.Filled.AutoAwesome, null, tint = AccentColor)
        Text("Ask Biyokart · verilerini sor", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        listOf(Triple("Kan tahlili ekle", Icons.Filled.Science, "tahlil"), Triple("Beslenme ve diyetisyen", Icons.Filled.Restaurant, "beslenme")).forEach { (title, icon, tab) ->
            Column(
                Modifier.weight(1f).background(SurfaceColor, RoundedCornerShape(20.dp))
                    .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp)).clickable { open(tab) }.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(icon, null, tint = AccentColor)
                Text(title, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 15.sp)
            }
        }
    }
}

@Composable
private fun BioAge(s: JSONObject) {
    val b = s.getJSONObject("bioAge")
    val age = s.optJSONObject("profile")?.optDouble("age") ?: 35.0
    val value = b.optDouble("value")
    val delta = Math.round(b.optDouble("delta")).toInt()
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Box(Modifier.size(132.dp), contentAlignment = Alignment.Center) {
                Ring((value / (age + 15)).toFloat(), AccentColor, 14.dp, Modifier.fillMaxSize())
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("${Math.round(value)}", fontSize = 44.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                    Text("biyolojik yaş", fontSize = 12.sp, color = MutedColor)
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(when {
                    delta < 0 -> "Bedenin takviminden ${-delta} yaş genç"
                    delta > 0 -> "Takviminden $delta yaş önde"
                    else -> "Takviminle aynı ritimde"
                }, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
                Text("Takvim yaşı ${age.toInt()}", color = MutedColor)
                Text(if (b.optString("method") == "phenoage") "Kan değerleriyle (PhenoAge)" else "Saat verisiyle tahmin", color = AccentColor, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun Metrics(s: JSONObject) {
    val m = s.optJSONObject("metrics") ?: JSONObject()
    val tiles = buildList<@Composable () -> Unit> {
        s.optJSONObject("recovery")?.let { r ->
            val score = r.optInt("score")
            add { Tile("Toparlanma", "%$score", r.optString("label"), recoveryColor(score), score / 100f) }
        }
        m.num("rhr")?.let { v ->
            val t = s.optJSONObject("trend")?.num("rhr")
            add { Tile("Dinlenik nabız", "${v.toInt()} bpm", t?.let { if (it < 0) "▼ %.1f bpm".format(-it) else "▲ %.1f bpm".format(it) } ?: "30 gün ortalaması", CoralColor) }
        }
        m.num("hrv")?.let { v ->
            val level = s.optJSONObject("heart")?.optString("level")?.takeIf { it.isNotEmpty() && it != "null" }
            add { Tile("HRV", "${v.toInt()} ms", level?.let { "Kardiyo: $it" } ?: "30 gün ortalaması", VioletColor) }
        }
        s.optJSONObject("sleep")?.let { sl ->
            val h = sl.optDouble("avgH")
            if (!h.isNaN()) add { Tile("Uyku", "${h.toInt()} sa ${((h - h.toInt()) * 60).toInt()} dk", "Skor ${sl.optInt("score")}", VioletColor, sl.optInt("score") / 100f) }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        tiles.chunked(2).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                row.forEach { Box(Modifier.weight(1f)) { it() } }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun Tile(title: String, value: String, note: String, color: Color, ring: Float? = null) {
    Column(
        Modifier.fillMaxWidth().background(SurfaceColor, RoundedCornerShape(20.dp))
            .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(20.dp)).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(title, color = MutedColor, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            ring?.let { Ring(it, color, 4.dp, Modifier.size(20.dp)) }
        }
        Text(value, color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, maxLines = 1)
        Text(note, color = color, fontSize = 12.sp, maxLines = 2)
    }
}

@Composable
private fun Insights(items: List<String>) {
    Panel {
        Text("Yorumlar", color = Color.White, fontWeight = FontWeight.Bold)
        items.forEach { text ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.padding(top = 8.dp).size(6.dp).background(AccentColor, CircleShape))
                Text(text, color = Color(0xFFE3E1E8), fontSize = 15.sp)
            }
        }
    }
}

// --- Kartlar ----------------------------------------------------------------------------------

private fun relative(iso: String): String = runCatching {
    DateUtils.getRelativeTimeSpanString(Instant.parse(iso).toEpochMilli(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
}.getOrDefault("")

@Composable
private fun CardThumb(vm: InsightsViewModel, card: JSONObject, modifier: Modifier = Modifier) {
    val id = card.getString("id")
    LaunchedEffect(id) { vm.loadSvg(id) }
    Box(modifier.aspectRatio(0.8f).clip(RoundedCornerShape(18.dp)).background(SurfaceColor), contentAlignment = Alignment.Center) {
        val svg = vm.svg(id)
        if (svg != null) SvgView(svg, Modifier.fillMaxSize()) else CircularProgressIndicator(color = AccentColor, modifier = Modifier.size(24.dp))
    }
}

@Composable
private fun CardsScreen(vm: InsightsViewModel, onOpen: (JSONObject) -> Unit, onNewCard: () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Kartlar", fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
            IconButton(onClick = onNewCard) { Icon(Icons.Filled.AddCircle, "Yeni kart", tint = AccentColor, modifier = Modifier.size(32.dp)) }
        }
        if (vm.cards.isEmpty() && !vm.loading) {
            Panel {
                Text("Henüz kartın yok", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Text("Saatinin verisinden ilk kartını oluştur; biyolojik yaş, kalp, uyku ya da toparlanma.", color = MutedColor)
                BigButton("İlk kartını oluştur", onNewCard)
            }
        }
        vm.cards.chunked(2).forEach { row ->
            Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                row.forEach { card ->
                    Column(Modifier.weight(1f).clickable { onOpen(card) }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        CardThumb(vm, card, Modifier.fillMaxWidth())
                        Text(card.optString("title"), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1)
                        Text(relative(card.optString("createdAt")), color = MutedColor, fontSize = 12.sp)
                    }
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun CardDetailScreen(vm: InsightsViewModel, card: JSONObject, onBack: () -> Unit) {
    var confirm by remember { mutableStateOf(false) }
    BackHandler(onBack = onBack)
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        TextButton(onClick = onBack, contentPadding = PaddingValues(0.dp)) { Text("‹ Kartlar", color = AccentColor) }
        CardThumb(vm, card, Modifier.fillMaxWidth())
        Text(card.optString("typeLabel").uppercase(), color = AccentColor, fontSize = 12.sp, fontWeight = FontWeight.Bold)
        Text(card.optString("title"), color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
        Text(relative(card.optString("createdAt")), color = MutedColor)
        TextButton(onClick = { confirm = true }, contentPadding = PaddingValues(0.dp)) { Text("Kartı sil", color = Color(0xFFFF8A84)) }
    }
    if (confirm) {
        AlertDialog(onDismissRequest = { confirm = false }, title = { Text("Kart silinsin mi?") },
            confirmButton = { TextButton(onClick = { confirm = false; vm.delete(card.getString("id")); onBack() }) { Text("Sil", color = Color(0xFFFF8A84)) } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Vazgeç") } })
    }
}

// --- Yeni kart --------------------------------------------------------------------------------

private val THEMES = listOf(
    Triple("auto", "Otomatik", AccentColor), Triple("amber", "Kehribar", AccentColor), Triple("coral", "Mercan", CoralColor),
    Triple("violet", "Gece moru", Color(0xFF8C7CFF)), Triple("mint", "Nane", SuccessColor),
)

@Composable
private fun NewCardScreen(vm: InsightsViewModel, onClose: () -> Unit) {
    var kind by remember { mutableStateOf(CardKind.Age) }
    var theme by remember { mutableStateOf("auto") }
    BackHandler(enabled = vm.generation !is Generation.Running, onBack = onClose)
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Yeni kart", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
            if (vm.generation !is Generation.Running) TextButton(onClick = onClose) { Text("Kapat", color = AccentColor) }
        }
        when (val g = vm.generation) {
            Generation.Idle -> {
                Text("Hangi hikâyeyi anlatalım?", color = MutedColor)
                CardKind.entries.forEach { k ->
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(SurfaceColor)
                            .border(if (kind == k) 2.dp else 1.dp, if (kind == k) AccentColor else Color.White.copy(alpha = 0.08f), RoundedCornerShape(18.dp))
                            .clickable { kind = k }.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Icon(k.icon, null, tint = AccentColor)
                        Column(Modifier.weight(1f)) {
                            Text(k.title, color = Color.White, fontWeight = FontWeight.Bold)
                            Text(k.subtitle, color = MutedColor, fontSize = 13.sp)
                        }
                        if (kind == k) Icon(Icons.Filled.CheckCircle, null, tint = AccentColor)
                    }
                }
                Text("Renk", color = Color.White, fontWeight = FontWeight.Bold)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    THEMES.forEach { (key, label, color) ->
                        Row(
                            Modifier.clip(CircleShape).background(Color.White.copy(alpha = if (theme == key) 0.12f else 0.04f))
                                .clickable { theme = key }.padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Box(Modifier.size(16.dp).background(color, CircleShape))
                            Text(label, color = Color.White, fontSize = 14.sp)
                        }
                    }
                }
                BigButton("Kartı üret") { vm.generate(kind, theme) }
                Text("Kart, hesabındaki saat verisinden üretilir.", color = MutedColor, fontSize = 12.sp)
            }
            is Generation.Running -> {
                val job = g.job
                val progress = job.optInt("progress")
                Box(Modifier.fillMaxWidth().padding(top = 16.dp), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(180.dp), contentAlignment = Alignment.Center) {
                        Ring(progress / 100f, AccentColor, 12.dp, Modifier.fillMaxSize())
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text("%$progress", fontSize = 40.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
                            val eta = job.optInt("etaMs")
                            if (eta > 0) Text("~${eta / 1000 + 1} sn", color = MutedColor, fontSize = 12.sp)
                        }
                    }
                }
                Text("Kartın üretiliyor", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                val stages = job.optJSONArray("stages")
                if (stages != null) for (i in 0 until stages.length()) {
                    val st = stages.getJSONObject(i)
                    val state = st.optString("state")
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        when (state) {
                            "done" -> Icon(Icons.Filled.CheckCircle, null, tint = SuccessColor, modifier = Modifier.size(22.dp))
                            "active" -> CircularProgressIndicator(color = AccentColor, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                            else -> Icon(Icons.Filled.RadioButtonUnchecked, null, tint = MutedColor, modifier = Modifier.size(22.dp))
                        }
                        Text(st.optString("label"), color = if (state == "pending") MutedColor else Color.White, fontSize = 15.sp)
                    }
                }
            }
            is Generation.Done -> {
                val r = g.job.optJSONObject("result")
                if (r != null) {
                    SvgView(r.optString("svg"), Modifier.fillMaxWidth().aspectRatio(0.8f).clip(RoundedCornerShape(18.dp)))
                    Text(r.optString("title"), color = Color.White, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
                    r.optJSONObject("analysis")?.optJSONArray("insights")?.let { Insights(List(it.length()) { i -> it.getString(i) }) }
                }
                if (vm.savedCardId != null) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Filled.CheckCircle, null, tint = SuccessColor)
                        Text("Kartlarına kaydedildi", color = SuccessColor, fontWeight = FontWeight.Bold)
                    }
                } else BigButton("Kaydet") { vm.save() }
                OutlinedButton(onClick = { vm.regenerate() }, modifier = Modifier.fillMaxWidth().height(50.dp), shape = CircleShape) {
                    Icon(Icons.Filled.Refresh, null); Spacer(Modifier.width(8.dp)); Text("Yeniden üret")
                }
            }
            is Generation.Failed -> {
                Text(g.message, color = Color(0xFFFFB0AB))
                BigButton("Tekrar dene") { vm.generate(kind, theme) }
            }
        }
    }
}
