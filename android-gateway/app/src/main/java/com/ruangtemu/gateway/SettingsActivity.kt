package com.ruangtemu.gateway

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.switchmaterial.SwitchMaterial
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class SettingsActivity : AppCompatActivity() {

    private lateinit var inputApiUrl: EditText
    private lateinit var inputWebUrl: EditText
    private lateinit var inputSecret: EditText
    private lateinit var inputPrintAgentToken: EditText
    private lateinit var inputPrintAgentStation: EditText
    private lateinit var inputPrinterIp: EditText
    private lateinit var inputPrinterPort: EditText
    private lateinit var switchOfflineBundle: SwitchMaterial
    private lateinit var switchListener: SwitchMaterial
    private lateinit var switchPrintAgent: SwitchMaterial
    private lateinit var txtBundleHint: TextView
    private lateinit var txtPermissionStatus: TextView
    private lateinit var txtTestResult: TextView

    private val executor = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)

        inputApiUrl = findViewById(R.id.inputApiUrl)
        inputWebUrl = findViewById(R.id.inputWebUrl)
        inputSecret = findViewById(R.id.inputSecret)
        inputPrintAgentToken = findViewById(R.id.inputPrintAgentToken)
        inputPrintAgentStation = findViewById(R.id.inputPrintAgentStation)
        inputPrinterIp = findViewById(R.id.inputPrinterIp)
        inputPrinterPort = findViewById(R.id.inputPrinterPort)
        switchOfflineBundle = findViewById(R.id.switchOfflineBundle)
        switchListener = findViewById(R.id.switchListener)
        switchPrintAgent = findViewById(R.id.switchPrintAgent)
        txtBundleHint = findViewById(R.id.txtBundleHint)
        txtPermissionStatus = findViewById(R.id.txtPermissionStatus)
        txtTestResult = findViewById(R.id.txtTestResult)

        val hasBundle = GatewayConfig.hasBundledWebAssets(this)
        inputApiUrl.setText(GatewayConfig.getApiBaseUrl(this))
        inputWebUrl.setText(GatewayConfig.getWebUrl(this))
        inputSecret.setText(GatewayConfig.getQrisSecret(this))
        inputPrintAgentToken.setText(GatewayConfig.getPrintAgentToken(this))
        inputPrintAgentStation.setText(GatewayConfig.getPrintAgentStation(this))
        inputPrinterIp.setText(GatewayConfig.getCashierPrinterIp(this))
        inputPrinterPort.setText(GatewayConfig.getCashierPrinterPort(this).toString())
        switchOfflineBundle.isChecked = if (hasBundle) GatewayConfig.isUseOfflineBundle(this) else false
        switchOfflineBundle.isEnabled = hasBundle
        switchListener.isChecked = GatewayConfig.isListenerEnabled(this)
        switchPrintAgent.isChecked = GatewayConfig.isPrintAgentEnabled(this)

        txtBundleHint.text = if (hasBundle) {
            "Mode Offline Bundle aktif: Tampilan POS & Owner tertanam langsung di APK dan tetap berjalan meski VPS mati."
        } else {
            "Bundle UI lokal belum tersedia; gunakan URL Website POS di bawah."
        }

        val syncWebFieldVisibility = {
            inputWebUrl.visibility = if (switchOfflineBundle.isChecked) View.GONE else View.VISIBLE
            findViewById<View>(R.id.labelWebUrl).visibility =
                if (switchOfflineBundle.isChecked) View.GONE else View.VISIBLE
        }
        syncWebFieldVisibility()
        switchOfflineBundle.setOnCheckedChangeListener { _, _ -> syncWebFieldVisibility() }

        findViewById<Button>(R.id.btnOpenNotifPermission).setOnClickListener {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        }

        findViewById<Button>(R.id.btnOpenAppInfo).setOnClickListener {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = android.net.Uri.fromParts("package", packageName, null)
            }
            startActivity(intent)
        }

        findViewById<Button>(R.id.btnTestWebhook).setOnClickListener {
            saveCurrentFields()
            testServerAndWebhook()
        }

        findViewById<Button>(R.id.btnTestTcpPrinter).setOnClickListener {
            saveCurrentFields()
            testTcpPrinter()
        }

        findViewById<Button>(R.id.btnSaveSettings).setOnClickListener {
            saveCurrentFields()
            Toast.makeText(this, "Pengaturan disimpan.", Toast.LENGTH_SHORT).show()
            finish()
        }
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionBadge()
    }

    private fun refreshPermissionBadge() {
        val granted = GatewayConfig.isNotificationAccessGranted(this)
        txtPermissionStatus.text = if (granted) {
            "Status Akses Notifikasi: AKTIF (Siap membaca notifikasi bank)"
        } else {
            "Status Akses Notifikasi: BELUM AKTIF — Tap tombol di bawah untuk mengaktifkan"
        }
    }

    private fun saveCurrentFields() {
        val portNum = inputPrinterPort.text.toString().trim().toIntOrNull() ?: 9100
        GatewayConfig.save(
            context = this,
            webUrl = inputWebUrl.text.toString(),
            apiBaseUrl = inputApiUrl.text.toString(),
            qrisSecret = inputSecret.text.toString(),
            listenerEnabled = switchListener.isChecked,
            useOfflineBundle = switchOfflineBundle.isChecked,
            cashierPrinterIp = inputPrinterIp.text.toString(),
            cashierPrinterPort = portNum,
            printAgentToken = inputPrintAgentToken.text.toString(),
            printAgentStation = inputPrintAgentStation.text.toString(),
            printAgentEnabled = switchPrintAgent.isChecked
        )
        if (switchPrintAgent.isChecked && GatewayConfig.getPrintAgentToken(this).isNotEmpty()) {
            PrintAgentService.start(this)
        } else {
            PrintAgentService.stop(this)
        }
    }

    private fun testTcpPrinter() {
        val ip = GatewayConfig.getCashierPrinterIp(this)
        val port = GatewayConfig.getCashierPrinterPort(this)
        if (ip.isEmpty()) {
            txtTestResult.text = "Isi IP Printer WiFi/LAN terlebih dahulu (kosong = mode Bluetooth RawBT)."
            return
        }
        txtTestResult.text = "Mengirim tes cetak ke $ip:$port ..."
        executor.execute {
            var socket: java.net.Socket? = null
            try {
                socket = java.net.Socket()
                socket.connect(java.net.InetSocketAddress(ip, port), 3500)
                val out = socket.getOutputStream()
                val escPos = "\u001B@\u001Ba\u0001RUANG TEMU POS\nTes Koneksi Printer WiFi/LAN\nPort $port Berhasil!\n--------------------------------\n\n\n\u001DV\u0000"
                out.write(escPos.toByteArray(Charsets.US_ASCII))
                out.flush()
                runOnUiThread {
                    txtTestResult.text = "BERHASIL: Tiket tes terkirim ke printer $ip:$port!"
                }
            } catch (e: Exception) {
                runOnUiThread {
                    txtTestResult.text = "Gagal terhubung ke printer $ip:$port — ${e.message}"
                }
            } finally {
                try {
                    socket?.close()
                } catch (_: Exception) {
                }
            }
        }
    }

    private fun testServerAndWebhook() {
        val apiBase = GatewayConfig.getApiBaseUrl(this)
        val secret = GatewayConfig.getQrisSecret(this)

        if (apiBase.isEmpty()) {
            txtTestResult.text = "Isi URL Server VPS / Backend API terlebih dahulu."
            return
        }

        txtTestResult.text = "Menghubungi $apiBase ..."
        executor.execute {
            try {
                val healthConn = (URL("$apiBase/health").openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 5000
                    readTimeout = 5000
                }
                val healthCode = healthConn.responseCode
                healthConn.disconnect()

                if (secret.isEmpty()) {
                    runOnUiThread {
                        txtTestResult.text = "Server API: HTTP $healthCode (Secret Key QRIS belum diisi)."
                    }
                    return@execute
                }

                val url = URL("$apiBase/api/v1/qris/notify")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 5000
                    readTimeout = 5000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("x-qris-secret", secret)
                }
                val payload = JSONObject().apply { put("test", true) }.toString()
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { it.write(payload) }

                val code = conn.responseCode
                val body = (if (code in 200..299) conn.inputStream else conn.errorStream)
                    ?.bufferedReader()?.readText() ?: ""
                conn.disconnect()

                runOnUiThread {
                    txtTestResult.text = "Health: HTTP $healthCode | Webhook QRIS: HTTP $code\n$body"
                }
            } catch (e: Exception) {
                runOnUiThread {
                    txtTestResult.text = "Server belum terjangkau (Mode Offline tetap aktif): ${e.message}"
                }
            }
        }
    }
}
