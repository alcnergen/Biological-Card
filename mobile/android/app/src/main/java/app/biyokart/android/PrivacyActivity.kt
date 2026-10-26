package app.biyokart.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Health Connect izin ekranından açılan gizlilik açıklaması (Health Connect tarafından zorunlu). */
class PrivacyActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            Column(
                Modifier.fillMaxSize().background(Color(0xFF0B0B10)).systemBarsPadding()
                    .verticalScroll(rememberScrollState()).padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Text(L("Biyokart sağlık verini nasıl kullanır?", "How does Biyokart use your health data?"), color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.ExtraBold)
                listOf(
                    L("Neyi okur: Yalnızca izin verdiğin türleri okur: dinlenik nabız, nabız, HRV, VO₂ maks, tansiyon, kan oksijeni, solunum hızı, adım, aktif kalori ve uyku. Hiçbir veriyi Health Connect'e yazmaz.", "What it reads: Only the types you allow: resting heart rate, heart rate, HRV, VO₂ max, blood pressure, blood oxygen, respiratory rate, steps, active calories and sleep. It never writes any data to Health Connect."),
                    L("Ne için: Biyolojik yaşını hesaplamak, kalp, tansiyon ve uyku için kılavuzlara dayalı geri bildirim vermek ve kartlara dönüştürmek için.", "What for: To calculate your biological age, give guideline-based feedback on your heart, blood pressure and sleep, and turn it into cards."),
                    L("Nereye gönderir: Günlük özetler (ham ölçümler değil) yalnızca bağladığın Biyokart hesabına şifreli bağlantıyla gönderilir. Veriler satılmaz, reklam için kullanılmaz.", "Where it sends it: Daily summaries (not raw measurements) are sent over an encrypted connection only to the Biyokart account you connect. Data is never sold or used for advertising."),
                    L("Kontrol sende: İzinleri Ayarlar › Health Connect › Uygulama izinleri › Biyokart'tan istediğin an kapatabilirsin. Uygulamada \"Bağlantıyı kes\" ile gönderimi durdurur, paneldeki Cihazlar sekmesinden gönderilmiş verileri silebilirsin.", "You're in control: Turn off permissions anytime in Settings › Health Connect › App permissions › Biyokart. Use \"Disconnect\" in the app to stop sending, and delete data already sent from the Devices tab in the dashboard."),
                ).forEach { Text(it, color = Color(0xFFD6D4DC), fontSize = 15.sp, lineHeight = 22.sp) }
            }
        }
    }
}
