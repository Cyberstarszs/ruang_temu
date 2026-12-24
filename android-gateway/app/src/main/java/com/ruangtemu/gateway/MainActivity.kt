package com.ruangtemu.gateway

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.print.PrintAttributes
import android.print.PrintManager
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONArray

class MainActivity : AppCompatActivity() {

    companion object {
        private const val BLUETOOTH_PERMISSION_REQUEST = 4102
    }

    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var errorLayout: LinearLayout
    private lateinit var errorText: TextView

    private var loadedStartUrl: String = ""
    private var loadedApiOrigin: String = ""
    private var assetLoader: WebViewAssetLoader? = null

    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingGeoOrigin: String? = null
    private var pendingGeoCallback: GeolocationPermissions.Callback? = null
    private var startupNotificationPermissionInFlight = false
    private val printExecutor = Executors.newCachedThreadPool()
    private val bluetoothWarmupInFlight = AtomicBoolean(false)

    private val runtimePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        pendingWebPermissionRequest?.let { req ->
            val camGranted = grants[Manifest.permission.CAMERA] == true ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
            if (camGranted) {
                req.grant(req.resources)
            } else {
                req.deny()
            }
            pendingWebPermissionRequest = null
        }

        pendingGeoCallback?.let { cb ->
            val fineGranted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            cb.invoke(pendingGeoOrigin, fineGranted, false)
            pendingGeoOrigin = null
            pendingGeoCallback = null
        }

