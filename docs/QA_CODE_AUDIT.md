# Audit QA dan kode Ruang Temu

Audit berfokus pada ketepatan alur kasir, data backoffice, dan kontrak UI/API. Lima temuan diperbaiki dalam perubahan ini. Prioritas yang masih terbuka adalah konsistensi transaksi dan antrean ketika koneksi terputus.

## Cakupan dan bukti

| Area | Pemeriksaan |
| --- | --- |
| Navigasi Next.js | 33 kunjungan browser mencakup seluruh 21 rute halaman konkret, satu slug tak dikenal, dan pengalihan peran tamu, Owner, kasir serta staf. Semua 12 tautan sidebar Owner mengarah ke halaman yang berhasil dibuka. |
| API Express | Seluruh 85 kombinasi metode dan path di 16 router `/api/v1` dipanggil terhadap skema PostgreSQL sementara. Smoke awal menghasilkan 30 respons `200`, 31 `400`, 2 `401` dan 22 `404`. Setiap respons memiliki envelope API. Checkout tunai valid diuji terpisah dan menghasilkan `201`. |
| Data dan form | Login valid dan kata sandi salah, CRUD pelanggan, pembuatan produk dan pengelolaan varian diuji dengan fixture. Uji integrasi juga mencakup wastage dan opname (stok akhir `95`), pembuatan sampai pembayaran PO (`RECEIVED`/`PAID`), promo, pembuatan dan pembatalan reservasi, checkout tunai dan split, serta tutup sif tanpa selisih. |
| Bagian yang perlu uji lanjutan | Interaksi setiap komponen dan happy path setiap mutasi masih memerlukan fixture khusus. Alur yang belum dituntaskan meliputi selisih rekonsiliasi sif, void lintas sif, navigasi dan sinkronisasi saat benar-benar offline, kamera/GPS di ponsel, serta cetak dan ACK pada printer fisik. Browser memakai API lokal terisolasi dengan service worker dinonaktifkan. |

Respons `4xx` menguji cabang validasi, otorisasi atau data tidak ditemukan. Keberhasilan alur bisnis diuji dengan fixture terpisah.

## Temuan yang diperbaiki

| ID | Dampak dan bukti | Perbaikan |
| --- | --- | --- |
| QA-01 | **Tinggi.** Penyimpanan fallback yang gagal tetap mengembalikan struk offline. POS lalu menutup pembayaran dan mengosongkan keranjang, meski struk belum mempunyai transaksi yang tersimpan. | `frontend/src/lib/offlineQueue.ts` meneruskan kegagalan penyimpanan ke pemanggil. IndexedDB melaporkan sukses setelah transaksi penyimpanan selesai. Uji penyimpanan sintetis memeriksa kegagalan kuota dan penyimpanan fallback yang berhasil. |
| QA-02 | **Sedang.** `GET /orders` dengan `limit` negatif mengembalikan `500` dari PostgreSQL. `offset` pecahan dan status di luar enum juga dapat mencapai query. | `backend/src/modules/orders/orderController.ts` memvalidasi status dan pagination. Input yang salah mengembalikan `400`. Filter `PAID` dan pagination yang valid tetap mengembalikan `200`. |
| QA-03 | **Sedang.** Tanggal kalender yang mustahil di ringkasan harian menghasilkan `500`. Pola parsing yang sama dipakai laporan lain. | `backend/src/middlewares/validate.ts` memvalidasi format kalender dan urutan rentang sebelum akses DB untuk daftar transaksi, ringkasan harian, heatmap dan matriks menu. |
| QA-04 | **Sedang.** `GET /products/:id/recipes` mengembalikan `200` dengan daftar kosong untuk produk yang tidak ada. UI Owner jadi menerima hasil yang sama seperti produk aktif dengan resep kosong. | `backend/src/modules/products/productController.ts` mengembalikan `400` untuk ID yang tidak valid dan `404` untuk produk atau varian yang tidak tersedia. Produk aktif dengan resep kosong tetap mengembalikan `200`. |
| QA-13 | **Sedang.** Menyimpan tanggal promo yang mustahil menghasilkan `500`. Perbandingan `Date` JavaScript saja tidak melindungi kolom `DATE`. | `backend/src/modules/promos/promoController.ts` memvalidasi tanggal kalender sebelum insert atau update. Tanggal salah dan rentang terbalik menghasilkan `400`. |

## Temuan terbuka dan langkah perbaikan

