package pt.prumo.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Button
import android.widget.TextView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDate
import androidx.health.connect.client.aggregate.AggregationResultGroupedByPeriod
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.testing.AggregationResult
import androidx.health.connect.client.testing.FakeHealthConnectClient
import androidx.health.connect.client.testing.FakePermissionController
import androidx.health.connect.client.testing.stubs.stub
import kotlinx.coroutines.runBlocking
import org.junit.Before

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class StepSyncTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val good = "ab12".repeat(16)

    @Test fun `corpo com um total por dia a comecar a meia-noite`() {
        val day = JSONObject(body(listOf(DaySteps(LocalDate.of(2027, 1, 7), 8421)))).getJSONArray("steps").getJSONObject(0)
        assertEquals(8421, day.getInt("count"))
        assertEquals("2027-01-07T00:00:00", day.getString("start_time"))
    }

    @Test fun `so aceita codigos com a forma certa`() {
        assertEquals(good, Link.valid(good))
        listOf(null, "", "x", good.uppercase(), "$good\n", good + "a").forEach { assertNull(Link.valid(it)) }
    }

    @Test fun `resposta do servidor`() {
        assertEquals(listOf(Outcome.SENT, Outcome.WRONG_CODE, Outcome.FAILED, Outcome.FAILED), listOf(200, 401, 422, 500).map(::outcomeOf))
    }

    private fun screen(uri: String?): List<String> {
        val intent = Intent(context, ConnectActivity::class.java).setData(uri?.let(Uri::parse))
        val seen = mutableListOf<String>()
        ActivityScenario.launch<ConnectActivity>(intent).use { s ->
            s.onActivity { a ->
                fun walk(v: android.view.View) {
                    if (v is TextView) seen += v.text.toString()
                    if (v is android.view.ViewGroup) (0 until v.childCount).forEach { walk(v.getChildAt(it)) }
                }
                walk(a.window.decorView)
            }
        }
        return seen
    }

    @Test fun `com codigo pede confirmacao e nao liga sozinha`() {
        assertTrue(context.getString(R.string.ligar_botao) in screen("prumo://ligar?code=$good"))
        assertNull(Link(context).code)
    }

    @Test fun `sem codigo ou com lixo manda abrir o Prumo`() {
        listOf(null, "prumo://ligar", "prumo:ligar", "prumo://ligar?code=abc", "https://x.example/?code=$good").forEach {
            assertTrue("$it", context.getString(R.string.sem_codigo) in screen(it))
        }
    }

    @Test fun `sem ligacao nao le nem envia nada`() = runBlocking {
        val out = StepSync(context, client = { error("nao devia ler") }, post = { _, _ -> error("nao devia enviar") }).run()
        assertEquals(Outcome.NOT_LINKED, out)
    }

    // ---------- Com um Health Connect a fingir ----------

    @Before fun workManager() {
        androidx.work.testing.WorkManagerTestInitHelper.initializeTestWorkManager(context)
        Link(context).code = null
    }

    private fun health(granted: Boolean, vararg days: Pair<LocalDate, Long?>) =
        FakeHealthConnectClient(permissionController = FakePermissionController(grantAll = granted)).apply {
            overrides.aggregateGroupByPeriod = stub(default = days.map { (d, n) ->
                AggregationResultGroupedByPeriod(
                    AggregationResult(metrics = if (n == null) emptyMap() else mapOf(StepsRecord.COUNT_TOTAL to n)),
                    d.atStartOfDay(), d.plusDays(1).atStartOfDay(),
                )
            })
        }

    @Test fun `le os dias com passos e envia com o codigo`() = runBlocking {
        val today = LocalDate.now()
        Link(context).code = good
        var sent: Pair<String, String>? = null
        val out = StepSync(context, { health(true, today.minusDays(1) to null, today to 4602L) }, { c, b -> sent = c to b; 200 }).run()
        assertEquals(Outcome.SENT, out)
        assertEquals(good, sent!!.first)
        val steps = JSONObject(sent!!.second).getJSONArray("steps")
        assertEquals(1, steps.length())
        assertEquals("${today}T00:00:00", steps.getJSONObject(0).getString("start_time"))
        assertEquals(4602, steps.getJSONObject(0).getInt("count"))
    }

    @Test fun `sem autorizacao ou sem passos nao envia nada`() = runBlocking {
        Link(context).code = good
        val never = { _: String, _: String -> error("nao devia enviar") }
        assertEquals(Outcome.NO_PERMISSION, StepSync(context, { health(false) }, never).run())
        assertEquals(Outcome.NO_STEPS, StepSync(context, { health(true, LocalDate.now() to null) }, never).run())
    }

    @Test fun `codigo recusado desliga e falha de rede mantem ligado`() = runBlocking {
        val h = health(true, LocalDate.now() to 10L)
        Link(context).code = good
        assertEquals(Outcome.FAILED, StepSync(context, { h }, { _, _ -> throw java.io.IOException() }).run())
        assertEquals(good, Link(context).code)
        assertEquals(Outcome.WRONG_CODE, StepSync(context, { h }, { _, _ -> 401 }).run())
        assertNull(Link(context).code)
    }

    @Test fun `a app so abre o endereco do Prumo`() {
        val a = org.robolectric.Robolectric.buildActivity(MainActivity::class.java, Intent(Intent.ACTION_VIEW, Uri.parse("https://x.example"))).get()
        val m = MainActivity::class.java.getDeclaredMethod("getLaunchingUrl").apply { isAccessible = true }
        assertEquals(MainActivity.PRUMO, m.invoke(a)?.toString())
    }

    @Test fun `a app arranca e chama o Prumo no browser`() {
        val browser = android.content.ComponentName("com.android.chrome", "Main")
        val web = Intent(Intent.ACTION_VIEW, Uri.parse("http://")).addCategory(Intent.CATEGORY_BROWSABLE)
        org.robolectric.Shadows.shadowOf(context.packageManager).run {
            // Um browser verdadeiro vem sempre assinado; o Robolectric não inventa a assinatura.
            val signing = org.robolectric.shadow.api.Shadow.newInstanceOf(android.content.pm.SigningInfo::class.java)
            org.robolectric.Shadows.shadowOf(signing).setSignatures(arrayOf(android.content.pm.Signature("ab12")))
            installPackage(android.content.pm.PackageInfo().apply { packageName = browser.packageName; signingInfo = signing })
            addActivityIfNotPresent(browser)
            addIntentFilterForActivity(browser, android.content.IntentFilter(Intent.ACTION_VIEW).apply {
                addCategory(Intent.CATEGORY_BROWSABLE); addCategory(Intent.CATEGORY_DEFAULT); addDataScheme("http"); addDataScheme("https")
            })
        }
        assertTrue(context.packageManager.queryIntentActivities(web, 0).isNotEmpty())
        val a = org.robolectric.Robolectric.buildActivity(MainActivity::class.java, Intent().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)).setup().get()
        org.robolectric.shadows.ShadowLooper.idleMainLooper()
        val started = generateSequence { org.robolectric.Shadows.shadowOf(a).nextStartedActivity }.toList()
        assertEquals("$started fim=${a.isFinishing}", MainActivity.PRUMO, started.lastOrNull()?.dataString)
    }
}
