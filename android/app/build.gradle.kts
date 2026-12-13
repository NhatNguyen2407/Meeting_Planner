import org.gradle.api.tasks.testing.logging.TestExceptionFormat
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

fun buildString(name: String): String =
    providers.environmentVariable(name).orElse("").get()
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "\\n")
        .replace("\r", "\\r")
        .let { "\"$it\"" }

android {
    namespace = "com.hangoutplanner.android"
    compileSdk = 36
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.hangoutplanner.android"
        minSdk = 26
        targetSdk = 36
        versionCode = 4
        versionName = "0.4.0"

        buildConfigField("String", "SUPABASE_URL", buildString("HANGOUT_SUPABASE_URL"))
        buildConfigField("String", "SUPABASE_PUBLISHABLE_KEY", buildString("HANGOUT_SUPABASE_PUBLISHABLE_KEY"))
    }

    // The upload key belongs to the publisher. CI may supply it without checking it into Git.
    val storePath = providers.environmentVariable("HANGOUT_KEYSTORE_PATH").orNull
    if (!storePath.isNullOrBlank()) {
        val upload = signingConfigs.create("upload") {
            storeFile = file(storePath)
            storePassword = providers.environmentVariable("HANGOUT_STORE_PASSWORD").get()
            keyAlias = providers.environmentVariable("HANGOUT_KEY_ALIAS").get()
            keyPassword = providers.environmentVariable("HANGOUT_KEY_PASSWORD").get()
        }
        buildTypes.getByName("release").signingConfig = upload
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions.unitTests.all {
        it.testLogging.exceptionFormat = TestExceptionFormat.FULL
    }
}

kotlin.compilerOptions.jvmTarget.set(JvmTarget.JVM_17)

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.11.00"))
    implementation("androidx.activity:activity-compose:1.11.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    testImplementation("junit:junit:4.13.2")
}
