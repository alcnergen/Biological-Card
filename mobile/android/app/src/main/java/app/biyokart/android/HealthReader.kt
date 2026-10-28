package app.biyokart.android

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.Vo2MaxRecord
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import org.json.JSONArray
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * Health Connect'ten yalnızca kullanıcının izin verdiği verileri okur ve günlük özetlere indirger.
 * Galaxy Watch, Pixel Watch, Garmin ve Fitbit gibi saatler verilerini Health Connect'e yazar.
 */
class HealthReader(private val context: Context) {

    val client: HealthConnectClient by lazy { HealthConnectClient.getOrCreate(context) }

    companion object {
        const val PROVIDER = "com.google.android.apps.healthdata"

        /** Sunucudaki izin anahtarı → Health Connect okuma izni */
        val DATA_PERMISSIONS: Map<String, String> = linkedMapOf(
            "rhr" to HealthPermission.getReadPermission(RestingHeartRateRecord::class),
            "hr" to HealthPermission.getReadPermission(HeartRateRecord::class),
            "hrv" to HealthPermission.getReadPermission(HeartRateVariabilityRmssdRecord::class),
            "vo2" to HealthPermission.getReadPermission(Vo2MaxRecord::class),
            "steps" to HealthPermission.getReadPermission(StepsRecord::class),
            "energy" to HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
            "sleep" to HealthPermission.getReadPermission(SleepSessionRecord::class),
            "spo2" to HealthPermission.getReadPermission(OxygenSaturationRecord::class),
            "resp" to HealthPermission.getReadPermission(RespiratoryRateRecord::class),
            "bp" to HealthPermission.getReadPermission(BloodPressureRecord::class),
        )

        /** 30 günden eski veri ve uygulama kapalıyken okuma. Eski Health Connect sürümlerinde bulunmayabilir. */
        val EXTRA_PERMISSIONS: Map<String, String> = linkedMapOf(
            "history" to HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY,
            "background" to HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND,
        )

        val ALL_PERMISSIONS: Set<String> = (DATA_PERMISSIONS.values + EXTRA_PERMISSIONS.values).toSet()

        fun sdkStatus(context: Context): Int = HealthConnectClient.getSdkStatus(context, PROVIDER)

        private val SOURCE_NAMES = mapOf(
            "com.sec.android.app.shealth" to "Galaxy Watch",
            "com.google.android.apps.fitness" to "Pixel Watch",
            "com.fitbit.FitbitMobile" to "Fitbit",
            "com.garmin.android.apps.connectmobile" to "Garmin",
            "com.ouraring.oura" to "Oura",
            "com.withings.wiscale2" to "Withings",
            "com.huawei.health" to "Huawei Health",
            "com.xiaomi.wearable" to "Xiaomi",
            "com.polar.polarflow" to "Polar",
        )
    }

    suspend fun grantedPermissions(): Set<String> = client.permissionController.getGrantedPermissions()

    /** İzin verilen veri türlerinin sunucu anahtarları */
    suspend fun grantedKeys(): List<String> {
        val granted = grantedPermissions()
        return (DATA_PERMISSIONS + EXTRA_PERMISSIONS).filterValues { it in granted }.keys.toList()
    }

    data class Snapshot(val days: List<JSONObject>, val source: String, val granted: List<String>)

