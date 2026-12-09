pluginManagement {
    repositories {
        google()
        providers.environmentVariable("TERMOVE_CI_CENTRAL_MIRROR").orNull?.let { maven(it) }
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        providers.environmentVariable("TERMOVE_CI_CENTRAL_MIRROR").orNull?.let { maven(it) }
        mavenCentral()
    }
}
rootProject.name = "TermoveAndroid"
include(":app", ":terminal-emulator", ":terminal-view")
project(":terminal-emulator").projectDir = file("third-party/termux/terminal-emulator")
project(":terminal-view").projectDir = file("third-party/termux/terminal-view")
