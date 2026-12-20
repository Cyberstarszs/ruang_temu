# Ruang Temu

## Mulai setiap sesi

- Selalu baca `AGENTS.md` ini terlebih dahulu. Gunakan peta di bawah untuk memilih modul, lalu cari simbol, endpoint, atau tabel dengan `rg -n` dan baca bagian yang relevan beserta pemanggilnya. Perluas pencarian hanya jika perubahan melintasi kontrak antarmodul.
- Periksa `git status --short` sebelum mengedit. Terapkan diff minimal pada bagian yang terdampak, pertahankan perubahan pengguna, dan hindari penulisan ulang atau format ulang file di luar lingkup. Periksa diff dan jalankan verifikasi yang relevan.
- Untuk perubahan frontend, ikuti `frontend/AGENTS.md` dan baca panduan Next.js yang relevan di `frontend/node_modules/next/dist/docs/`. Gunakan source aktif dan `package.json` sebagai acuan implementasi. `SRS_RUANG_TEMU.md` memuat kebutuhan bisnis, sedangkan `docs/FRONTEND_ARCHITECTURE.md` memberi konteks arsitektur.

## Stack dan perintah

POS pay-first dan backoffice kafe. Root npm mengorkestrasi dua paket mandiri via `concurrently`. Backend Node.js, TypeScript, Express 4, PostgreSQL via `pg` dan SQL langsung, Zod, bcryptjs, JWT, Socket.IO 4. Frontend Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, React Context, Lucide dan face-api. Next.js membutuhkan Node.js ≥ 20.9.

| Dari root | Fungsi |
| --- | --- |
| `npm run install:all` | Instal dependensi root, backend, dan frontend. |
| `npm run migrate` | Terapkan `backend/src/database/schema.sql` dalam transaksi ke database PostgreSQL yang sudah dibuat. |
| `npm run dev` atau `start.bat` | TSX watch untuk API di `:5000` (default), Next dev di `:3003`. Jalankan satu paket dengan `npm run dev --prefix backend` atau `npm run dev --prefix frontend`. |
| `npm run build` → `npm start` | `tsc` ke `backend/dist/`, `next build` ke `frontend/.next/`, lalu jalankan kedua hasil build. `ecosystem.config.cjs` menjalankan keduanya via PM2 dan mengikat frontend ke `127.0.0.1:3003`. |
| `npm run test:full` | Menjalankan `backend/test_security_suite.py` lalu `backend/test_audit_suite.py`. Butuh API lokal `:5000`, database uji, dan fixture yang cocok dengan skrip. |
| `npm run seed` | **Destruktif.** `backend/src/database/seed.ts` melakukan `TRUNCATE … CASCADE` lalu membuat akun awal dan pengaturan dasar. Gunakan hanya untuk reset database uji yang disengaja. |

- Skrip tambahan `backend/test_cashier_audit_fixes.py`, `test_admin_owner_suite.py`, dan `frontend/test_frontend_e2e*.py` dijalankan langsung dengan Python. Suite admin dan frontend memakai `requests`. Kedua skrip frontend masih menunjuk ke `:3000`. Suite integrasi dapat menulis data. Seed saat ini tidak mengisi katalog dan meja yang diharapkan sebagian suite lama.
- Lihat `backend/.env.example` untuk `DB_*`, `PORT`, `JWT_*`, `FRONTEND_URL` dan target printer. Lihat `frontend/.env.example` untuk `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`. Cocokkan contoh dengan port dan origin lingkungan. `next.config.mjs` memakai `127.0.0.1:5000` secara default. `izinkan-akses-port.bat` masih membuka port frontend lama `3000`. Health check di `/health`.

## Peta file

