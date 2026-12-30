# SESSION HANDOFF — Ruang Temu

Tanggal pembaruan: 30 Desember 2026  
Branch: `main`  
Commit GitHub terakhir: `519d42b feat: add payroll reporting audit and expense approval foundations`

## 1. Ringkasan proyek

Ruang Temu adalah sistem POS dan backoffice kafe/F&B untuk transaksi, pembayaran, stok berbasis resep, pengadaan, shift, Rumah Kas, printer, audit, absensi, pelanggan, promo, live music, dan WhatsApp.

Arsitektur utama: backend Node.js/TypeScript/Express/PostgreSQL; frontend Next.js 16 App Router/React 19/TypeScript; autentikasi JWT dan bcryptjs; validasi Zod; realtime Socket.IO; print queue, print-agent, RawBT, dan bridge ESP32. Runtime default backend `:5000`, frontend `:3003`, PM2 melalui `ecosystem.config.cjs`.

## 2. Fitur yang sudah diimplementasikan

### POS, transaksi, stok, dan printer

- Checkout tunai, QRIS, transfer, dan debit.
- Void transaksi dengan PIN Owner, alasan, audit, dan opsi restock.
- Owner dapat mengubah metode pembayaran transaksi berhasil.
- Filter transaksi berdasarkan tanggal, status, kasir, metode pembayaran, dan pencarian.
- Semua transaksi dalam rentang tanggal dimuat otomatis; ekspor CSV memakai data lengkap periode tersebut.
- Indikator stok menipis pada kartu produk POS.
- Mode `Abaikan Stok` disimpan lokal per perangkat dan membutuhkan otorisasi Owner server-side berbentuk token 12 jam.
- Checkout override dibatasi agar stok tidak menjadi negatif.
- Reservasi stok pesanan ditahan, alarm printer lebih keras, vibrasi printer, dan proteksi klik ganda cetak ulang.

### Shift, kasir, dan setoran

- Shift 1, 2, dan 3 dengan jadwal, toleransi absen, dan dukungan lintas tengah malam.
- Rekap shift, jurnal kas, filter tanggal/kasir/Owner/jenis mutasi/pencarian.
- Setoran harian: kasir mengajukan, Owner menyetujui atau menolak.
- Nominal otomatis menyisakan petty cash Rp200.000.
- Status setoran `PENDING`, `APPROVED`, dan `REJECTED`.
- Setoran yang disetujui masuk ke akun Owner di Rumah Kas.

### Rumah Kas

File utama: `backend/src/modules/cashHouse/*`, `backend/src/database/ensureCashHouseSchema.ts`, `frontend/src/components/admin/AdminCashHouseView.tsx`, dan `frontend/src/app/(admin)/rumah-kas/page.tsx`.

- Akun Rumah Kas, Owner, dan laci kasir.
- Kas masuk, kas keluar, transfer antar akun, saldo, dan riwayat ledger.
- Kategori restok, pembelian PO, operasional, dividen, pengeluaran Owner, dan lain-lain.
- Pembayaran PO dapat memakai Rumah Kas.
- Setoran Owner terhubung ke ledger setelah approval.
- Setoran Owner lama di-backfill idempotent saat bootstrap schema.

### Approval pengeluaran (fondasi backend)

- Tabel `cash_expense_requests` menyimpan pengajuan berstatus `PENDING`, `APPROVED`, atau `REJECTED`.
- Kasir atau Owner dapat membuat pengajuan melalui `/cash-house/expense-requests`.
- Owner dapat melihat, menyetujui, atau menolak pengajuan.
- Persetujuan mengunci saldo akun, membuat `cash_ledger_entries` `OUT`, memperbarui status, dan mencatat audit dalam satu transaksi.
- Penolakan membutuhkan alasan dan dicatat di audit.
- Mutasi kas keluar langsung Owner yang lama tetap tersedia.
- UI Rumah Kas dan helper API untuk daftar/persetujuan belum dibuat; alur backend belum diuji end-to-end.

### Pengadaan dan supplier

