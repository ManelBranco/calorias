package pt.prumo.app

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.Period
import java.util.concurrent.TimeUnit

/** O código pessoal que o Prumo criou. Só serve para escrever passos e só fica neste telemóvel. */
class Link(context: Context) {
    private val prefs = context.getSharedPreferences("ligacao", Context.MODE_PRIVATE)
    var code: String?
        get() = prefs.getString("code", null)
        set(value) = prefs.edit().putString("code", value).apply()

    companion object {
        private val SHAPE = Regex("^[0-9a-f]{64}$")
        fun valid(code: String?) = code?.takeIf { SHAPE.matches(it) }
    }
}

enum class Outcome { SENT, NO_STEPS, NO_PERMISSION, WRONG_CODE, FAILED, NOT_LINKED }

data class DaySteps(val date: LocalDate, val steps: Long)

/** Um total por dia, a começar à meia-noite: é o que a função send_steps do Prumo aceita. */
fun body(days: List<DaySteps>): String = JSONObject().put("steps", JSONArray(days.map {
    JSONObject().put("count", it.steps).put("start_time", "${it.date}T00:00:00")
})).toString()

fun outcomeOf(status: Int) = when (status) {
    in 200..299 -> Outcome.SENT
    401 -> Outcome.WRONG_CODE
    else -> Outcome.FAILED
}

class StepSync(
    private val context: Context,
    private val client: () -> HealthConnectClient = { HealthConnectClient.getOrCreate(context) },
    private val post: (String, String) -> Int = ::send,
) {
    private val link = Link(context)

    suspend fun run(): Outcome = withContext(Dispatchers.IO) {
        val code = link.code ?: return@withContext Outcome.NOT_LINKED
        try {
            val health = client()
            if (READ !in health.permissionController.getGrantedPermissions()) return@withContext Outcome.NO_PERMISSION
            val days = read(health)
            if (days.isEmpty()) return@withContext Outcome.NO_STEPS
            outcomeOf(post(code, body(days))).also {
                // Desligado no Prumo, ou ligado noutro telemóvel. Se entretanto entrou outro código, esse fica.
                if (it == Outcome.WRONG_CODE && link.code == code) {
                    link.code = null
                    WorkManager.getInstance(context).cancelUniqueWork(WORK)
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Outcome.FAILED
        }
    }

    /** Hoje e os 6 dias antes. O Health Connect já junta relógio e telemóvel sem contar a dobrar. */
    private suspend fun read(health: HealthConnectClient): List<DaySteps> {
        val first = LocalDate.now().minusDays(6).atStartOfDay()
        return health.aggregateGroupByPeriod(
            AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(first, LocalDateTime.now()),
                timeRangeSlicer = Period.ofDays(1),
            )
        ).mapNotNull { day ->
            val steps = day.result[StepsRecord.COUNT_TOTAL] ?: 0L
            if (steps > 0) DaySteps(day.startTime.toLocalDate(), steps) else null
        }
    }

    companion object {
        const val WORK = "passos"
        val READ = HealthPermission.getReadPermission(StepsRecord::class)
        const val BACKGROUND = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

        fun backgroundAvailable(health: HealthConnectClient) =
            health.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
                HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

        fun schedule(context: Context) {
            val work = PeriodicWorkRequestBuilder<StepWorker>(1, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.UPDATE, work)
        }
    }
}

class StepWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val outcome = StepSync(applicationContext).run()
        return if (outcome == Outcome.FAILED && runAttemptCount < 3) Result.retry() else Result.success()
    }
}

// A chave do endereço é pública (a mesma do site). Quem identifica a pessoa é o código, que vai no cabeçalho.
private const val ADDRESS =
    "https://agmoetqqqucrtmzuuluv.supabase.co/rest/v1/rpc/send_steps?apikey=sb_publishable_rlxHz8txXHldW8ut5EFezQ__bfrFE9h"

private fun send(code: String, json: String): Int {
    val http = URL(ADDRESS).openConnection() as HttpURLConnection
    try {
        http.requestMethod = "POST"
        http.connectTimeout = 15_000
        http.readTimeout = 15_000
        http.doOutput = true
        http.setRequestProperty("Content-Type", "application/json")
        http.setRequestProperty("x-prumo-code", code)
        http.outputStream.use { it.write(json.toByteArray()) }
        return http.responseCode
    } finally {
        http.disconnect()
    }
}