| ID | Dampak dan bukti | Langkah perbaikan dan kriteria selesai |
| --- | --- | --- |
| QA-05 | **Tinggi · tinjauan kode.** POS mengantrekan ulang checkout saat respons gagal diterima, sedangkan payload tidak membawa ID transaksi klien yang stabil. Jika server sudah commit, sinkronisasi berikutnya dapat tercatat sebagai penjualan kedua. Sumber di `PosScreen.tsx`, `offlineQueue.ts`, `orderValidation.ts` dan `orderService.ts`. | Buat ID checkout sebelum permintaan pertama dan pertahankan ID yang sama saat disimpan dan dikirim ulang. Tambahkan batas unik di DB dan kembalikan transaksi yang sudah tercatat untuk pengulangan sah. Verifikasi satu order, satu set pembayaran, satu mutasi stok, dan satu event ketika respons pertama hilang setelah commit. |
| QA-06 | **Tinggi · tinjauan kode.** Antrean `localStorage` dapat dibuat dan dibaca, tetapi pembaruan status, hapus, dan pembersihan hanya berjalan di IndexedDB. Retry manual juga berhenti jika IndexedDB tidak tersedia. Record fallback yang telah dikirim dapat tetap terlihat sebagai belum dikirim. | Terapkan operasi simpan, status, retry dan hapus untuk kedua penyimpanan. Tambahkan uji putaran hidup pada browser yang menolak IndexedDB. Periksa bahwa satu record selesai dan tidak dipilih kembali oleh sinkronisasi. |
| QA-07 | **Tinggi · tinjauan kode.** Proses menyimpan `SYNCING` sebelum mulai mengirim. Setelah tab atau perangkat ditutup selama pengiriman, pembacaan antrean berikutnya hanya mencari `PENDING` dan `FAILED`. | Simpan waktu pengambilan dan pulihkan record `SYNCING` yang kedaluwarsa. Lindungi retry dengan ID transaksi pada QA-05. Uji penghentian tab sebelum pengiriman, saat permintaan berjalan, dan sesudah server commit. |
| QA-08 | **Sedang · tinjauan kode dan API.** Kartu POS merender tombol hapus favorit untuk kasir. `PUT /products/:id` khusus Owner dan mengembalikan `403` ketika dipanggil dengan akun kasir uji. | Pertahankan status favorit sebagai informasi di akun kasir dan tampilkan aksi ubah hanya untuk Owner. Uji kedua peran pada produk favorit yang sama. |
| QA-09 | **Sedang · browser.** Slug yang tidak dikenal mengembalikan `200` lalu membuka dashboard Owner melalui `frontend/src/app/[slug]/page.tsx`. Ini menyamarkan salah ketik dan tautan usang. | Daftarkan alias yang memang didukung secara eksplisit dan arahkan path yang lain ke halaman 404. Uji alias `/dasbor`, `/sif`, `/staf` serta slug tak dikenal. |
| QA-10 | **Sedang · tinjauan kode.** Dashboard memakai satu `Promise.all` untuk laporan, inventaris, dan transaksi. Kegagalan satu sumber membuat semua pembaruan pada rentang yang dipilih dilewati. | Perbarui status dan data per panel. Pertahankan panel lain saat satu API gagal dan tampilkan pesan pada panel yang terdampak. Uji kegagalan masing-masing sumber bergantian. |
| QA-11 | **Sedang · tinjauan kode.** Reservasi memeriksa bentrok meja dan menyimpan reservasi pada query terpisah tanpa serialisasi per meja. Konsistensi jadwal saat dua pelanggan memesan bersamaan belum dijamin. | Satukan pemeriksaan dan insert dalam transaksi dengan penguncian yang konsisten, atau terapkan constraint yang mewakili kebijakan bentrok. Uji dua permintaan bisnis bersamaan untuk meja dan jadwal yang sama serta penerimaan jadwal yang tidak bertabrakan. |
| QA-12 | **Rendah · konfigurasi.** Dua skrip E2E frontend dan skrip firewall masih menunjuk ke `3000`, sementara Next berjalan di `3003`. Seed mengosongkan data dan hanya membuat akun serta pengaturan dasar sehingga sebagian fixture suite lama hilang. | Gunakan URL uji yang dapat dikonfigurasi dengan default yang sama dengan Next. Pulihkan fixture yang diperlukan dalam database uji terisolasi. Selaraskan port pada dokumentasi dan skrip firewall. |

## Alat dan batas verifikasi

Playwright dipakai untuk browser dan pengalihan peran, TypeScript untuk pemeriksaan build-time, dan PostgreSQL dengan skema sementara untuk fixture HTTP yang dapat ditulis. Dari `tools/Claude-BugHunter`, `report-writing` dan `evidence-hygiene` digunakan sebagai panduan pelaporan dan pengelolaan bukti. Paket juga memuat workflow pengujian ofensif yang tidak dijalankan. Pemeriksaan integrasi tetap terbatas pada aplikasi lokal dan data sintetis.