| Area | Mulai dari |
| --- | --- |
| Bootstrap dan routing API | `backend/src/server.ts` membuat server HTTP, Socket.IO, subscriber dan menjalankan pemeriksaan DB serta `ensure*Schema.ts` sebelum listen. `backend/src/app.ts` memasang middleware, `/health`, `/uploads`, dan router `/api/v1`. |
| Middleware | `backend/src/middlewares/auth.ts` (`requireAuth`, `optionalAuth`, `requireRoles`), `validate.ts` (`validateBody`), `rateLimiter.ts`, `errorHandler.ts`. |
| Data | `backend/src/config/database.ts` (`pool`, `query`, `getClient`), `backend/src/database/schema.sql`, `migrate.ts`, dan `ensure{Category,Variant,Attendance,Printer}Schema.ts` di direktori yang sama. Upload runtime ada di `backend/uploads/`. |
| Modul HTTP | Di `backend/src/modules/<domain>/`, mulai dari `<nama>Routes.ts` lalu `<nama>Controller.ts`. Gunakan `app.ts` untuk mencocokkan prefix yang berbeda, misalnya `/print` → `printing/printRoutes.ts` dan `/audit-logs` → `audit/auditRoutes.ts`. Mayoritas controller memakai `pg` langsung. |
| Checkout, kas, stok | `backend/src/modules/orders/orderRoutes.ts`, `orderValidation.ts`, `orderController.ts`, `orderService.ts`. Sif dan mutasi kas di `backend/src/modules/shifts/shiftController.ts`. Katalog, varian, resep dan HPP di `backend/src/modules/products/productController.ts`. Stok/limbah/opname di `backend/src/modules/inventory/inventoryController.ts`. PO dan penerimaan di `backend/src/modules/purchasing/purchasingController.ts`. |
| Backoffice | Di `backend/src/modules/`, `reports/reportController.ts` untuk ringkasan harian, heatmap dan matriks menu; `customers/customerController.ts` untuk CRM; `promos/promoController.ts` untuk voucher; `settings/settingsController.ts` untuk konfigurasi toko, printer dan absensi. Meja, reservasi, audit dan notifikasi mengikuti pola router/controller yang sama. |
| Event dan cetak | `backend/src/core/eventBus.ts`, `backend/src/modules/orders/orderEvents.ts` dan `orderSocketListener.ts`, `backend/src/modules/printing/printListener.ts` dan `printController.ts`, `backend/src/services/{websocketService,printService}.ts`. `print-agent/agent.mjs` adalah relay HTTP → TCP (`npm start --prefix print-agent`). Firmware `esp32-print-bridge/ruang_temu_print_bridge.ino` mendukung TCP dan Bluetooth SPP. |
| Routing dan UI | Di `frontend/src/`, `app/layout.tsx`, `app/globals.css`, `app/providers.tsx` dan `app/page.tsx` membentuk root. `app/(pos)/pos/page.tsx` → `components/pos/PosScreen.tsx`, `CartSidebar.tsx`, `PaymentModal.tsx`, `ReceiptModal.tsx`. `app/(admin)/layout.tsx` → `components/admin/AdminLayout.tsx`. `app/(admin)/*/page.tsx` menunjuk ke `components/admin/Admin*View.tsx`. `app/login/page.tsx` → `components/auth/LoginForm.tsx`. |
| Absensi dan staf | `frontend/src/app/absensi/{page.tsx,login/page.tsx}`, `components/common/FaceScanner.tsx`, `components/admin/{AdminUsersView,AdminAttendanceReportView}.tsx` di `frontend/src`. Model di `frontend/public/models/face-api/`. Backend di `backend/src/modules/attendance/attendanceController.ts` dan `backend/src/modules/auth/authController.ts` untuk profil staf. |
| Kontrak dan state UI | Di `frontend/src/`, `lib/api.ts` untuk klien HTTP, `types/index.ts` untuk tipe bersama, `lib/utils.ts` untuk format/satuan UI, `lib/socket.ts` dan `context/SocketContext.tsx` untuk realtime. `context/{Auth,OfflineSync,Shift,Cart}Context.tsx`, `lib/offlineQueue.ts`, `frontend/public/sw.js` menangani sesi dan state perangkat. |

Entrypoint produksi frontend adalah `frontend/src/app/`. `frontend/src/{main.tsx,App.tsx,views/,router/,api/client.ts}` dan `frontend/vite.config.ts` berasal dari jalur Vite lama. `refrensi_ui/`, `tools/` dan `scratch/` adalah direktori lokal yang diabaikan Git. Lewati referensi, aset biner dan output build saat menelusuri kode aplikasi.

## Alur end-to-end

