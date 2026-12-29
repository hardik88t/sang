plugins {
    alias(libs.plugins.android.application)
}

/** The site this build shows. It isn't written down here: this repository is public. */
val siteOrigin = providers.gradleProperty("sang.origin")
    .orElse(providers.environmentVariable("SANG_ORIGIN"))
    .orElse("http://localhost:5173")

/** YYYYMMDDnn, set by the workflow. A build made by hand is always the oldest. */
val buildNumber = providers.gradleProperty("sang.code").map(String::toInt).orElse(1)
val buildName = providers.gradleProperty("sang.version").orElse("dev")

android {
    namespace = "app.sang.watch"
    compileSdk = 37
    buildToolsVersion = "37.0.0"

    defaultConfig {
        applicationId = "app.sang.watch"
        minSdk = 29
        targetSdk = 36
        versionCode = buildNumber.get()
        versionName = buildName.get()
        val origin = siteOrigin.get()
        buildConfigField("String", "ORIGIN", "\"$origin\"")
        manifestPlaceholders["siteHost"] = uri(origin).host
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    // The real key comes from the environment and is never in this repository.
    val keystore = providers.environmentVariable("SANG_KEYSTORE").orNull
    signingConfigs {
        if (keystore != null) {
            create("release") {
                storeFile = file(keystore)
                storePassword = providers.environmentVariable("SANG_KEYSTORE_PASSWORD").get()
                keyAlias = providers.environmentVariable("SANG_KEY_ALIAS").getOrElse("sang")
                keyPassword = providers.environmentVariable("SANG_KEY_PASSWORD").orNull
                    ?: providers.environmentVariable("SANG_KEYSTORE_PASSWORD").get()
            }
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["appName"] = "Sang (test)"
        }
        release {
            manifestPlaceholders["appName"] = "Sang"
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // Without the key the build is unsigned. It is never signed with the debug key.
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        warningsAsErrors = true
        abortOnError = true
        disable += setOf("GradleDependency", "NewerVersionAvailable", "AndroidGradlePluginVersion", "OldTargetApi")
    }

    packaging.resources.excludes += setOf("META-INF/*.version", "META-INF/**/LICENSE*", "kotlin/**", "DebugProbesKt.bin")
}

dependencies {
    implementation(project(":core"))
    implementation(libs.coroutines.android)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.core)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.splashscreen)
    implementation(libs.mediarouter)
    implementation(libs.cast.framework)
    constraints {
        implementation(libs.androidx.fragment) { because("Cast brings one so old that asking for permissions can fail") }
    }
    androidTestImplementation(libs.test.runner)
    androidTestImplementation(libs.test.uiautomator)
    androidTestImplementation(libs.junit)
}
