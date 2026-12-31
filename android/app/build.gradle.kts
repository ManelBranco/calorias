plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// A chave que assina o APK fica fora do repositório (a pasta vem em PRUMO_KEYS).
val keys: String? = System.getenv("PRUMO_KEYS")

android {
    namespace = "pt.prumo.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "pt.prumo.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }
    signingConfigs {
        if (keys != null) create("prumo") {
            storeFile = file("$keys/prumo.jks")
            storePassword = file("$keys/senha.txt").readText().trim()
            keyAlias = "prumo"
            keyPassword = storePassword
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("prumo") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    testOptions { unitTests.isIncludeAndroidResources = true }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("androidx.work:work-runtime-ktx:2.10.1")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.6.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core-ktx:1.6.1")
    testImplementation("androidx.work:work-testing:2.10.1")
    testImplementation("androidx.health.connect:connect-testing:1.0.0-alpha02")
}
