/*
 * RUANG TEMU - ESP32 Print Bridge Firmware
 *
 * Mendukung 2 mode output:
 *   1. PRINTER_OUTPUT_WIFI_TCP (default):
 *      - Cukup 1 unit ESP32 (seri apapun) terhubung ke WiFi kafe.
 *      - Menerima tiket Bar & Dapur dari VPS lalu mengirim RAW ESC/POS ke IP:Port 9100 printer WiFi.
 *
 *   2. PRINTER_OUTPUT_BLUETOOTH_SPP:
 *      - WAJIB memakai ESP32 Klasik (ESP32-WROOM-32 / DevKit v1) yang mendukung Bluetooth Classic SPP.
 *      - JANGAN pakai ESP32-C3 / S2 / S3 karena tidak memiliki Bluetooth Classic SPP.
 *      - Disarankan 1 ESP32 per printer Bluetooth (set STATION_FILTER = "BAR" atau "KITCHEN").
 *
 * Tidak membutuhkan library eksternal (hanya board package "esp32 by Espressif").
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

// ===================== PILIH MODE OUTPUT PRINTER =====================
#define PRINTER_OUTPUT_WIFI_TCP       1
#define PRINTER_OUTPUT_BLUETOOTH_SPP  2

// Ubah ke PRINTER_OUTPUT_BLUETOOTH_SPP jika memakai Printer Bluetooth SPP
#define PRINTER_OUTPUT_MODE PRINTER_OUTPUT_WIFI_TCP

#if PRINTER_OUTPUT_MODE == PRINTER_OUTPUT_BLUETOOTH_SPP
  #include "BluetoothSerial.h"
  #if !defined(CONFIG_BT_ENABLED) || !defined(CONFIG_BLUEDROID_ENABLED)
    #error "Bluetooth Classic tidak aktif pada board ini. Gunakan board ESP32 Dev Module (ESP32-WROOM-32)!"
  #endif
  BluetoothSerial SerialBT;
#endif

// ===================== KONFIGURASI JARINGAN & SERVER =====================
const char* WIFI_SSID     = "NAMA_WIFI_KAFE";
const char* WIFI_PASSWORD = "PASSWORD_WIFI_KAFE";

const char* API_BASE_URL  = "https://rtapi.putraadityamotor.id";
const char* AGENT_TOKEN   = "TEMPEL_TOKEN_DARI_PENGATURAN_OWNER";
const char* AGENT_NAME    = "ESP32-Bridge-01";

// Filter stasion: "ALL" (rekomendasi mode WiFi), "BAR", atau "KITCHEN"
const char* STATION_FILTER = "ALL";

// Khusus mode BLUETOOTH_SPP: isi nama Bluetooth printer atau MAC address (format 6 byte)
const char* BT_PRINTER_NAME = "RPP02N"; // Contoh: "Xprinter", "BluePrint", dll.
const bool  BT_USE_MAC      = false;
uint8_t     BT_PRINTER_MAC[6] = {0x00, 0x11, 0x22, 0x33, 0x44, 0x55};

// LED indikator onboard (umumnya GPIO 2 di ESP32 DevKit v1)
#define STATUS_LED_PIN 2

// ===================== BUFFER STATIS AMAN RAM =====================
// Menghindari fragmentasi heap pada ESP32 saat memproses struk ESC/POS
static const size_t MAX_ESCPOS_BYTES = 8192;
static uint8_t g_escposBuf[MAX_ESCPOS_BYTES];

unsigned long g_lastBtAttemptMs = 0;
const unsigned long BT_RECONNECT_COOLDOWN_MS = 10000;

void blinkLed(int times, int ms = 60) {
  for (int i = 0; i < times; i++) {
    digitalWrite(STATUS_LED_PIN, HIGH);
    delay(ms);
    digitalWrite(STATUS_LED_PIN, LOW);
    delay(ms);
  }
}

// Helper sederhana mengekstrak nilai string JSON tanpa alokasi heap besar
bool extractJsonString(const String& json, const char* key, String& outValue) {
  String pattern = String("\"") + key + "\":\"";
  int start = json.indexOf(pattern);
  if (start < 0) return false;
  start += pattern.length();
  int end = start;
  while (end < (int)json.length()) {
    char c = json.charAt(end);
    if (c == '"' && json.charAt(end - 1) != '\\') {
      break;
    }
    end++;
  }
  if (end >= (int)json.length()) return false;
  outValue = json.substring(start, end);
  outValue.replace("\\/", "/");
  outValue.replace("\\\"", "\"");
  return true;
}

int extractJsonInt(const String& json, const char* key, int fallback) {
  String pattern = String("\"") + key + "\":";
  int start = json.indexOf(pattern);
  if (start < 0) return fallback;
  start += pattern.length();
  int end = start;
  while (end < (int)json.length() && (isDigit(json.charAt(end)) || json.charAt(end) == '-')) {
    end++;
  }
  if (end == start) return fallback;
  return json.substring(start, end).toInt();
}

bool extractJsonBool(const String& json, const char* key, bool fallback) {
  String pattern = String("\"") + key + "\":";
  int start = json.indexOf(pattern);
  if (start < 0) return fallback;
  start += pattern.length();
  if (json.startsWith("true", start)) return true;
  if (json.startsWith("false", start)) return false;
  return fallback;
}

int b64CharVal(char c) {
  if (c >= 'A' && c <= 'Z') return c - 'A';
  if (c >= 'a' && c <= 'z') return c - 'a' + 26;
  if (c >= '0' && c <= '9') return c - '0' + 52;
  if (c == '+') return 62;
  if (c == '/') return 63;
  return -1;
}

// Decode Base64 langsung ke g_escposBuf statis dengan proteksi overflow
bool decodeBase64Safe(const String& b64, size_t& outLen) {
  outLen = 0;
  uint32_t val = 0;
  int valb = -8;
  for (size_t i = 0; i < b64.length(); i++) {
    char c = b64.charAt(i);
    if (c == '=' || c == '\r' || c == '\n' || c == ' ') continue;
    int d = b64CharVal(c);
    if (d < 0) return false;
    val = (val << 6) + d;
    valb += 6;
    if (valb >= 0) {
      if (outLen >= MAX_ESCPOS_BYTES) {
        return false; // Proteksi overflow RAM ESP32
      }
      g_escposBuf[outLen++] = (uint8_t)((val >> valb) & 0xFF);
      valb -= 8;
    }
    if ((i & 0xFF) == 0) yield();
  }
  return outLen > 0;
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.printf("[WiFi] Menghubungkan ke %s", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long started = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - started < 15000) {
    delay(300);
    yield();
    Serial.print(".");
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[WiFi] Terhubung! IP: %s\n", WiFi.localIP().toString().c_str());
    blinkLed(2, 80);
  } else {
    Serial.println("[WiFi] Gagal konek, mencoba lagi...");
  }
}

#if PRINTER_OUTPUT_MODE == PRINTER_OUTPUT_BLUETOOTH_SPP
bool ensureBluetoothConnected() {
  if (SerialBT.connected()) return true;
  unsigned long now = millis();
  if (now - g_lastBtAttemptMs < BT_RECONNECT_COOLDOWN_MS && g_lastBtAttemptMs != 0) {
    return false;
  }
  g_lastBtAttemptMs = now;
  Serial.println("[BT] Menghubungkan ke printer Bluetooth...");
  bool ok = BT_USE_MAC ? SerialBT.connect(BT_PRINTER_MAC) : SerialBT.connect(BT_PRINTER_NAME);
  Serial.println(ok ? "[BT] Terhubung!" : "[BT] Gagal konek (cooldown 10 dtk)");
  return ok;
}
#endif

bool dispatchEscPosToPrinter(const char* ip, int port, size_t len, String& outError) {
#if PRINTER_OUTPUT_MODE == PRINTER_OUTPUT_WIFI_TCP
  WiFiClient tcpClient;
  if (!tcpClient.connect(ip, port, 3500)) {
    outError = String("Gagal konek TCP ") + ip + ":" + String(port);
    return false;
  }

  size_t written = 0;
  while (written < len) {
    size_t chunk = min((size_t)512, len - written);
    size_t w = tcpClient.write(g_escposBuf + written, chunk);
    if (w == 0) {
      tcpClient.stop();
      outError = "Write socket terputus";
      return false;
    }
    written += w;
    yield();
  }
  tcpClient.flush();
  delay(80);
  tcpClient.stop();
  return true;
#elif PRINTER_OUTPUT_MODE == PRINTER_OUTPUT_BLUETOOTH_SPP
  if (!ensureBluetoothConnected()) {
    outError = "Printer Bluetooth belum terhubung";
    return false;
  }
  size_t written = 0;
  while (written < len) {
    size_t chunk = min((size_t)256, len - written);
    size_t w = SerialBT.write(g_escposBuf + written, chunk);
    if (w == 0) {
      outError = "Pengiriman Bluetooth terputus";
      return false;
    }
    written += w;
    delay(15); // Jeda pendek agar buffer printer BT tidak penuh
    yield();
  }
  SerialBT.flush();
  delay(200);
  return true;
#endif
}

void sendAck(const String& jobId, bool ok, const String& errMsg, bool isTest) {
  WiFiClientSecure client;
  client.setInsecure(); // Mudah untuk Cloudflare HTTPS; opsional ganti setCACert() untuk pin CA
  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/v1/print/agent/ack";
  if (!http.begin(client, url)) return;

  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Agent-Token", AGENT_TOKEN);
  http.addHeader("X-Agent-Name", AGENT_NAME);

  String cleanErr = errMsg;
  cleanErr.replace("\"", "'");
  String body = String("{\"jobId\":\"") + jobId + "\",\"success\":" + (ok ? "true" : "false")
    + ",\"isTest\":" + (isTest ? "true" : "false")
    + ",\"station\":\"" + STATION_FILTER + "\""
    + ",\"agentName\":\"" + AGENT_NAME + "\""
    + ",\"errorMessage\":\"" + cleanErr + "\"}";

  int code = http.POST(body);
  Serial.printf("[ACK] jobId=%s ok=%d http=%d\n", jobId.c_str(), ok ? 1 : 0, code);
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);

  ensureWifiConnected();

#if PRINTER_OUTPUT_MODE == PRINTER_OUTPUT_BLUETOOTH_SPP
  SerialBT.begin(AGENT_NAME, true); // Master mode
  // PIN umum printer Bluetooth (ubah "0000" ke "1234" bila printer memakai PIN 1234)
  #if defined(ESP_ARDUINO_VERSION) && ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
    SerialBT.setPin("0000", 4);
  #else
    SerialBT.setPin("0000");
  #endif
  ensureBluetoothConnected();
#endif
}

void loop() {
  ensureWifiConnected();
  if (WiFi.status() != WL_CONNECTED) {
    delay(2000);
    return;
  }

#if PRINTER_OUTPUT_MODE == PRINTER_OUTPUT_BLUETOOTH_SPP
  // Jaga koneksi BT tanpa memblokir HTTP Long-Poll terlalu lama
  ensureBluetoothConnected();
#endif

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  String pullUrl = String(API_BASE_URL)
    + "/api/v1/print/agent/pull?station=" + STATION_FILTER
    + "&waitMs=15000&agentName=" + AGENT_NAME;

  if (!http.begin(client, pullUrl)) {
    delay(2000);
    return;
  }

  http.setTimeout(22000);
  http.addHeader("X-Agent-Token", AGENT_TOKEN);
  http.addHeader("X-Agent-Name", AGENT_NAME);

  int httpCode = http.GET();
  if (httpCode == 200) {
    String payload = http.getString();
    http.end();

    if (extractJsonBool(payload, "hasJob", false)) {
      String jobId, targetIp, payloadB64;
      extractJsonString(payload, "jobId", jobId);
      extractJsonString(payload, "targetIp", targetIp);
      extractJsonString(payload, "payloadBase64", payloadB64);
      int targetPort = extractJsonInt(payload, "targetPort", 9100);
      bool isTest = extractJsonBool(payload, "isTest", false);

      Serial.printf("[JOB] ID=%s Target=%s:%d b64Len=%d\n",
        jobId.c_str(), targetIp.c_str(), targetPort, (int)payloadB64.length());

      size_t decodedLen = 0;
      String errMsg = "";
      bool ok = false;

      if (!decodeBase64Safe(payloadB64, decodedLen)) {
        errMsg = "Payload cetak melebihi batas buffer ESP32 atau korup";
      } else {
        ok = dispatchEscPosToPrinter(targetIp.c_str(), targetPort, decodedLen, errMsg);
      }

      if (ok) {
        blinkLed(1, 100);
      } else {
        Serial.printf("[JOB ERROR] %s\n", errMsg.c_str());
        blinkLed(3, 50);
      }

      sendAck(jobId, ok, errMsg, isTest);
      delay(150);
    }
  } else if (httpCode == 401) {
    Serial.println("[PULL] 401 Unauthorized! Periksa AGENT_TOKEN.");
    http.end();
    delay(10000);
  } else {
    Serial.printf("[PULL] HTTP Error: %d\n", httpCode);
    http.end();
    delay(2000);
  }
}
