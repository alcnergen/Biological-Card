package app.biyokart.android

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.util.concurrent.TimeUnit

/**
 * 7 günlük ev ölçümü sırasında sabah 07:30 ve akşam 20:30 hatırlatma.
 * Programın kalan oturumları için tek seferlik işler kurulur; program bitince kaldırılır.
 */
object BpReminders {
    private const val TAG = "bp-reminder"
    const val CHANNEL = "bp"

    fun sync(context: Context, program: JSONObject?) {
        val wm = WorkManager.getInstance(context)
        wm.cancelAllWorkByTag(TAG)
        if (program == null || program.optBoolean("complete")) return
        val start = runCatching { LocalDate.parse(program.optString("startDate")) }.getOrNull() ?: return
        val days = program.optInt("days", 7)
        val today = program.optJSONObject("today")
        val now = LocalDateTime.now()
        for (i in 0 until days) {
            val day = start.plusDays(i.toLong())
            for ((hour, minute, morning) in listOf(Triple(7, 30, true), Triple(20, 30, false))) {
                val at = day.atTime(hour, minute)
                if (!at.isAfter(now)) continue
                // Bugünün bu oturumunda iki ölçüm yapıldıysa hatırlatma
                if (day == now.toLocalDate() && today != null && today.optInt(if (morning) "morning" else "evening") >= 2) continue
                val request = OneTimeWorkRequestBuilder<BpReminderWorker>()
                    .setInitialDelay(Duration.between(now, at).toMillis(), TimeUnit.MILLISECONDS)
                    .setInputData(workDataOf("morning" to morning))
                    .addTag(TAG)
                    .build()
                wm.enqueueUniqueWork("$TAG-$day-${if (morning) "m" else "e"}", ExistingWorkPolicy.REPLACE, request)
            }
        }
    }

    fun canNotify(context: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
}

class BpReminderWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        if (!BpReminders.canNotify(applicationContext)) return Result.success()
        val nm = applicationContext.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(BpReminders.CHANNEL, L("Tansiyon hatırlatmaları", "Blood pressure reminders"), NotificationManager.IMPORTANCE_DEFAULT))
        val morning = inputData.getBoolean("morning", true)
        val open = PendingIntent.getActivity(
            applicationContext, 0,
            Intent(applicationContext, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val n = android.app.Notification.Builder(applicationContext, BpReminders.CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(L("Tansiyon ölçme zamanı", "Time to measure your blood pressure"))
            .setContentText(
                if (morning) L("Sabah ölçümü: ilaçtan ve kahvaltıdan önce, 5 dakika oturup bir dakika arayla iki kez ölç.", "Morning reading: before medication and breakfast, sit for 5 minutes and measure twice, one minute apart.")
                else L("Akşam ölçümü: yemekten önce, 5 dakika oturup bir dakika arayla iki kez ölç.", "Evening reading: before dinner, sit for 5 minutes and measure twice, one minute apart.")
            )
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        nm.notify(if (morning) 701 else 702, n)
        return Result.success()
    }
}
