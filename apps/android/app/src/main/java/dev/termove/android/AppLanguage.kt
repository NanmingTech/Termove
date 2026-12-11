package dev.termove.android

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

internal object AppLanguage {
    fun selection(context: Context): String =
        context.getSharedPreferences("ui_language", Context.MODE_PRIVATE).getString("choice", "zh") ?: "zh"

    fun select(context: Context, selection: String) {
        require(selection in setOf("system", "zh", "en"))
        context.getSharedPreferences("ui_language", Context.MODE_PRIVATE).edit().putString("choice", selection).apply()
    }

    fun wrap(context: Context): Context {
        val choice = selection(context)
        val locale = if (choice == "system") android.content.res.Resources.getSystem().configuration.locales[0] else Locale.forLanguageTag(choice)
        val config = Configuration(context.resources.configuration)
        config.setLocale(locale)
        config.setLayoutDirection(locale)
        return context.createConfigurationContext(config)
    }
}
