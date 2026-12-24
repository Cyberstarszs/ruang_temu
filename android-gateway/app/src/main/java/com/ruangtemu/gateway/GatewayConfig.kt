package com.ruangtemu.gateway

import android.content.ComponentName
import android.content.Context
import android.provider.Settings

object GatewayConfig {
    private const val PREFS_NAME = "ruang_temu_gateway_prefs"
    private const val KEY_WEB_URL = "web_url"
    private const val KEY_API_BASE_URL = "api_base_url"
    private const val KEY_QRIS_SECRET = "qris_secret"
    private const val KEY_LISTENER_ENABLED = "listener_enabled"
    private const val KEY_USE_OFFLINE_BUNDLE = "use_offline_bundle"
    private const val KEY_CASHIER_PRINTER_IP = "cashier_printer_ip"
    private const val KEY_CASHIER_PRINTER_PORT = "cashier_printer_port"
    private const val KEY_CASHIER_BLUETOOTH_ADDRESS = "cashier_bluetooth_address"
    private const val KEY_CASHIER_BLUETOOTH_NAME = "cashier_bluetooth_name"
    private const val KEY_PRINT_AGENT_TOKEN = "print_agent_token"
    private const val KEY_PRINT_AGENT_STATION = "print_agent_station"
    private const val KEY_PRINT_AGENT_ENABLED = "print_agent_enabled"

    const val BUNDLED_ORIGIN = "https://appassets.androidplatform.net"
    const val DEFAULT_WEB_URL = "https://ruangtemu.cc"
    const val DEFAULT_API_BASE_URL = "https://ruangtemu.cc"

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun hasBundledWebAssets(context: Context): Boolean {
        return try {
            context.assets.open("web/index.html").use { true }
        } catch (_: Exception) {
            false
        }
    }

    fun isUseOfflineBundle(context: Context): Boolean =
        prefs(context).getBoolean(KEY_USE_OFFLINE_BUNDLE, true) && hasBundledWebAssets(context)

    fun getWebUrl(context: Context): String {
        val saved = prefs(context).getString(KEY_WEB_URL, DEFAULT_WEB_URL)?.trim()
        return if (!saved.isNullOrEmpty()) saved else DEFAULT_WEB_URL
    }

    fun getApiBaseUrl(context: Context): String {
        val saved = prefs(context).getString(KEY_API_BASE_URL, "")?.trim()
        if (!saved.isNullOrEmpty()) {
            return saved.trimEnd('/').removeSuffix("/api/v1").trimEnd('/')
        }
        return DEFAULT_API_BASE_URL
    }

    fun setApiBaseUrl(context: Context, apiBaseUrl: String) {
        val clean = apiBaseUrl.trim().trimEnd('/').removeSuffix("/api/v1").trimEnd('/')
        prefs(context).edit().putString(KEY_API_BASE_URL, clean).apply()
    }

    fun getQrisSecret(context: Context): String =
        prefs(context).getString(KEY_QRIS_SECRET, "")?.trim() ?: ""

