plugins {
    alias(libs.plugins.android.application)
}

/** Builds the decoders that come with the app (../decoders), only when something there changed. */
@CacheableTask
abstract class BuildDecoders : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.NAME_ONLY)
    abstract val source: ConfigurableFileCollection
    @get:Input abstract val processors: ListProperty<String>
    @get:Input abstract val ndkVersion: Property<String>
    @get:Internal abstract val ndk: DirectoryProperty
    @get:OutputDirectory abstract val out: DirectoryProperty
    @get:Inject abstract val run: ExecOperations

    @TaskAction fun build() {
        val script = source.files.single { it.name == "build.sh" }
        run.exec {
            environment("ANDROID_NDK", ndk.get().asFile.path)
            commandLine(listOf(script.path, out.get().asFile.path) + processors.get())
        }
    }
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
    ndkVersion = "30.0.16248370"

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
        // Phones. The film decoders come once for each kind of processor, and weigh the most in the app.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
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

    // Sang's settings can pick another language than the phone's, so every language is in the app.
    bundle { language { enableSplit = false } }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            manifestPlaceholders["appName"] = "Sang (test)"
            // Emulators.
            ndk { abiFilters += "x86_64" }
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
        // Made for phones; Chromebooks have the site.
        disable += "ChromeOsAbiSupport"
    }

    // Zipped in the APK, because people fetch it as it is: no store makes it smaller for their phone.
    packaging.jniLibs.useLegacyPackaging = true
    packaging.resources.excludes += setOf("META-INF/*.version", "META-INF/**/LICENSE*", "kotlin/**", "DebugProbesKt.bin")
}

val buildDecoders = tasks.register<BuildDecoders>("buildDecoders") {
    source.from(fileTree("../decoders") { include("*.sh", "*.c", "*.h") })
    // All of them, for the test build and the real one. Each takes what `abiFilters` says.
    processors = listOf("arm64-v8a", "armeabi-v7a", "x86_64")
    ndkVersion = android.ndkVersion
    ndk = androidComponents.sdkComponents.ndkDirectory
}
androidComponents.onVariants { it.sources.jniLibs?.addGeneratedSourceDirectory(buildDecoders, BuildDecoders::out) }

dependencies {
    implementation(project(":core"))
    implementation(libs.coroutines.android)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.core)
    implementation(libs.androidx.activity)
    implementation(libs.androidx.splashscreen)
    implementation(libs.mediarouter)
    implementation(libs.cast.framework)
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.ui)
    constraints {
        implementation(libs.androidx.fragment) { because("Cast brings one so old that asking for permissions can fail") }
    }
    androidTestImplementation(libs.test.runner)
    androidTestImplementation(libs.test.uiautomator)
    androidTestImplementation(libs.junit)
}
