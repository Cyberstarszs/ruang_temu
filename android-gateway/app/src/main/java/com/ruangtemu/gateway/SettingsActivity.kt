package com.ruangtemu.gateway

import android.Manifest
import android.content.pm.PackageManager
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.appcompat.app.AlertDialog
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
    private lateinit var txtBluetoothPrinter: TextView

    private val executor = Executors.newSingleThreadExecutor()
    private val bluetoothPermissionRequest = 4102
    private var bluetoothPermissionAction = 0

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
        txtBluetoothPrinter = findViewById(R.id.txtBluetoothPrinter)

        val hasBundle = GatewayConfig.hasBundledWebAssets(this)
        inputApiUrl.setText(GatewayConfig.getApiBaseUrl(this).ifBlank { GatewayConfig.DEFAULT_API_BASE_URL })
        inputWebUrl.setText(GatewayConfig.getWebUrl(this).ifBlank { GatewayConfig.DEFAULT_WEB_URL })
        inputSecret.setText(GatewayConfig.getQrisSecret(this))
        inputPrintAgentToken.setText(GatewayConfig.getPrintAgentToken(this))
        inputPrintAgentStation.setText(GatewayConfig.getPrintAgentStation(this).ifBlank { "ALL" })
        inputPrinterIp.setText(GatewayConfig.getCashierPrinterIp(this))
        inputPrinterPort.setText(GatewayConfig.getCashierPrinterPort(this).toString())
        refreshBluetoothPrinterLabel()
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

        findViewById<Button>(R.id.btnBatteryOptimization).setOnClickListener {
            try {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = android.net.Uri.parse("package:$packageName")
                }
                startActivity(intent)
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }

        findViewById<Button>(R.id.btnSelectBluetoothPrinter).setOnClickListener {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
            ) {
                bluetoothPermissionAction = 1
                requestPermissions(
                    arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN),
                    bluetoothPermissionRequest
                )
            } else {
                showBluetoothPrinterPicker()
            }
        }

        findViewById<Button>(R.id.btnTestBluetoothPrinter).setOnClickListener {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.S &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
            ) {
                bluetoothPermissionAction = 2
                requestPermissions(
                    arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN),
                    bluetoothPermissionRequest
                )
            } else {
                testBluetoothPrinter()
            }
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

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == bluetoothPermissionRequest && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) {
            if (bluetoothPermissionAction == 2) testBluetoothPrinter() else showBluetoothPrinterPicker()
            bluetoothPermissionAction = 0
        } else if (requestCode == bluetoothPermissionRequest) {
            bluetoothPermissionAction = 0
            Toast.makeText(this, "Izin Bluetooth diperlukan untuk memilih printer kasir.", Toast.LENGTH_LONG).show()
        }
    }

    private fun refreshBluetoothPrinterLabel() {
        val name = GatewayConfig.getCashierBluetoothName(this)
        val address = GatewayConfig.getCashierBluetoothAddress(this)
        txtBluetoothPrinter.text = if (address.isBlank()) "Belum dipilih" else "$name ($address)"
    }

    private fun showBluetoothPrinterPicker() {
        val devices = BluetoothPrinter.pairedDevices(this)
        if (devices.isEmpty()) {
            Toast.makeText(this, "Tidak ada printer Bluetooth yang sudah dipasangkan. Pasangkan printer dari Setelan Bluetooth Android terlebih dahulu.", Toast.LENGTH_LONG).show()
            return
        }
        val labels = devices.map { "${it.first} (${it.second})" }.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("Pilih printer kasir")
            .setItems(labels) { _, which ->
                val (name, address) = devices[which]
                GatewayConfig.setCashierBluetoothConfig(this, address, name)
                refreshBluetoothPrinterLabel()
                Toast.makeText(this, "Printer Bluetooth kasir dipilih.", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Batal", null)
            .show()
    }

    private fun testBluetoothPrinter() {
        val address = GatewayConfig.getCashierBluetoothAddress(this)
        if (address.isBlank()) {
            txtTestResult.text = "Pilih printer Bluetooth kasir terlebih dahulu."
            return
        }
        txtTestResult.text = "Menghubungi printer Bluetooth kasir..."
        executor.execute {
            val escPos = "\u001B@\u001Ba\u0001RUANG TEMU POS\nTes Bluetooth Kasir\nKoneksi berhasil\n--------------------------------\n\n\n\u001DV\u0000"
            val result = BluetoothPrinter.send(this, address, escPos.toByteArray(Charsets.US_ASCII))
            runOnUiThread {
                txtTestResult.text = if (result.isSuccess) {
                    "BERHASIL: tiket tes terkirim melalui Bluetooth."
                } else {
                    "Gagal mencetak Bluetooth — ${result.exceptionOrNull()?.message ?: "koneksi ditolak printer"}"
                }
            }
        }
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
            txtTestResult.text = "IP kosong: gunakan printer Bluetooth yang dipilih di atas."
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
                    txtTestResult.text = "Health: HTTP $healthCode | Notifikasi QRIS: HTTP $code\n$body"
                }
            } catch (e: Exception) {
                runOnUiThread {
                    txtTestResult.text = "Server belum terjangkau (Mode Offline tetap aktif): ${e.message}"
                }
            }
        }
    }
}