- Supplier dan Purchase Order.
- Penerimaan PO.
- Pembayaran penuh atau sebagian.
- Status hutang `UNPAID`, `PARTIAL`, dan `PAID`.
- `paid_amount`, `due_date`, dan tabel `purchase_order_payments`.
- Sisa hutang dihitung dari total PO dikurangi pembayaran.
- Pembayaran dapat mengambil dana dari Rumah Kas atau laci kasir.

### Payroll dan kasbon (implementasi lokal 30 Desember 2026)

- Tarif per jam disimpan per karyawan CASHIER/EMPLOYEE.
- Draft payroll bulanan mengambil total jam dari absensi selesai berstatus PRESENT/LATE dan menyimpan snapshot tarif.
- Owner mengisi komisi nominal dan potongan kasbon manual per baris payroll.
- Kasbon Owner langsung keluar dari akun Rumah Kas; potongan payroll dialokasikan ke kasbon tertua terlebih dahulu.
- Payout draft payroll dibayar sekali dari akun HOUSE, memeriksa saldo dalam transaksi, mengurangi saldo kasbon, menulis cash ledger, dan membuat audit log.
- Backend: `backend/src/modules/payroll/*`, `backend/src/database/ensurePayrollSchema.ts`; UI: `/penggajian`, `frontend/src/components/admin/AdminPayrollView.tsx`.
- Payroll yang dibayar dari akun HOUSE sekarang ikut dihitung sebagai biaya operasional pada Laporan Laba/Rugi melalui `cash_ledger_entries`; laporan belum menjadi akuntansi double-entry.

### Laporan dan audit

- Dashboard dan transaksi berdasarkan rentang tanggal.
- Laporan Laba/Rugi di `/laba-rugi`.
- Penjualan bersih, HPP, laba kotor, biaya operasional, laba bersih, restok, dan pengeluaran Owner.
- Ekspor XLSX transaksi dan Laba/Rugi menggunakan `@e965/xlsx` di frontend.
- Transaksi dan Laba/Rugi dapat dicetak atau disimpan sebagai PDF melalui dialog print browser.
- Audit memiliki filter Hari Ini, 7 Hari, 30 Hari, dan tanggal custom.
- Shift menampilkan status serta ringkasan setoran per Owner.

### Absensi dan stok karyawan

- Pemilihan shift sebelum absen.
- Laporan absensi dengan filter shift.
- Filter stok Aman/Menipis/Habis, bagian, menu tersedia/tidak tersedia.
- Alasan bahan baku yang menyebabkan menu tidak tersedia.
- Tampilan mobile dan select diseragamkan.

## 3. File penting terbaru

- `backend/src/database/ensureCashHouseSchema.ts` — schema dan backfill ledger Rumah Kas.
- `backend/src/database/ensurePurchasingSchema.ts` — status hutang dan riwayat pembayaran PO.
- `backend/src/modules/reports/reportController.ts` — endpoint Laporan Laba/Rugi.
- `backend/src/modules/audit/auditController.ts` — filter tanggal audit server-side.
- `backend/src/modules/orders/orderService.ts` — validasi token override stok.
- `backend/src/modules/purchasing/purchasingController.ts` — pembayaran PO parsial.
- `frontend/src/components/admin/AdminProfitLossView.tsx` — UI Laporan Laba/Rugi.
- `frontend/src/components/admin/AdminCashHouseView.tsx` — UI Rumah Kas.
- `frontend/src/components/admin/AdminShiftsView.tsx` — status dan ringkasan setoran Owner.
- `frontend/src/components/pos/ShiftModals.tsx` — kamera, ganti kamera, select Owner, dan popup scroll setoran.
- `tools/db/backup-postgres.ps1` — backup PostgreSQL dengan retensi.
- `tools/db/restore-postgres.ps1` — restore eksplisit dengan konfirmasi.
- `docs/OPERATIONS_BACKUP.md` — prosedur backup dan restore.

Tambahan file payroll: `backend/src/modules/payroll/payrollController.ts`, `backend/src/modules/payroll/payrollRoutes.ts`, `backend/src/database/ensurePayrollSchema.ts`, `frontend/src/components/admin/AdminPayrollView.tsx`, dan `frontend/src/app/(admin)/penggajian/page.tsx`. Ekspor memakai `@e965/xlsx` di `frontend/package.json`; paket `xlsx` npm biasa tidak digunakan karena advisori keamanan.