    /** [start, end] aralığındaki günlük özetler */
    suspend fun readDays(start: LocalDate, end: LocalDate): Snapshot {
        val granted = grantedPermissions()
        fun has(key: String) = DATA_PERMISSIONS[key] in granted
        val zone = ZoneId.systemDefault()
        val range = TimeRangeFilter.between(start.atStartOfDay(), end.plusDays(1).atStartOfDay())
        val days = sortedMapOf<String, JSONObject>()
        fun day(date: LocalDate): JSONObject = days.getOrPut(date.toString()) { JSONObject().put("date", date.toString()) }
        val origins = mutableMapOf<String, Int>()
        fun countOrigin(pkg: String) { origins[pkg] = (origins[pkg] ?: 0) + 1 }

        // Toplam ve ortalamalar: Health Connect birden çok uygulamanın kayıtlarını tekilleştirir
        val metrics = buildSet {
            if (has("steps")) add(StepsRecord.COUNT_TOTAL)
            if (has("rhr")) add(RestingHeartRateRecord.BPM_AVG)
            if (has("hr")) add(HeartRateRecord.BPM_AVG)
            if (has("energy")) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
        }
        if (metrics.isNotEmpty()) {
            val groups = client.aggregateGroupByPeriod(
                AggregateGroupByPeriodRequest(metrics = metrics, timeRangeFilter = range, timeRangeSlicer = Period.ofDays(1))
            )
            for (g in groups) {
                val date = g.startTime.toLocalDate()
                val r = g.result
                if (has("steps")) r[StepsRecord.COUNT_TOTAL]?.let { day(date).put("steps", it) }
                if (has("rhr")) r[RestingHeartRateRecord.BPM_AVG]?.let { day(date).put("resting_hr", it) }
                if (has("hr")) r[HeartRateRecord.BPM_AVG]?.let { day(date).put("hr", it) }
                if (has("energy")) r[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { day(date).put("active_energy", it.inKilocalories) }
                r.dataOrigins.forEach { countOrigin(it.packageName) }
            }
        }

        // Enerji bankası için son 7 günün saatlik nabız, adım ve aktif enerjisi
        val hourlyMetrics = metrics - RestingHeartRateRecord.BPM_AVG
        if (hourlyMetrics.isNotEmpty()) {
            val hourlyStart = maxOf(start, end.minusDays(6))
            val hourlyRange = TimeRangeFilter.between(hourlyStart.atStartOfDay(), end.plusDays(1).atStartOfDay())
            val hourly = sortedMapOf<String, JSONArray>()
            val groups = client.aggregateGroupByDuration(
                AggregateGroupByDurationRequest(metrics = hourlyMetrics, timeRangeFilter = hourlyRange, timeRangeSlicer = Duration.ofHours(1))
            )
            for (g in groups) {
                val local = g.startTime.atZone(g.zoneOffset)
                val r = g.result
                val item = JSONObject().put("h", local.hour)
                if (has("hr")) r[HeartRateRecord.BPM_AVG]?.let { item.put("hr", it) }
                if (has("steps")) r[StepsRecord.COUNT_TOTAL]?.let { item.put("steps", it) }
                if (has("energy")) r[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.let { item.put("energy", Math.round(it.inKilocalories)) }
                if (item.length() > 1) hourly.getOrPut(local.toLocalDate().toString()) { JSONArray() }.put(item)
            }
            for ((date, arr) in hourly) day(LocalDate.parse(date)).put("hours", arr)
        }

        // Ritim takibi için son 90 günün saatlik en düşük nabzı (uyanıkken ve uykuda ayrı değerlendirilir)
        if (has("hr")) {
            val rhythmStart = maxOf(start, end.minusDays(89))
            val groups = client.aggregateGroupByDuration(
                AggregateGroupByDurationRequest(
                    metrics = setOf(HeartRateRecord.BPM_MIN),
                    timeRangeFilter = TimeRangeFilter.between(rhythmStart.atStartOfDay(), end.plusDays(1).atStartOfDay()),
                    timeRangeSlicer = Duration.ofHours(1),
                )
            )
            for (g in groups) {
                val min = g.result[HeartRateRecord.BPM_MIN] ?: continue
                val local = g.startTime.atZone(g.zoneOffset)
                val d = day(local.toLocalDate())
                val arr = d.optJSONArray("hours") ?: JSONArray().also { d.put("hours", it) }
                // Aynı saatin kaydı varsa ona ekle, yoksa yalnızca en düşük nabızla yeni kayıt aç
                val item = (0 until arr.length()).map { arr.getJSONObject(it) }.firstOrNull { it.optInt("h", -1) == local.hour }
                    ?: JSONObject().put("h", local.hour).also { arr.put(it) }
                item.put("hrMin", min)
            }
        }

        if (has("hrv")) {
            readAll(HeartRateVariabilityRmssdRecord::class, range)
                .groupBy { it.time.atZone(it.zoneOffset ?: zone).toLocalDate() }
                .forEach { (date, list) -> day(date).put("hrv", list.map { it.heartRateVariabilityMillis }.average()) }
        }

        if (has("vo2")) {
            readAll(Vo2MaxRecord::class, range)
                .groupBy { it.time.atZone(it.zoneOffset ?: zone).toLocalDate() }
                .forEach { (date, list) -> day(date).put("vo2max", list.map { it.vo2MillilitersPerMinuteKilogram }.average()) }
        }

        if (has("spo2")) {
            readAll(OxygenSaturationRecord::class, range)
                .groupBy { it.time.atZone(it.zoneOffset ?: zone).toLocalDate() }
                .forEach { (date, list) ->
                    val values = list.map { it.percentage.value }
                    day(date).put("spo2", values.average()).put("spo2_min", values.min())
                }
        }

        if (has("resp")) {
            readAll(RespiratoryRateRecord::class, range)
                .groupBy { it.time.atZone(it.zoneOffset ?: zone).toLocalDate() }
                .forEach { (date, list) -> day(date).put("respiratory_rate", list.map { it.rate }.average()) }
        }

        if (has("bp")) {
            readAll(BloodPressureRecord::class, range)
                .groupBy { it.time.atZone(it.zoneOffset ?: zone).toLocalDate() }
                .forEach { (date, list) ->
                    list.forEach { countOrigin(it.metadata.dataOrigin.packageName) }
                    // Tek tek ölçümler: 7 günlük ev ölçümü sabah/akşam oturumlarına ayrılır
                    val readings = JSONArray()
                    list.sortedBy { it.time }.forEach {
                        val t = it.time.atZone(it.zoneOffset ?: zone)
                        readings.put(JSONObject().put("time", "%02d:%02d".format(t.hour, t.minute))
                            .put("sys", Math.round(it.systolic.inMillimetersOfMercury)).put("dia", Math.round(it.diastolic.inMillimetersOfMercury)))
                    }
                    day(date)
                        .put("systolic", list.map { it.systolic.inMillimetersOfMercury }.average())
                        .put("diastolic", list.map { it.diastolic.inMillimetersOfMercury }.average())
                        .put("bp_readings", readings)
                }
        }

        if (has("sleep")) {
            data class Night(
                var deep: Double = 0.0, var rem: Double = 0.0, var core: Double = 0.0, var awake: Double = 0.0, var unstaged: Double = 0.0,
                var bed: java.time.ZonedDateTime? = null, var wake: java.time.ZonedDateTime? = null,
            )
            val nights = mutableMapOf<LocalDate, Night>()
            for (s in readAll(SleepSessionRecord::class, range)) {
                countOrigin(s.metadata.dataOrigin.packageName)
                val date = s.endTime.atZone(s.endZoneOffset ?: zone).toLocalDate()
                val n = nights.getOrPut(date) { Night() }
                val bedAt = s.startTime.atZone(s.startZoneOffset ?: zone)
                val wakeAt = s.endTime.atZone(s.endZoneOffset ?: zone)
                if (n.bed == null || bedAt.isBefore(n.bed)) n.bed = bedAt
                if (n.wake == null || wakeAt.isAfter(n.wake)) n.wake = wakeAt
                if (s.stages.isEmpty()) {
                    n.unstaged += Duration.between(s.startTime, s.endTime).toMinutes().toDouble()
                    continue
                }
                for (st in s.stages) {
                    val minutes = Duration.between(st.startTime, st.endTime).toMinutes().toDouble()
                    when (st.stage) {
                        SleepSessionRecord.STAGE_TYPE_DEEP -> n.deep += minutes
                        SleepSessionRecord.STAGE_TYPE_REM -> n.rem += minutes
                        SleepSessionRecord.STAGE_TYPE_LIGHT, SleepSessionRecord.STAGE_TYPE_SLEEPING, SleepSessionRecord.STAGE_TYPE_UNKNOWN -> n.core += minutes
                        SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> n.awake += minutes
                    }
                }
            }
            for ((date, n) in nights) {
                val staged = n.deep + n.rem + n.core
                val total = staged + n.unstaged
                if (total <= 0) continue
                val clock = java.time.format.DateTimeFormatter.ofPattern("HH:mm")
                day(date).put("sleep_min", total).put("deep_min", n.deep).put("rem_min", n.rem).put("awake_min", n.awake)
                n.wake?.let { day(date).put("wake", it.format(clock)) }
                n.bed?.let { day(date).put("bed", it.format(clock)) }
            }
        }

        val main = origins.maxByOrNull { it.value }?.key
        val source = main?.let { SOURCE_NAMES[it] } ?: "Android"
        val keys = (DATA_PERMISSIONS + EXTRA_PERMISSIONS).filterValues { it in granted }.keys.toList()
        return Snapshot(days.values.toList(), source, keys)
    }

    private suspend fun <T : Record> readAll(type: KClass<T>, range: TimeRangeFilter): List<T> {
        val out = mutableListOf<T>()
        var token: String? = null
        do {
            val response = client.readRecords(ReadRecordsRequest(recordType = type, timeRangeFilter = range, pageToken = token))
            out += response.records
            token = response.pageToken
        } while (token != null)
        return out
    }
}
