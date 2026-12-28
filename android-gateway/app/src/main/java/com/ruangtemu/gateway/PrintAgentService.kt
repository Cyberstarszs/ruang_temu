package com.ruangtemu.gateway

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Base64
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.util.concurrent.ExecutorService
import kotlin.math.min

/** Native Print Agent: pulls jobs from VPS and prints to a printer reachable by this Android device. */
class PrintAgentService : Service() {

    // A single worker made Bar and Kitchen block each other when one printer was slow.
    // Keep one worker for a dedicated station, but allow independent jobs to progress
    // concurrently when this device is configured for ALL stations.
    private val executor: ExecutorService = Executors.newFixedThreadPool(3)
    private val pendingAckLock = Any()
    @Volatile private var running = false
    private var printAgentWakeLock: PowerManager.WakeLock? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification("Menunggu job cetak"))
        acquirePrintAgentWakeLock()
        running = true
        val configuredStation = GatewayConfig.getPrintAgentStation(this)
        val workerStations = if (configuredStation == "ALL") {
            listOf("BAR", "KITCHEN", "CASHIER")
        } else {
            listOf(configuredStation)
        }
        workerStations.forEachIndexed { workerIndex, station ->
            executor.execute { runAgentLoop(workerIndex + 1, station) }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        executor.shutdownNow()
        releasePrintAgentWakeLock()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun runAgentLoop(workerId: Int, station: String) {
        var backoffMs = 1500L
        while (running) {
            try {
                if (!GatewayConfig.isPrintAgentEnabled(this) || GatewayConfig.getPrintAgentToken(this).isEmpty()) {
                    Thread.sleep(5000L)
                    continue
                }

                if (!flushPendingAcks()) {
                    updateNotification("Menunggu ACK VPS · tidak mengambil job baru")
                    Thread.sleep(3000L)
                    continue
                }

                val job = pullJob(station)
                backoffMs = 1500L
                if (job != null) {
                    updateNotification("Mencetak ${job.optString("docType", "job")}")
                    val printed = processJob(job, station)
                    updateNotification(
                        if (printed) {
                            "Terhubung · ${GatewayConfig.getPrintAgentStation(this)}"
                        } else {
                            "Gagal cetak · periksa IP/port printer"
                        }
                    )
                }
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return
            } catch (error: Exception) {
                Log.w(TAG, "Print Agent worker-$workerId terganggu: ${error.message}")
                val message = error.message.orEmpty()
                updateNotification(
                    if (message.contains("Token Print Agent ditolak", ignoreCase = true)) {
                        "Token tidak valid · periksa Pengaturan APK"
                    } else {
                        "Koneksi terganggu · mencoba lagi"
                    }
                )
                try {
                    Thread.sleep(backoffMs)
                } catch (_: InterruptedException) {
                    Thread.currentThread().interrupt()
                    return
                }
                backoffMs = min(backoffMs * 2L, 15000L)
            }
        }
    }

    private fun pullJob(station: String, allowTokenRefresh: Boolean = true): JSONObject? {
        val apiBase = GatewayConfig.getApiBaseUrl(this).trimEnd('/')
        val token = GatewayConfig.getPrintAgentToken(this)
        val encodedStation = URLEncoder.encode(station, "UTF-8")
        val agentName = URLEncoder.encode("AndroidPrintBridge-${Build.MODEL}-W$station".take(60), "UTF-8")
        val url = URL("$apiBase/api/v1/print/agent/pull?station=$encodedStation&waitMs=15000&agentName=$agentName")
        val connection = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 22000
            useCaches = false
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("Connection", "close")
            setRequestProperty("X-Agent-Token", token)
            setRequestProperty("X-Agent-Name", "AndroidPrintBridge-${Build.MODEL}-W$station".take(60))
        }
        return try {
            val code = connection.responseCode
            if (code == 401) {
                connection.disconnect()
                if (allowTokenRefresh && refreshAgentToken(apiBase, token)) return pullJob(station, false)
                throw IllegalStateException("Token Print Agent ditolak")
            }
            if (code !in 200..299) {
                val detail = connection.errorStream?.bufferedReader()?.use { it.readText() }?.take(160).orEmpty()
                throw IllegalStateException(if (detail.isBlank()) "HTTP $code" else "HTTP $code: $detail")
            }
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            val root = JSONObject(body)
            if (root.optBoolean("hasJob", false)) root.optJSONObject("job") else null
        } finally {
            connection.disconnect()
        }
    }

    private fun refreshAgentToken(apiBase: String, oldToken: String): Boolean {
        if (oldToken.isBlank()) return false
        val connection = (URL("$apiBase/api/v1/print/agent/token").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 8000
            useCaches = false
            setRequestProperty("X-Agent-Token", oldToken)
        }
        return try {
            if (connection.responseCode !in 200..299) return false
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            val nextToken = JSONObject(body).optJSONObject("data")?.optString("token").orEmpty()
            GatewayConfig.updatePrintAgentToken(this, nextToken)
        } catch (error: Exception) {
            Log.w(TAG, "Gagal menyinkronkan token Print Agent: ${error.message}")
            false
        } finally {
            connection.disconnect()
        }
    }

    private fun processJob(job: JSONObject, station: String): Boolean {
        val jobId = job.optString("jobId")
        var success = false
        var errorMessage: String? = null
        try {
            val host = job.optString("targetIp").trim()
            val port = job.optInt("targetPort", 9100).let { if (it in 1..65535) it else 9100 }
            val payload = job.optString("payloadBase64")
            if (host.isEmpty() || payload.isEmpty()) throw IllegalArgumentException("Target printer atau payload kosong")
            val raw = Base64.decode(payload, Base64.DEFAULT)
            Socket().use { socket ->
                socket.connect(InetSocketAddress(host, port), 3500)
                socket.soTimeout = 4000
                val output = socket.getOutputStream()
                output.write(raw)
                output.flush()
                socket.shutdownOutput()
            }
            success = true
        } catch (error: Exception) {
            errorMessage = error.message ?: "Gagal mencetak ke printer"
            Log.w(TAG, "Gagal mencetak ${job.optString("jobId")}: $errorMessage")
            showPrintFailureNotification(station, errorMessage, job.optString("jobId"))
        } finally {
            queueAndSendAck(jobId, success, errorMessage, job.optBoolean("isTest", false), station)
        }
        return success
    }

    private fun buildAckPayload(
        jobId: String,
        success: Boolean,
        errorMessage: String?,
        isTest: Boolean,
        station: String
    ): JSONObject? {
        if (jobId.isEmpty()) return null
        return JSONObject().apply {
            put("jobId", jobId)
            put("success", success)
            put("isTest", isTest)
            put("station", station)
            put("agentName", "AndroidPrintBridge-${Build.MODEL}-W$station".take(60))
            if (!errorMessage.isNullOrBlank()) put("errorMessage", errorMessage)
        }
    }

    private fun queueAndSendAck(
        jobId: String,
        success: Boolean,
        errorMessage: String?,
        isTest: Boolean,
        station: String
    ) {
        val payload = buildAckPayload(jobId, success, errorMessage, isTest, station) ?: return
        val payloadText = payload.toString()
        enqueuePendingAck(payloadText)
        if (sendAckPayload(payloadText)) {
            removePendingAck(jobId)
        }
    }

    private fun sendAckPayload(payload: String): Boolean {
        val jobId = JSONObject(payload).optString("jobId")

        var lastError: String? = null
        for (attempt in 0..2) {
            var connection: HttpURLConnection? = null
            try {
                val apiBase = GatewayConfig.getApiBaseUrl(this).trimEnd('/')
                val token = GatewayConfig.getPrintAgentToken(this)
                connection = (URL("$apiBase/api/v1/print/agent/ack").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 8000
                    readTimeout = 8000
                    doOutput = true
                    useCaches = false
                    setRequestProperty("Connection", "close")
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("X-Agent-Token", token)
                    setRequestProperty("X-Agent-Name", JSONObject(payload).optString("agentName"))
                }
                connection.outputStream.use { output: OutputStream ->
                    output.write(payload.toByteArray(Charsets.UTF_8))
                    output.flush()
                }
                val responseCode = connection.responseCode
                if (responseCode !in 200..299) {
                    throw IllegalStateException("ACK HTTP $responseCode")
                }
                return true
            } catch (error: Exception) {
                lastError = error.message
                if (attempt < 2) {
                    try {
                        Thread.sleep((attempt + 1) * 1000L)
                    } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        return false
                    }
                }
            } finally {
                connection?.disconnect()
            }
        }
        Log.w(TAG, "ACK job $jobId gagal setelah 3 percobaan: ${lastError ?: "koneksi gagal"}")
        return false
    }

    private fun pendingAckPrefs() = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

    private fun readPendingAcks(): JSONArray {
        return try {
            JSONArray(pendingAckPrefs().getString(KEY_PENDING_ACKS, "[]"))
        } catch (error: Exception) {
            Log.w(TAG, "Antrean ACK lokal rusak, dibuat ulang: ${error.message}")
            JSONArray()
        }
    }

    private fun enqueuePendingAck(payload: String) {
        synchronized(pendingAckLock) {
            val jobId = JSONObject(payload).optString("jobId")
            if (jobId.isBlank()) return
            val current = readPendingAcks()
            for (index in 0 until current.length()) {
                if (current.optJSONObject(index)?.optString("jobId") == jobId) return
            }
            current.put(JSONObject(payload))
            val trimmed = JSONArray()
            val start = maxOf(0, current.length() - MAX_PENDING_ACKS)
            for (index in start until current.length()) trimmed.put(current.getJSONObject(index))
            pendingAckPrefs().edit().putString(KEY_PENDING_ACKS, trimmed.toString()).apply()
        }
    }

    private fun removePendingAck(jobId: String) {
        synchronized(pendingAckLock) {
            val current = readPendingAcks()
            val remaining = JSONArray()
            for (index in 0 until current.length()) {
                val item = current.optJSONObject(index) ?: continue
                if (item.optString("jobId") != jobId) remaining.put(item)
            }
            pendingAckPrefs().edit().putString(KEY_PENDING_ACKS, remaining.toString()).apply()
        }
    }

    private fun flushPendingAcks(): Boolean {
        val current = readPendingAcks()
        if (current.length() == 0) return true
        for (index in 0 until current.length()) {
            val item = current.optJSONObject(index) ?: continue
            if (!sendAckPayload(item.toString())) return false
            removePendingAck(item.optString("jobId"))
        }
        return true
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Ruang Temu Print Agent",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)

            val failureChannel = NotificationChannel(
                PRINT_FAILURE_CHANNEL_ID,
                "Peringatan Cetak Gagal",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Bunyi peringatan saat printer Bar, Dapur, atau Kasir gagal mencetak."
                enableVibration(true)
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(failureChannel)
        }
    }

    private fun showPrintFailureNotification(station: String, errorMessage: String, jobId: String) {
        val safeStation = when (station.uppercase()) {
            "BAR" -> "Bar"
            "KITCHEN" -> "Dapur"
            "CASHIER" -> "Kasir"
            else -> station
        }
        val notification = NotificationCompat.Builder(this, PRINT_FAILURE_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_error)
            .setContentTitle("Gagal cetak $safeStation")
            .setContentText(errorMessage.take(180))
            .setStyle(NotificationCompat.BigTextStyle().bigText(errorMessage))
            .setCategory(NotificationCompat.CATEGORY_ERROR)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .build()
        val notificationId = 4200 + (jobId.hashCode() and 0x0FFF)
        getSystemService(NotificationManager::class.java).notify(notificationId, notification)
    }

    private fun buildNotification(text: String): Notification =
        NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_save)
            .setContentTitle("Ruang Temu Print Agent")
            .setContentText(text)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()

    private fun updateNotification(text: String) {
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification(text))
    }

    private fun acquirePrintAgentWakeLock() {
        val powerManager = getSystemService(PowerManager::class.java) ?: return
        printAgentWakeLock = powerManager.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "RuangTemu::PrintAgent"
        ).apply {
            setReferenceCounted(false)
            acquire()
        }
    }

    private fun releasePrintAgentWakeLock() {
        try {
            if (printAgentWakeLock?.isHeld == true) printAgentWakeLock?.release()
        } catch (_: Exception) {
        } finally {
            printAgentWakeLock = null
        }
    }

    companion object {
        private const val PREFS_NAME = "ruang_temu_gateway_prefs"
        private const val KEY_PENDING_ACKS = "pending_print_agent_acks"
        private const val MAX_PENDING_ACKS = 50
        private const val TAG = "RuangTemuPrintAgent"
        private const val CHANNEL_ID = "ruang_temu_print_agent"
        private const val PRINT_FAILURE_CHANNEL_ID = "ruang_temu_print_failures_v1"
        private const val NOTIFICATION_ID = 4101

        fun start(context: android.content.Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, PrintAgentService::class.java))
            } catch (error: Exception) {
                Log.w(TAG, "Tidak dapat memulai foreground service: ${error.message}")
            }
        }

        fun stop(context: android.content.Context) {
            context.stopService(Intent(context, PrintAgentService::class.java))
        }
    }
}