## 4. Validasi

Berhasil dijalankan:

- `npm run build --prefix backend`
- `npx tsc --noEmit -p frontend/tsconfig.json`
- `npm run build --prefix frontend`
- `git diff --check`
- Backend TypeScript: `backend/node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json`
- Frontend TypeScript: `frontend/node_modules/.bin/tsc.cmd --noEmit -p tsconfig.json`

Belum dijalankan penuh: `npm run test:full`, uji restore database, uji printer/perangkat fisik, dan uji concurrency dua kasir.

## 5. Risiko dan pekerjaan terbuka

- Payroll dan kasbon sudah diimplementasikan lokal dan payout Rumah Kas sekarang dihitung sebagai biaya operasional pada laporan Laba/Rugi; belum diuji end-to-end terhadap database/runtime.
- Approval pengeluaran tersedia sebagai fondasi backend, tetapi UI pengajuan/persetujuan dan uji runtime belum tersedia.
- Stock opname masih langsung mengubah stok; approval Owner belum tersedia.
- Rekonsiliasi bank/QRIS belum tersedia.
- Ekspor XLSX tersedia pada transaksi dan Laba/Rugi; keduanya dapat dicetak/disimpan sebagai PDF lewat browser. Proses ekspor berjalan di frontend, bukan server-side.
- Audit before/after telah ditambah untuk produk, resep, varian, kategori, akun staf, supplier, tarif/komponen payroll, dan mutasi/transfer Rumah Kas; coverage seluruh mutasi penting belum lengkap.
- Laporan Laba/Rugi belum menjadi akuntansi double-entry.
- HPP dan harga bahan perlu direkonsiliasi berkala.
- Ledger kas lama selain setoran Owner belum seluruhnya dimirror sebagai mutasi akun kasir.
- Backup production belum dijadwalkan dan restore staging belum diuji.

Commit `519d42b` sudah dipush ke `origin/main`. Working tree bersih setelah push tersebut.

Tidak ada perubahan lokal yang tertunda setelah commit `519d42b`; tinjau ulang daftar ini setelah pekerjaan berikutnya.

## 6. Langkah berikutnya

1. Payroll dan kasbon. **Selesai secara lokal**; review UI dan validasi alur database/payout masih diperlukan.
2. Approval pengeluaran. **Sebagian:** backend request/approve/reject dan ledger transaksional sudah ada; tambahkan UI, batas nominal/kategori yang dapat dikonfigurasi, notifikasi, dan integration test.
3. Draft → approval Owner → apply untuk stock opname.
4. Rekonsiliasi settlement QRIS/bank.
5. Export Excel/PDF. **Selesai secara lokal:** transaksi dan Laba/Rugi mendukung XLSX dan print-to-PDF browser; belum diuji langsung di browser.
6. Audit before/after lengkap untuk stok, payroll, supplier, permission, dan seluruh mutasi penting. **Sebagian:** cakupan produk/resep/varian/kategori/akun staf/supplier/payroll/Rumah Kas ditambah; perubahan yang sudah ada di inventory/purchasing perlu review konsistensi dan aksi lain masih perlu dipetakan.
7. Integration test checkout, stok, Rumah Kas, PO parsial, dan approval.
8. Jadwal backup production, uji restore staging, dan monitoring PM2/database/printer.

## 7. Status pemahaman

- **DIPAHAMI:** arsitektur utama POS, transaksi, shift, stok, printer, pengadaan, Rumah Kas, dan laporan.
- **DIPAHAMI SEBAGIAN:** akuntansi formal, settlement QRIS/bank, payroll pada runtime, hutang lintas periode, dan backup production.
- **DIPAHAMI SEBAGIAN:** approval pengeluaran—kontrak backend dan transaksi ledger sudah ditelusuri, tetapi UI dan runtime belum diverifikasi.
- **BELUM SELESAI:** stock opname approval, rekonsiliasi bank/QRIS, export XLSX/PDF server-side, dan audit perubahan lengkap.

Kesimpulan: aplikasi sudah layak untuk operasional kafe kecil-menengah dengan kontrol manual Owner, tetapi belum menjadi sistem akuntansi enterprise sampai prioritas di atas selesai dan recovery production diuji.
