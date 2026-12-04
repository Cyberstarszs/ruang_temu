# RUANG TEMU Print Agent (Termux / Linux / Windows)

Script ringan tanpa dependensi tambahan (`node >= 18`) yang menghubungkan Printer WiFi Bar & Dapur (TCP port `9100`) di LAN kafe ke Backend VPS Cloud lewat HTTP Long-Polling HTTPS.

## Jalankan di Tablet Android / HP Android via Termux (Tanpa Root)

1. Install **Termux** resmi dari **F-Droid** atau GitHub Releases.
2. Di terminal Termux, pasang Node.js:
   ```bash
   pkg update && pkg upgrade -y
   pkg install -y nodejs
   ```
3. Salin file `agent.mjs` ke Termux (atau buat folder `~/print-agent` lalu copy isinya).
4. Salin `Print Agent Token` dari web Owner → **Pengaturan → Stasion Printer & Checker**, lalu jalankan:
   ```bash
   API_URL="https://rtapi.putraadityamotor.id" \
   AGENT_TOKEN="TEMPEL_TOKEN_DARI_PENGATURAN" \
   STATION="ALL" \
   node agent.mjs
   ```
5. Atur Baterai aplikasi **Termux** ke **Unrestricted / Tidak Dibatasi** dan aktifkan **Acquire Wakelock** di notifikasi Termux agar proses tidak dimatikan saat layar mati.
