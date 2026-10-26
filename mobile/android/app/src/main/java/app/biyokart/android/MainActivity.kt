package app.biyokart.android

import android.app.Application
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.text.format.DateUtils
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.launch

private val Bg = Color(0xFF0B0B10)
private val Surface = Color(0xFF15151E)
private val Accent = Color(0xFFFF8A3D)
private val Muted = Color(0xFFA3A1AD)
private val Success = Color(0xFF3DDC97)
private val Warning = Color(0xFFFFC266)
private val Brand = Brush.linearGradient(listOf(Color(0xFFFFB23D), Accent, Color(0xFFFF5E57)))

enum class Phase { NoHealthConnect, Welcome, Ready }

class MainViewModel(app: Application) : AndroidViewModel(app) {
    private val prefs = Prefs(app)
    private val reader = HealthReader(app)

    var phase by mutableStateOf(Phase.Welcome)
    var server by mutableStateOf(prefs.server)
    var busy by mutableStateOf(false)
    var syncing by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var info by mutableStateOf<String?>(null)
    var granted by mutableStateOf<List<String>>(emptyList())
    var totalDays by mutableStateOf<Int?>(null)
    var panelUrl by mutableStateOf<String?>(null)
    var userEmail by mutableStateOf(prefs.userEmail)
    var lastSyncAt by mutableStateOf(prefs.lastSyncAt)

    /** Uygulama her öne geldiğinde: izinleri yeniden oku, izin varsa eşitle */
    fun refresh() = viewModelScope.launch {
        if (HealthReader.sdkStatus(getApplication()) != HealthConnectClient.SDK_AVAILABLE) { phase = Phase.NoHealthConnect; return@launch }
        if (prefs.token == null) { phase = Phase.Welcome; return@launch }
        granted = runCatching { reader.grantedKeys() }.getOrDefault(emptyList())
        phase = if (granted.any { it in HealthReader.DATA_PERMISSIONS }) Phase.Ready else Phase.Welcome
        if (phase == Phase.Ready && System.currentTimeMillis() - prefs.lastSyncAt > 15 * 60 * 1000) syncNow()
        else loadStatus()
    }

    /**
     * Tek dokunuş: hesap yoksa sessizce oluştur, ardından Health Connect'in paylaşım onayını göster.
     * [requestPermissions] izin ekranını açar (Activity'de kayıtlı).
     */
    fun shareTapped(requestPermissions: () -> Unit) = viewModelScope.launch {
        error = null
        if (prefs.token == null) {
            busy = true
            try {
                saveAuth(Api(normalizedServer()).register(SyncManager.deviceName(getApplication()), BuildConfig.VERSION_NAME))
            } catch (e: Exception) {
                error = e.message
                return@launch
            } finally { busy = false }
        }
        requestPermissions()
    }

    /** Paneldeki QR kod: biyokart://bagla?t=…&s=… ya da https://alan/bagla?t=… */
    fun handleLink(uri: Uri, requestPermissions: () -> Unit) = viewModelScope.launch {
        val isPair = (uri.scheme == "biyokart" && uri.host == "bagla") || (uri.scheme == "https" && uri.path.orEmpty().startsWith("/bagla"))
        val linkToken = uri.getQueryParameter("t")
        if (!isPair || linkToken.isNullOrBlank()) return@launch
        server = uri.getQueryParameter("s") ?: "https://${uri.host}"
        busy = true; error = null
        try {
            val res = Api(normalizedServer()).pairWithLink(linkToken, SyncManager.deviceName(getApplication()), BuildConfig.VERSION_NAME)
            // Telefon başka bir hesaba bağlıysa o bağlantı bırakılır (veriler o hesapta kalır)
            prefs.token?.let { old -> runCatching { Api(prefs.server).disconnect(old) } }
            prefs.clear()
            saveAuth(res)
            phase = Phase.Welcome
            requestPermissions()
        } catch (e: Exception) {
            error = e.message
        } finally { busy = false }
    }

    /** Kartları şifre sormadan panelde aç */
    fun openPanel(to: String? = null, open: (String) -> Unit) = viewModelScope.launch {
        val token = prefs.token ?: return@launch
        try { open(Api(prefs.server).webLogin(token, to)) } catch (e: Exception) { error = e.message }
    }

