package app.biyokart.android

import android.content.Context
import android.os.Build
import android.provider.Settings
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.util.concurrent.TimeUnit

/** Cihaz anahtarı ve eşitleme durumu (uygulamaya özel depolama; yedeklenmez). */
class Prefs(context: Context) {
    private val p = context.getSharedPreferences("biyokart", Context.MODE_PRIVATE)

    var token: String?
        get() = p.getString("token", null)
        set(v) = p.edit().putString("token", v).apply()
    var server: String
        get() = p.getString("server", null) ?: BuildConfig.DEFAULT_SERVER
        set(v) = p.edit().putString("server", v).apply()
    var userName: String?
        get() = p.getString("userName", null)
        set(v) = p.edit().putString("userName", v).apply()
    var userEmail: String?
        get() = p.getString("userEmail", null)
        set(v) = p.edit().putString("userEmail", v).apply()
    var lastSyncAt: Long
        get() = p.getLong("lastSyncAt", 0)
        set(v) = p.edit().putLong("lastSyncAt", v).apply()
    var syncedThrough: String?
        get() = p.getString("syncedThrough", null)
        set(v) = p.edit().putString("syncedThrough", v).apply()
    var lastError: String?
        get() = p.getString("lastError", null)
        set(v) = p.edit().putString("lastError", v).apply()

    fun clear() = p.edit().clear().putString("server", server).apply()
}

object SyncManager {
    const val HISTORY_DAYS = 180L
    private const val WORK = "biyokart-sync"

    fun deviceName(context: Context): String =
        Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME) ?: "${Build.MANUFACTURER} ${Build.MODEL}"

    data class Outcome(val days: Int, val records: Int)

    /**
     * İzin verilen verileri okuyup gönderir. İlk eşitlemede son 6 ay, sonrakilerde son
     * eşitlemeden bu yana (son 3 gün dahil). Hiç izin yoksa yalnızca durum bildirilir,
     * böylece panel "izin geri alındı" gösterebilir.
     */
    suspend fun sync(context: Context): Outcome {
        val prefs = Prefs(context)
        val token = prefs.token ?: throw ApiException(L("Biyokart hesabına bağlı değilsin.", "You're not connected to a Biyokart account."), 401)
        val reader = HealthReader(context)
        val today = LocalDate.now()
        val earliest = today.minusDays(HISTORY_DAYS)
        val start = prefs.syncedThrough?.let { maxOf(earliest, LocalDate.parse(it).minusDays(3)) } ?: earliest

        val snapshot = reader.readDays(start, today)
        val payload = JSONObject()
            .put("source", snapshot.source)
            .put("device", JSONObject()
                .put("platform", "android")
                .put("name", deviceName(context))
                .put("model", "${Build.MANUFACTURER} ${Build.MODEL}")
                .put("appVersion", BuildConfig.VERSION_NAME))
            .put("permissions", JSONArray(snapshot.granted))
            .put("days", JSONArray(snapshot.days))
        val res = Api(prefs.server).ingest(token, payload)
        prefs.lastSyncAt = System.currentTimeMillis()
        prefs.lastError = null
        if (snapshot.days.isNotEmpty()) prefs.syncedThrough = today.toString()
        return Outcome(res.optInt("days"), res.optInt("records"))
    }

    /** Arka planda birkaç saatte bir eşitleme (arka plan okuma izni verildiyse çalışır) */
    fun schedule(context: Context) {
        val request = PeriodicWorkRequestBuilder<SyncWorker>(6, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, request)
    }

    fun cancel(context: Context) = WorkManager.getInstance(context).cancelUniqueWork(WORK)
}

class SyncWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val prefs = Prefs(applicationContext)
        if (prefs.token == null) return Result.success()
        val granted = runCatching { HealthReader(applicationContext).grantedPermissions() }.getOrDefault(emptySet())
        // Arka planda okuma izni yoksa Health Connect okumaya izin vermez; uygulama açılınca eşitlenir
        if (HealthReader.EXTRA_PERMISSIONS["background"] !in granted) return Result.success()
        return try {
            SyncManager.sync(applicationContext)
            Result.success()
        } catch (e: ApiException) {
            prefs.lastError = e.message
            if (e.isUnauthorized) {
                prefs.clear()
                SyncManager.cancel(applicationContext)
                Result.success()
            } else Result.retry()
        } catch (e: Exception) {
            prefs.lastError = e.message
            Result.retry()
        }
    }
}
