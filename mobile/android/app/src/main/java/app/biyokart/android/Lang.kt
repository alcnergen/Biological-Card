package app.biyokart.android

import java.util.Locale

/** Uygulama dili: cihazın (ya da uygulamaya özel seçilen) dili Türkçeyse Türkçe, diğer her dilde İngilizce */
object Lang {
    val isTurkish: Boolean get() = Locale.getDefault().language == "tr"
    /** Sunucuya X-Biyokart-Lang başlığıyla gönderilir */
    val code: String get() = if (isTurkish) "tr" else "en"
}

/** Türkçe kaynak metin ve İngilizce karşılığı; her çağrıda güncel dile göre seçilir */
fun L(tr: String, en: String): String = if (Lang.isTurkish) tr else en

/** Yüzde: Türkçede %58, İngilizcede 58% */
fun pct(v: Int): String = if (Lang.isTurkish) "%$v" else "$v%"
