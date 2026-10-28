package app.biyokart.android

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

class ApiException(message: String, val status: Int) : Exception(message) {
    val isUnauthorized get() = status == 401
}

/** Biyokart sunucusunun cihaz uçları. Harici kütüphane kullanmaz. */
class Api(private val baseUrl: String) {

    suspend fun login(email: String, password: String, deviceName: String, appVersion: String): JSONObject =
        call("POST", "/api/device/login", JSONObject()
            .put("email", email).put("password", password)
            .put("platform", "android").put("deviceName", deviceName).put("appVersion", appVersion))

    suspend fun pair(code: String, deviceName: String, appVersion: String): JSONObject =
        call("POST", "/api/device/pair", JSONObject()
            .put("code", code).put("platform", "android").put("deviceName", deviceName).put("appVersion", appVersion))

    /** Hiçbir şey sormadan hesap oluşturur; kullanıcı yalnızca paylaşım onayını verir */
    suspend fun register(deviceName: String, appVersion: String): JSONObject =
        call("POST", "/api/device/register", JSONObject().put("platform", "android").put("deviceName", deviceName).put("appVersion", appVersion))

    /** Paneldeki QR kodun içindeki tek kullanımlık anahtarla eşleş */
    suspend fun pairWithLink(linkToken: String, deviceName: String, appVersion: String): JSONObject =
        call("POST", "/api/device/pair", JSONObject()
            .put("token", linkToken).put("platform", "android").put("deviceName", deviceName).put("appVersion", appVersion))

    /** Panele şifresiz geçiş için 5 dakikalık giriş bağlantısı */
    /** [to]: panelde açılacak sekme (saglik, beslenme, kartlar) */
    suspend fun webLogin(token: String, to: String? = null): String =
        call("POST", "/api/device/web-login", JSONObject().apply { to?.let { put("to", it) } }, token).getString("url")

    suspend fun status(token: String): JSONObject = call("GET", "/api/device/me", null, token)

    suspend fun disconnect(token: String): JSONObject = call("DELETE", "/api/device/me", null, token)

    suspend fun ingest(token: String, payload: JSONObject): JSONObject = call("POST", "/api/ingest", payload, token)

    // --- Uygulama içi ekranlar -------------------------------------------------------------

    suspend fun summary(token: String): JSONObject = call("GET", "/api/device/summary", null, token)

    /** Elle tansiyon ölçümü (zaman şimdi) */
    suspend fun logBp(token: String, sys: Int, dia: Int, pulse: Int?): JSONObject =
        call("POST", "/api/device/bp/readings", JSONObject().put("sys", sys).put("dia", dia).put("pulse", pulse ?: JSONObject.NULL).put("at", java.time.Instant.now().toString()), token)

    /** 7 günlük ev ölçümünü başlatır */
    suspend fun startBpProgram(token: String): JSONObject = call("POST", "/api/device/bp/program", null, token)

    /** Ritim takibi: belirti kaydı (zaman şimdi; o saatteki nabızla eşleşme sunucuda yapılır) */
    suspend fun logSymptom(token: String, type: String, note: String, ecg: Boolean): JSONObject =
        call("POST", "/api/device/rhythm/symptoms", JSONObject().put("type", type).put("note", note).put("ecg", ecg).put("at", java.time.Instant.now().toString()), token)

    suspend fun cards(token: String): List<JSONObject> {
        val arr = call("GET", "/api/device/dashboard", null, token).getJSONArray("cards")
        return List(arr.length()) { arr.getJSONObject(it) }
    }

    suspend fun cardSvg(id: String, token: String): String = text("GET", "/api/device/cards/$id/svg", token)

    suspend fun deleteCard(id: String, token: String) { call("DELETE", "/api/device/cards/$id", null, token) }

    /** Hesaptaki saat verisinden kart üretimini başlatır */
    suspend fun startJob(type: String, theme: String, token: String): JSONObject =
        call("POST", "/api/device/jobs?type=$type&theme=$theme", JSONObject().put("account", true), token)

    suspend fun job(id: String, token: String): JSONObject = call("GET", "/api/device/jobs/$id", null, token)

    suspend fun regenerate(id: String, token: String): JSONObject = call("POST", "/api/device/jobs/$id/regenerate", JSONObject(), token)

    suspend fun save(jobId: String, token: String): JSONObject = call("POST", "/api/device/jobs/$jobId/save", JSONObject(), token).getJSONObject("card")

    private suspend fun text(method: String, path: String, token: String): String = withContext(Dispatchers.IO) {
        val conn = URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setLangHeaders()
            val status = conn.responseCode
            if (status !in 200..299) throw ApiException(L("Kart yüklenemedi ($status).", "Couldn't load the card ($status)."), status)
            conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } catch (e: IOException) {
            throw ApiException(L("Sunucuya ulaşılamadı.", "Couldn't reach the server."), 0)
        } finally {
            conn.disconnect()
        }
    }

    private suspend fun call(method: String, path: String, body: JSONObject?, token: String? = null): JSONObject =
        withContext(Dispatchers.IO) {
            val conn = try {
                URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection
            } catch (e: Exception) {
                throw ApiException(L("Sunucu adresi geçersiz.", "The server address is invalid."), 0)
            }
            try {
                conn.requestMethod = method
                conn.connectTimeout = 15_000
                conn.readTimeout = 60_000
                conn.setRequestProperty("Accept", "application/json")
                token?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
                conn.setLangHeaders()
                if (body != null) {
                    conn.doOutput = true
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
                }
                val status = conn.responseCode
                val stream = if (status in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                val json = runCatching { JSONObject(text) }.getOrDefault(JSONObject())
                if (status !in 200..299) throw ApiException(json.optString("error").ifEmpty { L("Beklenmeyen bir hata oluştu ($status).", "An unexpected error occurred ($status).") }, status)
                json
            } catch (e: IOException) {
                throw ApiException(L("Sunucuya ulaşılamadı. İnternet bağlantını ve sunucu adresini kontrol et.", "Couldn't reach the server. Check your internet connection and the server address."), 0)
            } finally {
                conn.disconnect()
            }
        }
}

/** Sunucu hata mesajlarını, bulguları ve önerileri uygulamanın dilinde ve saat diliminde döndürür */
private fun java.net.HttpURLConnection.setLangHeaders() {
    setRequestProperty("X-Biyokart-Lang", Lang.code)
    setRequestProperty("X-Biyokart-TZ", java.util.TimeZone.getDefault().id)
}