    private fun normalizedServer(): String {
        var url = server.trim()
        if (!url.startsWith("http")) url = "https://$url"
        return url
    }

    private fun saveAuth(res: org.json.JSONObject) {
        prefs.server = normalizedServer()
        prefs.token = res.getString("token")
        val user = res.getJSONObject("user")
        prefs.userName = user.optString("name")
        prefs.userEmail = user.optString("email").takeIf { it.isNotEmpty() && it != "null" }
        userEmail = prefs.userEmail
        server = prefs.server
    }

    fun connectWithCode(code: String) = authenticate { api ->
        api.pair(code, SyncManager.deviceName(getApplication()), BuildConfig.VERSION_NAME)
    }

    fun connectWithEmail(email: String, password: String) = authenticate { api ->
        api.login(email.trim(), password, SyncManager.deviceName(getApplication()), BuildConfig.VERSION_NAME)
    }

    private fun authenticate(call: suspend (Api) -> org.json.JSONObject) = viewModelScope.launch {
        busy = true; error = null
        try {
            saveAuth(call(Api(normalizedServer())))
            phase = Phase.Welcome
        } catch (e: Exception) {
            error = e.message
        } finally { busy = false }
    }

    /** Health Connect izin ekranından dönünce */
    fun onPermissionsResult(result: Set<String>) = viewModelScope.launch {
        granted = HealthReader.DATA_PERMISSIONS.filterValues { it in result }.keys.toList() +
            HealthReader.EXTRA_PERMISSIONS.filterValues { it in result }.keys
        if (granted.none { it in HealthReader.DATA_PERMISSIONS }) {
            error = L("Hiçbir sağlık verisine izin verilmedi. Kart üretmek için en az birini açmalısın.", "No health data was allowed. Turn on at least one type to generate cards.")
            return@launch
        }
        error = null
        phase = Phase.Ready
        SyncManager.schedule(getApplication())
        syncNow()
    }

    fun syncNow() = viewModelScope.launch {
        if (syncing) return@launch
        syncing = true; error = null
        try {
            val out = SyncManager.sync(getApplication())
            info = if (out.days > 0) L("${out.days} günlük veri gönderildi.", "${out.days} days of data sent.") else L("Gönderilecek yeni veri yok.", "No new data to send.")
            lastSyncAt = prefs.lastSyncAt
            loadStatus()
        } catch (e: ApiException) {
            if (e.isUnauthorized) signOut(L("Bu telefonun bağlantısı panelden kaldırılmış. Yeniden bağlan.", "This phone was removed in the dashboard. Connect again.")) else error = e.message
        } catch (e: SecurityException) {
            error = L("Health Connect okumaya izin vermedi. İzinleri kontrol et.", "Health Connect didn't allow reading. Check the permissions.")
        } catch (e: Exception) {
            error = e.message ?: L("Eşitleme başarısız oldu.", "Sync failed.")
        } finally { syncing = false }
    }

    private suspend fun loadStatus() {
        val token = prefs.token ?: return
        try {
            val s = Api(prefs.server).status(token)
            totalDays = s.getJSONObject("health").optInt("totalDays")
            panelUrl = s.optString("panel")
        } catch (e: ApiException) {
            if (e.isUnauthorized) signOut(L("Bu telefonun bağlantısı panelden kaldırılmış. Yeniden bağlan.", "This phone was removed in the dashboard. Connect again."))
        } catch (_: Exception) { }
    }

    fun disconnect() = viewModelScope.launch {
        prefs.token?.let { runCatching { Api(prefs.server).disconnect(it) } }
        signOut(null)
    }

    private fun signOut(message: String?) {
        SyncManager.cancel(getApplication())
        prefs.clear()
        totalDays = null; userEmail = null; lastSyncAt = 0
        phase = Phase.Welcome
        error = message
    }
}

class MainActivity : ComponentActivity() {
    private lateinit var permissionLauncher: androidx.activity.result.ActivityResultLauncher<Set<String>>
    private var pendingLink by mutableStateOf<Uri?>(null)
    private var onLink: (Uri) -> Unit = {}

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.data?.let { onLink(it) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) pendingLink = intent?.data
        enableEdgeToEdge()
        val contract: ActivityResultContract<Set<String>, Set<String>> = PermissionController.createRequestPermissionResultContract()
        var onResult: (Set<String>) -> Unit = {}
        permissionLauncher = registerForActivityResult(contract) { onResult(it) }
        val requestPermissions = { permissionLauncher.launch(HealthReader.ALL_PERMISSIONS) }

