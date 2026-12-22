# Ruang Temu — Aplikasi Android Offline-First (POS Kasir & Owner + Notifikasi Bank)

Aplikasi Android native (`RuangTemu-POS.apk`) yang menanamkan **seluruh UI Ruang Temu (Kasir & Owner)** langsung ke dalam APK sehingga **tetap dapat dibuka dan dipakai tanpa error meskipun server VPS sedang mati/offline**, lengkap dengan:
- **Pembaca Notifikasi Bank Otomatis (`BankNotificationListenerService`)** tanpa perlu MacroDroid.
- **Native Print Agent Foreground Service** yang menarik antrean cetak dari VPS dan meneruskannya ke printer TCP lokal tanpa Termux.
- **Database Lokal & Sync Queue (`IndexedDB`)** untuk antrean order offline, buka/tutup shift offline, kas masuk/keluar offline, cache login, serta snapshot seluruh halaman Owner.
- **Auto-Sync FIFO & Idempoten** begitu server VPS kembali online.

---

## Cara Build APK Otomatis (1 Perintah)

Jalankan dari root repository:
```powershell
powershell -ExecutionPolicy Bypass -File build-apk.ps1
```
Skrip ini otomatis:
1. Mengekspor frontend Next.js statis (`frontend/scripts/build-static.mjs`) ke `android-gateway/app/src/main/assets/web/`.
2. Mengompilasi proyek Android dengan Gradle (`assembleDebug`).
3. Menghasilkan file siap install **`RuangTemu-POS.apk`** di root repository.

Atau secara manual melalui **Android Studio**:
1. Jalankan `npm run build:apk --prefix frontend` terlebih dahulu agar aset UI terbaru tersalin ke `android-gateway/app/src/main/assets/web/`.
2. Buka folder `android-gateway/` di Android Studio → **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

---

## Cara Setup di HP Android (Kasir / Owner)
1. Install **`RuangTemu-POS.apk`** di HP Android.
2. Pada layar login pertama kali, ketuk tautan **`Pengaturan Server VPS & Izin Notifikasi Bank`** di bagian bawah form login *(atau setelah masuk: klik ikon/profil di header → **`Pengaturan Server APK`**)*.
3. Isi (default sudah terarah ke **`https://ruangtemu.cc`**):
   - **Mode Offline Bundle:** Pastikan aktif (*Disarankan*) agar UI tetap terbuka saat VPS mati.
   - **Alamat Server VPS / Backend API:** default `https://ruangtemu.cc` (ubah hanya jika memakai server lain).
   - **Secret Key QRIS:** salin dari **Owner → Pengaturan → tab QRIS Bank**.
4. Ketuk **Buka Izin Akses Notifikasi Android** → aktifkan **Ruang Temu Bank Listener** *(wajib untuk HP kasir penerima notifikasi bank QRIS)*.
5. Ketuk **Tes Koneksi Server & Notifikasi QRIS**, lalu **Simpan & Buka Aplikasi POS**.
6. Login **1 kali saat online** di HP tersebut agar sesi & snapshot data awal (menu, harga, pengaturan toko, akun offline) tersimpan di memori perangkat.

## Print Agent Native di APK

APK dapat berfungsi sebagai Print Agent tanpa aplikasi tambahan. Pada Pengaturan APK, isi **Print Agent Token** dari menu Pengaturan Owner, pilih station (`ALL`, `BAR`, `KITCHEN`, atau `CASHIER`), lalu aktifkan **Print Agent Native di Background**. Tablet harus berada di jaringan yang dapat menjangkau printer melalui TCP, biasanya port `9100`, dan battery optimization Android sebaiknya dinonaktifkan untuk APK.

Di pengaturan server gunakan `RELAY_AGENT` sebagai **Printer Dispatch Mode**. APK mengambil job dari `/api/v1/print/agent/pull`, mengirim byte ESC/POS ke `targetIp:targetPort`, kemudian mengirim ACK ke `/api/v1/print/agent/ack`. Termux/ESP32 tetap dapat digunakan sebagai alternatif perangkat bridge.
