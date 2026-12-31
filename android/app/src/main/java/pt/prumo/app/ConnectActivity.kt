package pt.prumo.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

/** Explica, pede a autorização e liga os passos à conta de onde veio o código. */
class ConnectActivity : ComponentActivity() {
    private lateinit var message: TextView
    private lateinit var action: Button
    private var code: String? = null

    private val ask = registerForActivityResult(PermissionController.createRequestPermissionResultContract()) { granted ->
        if (StepSync.READ in granted) link(StepSync.BACKGROUND in granted)
        else show(R.string.recusado, R.string.abrir_definicoes) {
            open(Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(layout())
        start(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        start(intent)
    }

    private fun start(from: Intent) {
        code = Link.valid(from.data?.takeIf { it.scheme == "prumo" && it.isHierarchical }?.getQueryParameter("code"))
        if (code == null) show(R.string.sem_codigo, R.string.abrir_prumo, ::openPrumo)
        else show(null, R.string.ligar_botao, ::request)
    }

    private fun request() = when (HealthConnectClient.getSdkStatus(this)) {
        HealthConnectClient.SDK_AVAILABLE -> {
            val background = StepSync.backgroundAvailable(HealthConnectClient.getOrCreate(this))
            ask.launch(if (background) setOf(StepSync.READ, StepSync.BACKGROUND) else setOf(StepSync.READ))
        }
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> show(R.string.falta_hc, R.string.instalar) {
            open(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata")))
            // Ao voltar da loja, o botão continua a ligação.
            show(null, R.string.ligar_botao, ::request)
        }
        else -> show(R.string.sem_suporte, R.string.abrir_prumo, ::openPrumo)
    }

    private fun link(background: Boolean) {
        Link(this).code = code
        StepSync.schedule(this)
        action.isEnabled = false
        message.setText(R.string.a_enviar)
        lifecycleScope.launch {
            val text = when (StepSync(applicationContext).run()) {
                Outcome.SENT -> if (background) R.string.ligado else R.string.ligado_ao_abrir
                Outcome.NO_STEPS -> R.string.sem_passos
                Outcome.WRONG_CODE, Outcome.NOT_LINKED -> R.string.codigo_errado
                Outcome.NO_PERMISSION -> R.string.recusado
                Outcome.FAILED -> R.string.sem_rede
            }
            show(text, R.string.abrir_prumo, ::openPrumo)
        }
    }

    private fun openPrumo() {
        // Se veio do Prumo, ele está logo por baixo: basta fechar.
        if (isTaskRoot) startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }

    private fun open(intent: Intent) {
        try { startActivity(intent) } catch (e: ActivityNotFoundException) { show(R.string.sem_suporte, R.string.abrir_prumo, ::openPrumo) }
    }

    // ---------- Ecrã ----------

    private fun show(text: Int?, button: Int, onClick: () -> Unit) {
        message.text = text?.let(::getString) ?: ""
        action.setText(button)
        action.isEnabled = true
        action.setOnClickListener { onClick() }
    }

    private fun layout(): ScrollView {
        val px = { dp: Int -> (dp * resources.displayMetrics.density).toInt() }
        val text = { size: Float -> TextView(this).apply { textSize = size; setTextColor(0xFF0B1B33.toInt()); setLineSpacing(0f, 1.2f) } }
        fun params(top: Int) = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = px(top) }
        message = text(17f).apply { accessibilityLiveRegion = TextView.ACCESSIBILITY_LIVE_REGION_POLITE }
        action = Button(this).apply {
            isAllCaps = false
            textSize = 17f
            setTextColor(0xFFFFFFFF.toInt())
            background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = px(28).toFloat(); setColor(getColor(R.color.prumo)) }
            minHeight = px(56)
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(px(24), px(56), px(24), px(40))
            addView(ImageView(context).apply { setImageResource(R.drawable.prumo_logo) }, LinearLayout.LayoutParams(px(72), px(72)))
            addView(text(28f).apply { setText(R.string.ligar_titulo); typeface = android.graphics.Typeface.DEFAULT_BOLD }, params(24))
            addView(text(17f).apply { setText(R.string.ligar_texto) }, params(12))
            addView(message, params(16))
            addView(action, params(24))
        }
        return ScrollView(this).apply { isFillViewport = true; addView(box) }
    }
}
