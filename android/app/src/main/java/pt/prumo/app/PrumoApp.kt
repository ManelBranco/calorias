package pt.prumo.app

import android.app.Application
import android.net.Uri
import android.os.Bundle
import com.google.androidbrowserhelper.trusted.LauncherActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class PrumoApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
}

/** Abre o Prumo e aproveita para mandar os passos: há telemóveis que não deixam lê-los com a app fechada. */
class MainActivity : LauncherActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as PrumoApp
        if (Link(app).code != null) app.scope.launch { StepSync(app).run() }
    }

    // Só abre o Prumo: um endereço vindo de fora é ignorado.
    override fun getLaunchingUrl(): Uri = Uri.parse(PRUMO)

    companion object {
        const val PRUMO = "https://manelbranco.github.io/calorias/?app=android"
    }
}
