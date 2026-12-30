// Everything that needs no Android: the bridge's contract, films on disk, update rules.
// It runs and is tested on a plain JVM.
plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.kotlin.serialization)
}

kotlin {
    jvmToolchain(21)
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
        allWarningsAsErrors = true
    }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    api(libs.coroutines.core)
    api(libs.serialization.json)
    testImplementation(libs.junit)
}

tasks.test {
    // The report stays on the machine that ran the tests, so the log has to say what was wrong.
    testLogging { exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
    // The examples both sides of the bridge are tested with.
    val examples = rootProject.layout.projectDirectory.dir("../packages/bridge/contract")
    inputs.dir(examples).withPropertyName("contract").withPathSensitivity(PathSensitivity.RELATIVE)
    systemProperty("sang.contract", examples.asFile.path)
}