        if (startupNotificationPermissionInFlight) {
            startupNotificationPermissionInFlight = false
            promptNotificationListenerAccess()
        }
    }

    private val localBankNotifReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent == null) return
            val json = JSONObject().apply {
                put("app", intent.getStringExtra("app") ?: "")
                put("packageName", intent.getStringExtra("packageName") ?: "")
                put("title", intent.getStringExtra("title") ?: "")
                put("text", intent.getStringExtra("text") ?: "")
            }.toString()

            val js = "window.dispatchEvent(new CustomEvent('ruang-temu:local-bank-notif', { detail: $json }));"
            webView.post {
                webView.evaluateJavascript(js, null)
            }
        }
    }

    inner class AndroidGatewayBridge {
        @JavascriptInterface
        fun getServerUrl(): String = GatewayConfig.getApiBaseUrl(this@MainActivity)

        @JavascriptInterface
        fun setServerUrl(url: String) {
            GatewayConfig.setApiBaseUrl(this@MainActivity, url)
        }

        @JavascriptInterface
        fun configurePrintAgent(token: String, station: String, apiBaseUrl: String) {
            if (apiBaseUrl.trim().isNotEmpty()) {
                GatewayConfig.setApiBaseUrl(this@MainActivity, apiBaseUrl)
            }
            GatewayConfig.setPrintAgentConfig(this@MainActivity, token, station, enabled = true)
            if (GatewayConfig.isPrintAgentEnabled(this@MainActivity)) {
                PrintAgentService.start(this@MainActivity)
            }
        }

        @JavascriptInterface
        fun configureCashierPrinter(ip: String, port: Int) {
            GatewayConfig.setCashierPrinterConfig(this@MainActivity, ip, port)
        }

        @JavascriptInterface
        fun getQrisSecret(): String = GatewayConfig.getQrisSecret(this@MainActivity)

        @JavascriptInterface
        fun isNotificationPermissionGranted(): Boolean =
            GatewayConfig.isNotificationAccessGranted(this@MainActivity)

        @JavascriptInterface
        fun openSettings() {
            runOnUiThread {
                startActivity(Intent(this@MainActivity, SettingsActivity::class.java))
            }
        }

        @JavascriptInterface
        fun getCashierPrinterIp(): String = GatewayConfig.getCashierPrinterIp(this@MainActivity)

        @JavascriptInterface
        fun getCashierPrinterPort(): Int = GatewayConfig.getCashierPrinterPort(this@MainActivity)

        @JavascriptInterface
        fun getCashierBluetoothPrinter(): String = JSONObject().apply {
            put("name", GatewayConfig.getCashierBluetoothName(this@MainActivity))
            put("address", GatewayConfig.getCashierBluetoothAddress(this@MainActivity))
        }.toString()

        @JavascriptInterface
        fun getPairedBluetoothPrinters(): String {
            val list = JSONArray()
            BluetoothPrinter.pairedDevices(this@MainActivity).forEach { (name, address) ->
                list.put(JSONObject().apply { put("name", name); put("address", address) })
            }
            return list.toString()
        }

        @JavascriptInterface
        fun saveCashierBluetoothPrinter(name: String, address: String) {
            GatewayConfig.setCashierBluetoothConfig(this@MainActivity, address, name)
        }

        @JavascriptInterface
        fun requestBluetoothPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                requestPermissions(
                    arrayOf(Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN),
                    BLUETOOTH_PERMISSION_REQUEST
                )
            }
        }

        @JavascriptInterface
        fun printBluetoothBase64(escPosBase64: String, requestId: String) {
            val address = GatewayConfig.getCashierBluetoothAddress(this@MainActivity)
            if (address.isBlank()) {
                dispatchPrintResult(requestId, false, "Printer Bluetooth kasir belum dipilih di Pengaturan APK.")
                return
            }
            printExecutor.execute {
                try {
                    val bytes = Base64.decode(escPosBase64, Base64.DEFAULT)
                    val result = BluetoothPrinter.send(this@MainActivity, address, bytes)
                    reportLocalPrinterStatus(result.isSuccess, result.exceptionOrNull()?.message)
                    dispatchPrintResult(requestId, result.isSuccess, result.exceptionOrNull()?.message)
                } catch (error: Exception) {
                    dispatchPrintResult(requestId, false, error.message ?: "Gagal mencetak melalui Bluetooth.")
                }
            }
        }

        @JavascriptInterface
        fun isRawBtInstalled(): Boolean {
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    packageManager.getPackageInfo("ru.a402d.rawbtprinter", PackageManager.PackageInfoFlags.of(0))
                } else {
                    @Suppress("DEPRECATION")
                    packageManager.getPackageInfo("ru.a402d.rawbtprinter", 0)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun printCurrentPage() {
            runOnUiThread {
                try {
                    val printManager = getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return@runOnUiThread
                    val adapter = webView.createPrintDocumentAdapter("Struk Ruang Temu")
                    printManager.print("Struk Ruang Temu", adapter, PrintAttributes.Builder().build())
                } catch (_: Exception) {
                }
            }
        }

        @JavascriptInterface
        fun printTcpBase64(host: String, port: Int, escPosBase64: String, requestId: String) {
            val cleanHost = host.trim()
            val cleanPort = if (port in 1..65535) port else 9100
            if (cleanHost.isEmpty() || escPosBase64.isEmpty()) {
                dispatchPrintResult(requestId, false, "IP printer atau data cetak kosong.")
                return
            }

            printExecutor.execute {
                var socket: Socket? = null
                try {
                    val rawBytes = Base64.decode(escPosBase64, Base64.DEFAULT)
                    socket = Socket()
                    socket.connect(InetSocketAddress(cleanHost, cleanPort), 3500)
                    socket.soTimeout = 4000
                    val out = socket.getOutputStream()
                    out.write(rawBytes)
                    out.flush()
                    socket.shutdownOutput()
                    dispatchPrintResult(requestId, true, null)
                } catch (e: Exception) {
                    dispatchPrintResult(requestId, false, e.message ?: "Gagal menghubungi printer WiFi/LAN.")
                } finally {
                    try {
                        socket?.close()
                    } catch (_: Exception) {
                    }
                }
            }
        }
    }

    private fun dispatchPrintResult(requestId: String, success: Boolean, error: String?) {
        val json = JSONObject().apply {
            put("requestId", requestId)
            put("success", success)
            if (error != null) put("error", error)
        }.toString()
        val js = "window.dispatchEvent(new CustomEvent('ruang-temu:apk-print-result', { detail: $json }));"
        webView.post {
            webView.evaluateJavascript(js, null)
        }
    }

    private fun isNonHtmlAssetPath(cleanPath: String): Boolean {
        val lastSeg = cleanPath.substringAfterLast('/')
        if (!lastSeg.contains('.')) return false
        val ext = lastSeg.substringAfterLast('.').lowercase()
        return ext != "html" && ext != "htm"
    }

    private fun buildAssetLoader(): WebViewAssetLoader {
        val assetPathHandler = WebViewAssetLoader.PathHandler { rawPath ->
            val decoded = try {
                Uri.decode(rawPath)
            } catch (_: Exception) {
                rawPath
            }
            val clean = decoded.trimStart('/')
            if (clean.startsWith("uploads/")) {
                return@PathHandler proxyUploadFromBackend(clean)
            }

            val candidates = mutableListOf<String>()
            if (clean.isEmpty()) {
                candidates.add("web/index.html")
            } else {
                candidates.add("web/$clean")
                // Next.js 16 static export menyimpan RSC payload bersarang di folder (__next.<a>/<b>/__PAGE__.txt)
                // namun client router melakukan prefetch dengan titik (__next.<a>.<b>.__PAGE__.txt)
                val lastSlash = clean.lastIndexOf('/')
                val dirPart = if (lastSlash >= 0) clean.substring(0, lastSlash + 1) else ""
                val filePart = if (lastSlash >= 0) clean.substring(lastSlash + 1) else clean
                if (filePart.startsWith("__next.") && filePart.endsWith(".txt")) {
                    val inner = filePart.removePrefix("__next.").removeSuffix(".txt")
                    if (inner.contains('.')) {
                        candidates.add("web/${dirPart}__next.${inner.replace('.', '/')}.txt")
                    }
                }
                if (!isNonHtmlAssetPath(clean)) {
                    val trimmed = clean.trimEnd('/')
                    if (!trimmed.endsWith(".html", ignoreCase = true)) {
                        candidates.add("web/$trimmed/index.html")
                        candidates.add("web/$trimmed.html")
                    }
                    candidates.add("web/404/index.html")
                    candidates.add("web/404.html")
                    candidates.add("web/index.html")
                }
            }

            for (candidate in candidates) {
                try {
                    val stream = assets.open(candidate)
                    val mime = guessMimeType(candidate)
                    return@PathHandler WebResourceResponse(mime, "UTF-8", stream)
                } catch (_: IOException) {
                    // Coba kandidat berikutnya
                }
            }

            // Asset statis (.txt, .js, .css, gambar, dll) yang tidak ada tidak boleh dikembalikan sebagai index.html
            WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                emptyMap(),
                ByteArrayInputStream(ByteArray(0))
            )
        }

        return WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/", assetPathHandler)
            .build()
    }

    private fun proxyUploadFromBackend(path: String): WebResourceResponse? {
        val apiBase = GatewayConfig.getApiBaseUrl(this)
        if (apiBase.isEmpty()) return null
        return try {
            val conn = (URL("$apiBase/$path").openConnection() as HttpURLConnection).apply {
                connectTimeout = 4000
                readTimeout = 6000
            }
            val code = conn.responseCode
            if (code in 200..299) {
                val mime = conn.contentType?.substringBefore(';') ?: guessMimeType(path)
                WebResourceResponse(mime, "UTF-8", conn.inputStream)
            } else {
                conn.disconnect()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun guessMimeType(path: String): String {
        val lower = path.lowercase()
        return when {
            lower.endsWith(".html") -> "text/html"
            lower.endsWith(".txt") -> "text/plain"
            lower.endsWith(".js") || lower.endsWith(".mjs") -> "application/javascript"
            lower.endsWith(".css") -> "text/css"
            lower.endsWith(".json") -> "application/json"
            lower.endsWith(".svg") -> "image/svg+xml"
            lower.endsWith(".png") -> "image/png"
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
            lower.endsWith(".webp") -> "image/webp"
            lower.endsWith(".gif") -> "image/gif"
            lower.endsWith(".ico") -> "image/x-icon"
            lower.endsWith(".woff2") -> "font/woff2"
            lower.endsWith(".woff") -> "font/woff"
            lower.endsWith(".ttf") -> "font/ttf"
            lower.endsWith(".wasm") -> "application/wasm"
            else -> {
                val ext = MimeTypeMap.getFileExtensionFromUrl(lower)
                MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
            }
        }
    }

    private fun injectRuntimeConfigJs(): String {
        val apiBase = JSONObject.quote(GatewayConfig.getApiBaseUrl(this))
        val bundled = GatewayConfig.isUseOfflineBundle(this)
        return """
            window.__RUANG_TEMU_CONFIG__ = {
              apiOrigin: $apiBase,
              isAndroidApk: true,
              offlineBundled: $bundled
            };
        """.trimIndent()
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        errorLayout = findViewById(R.id.errorLayout)
        errorText = findViewById(R.id.errorText)

        findViewById<Button>(R.id.btnRetry).setOnClickListener {
            loadConfiguredApp()
        }
        findViewById<Button>(R.id.btnOpenSettingsFromError).setOnClickListener {
            startActivity(Intent(this, SettingsActivity::class.java))
        }

        assetLoader = buildAssetLoader()

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = true
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE

        webView.addJavascriptInterface(AndroidGatewayBridge(), "AndroidGateway")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val uri = request?.url ?: return null
                if (uri.host == "appassets.androidplatform.net") {
                    return assetLoader?.shouldInterceptRequest(uri)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    return false
                }
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    true
                } catch (_: Exception) {
                    true
                }
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                view?.evaluateJavascript(injectRuntimeConfigJs(), null)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                progressBar.visibility = View.GONE
                view?.evaluateJavascript(injectRuntimeConfigJs(), null)
                super.onPageFinished(view, url)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                val reqUrl = request?.url?.toString().orEmpty()
                if (request?.isForMainFrame == true && !reqUrl.startsWith(GatewayConfig.BUNDLED_ORIGIN)) {
                    progressBar.visibility = View.GONE
                    errorLayout.visibility = View.VISIBLE
                    errorText.text =
                        "Tidak dapat membuka ${GatewayConfig.getWebUrl(this@MainActivity)}.\nPastikan server aktif atau aktifkan Mode Offline Bundle di Pengaturan Server."
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val hasCamera = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED
                if (hasCamera) {
                    request.grant(request.resources)
                } else {
                    pendingWebPermissionRequest?.deny()
                    pendingWebPermissionRequest = request
                    runtimePermissionLauncher.launch(arrayOf(Manifest.permission.CAMERA))
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                val hasLoc = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED ||
                    ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                if (hasLoc) {
                    callback?.invoke(origin, true, false)
                } else {
                    pendingGeoOrigin = origin
                    pendingGeoCallback = callback
                    runtimePermissionLauncher.launch(
                        arrayOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        val filter = IntentFilter(BankNotificationListenerService.ACTION_LOCAL_BANK_NOTIF)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(localBankNotifReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(localBankNotifReceiver, filter)
        }

        syncPrintAgentService()
        loadConfiguredApp()
        requestStartupPermissions()
    }

    override fun onResume() {
        super.onResume()
        val targetUrl = resolveStartUrl()
        val targetApi = GatewayConfig.getApiBaseUrl(this)
        if ((loadedStartUrl.isNotEmpty() && loadedStartUrl != targetUrl) ||
            (loadedApiOrigin.isNotEmpty() && loadedApiOrigin != targetApi)
        ) {
            loadConfiguredApp()
        }
        syncPrintAgentService()
        warmUpSavedCashierBluetooth()
    }

    private fun warmUpSavedCashierBluetooth() {
        val address = GatewayConfig.getCashierBluetoothAddress(this)
        if (address.isBlank() || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED
        ) return
        if (!bluetoothWarmupInFlight.compareAndSet(false, true)) return

        printExecutor.execute {
            try {
                var result = BluetoothPrinter.warmUp(this, address)
                var attempt = 1
                while (result.isFailure && attempt < 3) {
                    Thread.sleep(700L * attempt)
                    result = BluetoothPrinter.warmUp(this, address)
                    attempt++
                }
                reportLocalPrinterStatus(result.isSuccess, result.exceptionOrNull()?.message)
                if (result.isFailure) {
                    android.util.Log.w("RuangTemuBluetooth", "Koneksi awal printer kasir belum siap setelah $attempt percobaan: ${result.exceptionOrNull()?.message}")
                }
            } catch (error: Exception) {
                android.util.Log.w("RuangTemuBluetooth", "Warm-up Bluetooth gagal: ${error.message}")
            } finally {
                bluetoothWarmupInFlight.set(false)
            }
        }
    }

    private fun reportLocalPrinterStatus(online: Boolean, message: String?) {
        val token = GatewayConfig.getPrintAgentToken(this)
        if (token.isBlank()) return
        printExecutor.execute {
            var connection: HttpURLConnection? = null
            try {
                val apiBase = GatewayConfig.getApiBaseUrl(this).trimEnd('/')
                connection = (URL("$apiBase/api/v1/print/agent/status").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 5000
                    readTimeout = 5000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("X-Agent-Token", token)
                }
                val body = JSONObject().apply {
                    put("station", "CASHIER")
                    put("online", online)
                    put("transport", "BLUETOOTH_APK")
                    if (!message.isNullOrBlank()) put("message", message)
                }.toString()
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                connection.responseCode
            } catch (error: Exception) {
                android.util.Log.w("RuangTemuBluetooth", "Status printer kasir gagal dikirim: ${error.message}")
            } finally {
                connection?.disconnect()
            }
        }
    }

    private fun syncPrintAgentService() {
        if (GatewayConfig.isPrintAgentEnabled(this) && GatewayConfig.getPrintAgentToken(this).isNotEmpty()) {
            PrintAgentService.start(this)
        } else {
            PrintAgentService.stop(this)
        }
    }

    private fun requestStartupPermissions() {
        val prefs = getSharedPreferences("ruang_temu_gateway_prefs", MODE_PRIVATE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
            !prefs.getBoolean("notification_permission_prompted", false)
        ) {
            prefs.edit().putBoolean("notification_permission_prompted", true).apply()
            startupNotificationPermissionInFlight = true
            runtimePermissionLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
            return
        }

        promptNotificationListenerAccess()
    }

    private fun promptNotificationListenerAccess() {
        val prefs = getSharedPreferences("ruang_temu_gateway_prefs", MODE_PRIVATE)
        if (!GatewayConfig.isNotificationAccessGranted(this) &&
            !prefs.getBoolean("notification_listener_prompted", false)) {
            prefs.edit().putBoolean("notification_listener_prompted", true).apply()
            AlertDialog.Builder(this)
                .setTitle("Aktifkan akses notifikasi bank")
                .setMessage("Ruang Temu membutuhkan akses ini untuk membaca notifikasi pembayaran QRIS dan meneruskannya ke POS. Kamera dan lokasi akan diminta hanya saat fiturnya digunakan.")
                .setPositiveButton("Buka Pengaturan") { _, _ ->
                    startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                }
                .setNegativeButton("Nanti", null)
                .show()
        }
    }

    override fun onDestroy() {
        printExecutor.shutdown()
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        pendingGeoCallback = null
        try {
            unregisterReceiver(localBankNotifReceiver)
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    private fun resolveStartUrl(): String {
        return if (GatewayConfig.isUseOfflineBundle(this)) {
            "${GatewayConfig.BUNDLED_ORIGIN}/"
        } else {
            GatewayConfig.getWebUrl(this)
        }
    }

    private fun loadConfiguredApp() {
        errorLayout.visibility = View.GONE
        progressBar.visibility = View.VISIBLE
        loadedStartUrl = resolveStartUrl()
        loadedApiOrigin = GatewayConfig.getApiBaseUrl(this)
        webView.loadUrl(loadedStartUrl)
    }
}
