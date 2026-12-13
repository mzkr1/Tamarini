package app.tamarini.personal

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import kotlin.reflect.KClass

/**
 * Reads steps, distance, heart rate, resting heart rate, sleep and exercise sessions
 * from Health Connect (where the Fitbit app writes them), and writes Tamarini workouts
 * there as exercise sessions. Reads happen only while the app is open.
 *
 * JS: Health.status() / request() / open() / read({days}) / write({...}) / remove({id})
 * Error codes: unavailable, update, denied, error.
 */
@CapacitorPlugin(name = "Health")
class HealthPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private val read: Map<String, KClass<out Record>> = linkedMapOf(
        "steps" to StepsRecord::class,
        "dist" to DistanceRecord::class,
        "hr" to HeartRateRecord::class,
        "rhr" to RestingHeartRateRecord::class,
        "sleep" to SleepSessionRecord::class,
        "exR" to ExerciseSessionRecord::class,
    )
    private val perms: Map<String, String> by lazy {
        val m = linkedMapOf<String, String>()
        for ((k, c) in read) m[k] = HealthPermission.getReadPermission(c)
        m["exW"] = HealthPermission.getWritePermission(ExerciseSessionRecord::class)
        m
    }

    private fun sdk(): Int = HealthConnectClient.getSdkStatus(context)
    private fun client(): HealthConnectClient = HealthConnectClient.getOrCreate(context)
    private fun statusName(s: Int) = when (s) {
        HealthConnectClient.SDK_AVAILABLE -> "ok"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "none"
    }

    private suspend fun grantedKeys(): List<String> {
        val g = client().permissionController.getGrantedPermissions()
        return perms.filter { g.contains(it.value) }.keys.toList()
    }

    private fun fail(call: PluginCall, e: Throwable) {
        val code = when (e) {
            is SecurityException -> "denied"
            is IllegalStateException -> "unavailable"
            else -> "error"
        }
        call.reject(e.message ?: code, code)
    }

    /** Runs [block] when Health Connect is usable; otherwise rejects with its state. */
    private fun withClient(call: PluginCall, block: suspend () -> Unit) {
        val s = sdk()
        if (s != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available", if (s == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) "update" else "unavailable")
            return
        }
        scope.launch {
            try { block() } catch (e: Throwable) { fail(call, e) }
        }
    }

    @PluginMethod
    fun status(call: PluginCall) {
        val s = sdk()
        val ret = JSObject().put("status", statusName(s))
        if (s != HealthConnectClient.SDK_AVAILABLE) {
            call.resolve(ret.put("granted", JSArray()))
            return
        }
        scope.launch {
            try {
                call.resolve(ret.put("granted", JSArray(grantedKeys())))
            } catch (e: Throwable) {
                call.resolve(ret.put("granted", JSArray()))
            }
        }
    }

    @PluginMethod
    fun request(call: PluginCall) {
        val s = sdk()
        if (s != HealthConnectClient.SDK_AVAILABLE) {
            call.reject("Health Connect is not available", if (s == HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) "update" else "unavailable")
            return
        }
        val contract = PermissionController.createRequestPermissionResultContract()
        val intent = contract.createIntent(context, perms.values.toSet())
        try {
            startActivityForResult(call, intent, "permResult")
        } catch (e: ActivityNotFoundException) {
            call.reject("Health Connect could not open", "unavailable")
        }
    }

    @ActivityCallback
    fun permResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        scope.launch {
            try {
                call.resolve(JSObject().put("status", "ok").put("granted", JSArray(grantedKeys())))
            } catch (e: Throwable) { fail(call, e) }
        }
    }

    /** Opens Health Connect's own screen (permissions, data), or its store page when it must be installed or updated. */
    @PluginMethod
    fun open(call: PluginCall) {
        val s = sdk()
        val intent = if (s == HealthConnectClient.SDK_AVAILABLE) {
            HealthConnectClient.getHealthConnectManageDataIntent(context)
        } else {
            Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$PROVIDER&url=healthconnect%3A%2F%2Fonboarding")).setPackage("com.android.vending")
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(intent)
            call.resolve()
        } catch (e: ActivityNotFoundException) {
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$PROVIDER")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                call.resolve()
            } catch (e2: ActivityNotFoundException) {
                call.reject("Nothing can open Health Connect", "unavailable")
            }
        }
    }

    /**
     * One entry per local day for the last [days] days:
     * {d, steps, m (metres), hrAvg, hrMin, hrMax, rhr, sl, deep, rem, light, wake (minutes), bed, up (ms)}.
     * Sleep is counted on the day the night ends. Metrics without permission are left out.
     */
    @PluginMethod
    fun read(call: PluginCall) {
        val days = (call.getInt("days") ?: 30).coerceIn(1, 90)
        withClient(call) {
            val c = client()
            val g = grantedKeys().toSet()
            val zone = ZoneId.systemDefault()
            val today = LocalDate.now(zone)
            val first = today.minusDays((days - 1).toLong())
            val out = linkedMapOf<String, JSObject>()
            var d = first
            while (!d.isAfter(today)) { out[d.toString()] = JSObject().put("d", d.toString()); d = d.plusDays(1) }

            // Each data type is read on its own, so one failure does not hide the rest; errs and src say what happened.
            val errs = JSObject()
            val src = JSObject()
            val range = TimeRangeFilter.between(first.atStartOfDay(), today.plusDays(1).atStartOfDay())
            val groups: List<Pair<String, Set<AggregateMetric<*>>>> = listOf(
                "steps" to setOf(StepsRecord.COUNT_TOTAL),
                "dist" to setOf(DistanceRecord.DISTANCE_TOTAL),
                "hr" to setOf(HeartRateRecord.BPM_AVG, HeartRateRecord.BPM_MIN, HeartRateRecord.BPM_MAX),
                "rhr" to setOf(RestingHeartRateRecord.BPM_AVG),
            )
            for ((key, metrics) in groups) {
                if (key !in g) continue
                try {
                    val apps = linkedSetOf<String>()
                    for (grp in c.aggregateGroupByPeriod(AggregateGroupByPeriodRequest(metrics = metrics, timeRangeFilter = range, timeRangeSlicer = Period.ofDays(1)))) {
                        val o = out[grp.startTime.toLocalDate().toString()] ?: continue
                        val r = grp.result
                        for (dO in r.dataOrigins) apps += dO.packageName
                        r[StepsRecord.COUNT_TOTAL]?.let { o.put("steps", it) }
                        r[DistanceRecord.DISTANCE_TOTAL]?.let { o.put("m", Math.round(it.inMeters)) }
                        r[HeartRateRecord.BPM_AVG]?.let { o.put("hrAvg", it) }
                        r[HeartRateRecord.BPM_MIN]?.let { o.put("hrMin", it) }
                        r[HeartRateRecord.BPM_MAX]?.let { o.put("hrMax", it) }
                        r[RestingHeartRateRecord.BPM_AVG]?.let { o.put("rhr", it) }
                    }
                    src.put(key, JSArray(apps.toList()))
                } catch (e: Exception) {
                    errs.put(key, e.javaClass.simpleName + ": " + (e.message ?: ""))
                }
            }

            if ("sleep" in g) try {
                // Nights that end inside the range; a night that started the evening before day one counts too.
                val from = first.minusDays(1).atStartOfDay(zone).toInstant()
                val to = today.plusDays(1).atStartOfDay(zone).toInstant()
                val sessions = readAll(SleepSessionRecord::class, from, to)
                // Several apps can record the same night: per day keep the app with the most sleep.
                val byDay = HashMap<String, HashMap<String, LongArray>>() // day -> app -> [sl, deep, rem, light, wake, bed, up, longest]
                for (s in sessions) {
                    val day = s.endTime.atZone(zone).toLocalDate().toString()
                    if (!out.containsKey(day)) continue
                    var wake = 0L; var deep = 0L; var rem = 0L; var light = 0L
                    for (st in s.stages) {
                        val ms = st.endTime.toEpochMilli() - st.startTime.toEpochMilli()
                        when (st.stage) {
                            SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> wake += ms
                            SleepSessionRecord.STAGE_TYPE_DEEP -> deep += ms
                            SleepSessionRecord.STAGE_TYPE_REM -> rem += ms
                            SleepSessionRecord.STAGE_TYPE_LIGHT -> light += ms
                        }
                    }
                    val total = s.endTime.toEpochMilli() - s.startTime.toEpochMilli()
                    val asleep = (total - wake).coerceAtLeast(0)
                    val app = s.metadata.dataOrigin.packageName
                    val a = byDay.getOrPut(day) { HashMap() }.getOrPut(app) { LongArray(8) }
                    a[0] += asleep; a[1] += deep; a[2] += rem; a[3] += light; a[4] += wake
                    if (total > a[7]) { a[7] = total; a[5] = s.startTime.toEpochMilli(); a[6] = s.endTime.toEpochMilli() }
                }
                for ((day, apps) in byDay) {
                    val a = apps.values.maxByOrNull { it[0] } ?: continue
                    if (a[0] <= 0) continue
                    out[day]!!.put("sl", a[0] / 60000).put("deep", a[1] / 60000).put("rem", a[2] / 60000)
                        .put("light", a[3] / 60000).put("wake", a[4] / 60000).put("bed", a[5]).put("up", a[6])
                }
                src.put("sleep", JSArray(sessions.map { it.metadata.dataOrigin.packageName }.distinct()))
            } catch (e: Exception) {
                errs.put("sleep", e.javaClass.simpleName + ": " + (e.message ?: ""))
            }

            val ex = JSArray()
            if ("exR" in g) try {
                val own = context.packageName
                val apps = linkedSetOf<String>()
                for (s in readAll(ExerciseSessionRecord::class, first.atStartOfDay(zone).toInstant(), today.plusDays(1).atStartOfDay(zone).toInstant())) {
                    val app = s.metadata.dataOrigin.packageName
                    apps += app
                    if (app == own) continue
                    ex.put(JSObject().put("id", s.metadata.id).put("s", s.startTime.toEpochMilli()).put("e", s.endTime.toEpochMilli())
                        .put("t", s.exerciseType).put("n", s.title ?: "").put("o", app))
                }
                src.put("ex", JSArray(apps.toList()))
            } catch (e: Exception) {
                errs.put("exR", e.javaClass.simpleName + ": " + (e.message ?: ""))
            }

            var last: JSObject? = null
            if ("hr" in g) {
                try {
                    val r = c.readRecords(ReadRecordsRequest(
                        recordType = HeartRateRecord::class,
                        timeRangeFilter = TimeRangeFilter.between(Instant.now().minusSeconds(12 * 3600), Instant.now()),
                        ascendingOrder = false, pageSize = 1,
                    ))
                    r.records.firstOrNull()?.samples?.maxByOrNull { it.time }?.let { last = JSObject().put("bpm", it.beatsPerMinute).put("at", it.time.toEpochMilli()) }
                } catch (_: Exception) {}
            }

            val ret = JSObject().put("days", JSArray(out.values.toList())).put("ex", ex).put("granted", JSArray(g.toList()))
                .put("src", src).put("errs", errs).put("sdk", android.os.Build.VERSION.SDK_INT)
            last?.let { ret.put("hrLast", it) }
            call.resolve(ret)
        }
    }

    private suspend fun <T : Record> readAll(type: KClass<T>, from: Instant, to: Instant): List<T> {
        val all = ArrayList<T>()
        var token: String? = null
        do {
            val r = client().readRecords(ReadRecordsRequest(recordType = type, timeRangeFilter = TimeRangeFilter.between(from, to), pageSize = 1000, pageToken = token))
            all += r.records
            token = r.pageToken
        } while (token != null && all.size < 5000)
        return all
    }

    /** Saves a finished workout as an exercise session. Saving the same id again replaces it. */
    @PluginMethod
    fun write(call: PluginCall) {
        val id = call.getString("id")
        val start = call.getLong("start")
        val end = call.getLong("end")
        if (id.isNullOrEmpty() || start == null || end == null || end <= start) {
            call.reject("id, start and end are required", "error")
            return
        }
        val type = when (call.getString("kind")) {
            "walk" -> ExerciseSessionRecord.EXERCISE_TYPE_WALKING
            "run" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING
            "tread" -> ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL
            "bike" -> ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY
            "ellip" -> ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL
            "row" -> ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE
            "stairs" -> ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING
            "stretch" -> ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING
            "body" -> ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS
            "other" -> ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT
            else -> ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING
        }
        withClient(call) {
            val zone = ZoneId.systemDefault()
            val s = Instant.ofEpochMilli(start)
            val e = Instant.ofEpochMilli(end)
            val rec = ExerciseSessionRecord(
                startTime = s, startZoneOffset = zone.rules.getOffset(s),
                endTime = e, endZoneOffset = zone.rules.getOffset(e),
                metadata = Metadata.manualEntry(clientRecordId = "tamarini-$id", clientRecordVersion = System.currentTimeMillis()),
                exerciseType = type,
                title = call.getString("title"),
                notes = call.getString("notes"),
            )
            client().insertRecords(listOf(rec))
            call.resolve()
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val id = call.getString("id")
        if (id.isNullOrEmpty()) { call.reject("id is required", "error"); return }
        withClient(call) {
            client().deleteRecords(ExerciseSessionRecord::class, recordIdsList = emptyList(), clientRecordIdsList = listOf("tamarini-$id"))
            call.resolve()
        }
    }

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

    companion object {
        const val PROVIDER = "com.google.android.apps.healthdata"
    }
}