        setContent {
            val vm: MainViewModel = viewModel()
            onResult = { vm.onPermissionsResult(it) }
            // QR kod ya da bağlantıyla açıldıysa kendiliğinden eşleş ve paylaşım onayını göster
            LaunchedEffect(pendingLink) {
                pendingLink?.let { uri -> vm.handleLink(uri, requestPermissions); pendingLink = null }
            }
            onLink = { uri -> vm.handleLink(uri, requestPermissions) }
            // Her öne gelişte izinleri yeniden oku (Health Connect ayarlarından değişmiş olabilir)
            LifecycleResumeEffect(Unit) {
                vm.refresh()
                onPauseOrDispose { }
            }
            MaterialTheme(colorScheme = darkColorScheme(primary = Accent, background = Bg, surface = Surface)) {
                Box(Modifier.fillMaxSize().background(Bg).systemBarsPadding().imePadding()) {
                    when (vm.phase) {
                        Phase.NoHealthConnect -> NoHealthConnectScreen { openHealthConnectInStore() }
                        Phase.Welcome -> WelcomeScreen(vm, onShare = { vm.shareTapped(requestPermissions) })
                        Phase.Ready -> MainTabs(vm) {
                            HomeScreen(vm, onManage = { openHealthConnectSettings() }, onOpenPanel = {
                                vm.openPanel { url -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                            })
                        }
                    }
                }
            }
        }
    }

    private fun openHealthConnectSettings() {
        startActivity(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
    }

    private fun openHealthConnectInStore() {
        val uri = Uri.parse("market://details?id=${HealthReader.PROVIDER}&url=healthconnect%3A%2F%2Fonboarding")
        startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending"))
    }
}

// --- Bileşenler ------------------------------------------------------------------

@Composable
private fun Screen(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
        content = content,
    )
}

@Composable
private fun Logo() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Box(Modifier.size(34.dp, 38.dp).background(Brand, RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.MonitorHeart, null, tint = Color.Black, modifier = Modifier.size(20.dp))
        }
        Text("Biyokart", fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
    }
}

@Composable
private fun Card(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().background(Surface, RoundedCornerShape(24.dp))
            .border(1.dp, Color.White.copy(alpha = 0.08f), RoundedCornerShape(24.dp)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        content = content,
    )
}

@Composable
private fun PrimaryButton(text: String, busy: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick, enabled = enabled && !busy,
        modifier = Modifier.fillMaxWidth().height(54.dp),
        shape = CircleShape,
        colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Color(0xFF160B05)),
    ) {
        if (busy) { CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = Color.Black); Spacer(Modifier.width(10.dp)) }
        Text(text, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

@Composable
private fun ErrorText(text: String?) {
    if (text == null) return
    Row(
        Modifier.fillMaxWidth().background(Color(0x1FFF5E57), RoundedCornerShape(14.dp)).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Icons.Filled.Warning, null, tint = Color(0xFFFFB0AB))
        Text(text, color = Color(0xFFFFB0AB), fontSize = 14.sp)
    }
}

@Composable
private fun Headline(title: String, body: String) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(title, fontSize = 32.sp, lineHeight = 36.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
        Text(body, color = Muted, fontSize = 16.sp, lineHeight = 23.sp)
    }
}

// --- Ekranlar ------------------------------------------------------------------------

@Composable
private fun NoHealthConnectScreen(onInstall: () -> Unit) = Screen {
    Logo()
    Headline(L("Health Connect gerekli", "Health Connect is required"), L("Saatinin verisi telefonda Health Connect'te toplanır. Biyokart bu veriyi okuyabilmek için Health Connect'e ihtiyaç duyar.", "Your watch data is collected in Health Connect on your phone. Biyokart needs Health Connect to read it."))
    PrimaryButton(L("Health Connect'i yükle", "Install Health Connect"), onClick = onInstall)
}