    fun isListenerEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_LISTENER_ENABLED, true)

    fun getCashierPrinterIp(context: Context): String =
        prefs(context).getString(KEY_CASHIER_PRINTER_IP, "")?.trim() ?: ""

    fun getCashierPrinterPort(context: Context): Int =
        prefs(context).getInt(KEY_CASHIER_PRINTER_PORT, 9100).let { if (it in 1..65535) it else 9100 }

    fun setCashierPrinterConfig(context: Context, ip: String, port: Int) {
        val cleanPort = if (port in 1..65535) port else 9100
        prefs(context).edit()
            .putString(KEY_CASHIER_PRINTER_IP, ip.trim())
            .putInt(KEY_CASHIER_PRINTER_PORT, cleanPort)
            .apply()
    }

    fun getCashierBluetoothAddress(context: Context): String =
        prefs(context).getString(KEY_CASHIER_BLUETOOTH_ADDRESS, "")?.trim() ?: ""

    fun getCashierBluetoothName(context: Context): String =
        prefs(context).getString(KEY_CASHIER_BLUETOOTH_NAME, "")?.trim() ?: ""

    fun setCashierBluetoothConfig(context: Context, address: String, name: String) {
        prefs(context).edit()
            .putString(KEY_CASHIER_BLUETOOTH_ADDRESS, address.trim().uppercase())
            .putString(KEY_CASHIER_BLUETOOTH_NAME, name.trim())
            .apply()
    }

    fun getPrintAgentToken(context: Context): String =
        prefs(context).getString(KEY_PRINT_AGENT_TOKEN, "")?.trim() ?: ""

    fun getPrintAgentStation(context: Context): String {
        val station = prefs(context).getString(KEY_PRINT_AGENT_STATION, "ALL")?.trim()?.uppercase()
        return if (station == "BAR" || station == "KITCHEN" || station == "CASHIER" || station == "ALL") station else "ALL"
    }

    fun isPrintAgentEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_PRINT_AGENT_ENABLED, false)

    fun setPrintAgentConfig(context: Context, token: String, station: String = "ALL", enabled: Boolean = true) {
        val normalizedStation = station.trim().uppercase().let {
            if (it == "BAR" || it == "KITCHEN" || it == "CASHIER" || it == "ALL") it else "ALL"
        }
        val cleanToken = token.trim()
        prefs(context).edit()
            .putString(KEY_PRINT_AGENT_TOKEN, cleanToken)
            .putString(KEY_PRINT_AGENT_STATION, normalizedStation)
            .putBoolean(KEY_PRINT_AGENT_ENABLED, enabled && cleanToken.isNotEmpty())
            .apply()
    }

    fun updatePrintAgentToken(context: Context, token: String): Boolean {
        val cleanToken = token.trim()
        if (cleanToken.isEmpty()) return false
        prefs(context).edit()
            .putString(KEY_PRINT_AGENT_TOKEN, cleanToken)
            .putBoolean(KEY_PRINT_AGENT_ENABLED, true)
            .apply()
        return true
    }

    fun save(
        context: Context,
        webUrl: String,
        apiBaseUrl: String,
        qrisSecret: String,
        listenerEnabled: Boolean,
        useOfflineBundle: Boolean = true,
        cashierPrinterIp: String = "",
        cashierPrinterPort: Int = 9100,
        printAgentToken: String = "",
        printAgentStation: String = "ALL",
        printAgentEnabled: Boolean = false
    ) {
        val cleanApi = apiBaseUrl.trim().trimEnd('/').removeSuffix("/api/v1").trimEnd('/')
        val cleanPort = if (cashierPrinterPort in 1..65535) cashierPrinterPort else 9100
        prefs(context).edit()
            .putString(KEY_WEB_URL, webUrl.trim())
            .putString(KEY_API_BASE_URL, cleanApi)
            .putString(KEY_QRIS_SECRET, qrisSecret.trim())
            .putBoolean(KEY_LISTENER_ENABLED, listenerEnabled)
            .putBoolean(KEY_USE_OFFLINE_BUNDLE, useOfflineBundle)
            .putString(KEY_CASHIER_PRINTER_IP, cashierPrinterIp.trim())
            .putInt(KEY_CASHIER_PRINTER_PORT, cleanPort)
            .putString(KEY_PRINT_AGENT_TOKEN, printAgentToken.trim())
            .putString(KEY_PRINT_AGENT_STATION, printAgentStation.trim().uppercase())
            .putBoolean(KEY_PRINT_AGENT_ENABLED, printAgentEnabled)
            .apply()
    }

    fun isNotificationAccessGranted(context: Context): Boolean {
        val enabledListeners = Settings.Secure.getString(
            context.contentResolver,
            "enabled_notification_listeners"
        ) ?: return false
        val expected = ComponentName(context, BankNotificationListenerService::class.java).flattenToString()
        return enabledListeners.split(":").any { it.equals(expected, ignoreCase = true) }
    }
}
