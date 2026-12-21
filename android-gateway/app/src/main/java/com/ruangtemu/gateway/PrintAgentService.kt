package com.ruangtemu.gateway

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors
import kotlin.math.min

/** Native Print Agent: pulls jobs from VPS and prints to a printer reachable by this Android device. */
class PrintAgentService : Service() {

    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var running = false

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification("Menunggu job cetak"))
        running = true
        executor.execute { runAgentLoop() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        executor.shutdownNow()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun runAgentLoop() {
        var backoffMs = 1500L
        while (running) {
            try {
                if (!GatewayConfig.isPrintAgentEnabled(this) || GatewayConfig.getPrintAgentToken(this).isEmpty()) {
                    Thread.sleep(5000L)
                    continue
                }

                val job = pullJob()
                backoffMs = 1500L
                if (job != null) {
                    updateNotification("Mencetak ${job.optString("docType", "job")} ")
                    processJob(job)
                    updateNotification("Terhubung · ${GatewayConfig.getPrintAgentStation(this)}")
                }
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return
            } catch (error: Exception) {
                updateNotification("Koneksi terganggu · mencoba lagi")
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

    private fun pullJob(): JSONObject? {
        val apiBase = GatewayConfig.getApiBaseUrl(this).trimEnd('/')
        val token = GatewayConfig.getPrintAgentToken(this)
        val station = URLEncoder.encode(GatewayConfig.getPrintAgentStation(this), "UTF-8")
        val agentName = URLEncoder.encode("AndroidPrintBridge-${Build.MODEL}".take(60), "UTF-8")
        val url = URL("$apiBase/api/v1/print/agent/pull?station=$station&waitMs=15000&agentName=$agentName")
        val connection = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 22000
            setRequestProperty("X-Agent-Token", token)
            setRequestProperty("X-Agent-Name", "AndroidPrintBridge-${Build.MODEL}".take(60))
        }
        return try {
            val code = connection.responseCode
            if (code == 401) throw IllegalStateException("Token Print Agent ditolak")
            if (code !in 200..299) throw IllegalStateException("HTTP $code")
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            val root = JSONObject(body)
            if (root.optBoolean("hasJob", false)) root.optJSONObject("job") else null
        } finally {
            connection.disconnect()
        }
    }

    private fun processJob(job: JSONObject) {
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
                socket.getOutputStream().use { output ->
                    output.write(raw)
                    output.flush()
                }
            }
            success = true
        } catch (error: Exception) {
            errorMessage = error.message ?: "Gagal mencetak ke printer"
        } finally {
            sendAck(jobId, success, errorMessage, job.optBoolean("isTest", false))
        }
    }

    private fun sendAck(jobId: String, success: Boolean, errorMessage: String?, isTest: Boolean) {
        if (jobId.isEmpty()) return
        val apiBase = GatewayConfig.getApiBaseUrl(this).trimEnd('/')
        val token = GatewayConfig.getPrintAgentToken(this)
        val station = GatewayConfig.getPrintAgentStation(this)
        var connection: HttpURLConnection? = null
        try {
            connection = (URL("$apiBase/api/v1/print/agent/ack").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("X-Agent-Token", token)
                setRequestProperty("X-Agent-Name", "AndroidPrintBridge-${Build.MODEL}".take(60))
            }
            val payload = JSONObject().apply {
                put("jobId", jobId)
                put("success", success)
                put("isTest", isTest)
                put("station", station)
                put("agentName", "AndroidPrintBridge-${Build.MODEL}".take(60))
                if (!errorMessage.isNullOrBlank()) put("errorMessage", errorMessage)
            }.toString()
            connection.outputStream.use { output: OutputStream ->
                output.write(payload.toByteArray(Charsets.UTF_8))
                output.flush()
            }
            connection.responseCode
        } catch (_: Exception) {
            // The next pull/ACK cycle can recover after a transient network failure.
        } finally {
            connection?.disconnect()
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Ruang Temu Print Agent",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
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

    companion object {
        private const val CHANNEL_ID = "ruang_temu_print_agent"
        private const val NOTIFICATION_ID = 4101

        fun start(context: android.content.Context) {
            ContextCompat.startForegroundService(context, Intent(context, PrintAgentService::class.java))
        }

        fun stop(context: android.content.Context) {
            context.stopService(Intent(context, PrintAgentService::class.java))
        }
    }
}
