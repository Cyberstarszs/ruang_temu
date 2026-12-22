package com.ruangtemu.gateway

import android.app.Notification
import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class BankNotificationListenerService : NotificationListenerService() {

    companion object {
        const val ACTION_LOCAL_BANK_NOTIF = "com.ruangtemu.gateway.BANK_NOTIFICATION"
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val recentHashes = ConcurrentHashMap<String, Long>()

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!GatewayConfig.isListenerEnabled(this)) return

        val pkg = sbn.packageName ?: return
        // Abaikan notifikasi milik aplikasi sendiri & sistem Android
        if (pkg == packageName || pkg == "android" || pkg == "com.android.systemui") return

        val notif = sbn.notification ?: return
        val extras = notif.extras ?: return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val shortText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim().orEmpty()
        val textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim() }
            ?.filter { it.isNotEmpty() }
            ?.joinToString(" | ")
            .orEmpty()

        val isGroupSummary = (notif.flags and Notification.FLAG_GROUP_SUMMARY) != 0
        val mainBody = when {
            bigText.isNotEmpty() -> bigText
            shortText.isNotEmpty() -> shortText
            textLines.isNotEmpty() -> textLines
            else -> ""
        }
        if (isGroupSummary && mainBody.isEmpty()) return

        val combinedText = listOf(mainBody, subText)
            .filter { it.isNotEmpty() }
            .distinct()
            .joinToString(" — ")

        if (title.isEmpty() && combinedText.isEmpty()) return

        // Deduplikasi notifikasi identik yang di-repost oleh Android dalam 15 detik
        val now = System.currentTimeMillis()
        val dedupKey = "$pkg|$title|$combinedText"
        val prevTime = recentHashes[dedupKey]
        if (prevTime != null && now - prevTime < 15_000L) return
        recentHashes[dedupKey] = now
        if (recentHashes.size > 100) {
            recentHashes.entries.removeIf { now - it.value > 60_000L }
        }

        val appLabel = try {
            val appInfo = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(appInfo).toString()
        } catch (_: Exception) {
            pkg
        }

        // Kirim siaran internal ke WebView MainActivity agar QRIS offline di HP yang sama tetap bisa mendeteksi notif
        try {
            val localIntent = Intent(ACTION_LOCAL_BANK_NOTIF).apply {
                setPackage(packageName)
                putExtra("app", appLabel)
                putExtra("packageName", pkg)
                putExtra("title", title)
                putExtra("text", combinedText)
            }
            sendBroadcast(localIntent)
        } catch (_: Exception) {
        }

        val apiBase = GatewayConfig.getApiBaseUrl(this)
        val secret = GatewayConfig.getQrisSecret(this)
        if (apiBase.isEmpty() || secret.isEmpty()) return

        executor.execute {
            val payload = JSONObject().apply {
                put("app", appLabel)
                put("packageName", pkg)
                put("title", title)
                put("text", combinedText)
            }.toString()

            var lastError: String? = null
            var delivered = false
            for (attempt in 0..2) {
                var conn: HttpURLConnection? = null
                try {
                    val url = URL("$apiBase/api/v1/qris/notify")
                    conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 5000
                        readTimeout = 5000
                        doOutput = true
                        useCaches = false
                        setRequestProperty("Connection", "close")
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("x-qris-secret", secret)
                    }

                    OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }
                    val responseCode = conn.responseCode
                    if (responseCode !in 200..299) {
                        throw IllegalStateException("HTTP $responseCode")
                    }
                    Log.d("RuangTemuQris", "Notifikasi pembayaran diteruskan ke VPS: HTTP $responseCode")
                    lastError = null
                    delivered = true
                    break
                } catch (e: Exception) {
                    lastError = e.message ?: "Koneksi gagal"
                    if (attempt < 2) {
                        try {
                            Thread.sleep((attempt + 1) * 1000L)
                        } catch (_: InterruptedException) {
                            Thread.currentThread().interrupt()
                            break
                        }
                    }
                } finally {
                    conn?.disconnect()
                }
            }
            if (!delivered && !lastError.isNullOrBlank()) {
                Log.w("RuangTemuQris", "Gagal meneruskan notifikasi ke VPS setelah 3 percobaan: $lastError")
            }
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                requestRebind(ComponentName(this, BankNotificationListenerService::class.java))
            } catch (_: Exception) {
            }
        }
    }

    override fun onDestroy() {
        executor.shutdown()
        super.onDestroy()
    }
}
