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

enum class Phase { NoHealthConnect, Connect, Permissions, Ready }

class MainViewModel(app: Application) : AndroidViewModel(app) {
    private val prefs = Prefs(app)
    private val reader = HealthReader(app)

    var phase by mutableStateOf(Phase.Connect)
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
        if (prefs.token == null) { phase = Phase.Connect; return@launch }
        granted = runCatching { reader.grantedKeys() }.getOrDefault(emptyList())
        phase = if (granted.any { it in HealthReader.DATA_PERMISSIONS }) Phase.Ready else Phase.Permissions
        if (phase == Phase.Ready && System.currentTimeMillis() - prefs.lastSyncAt > 15 * 60 * 1000) syncNow()
        else loadStatus()
    }

    fun connectWithCode(code: String) = authenticate { api ->
        api.pair(code, SyncManager.deviceName(getApplication()), BuildConfig.VERSION_NAME)
    }

    fun connectWithEmail(email: String, password: String) = authenticate { api ->
        api.login(email.trim(), password, SyncManager.deviceName(getApplication()), BuildConfig.VERSION_NAME)
    }

    private fun authenticate(call: suspend (Api) -> org.json.JSONObject) = viewModelScope.launch {
        var url = server.trim()
        if (!url.startsWith("http")) url = "https://$url"
        busy = true; error = null
        try {
            val res = call(Api(url))
            prefs.server = url
            prefs.token = res.getString("token")
            val user = res.getJSONObject("user")
            prefs.userName = user.optString("name")
            prefs.userEmail = user.optString("email")
            userEmail = prefs.userEmail
            server = url
            phase = Phase.Permissions
        } catch (e: Exception) {
            error = e.message
        } finally { busy = false }
    }

    /** Health Connect izin ekranından dönünce */
    fun onPermissionsResult(result: Set<String>) = viewModelScope.launch {
        granted = HealthReader.DATA_PERMISSIONS.filterValues { it in result }.keys.toList() +
            HealthReader.EXTRA_PERMISSIONS.filterValues { it in result }.keys
        if (granted.none { it in HealthReader.DATA_PERMISSIONS }) {
            error = "Hiçbir sağlık verisine izin verilmedi. Kart üretmek için en az birini açmalısın."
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
            info = if (out.days > 0) "${out.days} günlük veri gönderildi." else "Gönderilecek yeni veri yok."
            lastSyncAt = prefs.lastSyncAt
            loadStatus()
        } catch (e: ApiException) {
            if (e.isUnauthorized) signOut("Bu telefonun bağlantısı panelden kaldırılmış. Yeniden bağlan.") else error = e.message
        } catch (e: SecurityException) {
            error = "Health Connect okumaya izin vermedi. İzinleri kontrol et."
        } catch (e: Exception) {
            error = e.message ?: "Eşitleme başarısız oldu."
        } finally { syncing = false }
    }

    private suspend fun loadStatus() {
        val token = prefs.token ?: return
        try {
            val s = Api(prefs.server).status(token)
            totalDays = s.getJSONObject("health").optInt("totalDays")
            panelUrl = s.optString("panel")
        } catch (e: ApiException) {
            if (e.isUnauthorized) signOut("Bu telefonun bağlantısı panelden kaldırılmış. Yeniden bağlan.")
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
        phase = Phase.Connect
        error = message
    }
}

class MainActivity : ComponentActivity() {
    private lateinit var permissionLauncher: androidx.activity.result.ActivityResultLauncher<Set<String>>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val contract: ActivityResultContract<Set<String>, Set<String>> = PermissionController.createRequestPermissionResultContract()
        var onResult: (Set<String>) -> Unit = {}
        permissionLauncher = registerForActivityResult(contract) { onResult(it) }