private val SHARED_DATA = listOf(
    Icons.Filled.Favorite to L("Dinlenik nabız ve nabız", "Resting heart rate and heart rate"),
    Icons.Filled.MonitorHeart to L("Kalp atış hızı değişkenliği (HRV)", "Heart rate variability (HRV)"),
    Icons.Filled.Bloodtype to L("Tansiyon ve kan oksijeni", "Blood pressure and blood oxygen"),
    Icons.Filled.Air to L("VO₂ maks", "VO₂ max"),
    Icons.Filled.Bedtime to L("Uyku evreleri", "Sleep stages"),
    Icons.Filled.DirectionsWalk to L("Adım ve aktif kalori", "Steps and active calories"),
    Icons.Filled.History to L("Son 6 ayın geçmişi", "History of the last 6 months"),
)

/** İlk ekran. Tek iş: kullanıcıdan sağlık verisini paylaşma onayı almak. */
@Composable
private fun WelcomeScreen(vm: MainViewModel, onShare: () -> Unit) = Screen {
    var showAccount by remember { mutableStateOf(false) }
    Logo()
    Headline(L("Saatinin verisi,\ntek dokunuşla.", "Your watch data,\nin one tap."), L("Paylaşmayı onayla; Galaxy Watch, Pixel Watch, Garmin ya da Fitbit verilerin Health Connect üzerinden Biyokart'a kendiliğinden eşitlensin. Dosya, kod ya da şifre yok.", "Approve sharing and your Galaxy Watch, Pixel Watch, Garmin or Fitbit data syncs to Biyokart automatically through Health Connect. No files, codes or passwords."))
    vm.userEmail?.let {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Filled.Link, null, tint = Success, modifier = Modifier.size(18.dp))
            Text(L("$it hesabına bağlanacak", "Will connect to $it"), color = Success, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
        }
    }
    Card {
        Text(L("Paylaşılacak veriler", "Data to be shared"), color = Color.White, fontWeight = FontWeight.Bold)
        SHARED_DATA.forEach { (icon, title) ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Icon(icon, null, tint = Accent, modifier = Modifier.size(22.dp))
                Text(title, color = Color.White, fontSize = 15.sp)
            }
        }
        Text(L("Bir sonraki ekranda Health Connect hangi verilerin paylaşılacağını tek tek sorar; istemediğini kapatabilirsin.", "On the next screen Health Connect asks about each type of data; you can turn off anything you don't want to share."), color = Muted, fontSize = 13.sp)
    }
    ErrorText(vm.error)
    PrimaryButton(L("Verilerimi Biyokart ile paylaş", "Share my data with Biyokart"), busy = vm.busy, onClick = onShare)
    Text(L("Veriler yalnızca senin Biyokart hesabına gönderilir. Paylaşımı istediğin an Ayarlar › Health Connect › Uygulama izinleri › Biyokart'tan kapatabilirsin.", "Data is sent only to your Biyokart account. You can stop sharing anytime in Settings › Health Connect › App permissions › Biyokart."),
        color = Muted, fontSize = 13.sp, lineHeight = 19.sp)
    if (vm.userEmail == null) {
        TextButton(onClick = { showAccount = !showAccount }, modifier = Modifier.fillMaxWidth()) { Text(L("Zaten hesabım var", "I already have an account")) }
        if (showAccount) AccountConnect(vm)
    }
}

/** QR okutulamıyorsa: panelden alınan kodla ya da e-postayla bağlan */
@Composable
private fun AccountConnect(vm: MainViewModel) {
    var useCode by remember { mutableStateOf(true) }
    var code by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    Card {
        Text(L("En kolayı paneldeki QR kodu telefonunun kamerasıyla okutmak. Okutamıyorsan:", "The easiest way is to scan the QR code in the dashboard with your phone's camera. If you can't:"), color = Muted, fontSize = 14.sp)
        TabRow(selectedTabIndex = if (useCode) 0 else 1, containerColor = Surface, contentColor = Accent) {
            Tab(selected = useCode, onClick = { useCode = true }, text = { Text(L("Kodla", "With code")) })
            Tab(selected = !useCode, onClick = { useCode = false }, text = { Text(L("E-posta ile", "With email")) })
        }
        if (useCode) {
            OutlinedTextField(
                value = code, onValueChange = { v -> code = v.filter(Char::isDigit).take(6) },
                modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text("000000") },
                textStyle = LocalTextStyle.current.copy(fontSize = 28.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, letterSpacing = 6.sp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            )
        } else {
            OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text(L("E-posta", "Email")) }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text(L("Şifre", "Password")) }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        }
        OutlinedTextField(vm.server, { vm.server = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text(L("Sunucu adresi", "Server address")) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        PrimaryButton(L("Bağlan", "Connect"), busy = vm.busy, enabled = if (useCode) code.length == 6 else email.isNotBlank() && password.isNotEmpty()) {
            if (useCode) vm.connectWithCode(code) else vm.connectWithEmail(email, password)
        }
    }
}