1. Halaman Next → provider/komponen → `lib/api.ts` → `/api/v1` same-origin atau `NEXT_PUBLIC_API_URL`. Rewrite `frontend/next.config.mjs` meneruskan API, upload, health dan Socket.IO. Klien Socket.IO juga memiliki resolusi URL sendiri di `lib/socket.ts`.
2. Express menerapkan Helmet, CORS, limiter dan parser. `/auth/login` memeriksa akun aktif dan bcrypt, lalu mengembalikan JWT dan profil. `AuthContext` menyimpan `ruang_temu_token` dan `ruang_temu_user` di `localStorage`. Klien menyisipkan Bearer. `requireAuth` memverifikasi HS256 dan membaca ulang status serta peran dari `users`; `requireRoles` menentukan izin per endpoint. Admin UI untuk `OWNER`, POS untuk `OWNER`/`CASHIER`, `EMPLOYEE` diarahkan ke absensi. Guard UI mengatur navigasi. Rute publik dan `optionalAuth` ditentukan di router backend.
3. `PosScreen` + `CartContext`/`ShiftContext` → `POST /orders/checkout-direct` → auth, role, Zod → `OrderService.directCheckout`. Dalam satu transaksi, service memeriksa sif, menghitung harga/HPP dari katalog dan resep, memvalidasi promo/DP/loyalty, menormalkan pembayaran, lalu menulis order, item, pembayaran, stok dan status meja. Controller mengirim `201` dan hasil checkout. Void memerlukan PIN Owner, mencatat audit, membalik efek transaksi sesuai aturan dan mendukung restock opsional.
4. Setelah commit, event paid/void memicu subscriber dalam proses. Paid diteruskan ke Socket.IO sebagai `order:new` dan dapat memperbarui meja. Listener cetak membagi checker/void per stasiun ke `print_queue` sesuai pengaturan. Bridge HTTP menggunakan `/print/agent/pull` dan `/print/agent/ack` dengan token agen. `printService.ts` juga menangani relay Socket.IO, webhook, TCP langsung dan mode kasir saja. Struk kasir berasal dari `ReceiptModal.tsx` dan `lib/rawbt.ts` untuk cetak browser/RawBT.
5. Saat koneksi putus, `PosScreen` menyimpan checkout melalui `offlineQueue.ts` (IndexedDB dengan fallback `localStorage`). `OfflineSyncContext` mengirim ulang ke endpoint checkout saat koneksi pulih. `CartContext` menyimpan keranjang aktif dan hold bill per perangkat. Absensi terpisah dari sif kasir: halaman `/absensi` mengirim data lokasi dan descriptor wajah untuk diverifikasi oleh controller sebelum menulis `employee_attendances`.

## Konvensi dan kontrak

- Backend memakai `camelCase` untuk simbol serta file `*Routes.ts`, `*Controller.ts`, `*Service.ts`. SQL memakai `snake_case`, ID UUID, dan banyak status/peran berupa enum atau string kapital. Komponen domain frontend memakai `PascalCase`, primitif `components/ui/` memakai `kebab-case`, dan `@/` mengarah ke `frontend/src/`. Pertahankan nama field request/response yang sudah dipakai klien; payload API mencampur `camelCase` dan `snake_case`.
- Envelope umum `{ success: true, data?, message?, meta? }` dan `{ success: false, message, errors? }`. Validasi Zod mengirim `400` dan `errors: [{ field, message }]`. Pertahankan status HTTP dan pesan Indonesia yang dikonsumsi UI. Controller order memetakan error bisnis `statusCode`; teruskan error tak terduga via `next(err)` ke `errorHandler.ts`. Frontend memetakan HTTP gagal ke `ApiError` dan mengosongkan sesi pada respons pencabutan autentikasi.
- Gunakan parameter SQL `$1`, `$2`, dst. Pertahankan transaksi satu client (`BEGIN`/`COMMIT`/`ROLLBACK`, `release` di `finally`), urutan lock stok, konsistensi total pembayaran, otorisasi PIN dan audit. Cocokkan perubahan skema dengan jalur migrasi dan bootstrap yang relevan. Pertahankan tanggal bisnis `Asia/Jakarta` dan parser PostgreSQL `DATE` sebagai `YYYY-MM-DD`.
- Perlakukan prefix API, peran/status, bentuk payload, nama event, kunci storage, format antrean offline dan protokol printer sebagai kontrak. Ubah bersama pemanggil dan kompatibilitas data lama bila perubahan memang diminta. Ambil nama variabel dari `.env.example` atau source. Simpan nilai rahasia, biometrik dan upload pengguna di luar diff serta log kerja.