        setContent {
            val vm: MainViewModel = viewModel()
            onResult = { vm.onPermissionsResult(it) }
            // Her öne gelişte izinleri yeniden oku (Health Connect ayarlarından değişmiş olabilir)
            LifecycleResumeEffect(Unit) {
                vm.refresh()
                onPauseOrDispose { }
            }
            MaterialTheme(colorScheme = darkColorScheme(primary = Accent, background = Bg, surface = Surface)) {
                Box(Modifier.fillMaxSize().background(Bg).systemBarsPadding().imePadding()) {
                    when (vm.phase) {
                        Phase.NoHealthConnect -> NoHealthConnectScreen { openHealthConnectInStore() }
                        Phase.Connect -> ConnectScreen(vm)
                        Phase.Permissions -> PermissionsScreen(vm) { permissionLauncher.launch(HealthReader.ALL_PERMISSIONS) }
                        Phase.Ready -> HomeScreen(vm, onManage = { openHealthConnectSettings() }, onOpenPanel = { url -> startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) })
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
    Headline("Health Connect gerekli", "Saatinin verisi telefonda Health Connect'te toplanır. Biyokart bu veriyi okuyabilmek için Health Connect'e ihtiyaç duyar.")
    PrimaryButton("Health Connect'i yükle", onClick = onInstall)
}

@Composable
private fun ConnectScreen(vm: MainViewModel) = Screen {
    var useCode by remember { mutableStateOf(true) }
    var code by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showServer by remember { mutableStateOf(false) }

    Logo()
    Headline("Saatinin verisi,\nsenin izninle.", "Biyokart, Health Connect'te izin verdiğin verileri okur ve hesabına eşitler. Galaxy Watch, Pixel Watch, Garmin ve Fitbit verileri dahil. Dosya ya da JSON ile uğraşmana gerek yok.")

    TabRow(selectedTabIndex = if (useCode) 0 else 1, containerColor = Surface, contentColor = Accent) {
        Tab(selected = useCode, onClick = { useCode = true }, text = { Text("Kodla bağlan") })
        Tab(selected = !useCode, onClick = { useCode = false }, text = { Text("E-posta ile giriş") })
    }

    Card {
        if (useCode) {
            Text("Panelde Cihazlar › Android ve Wear OS › Bağla ekranındaki 6 haneli kodu gir.", color = Muted, fontSize = 14.sp)
            OutlinedTextField(
                value = code, onValueChange = { v -> code = v.filter(Char::isDigit).take(6) },
                modifier = Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text("000000") },
                textStyle = LocalTextStyle.current.copy(fontSize = 30.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, letterSpacing = 6.sp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            )
        } else {
            OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text("E-posta") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email))
            OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Şifre") }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
        }
        TextButton(onClick = { showServer = !showServer }) { Text(if (showServer) "Sunucu adresini gizle" else "Sunucu adresi", color = Muted) }
        if (showServer) {
            OutlinedTextField(vm.server, { vm.server = it }, Modifier.fillMaxWidth(), singleLine = true, label = { Text("Sunucu") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        }
    }
    ErrorText(vm.error)
    PrimaryButton("Bağlan", busy = vm.busy, enabled = if (useCode) code.length == 6 else email.isNotBlank() && password.isNotEmpty()) {
        if (useCode) vm.connectWithCode(code) else vm.connectWithEmail(email, password)
    }
}

private val PERMISSION_ROWS = listOf(
    Triple(Icons.Filled.Favorite, "Dinlenik nabız ve nabız", "Kalp sağlığı ve toparlanma"),
    Triple(Icons.Filled.MonitorHeart, "Kalp atış hızı değişkenliği (HRV)", "Stres ve toparlanma"),
    Triple(Icons.Filled.Air, "VO₂ maks", "Kardiyo kapasite ve biyolojik yaş"),
    Triple(Icons.Filled.Bedtime, "Uyku", "Uyku evreleri ve skoru"),
    Triple(Icons.Filled.DirectionsWalk, "Adım ve aktif kalori", "Günlük hareket"),
    Triple(Icons.Filled.History, "Geçmiş veri", "Son 6 ayı tek seferde getirmek için"),
    Triple(Icons.Filled.Sync, "Arka planda erişim", "Uygulama kapalıyken de eşitlemek için"),
)

@Composable
private fun PermissionsScreen(vm: MainViewModel, onRequest: () -> Unit) = Screen {
    Logo()
    vm.userEmail?.let {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Icons.Filled.CheckCircle, null, tint = Success, modifier = Modifier.size(18.dp))
            Text("$it hesabına bağlandın", color = Success, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
        }
    }
    Headline("Hangi verileri okuyalım?", "Bir sonraki ekranda Health Connect her veri türü için ayrı izin ister. Sadece istediklerini açabilirsin; kartlar izin verdiğin verilerle üretilir.")
    Card {
        PERMISSION_ROWS.forEach { (icon, title, sub) -> PermissionRow(icon, title, sub) }
    }
    Text("Veriler yalnızca senin Biyokart hesabına gönderilir. İzinleri istediğin an Ayarlar › Health Connect › Uygulama izinleri › Biyokart'tan değiştirebilirsin; izni kaldırılan veri okunmaz.",
        color = Muted, fontSize = 13.sp, lineHeight = 19.sp)
    ErrorText(vm.error)
    PrimaryButton("Sağlık verilerine erişime izin ver", onClick = onRequest)
}

@Composable
private fun PermissionRow(icon: ImageVector, title: String, sub: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        Icon(icon, null, tint = Accent, modifier = Modifier.size(24.dp))
        Column {
            Text(title, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Text(sub, color = Muted, fontSize = 13.sp)
        }
    }
}

private val LABELS = mapOf(
    "rhr" to "Dinlenik nabız", "hr" to "Nabız", "hrv" to "HRV", "vo2" to "VO₂ maks", "steps" to "Adım",
    "energy" to "Aktif kalori", "sleep" to "Uyku", "history" to "Geçmiş veri", "background" to "Arka plan",
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HomeScreen(vm: MainViewModel, onManage: () -> Unit, onOpenPanel: (String) -> Unit) = Screen {
    var confirm by remember { mutableStateOf(false) }
    Logo()
    Card {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.size(9.dp).background(Success, CircleShape))
            Text("Eşitleme açık", color = Success, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        }
        Text(vm.totalDays?.let { "$it günlük veri" } ?: "Hesabın", fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = Color.White)
        Text(
            if (vm.lastSyncAt > 0) "Son eşitleme " + DateUtils.getRelativeTimeSpanString(vm.lastSyncAt, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS) else "Henüz eşitlenmedi",
            color = Muted,
        )
        vm.info?.let { Text(it, color = Muted, fontSize = 13.sp) }
        PrimaryButton(if (vm.syncing) "Eşitleniyor…" else "Şimdi eşitle", busy = vm.syncing) { vm.syncNow() }
    }
    ErrorText(vm.error)
    Card {
        Text("İzin verilen veriler", color = Color.White, fontWeight = FontWeight.Bold)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            vm.granted.forEach { key ->
                Text(LABELS[key] ?: key, color = Color.White, fontSize = 13.sp,
                    modifier = Modifier.background(Color.White.copy(alpha = 0.07f), CircleShape).padding(horizontal = 12.dp, vertical = 6.dp))
            }
        }
        if ("background" !in vm.granted) {
            Text("Arka planda erişim kapalı: veriler uygulamayı açtığında eşitlenir.", color = Warning, fontSize = 13.sp)
        }
        TextButton(onClick = onManage, contentPadding = PaddingValues(0.dp)) { Text("İzinleri Health Connect'te yönet") }
        vm.panelUrl?.let { url -> TextButton(onClick = { onOpenPanel(url) }, contentPadding = PaddingValues(0.dp)) { Text("Kartlarını panelde gör") } }
        TextButton(onClick = { confirm = true }, contentPadding = PaddingValues(0.dp)) { Text("Bağlantıyı kes", color = Color(0xFFFF8A84)) }
    }
    vm.userEmail?.let { Text("$it · ${Uri.parse(vm.server).host}", color = Muted, fontSize = 12.sp) }

    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Bağlantı kesilsin mi?") },
            text = { Text("Bu telefon artık veri göndermez. Daha önce gönderilen veriler hesabında kalır; silmek için paneli kullan.") },
            confirmButton = { TextButton(onClick = { confirm = false; vm.disconnect() }) { Text("Bağlantıyı kes", color = Color(0xFFFF8A84)) } },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Vazgeç") } },
        )
    }
}