private val LABELS get() = mapOf(
    "rhr" to L("Dinlenik nabız", "Resting heart rate"), "hr" to L("Nabız", "Heart rate"), "hrv" to "HRV", "vo2" to L("VO₂ maks", "VO₂ max"), "steps" to L("Adım", "Steps"),
    "energy" to L("Aktif kalori", "Active calories"), "sleep" to L("Uyku", "Sleep"), "spo2" to L("Kan oksijeni", "Blood oxygen"), "resp" to L("Solunum", "Breathing"), "bp" to L("Tansiyon", "Blood pressure"),
    "history" to L("Geçmiş veri", "Historical data"), "background" to L("Arka plan", "Background"),
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HomeScreen(vm: MainViewModel, onManage: () -> Unit, onOpenPanel: () -> Unit) = Screen {
    var confirm by remember { mutableStateOf(false) }
    Logo()
    Card {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.size(9.dp).background(Success, CircleShape))
            Text(L("Eşitleme açık", "Sync is on"), color = Success, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        }
        Text(vm.totalDays?.let { L("$it günlük veri", "$it days of data") } ?: L("Hesabın", "Your account"), fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
        Text(
            if (vm.lastSyncAt > 0) L("Son eşitleme ", "Last synced ") + DateUtils.getRelativeTimeSpanString(vm.lastSyncAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS) else L("Henüz eşitlenmedi", "Not synced yet"),
            color = Muted,
        )
        vm.info?.let { Text(it, color = Muted, fontSize = 13.sp) }
        PrimaryButton(if (vm.syncing) L("Eşitleniyor…", "Syncing…") else L("Şimdi eşitle", "Sync now"), busy = vm.syncing) { vm.syncNow() }
    }
    ErrorText(vm.error)
    Card {
        Text(L("İzin verilen veriler", "Allowed data"), color = Color.White, fontWeight = FontWeight.Bold)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            vm.granted.forEach { key ->
                Text(LABELS[key] ?: key, color = Color.White, fontSize = 13.sp,
                    modifier = Modifier.background(Color.White.copy(alpha = 0.07f), CircleShape).padding(horizontal = 12.dp, vertical = 6.dp))
            }
        }
        if ("background" !in vm.granted) {
            Text(L("Arka planda erişim kapalı: veriler uygulamayı açtığında eşitlenir.", "Background access is off: data syncs when you open the app."), color = Warning, fontSize = 13.sp)
        }
        TextButton(onClick = onManage, contentPadding = PaddingValues(0.dp)) { Text(L("İzinleri Health Connect'te yönet", "Manage permissions in Health Connect")) }
        TextButton(onClick = onOpenPanel, contentPadding = PaddingValues(0.dp)) { Text(L("Kartlarını panelde gör", "See your cards in the dashboard")) }
        TextButton(onClick = { confirm = true }, contentPadding = PaddingValues(0.dp)) { Text(L("Bağlantıyı kes", "Disconnect"), color = Color(0xFFFF8A84)) }
    }
    Text(listOfNotNull(vm.userEmail, Uri.parse(vm.server).host).joinToString(" · "), color = Muted, fontSize = 12.sp)

    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text(L("Bağlantı kesilsin mi?", "Disconnect?")) },
            text = { Text(L("Bu telefon artık veri göndermez. Daha önce gönderilen veriler hesabında kalır; silmek için paneli kullan.", "This phone will stop sending data. Data sent earlier stays in your account; use the dashboard to delete it.")) },
            confirmButton = { TextButton(onClick = { confirm = false; vm.disconnect() }) { Text(L("Bağlantıyı kes", "Disconnect"), color = Color(0xFFFF8A84)) } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text(L("Vazgeç", "Cancel")) } },
        )
    }
}
