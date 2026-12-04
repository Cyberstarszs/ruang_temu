# Firmware ESP32 Print Bridge (`ruang_temu_print_bridge.ino`)

Firmware ini menjadikan ESP32 sebagai jembatan cetak otomatis antara Backend VPS Cloud (`https://rtapi.putraadityamotor.id`) dan Printer Bar / Dapur di jaringan lokal kafe.

## Pilihan Hardware

1. **Printer WiFi (RAW TCP Port `9100`):**
   - Cukup **1 unit ESP32** (ESP32-WROOM / C3 / S3), taruh di dekat router WiFi kafe.
   - Pastikan kedua Printer WiFi (Bar & Dapur) sudah diberi **IP Statis** di router.
   - Pakai `#define PRINTER_OUTPUT_MODE PRINTER_OUTPUT_WIFI_TCP` dan `STATION_FILTER = "ALL"`.
2. **Printer Bluetooth (SPP):**
   - **Wajib** pakai **ESP32 Klasik (`ESP32-WROOM-32` / DevKit v1)** *(seri C3/S2/S3 tidak mendukung Bluetooth Classic SPP)*.
   - Disarankan **1 unit ESP32 per printer** (Bar: `STATION_FILTER = "BAR"`, Dapur: `STATION_FILTER = "KITCHEN"`).
   - Pakai `#define PRINTER_OUTPUT_MODE PRINTER_OUTPUT_BLUETOOTH_SPP` dan isi `BT_PRINTER_NAME` (atau `BT_USE_MAC = true`).

## Cara Upload dari Arduino IDE
1. Pasang board manager **esp32 by Espressif Systems**.
2. Buka `ruang_temu_print_bridge.ino`.
3. Isi `WIFI_SSID`, `WIFI_PASSWORD`, `API_BASE_URL`, dan `AGENT_TOKEN` (ambil token dari web Owner → **Pengaturan → Stasion Printer & Checker**).
4. Untuk **Bluetooth SPP**, pilih board **ESP32 Dev Module**, pastikan Partition Scheme memakai **Huge APP (3MB No OTA/1MB SPIFFS)** atau **Minimal SPIFFS** karena stack WiFi + Bluetooth Classic butuh ruang flash yang lega.
5. Upload ke ESP32 lalu buka Serial Monitor `115200 baud` untuk memantau log koneksi.
