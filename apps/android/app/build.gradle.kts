plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val distribution = providers.gradleProperty("termoveDistribution").getOrElse("international")
require(distribution in setOf("international", "domestic"))
val runtimeDir = "../runtime/generated/$distribution"

android {
    namespace = "dev.termove.android"
    compileSdk = 36
    buildToolsVersion = "36.0.0"
    defaultConfig {
        applicationId = "dev.termove.mobile"
        minSdk = 26
        targetSdk = 35
        versionCode = 17
        versionName = "0.5.0"
        buildConfigField("boolean", "PUBLISHED_BUILD", (providers.gradleProperty("termovePublication").orNull == "true").toString())
        buildConfigField("boolean", "BUNDLED_AGENTS", (distribution == "international").toString())
        testInstrumentationRunner = "dev.termove.android.TermoveTestRunner"
        ndk { abiFilters += listOf(providers.gradleProperty("termoveAbi").getOrElse("arm64-v8a")) }
    }
    signingConfigs {
        val customStore = providers.environmentVariable("TERMOVE_KEYSTORE_FILE")
            .orElse(providers.gradleProperty("termoveKeystoreFile")).orNull
        if (!customStore.isNullOrBlank()) {
            create("distribution") {
                storeFile = file(customStore)
                storePassword = providers.environmentVariable("TERMOVE_KEYSTORE_PASSWORD")
                    .orElse(providers.gradleProperty("termoveKeystorePassword")).orNull
                keyAlias = providers.environmentVariable("TERMOVE_KEY_ALIAS")
                    .orElse(providers.gradleProperty("termoveKeyAlias")).orNull
                keyPassword = providers.environmentVariable("TERMOVE_KEY_PASSWORD")
                    .orElse(providers.gradleProperty("termoveKeyPassword")).orNull
            }
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            isShrinkResources = false
            signingConfig = signingConfigs.findByName("distribution") ?: signingConfigs.getByName("debug")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].jniLibs.srcDir("$runtimeDir/jniLibs")
    sourceSets["main"].assets.srcDir("$runtimeDir/assets")
    sourceSets["main"].assets.srcDir("../../../protocols/git-ui")
    sourceSets["main"].assets.srcDir("../../../protocols/files-ui")
    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
        jniLibs.useLegacyPackaging = true
        jniLibs.keepDebugSymbols += "**/*.so"
    }
}

kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 } }

dependencies {
    implementation(project(":terminal-view"))
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation(platform("androidx.compose:compose-bom:2025.08.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.core:core-ktx:1.16.0")
    debugImplementation("androidx.compose.ui:ui-tooling")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test:rules:1.6.1")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:core-ktx:1.6.1")
}

tasks.named("preBuild") {
    doFirst {
        check(file("$runtimeDir/assets/runtime/manifest.json").isFile) {
            "Prepare the embedded runtime first: python3 tools/prepare-runtime.py --ndk <Android NDK path>"
        }
        val manifest = file("$runtimeDir/assets/runtime/manifest.json").readText()
        check(manifest.contains("\"distribution\": \"$distribution\"")) { "Runtime distribution mismatch" }
        if (distribution == "domestic") check(!file(runtimeDir).walkTopDown().any {
            it.name in setOf("libtermove_codex.so", "libtermove_helper.so", "libtermove_supervisor.so")
        }) { "Domestic runtime contains agent binaries" }
        check(manifest.contains("\"pythonVersion\": \"3.14\"")) { "Prepare the Python runtime before building" }
        for (platform in listOf("darwin-arm64", "darwin-amd64", "linux-arm64", "linux-amd64")) {
            check(file("$runtimeDir/assets/runtime/session-helpers/$platform").isFile) {
                "Prepare the remote session helper for $platform before building"
            }
        }
        val abi = providers.gradleProperty("termoveAbi").getOrElse("arm64-v8a")
        check(manifest.contains("\"pkg\": \"libtermove_pkg.so\"") &&
            file("$runtimeDir/jniLibs/$abi/libtermove_package_exec.so").isFile &&
            file("$runtimeDir/assets/runtime/package-catalog.json").isFile) {
            "Prepare the package-enabled runtime before building"
        }
        check(file("$runtimeDir/jniLibs/$abi/libtermove_bash.so").isFile) {
            "Embedded runtime ABI mismatch: prepare-runtime.py --abi $abi before building"
        }
    }
}
