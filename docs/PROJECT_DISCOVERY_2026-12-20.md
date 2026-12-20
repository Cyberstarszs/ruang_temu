# Project Discovery — Ruang Temu

**Inspeksi statis:** 2026-12-20. Tidak menjalankan server, test, build, migration, seeder, atau query database. Source dan konfigurasi dibaca; runtime deployment tidak tersedia untuk diperiksa. Dokumen ini melengkapi, tidak menimpa, `PROJECT_KNOWLEDGE_BASE.md` yang sudah ada.

## Status bukti

- **CONFIRMED**: terlihat langsung pada source/manifest.
- **OBSERVED**: keberadaan atau kondisi file/workspace.
- **INFERRED**: simpulan dari struktur dan pemanggilan.
- **POTENTIAL RISK**: perlu validasi policy atau runtime.
- **UNKNOWN**: bukti tidak tersedia.
- **NOT IMPLEMENTED**: belum ditemukan dalam ruang lingkup inspeksi.

## 1. Ringkasan dan identitas

**CONFIRMED** — Ruang Temu adalah sistem operasional kafe: POS/checkout, shift dan kas, produk/menu, stok dan resep, pembelian, CRM/promo/referral, reservasi, absensi, laporan/audit, printer, dan QRIS. Dasar: `backend/src/app.ts`, `backend/src/modules/`, Next routes/components, SQL schema. README/SRS menjelaskan tujuan produk, tetapi bukan konfirmasi kebutuhan bisnis.

| Bagian | Implementasi yang ditemukan |
|---|---|
| Backend | TypeScript, Node.js, Express 4, PostgreSQL melalui `pg`, JWT, bcryptjs, Zod, Socket.IO |
| Frontend runtime utama menurut manifest | Next.js App Router, React 19, TypeScript, Tailwind 4; port 3003 |
| Frontend selain runtime utama | Source Vite/SPA lama masih ada (`src/main.tsx`, `App.tsx`, `views`, `router`, `vite.config.ts`); tsconfig mengecualikan sebagian besar artefak ini |
| Edge printing | Print agent Node ESM tanpa dependency; firmware ESP32 Arduino; aplikasi Android native WebView/gateway |
| Peran | `OWNER`, `CASHIER`, `EMPLOYEE` (enum dan auth middleware) |
| Database | PostgreSQL; `schema.sql` ditambah `ensure*Schema()` pada startup |
| Eksternal | PostgreSQL, printer ESC/POS TCP/agent, bank-notification QRIS melalui Android/webhook, browser face-api/camera; tidak ada bukti koneksi production aktif |

## 2. Arsitektur dan startup

```text
Browser/Android WebView (Next UI bundle)
  ├─ /api/v1, /uploads, /health, /socket.io → Next rewrite → Express :5000
  ├─ optional runtime API origin → Express
  └─ IndexedDB offline queue + Socket.IO
Express → middleware → domain routers/controllers/services → PostgreSQL
                         ├─ in-process event bus → print listener / socket listener
                         ├─ Socket.IO → UI dan print agents
                         └─ HTTP poll/ack atau Socket.IO → print-agent/ESP32 → printer LAN
Android NotificationListener → POST /api/v1/qris/notify + shared secret → QRIS intent/log DB → Socket.IO `qris:paid`
```

- **CONFIRMED** entry backend `backend/src/server.ts`: memuat dotenv, membuat Express+HTTP, Socket.IO, event listeners, tes koneksi DB, lalu menjalankan sepuluh `ensure*Schema()` dan listen. Ensure-schema melakukan DDL saat bootstrap; server start bukan operasi read-only terhadap DB.
- **CONFIRMED** `backend/src/app.ts`: Helmet, CORS, trust proxy 1, global limiter, JSON/urlencoded limit 10 MB, static `/uploads`, health route dan 20 router di `/api/v1`.
- **CONFIRMED** Next rewrites `/api/v1`, `/uploads`, `/socket.io`, `/health` ke `BACKEND_INTERNAL_URL` (default loopback 5000), kecuali static-export mode.
- **UNKNOWN** domain/TLS/reverse proxy nyata, topology host, backup, restore, monitoring, CI/CD dan environment produksi. Tidak ditemukan manifest Docker/workflow CI pada inventory.

## 3. Struktur dan modul

| Lokasi | Peran dan kaitan |
|---|---|
| `backend/src/config`, `middlewares`, `utils` | Pool DB, auth/role, error, rate limiting, Zod, upload dan QRIS parser |
| `backend/src/modules/auth` | login/PIN, user CRUD |
| `orders` | checkout, void, list; order service, validation, event definitions/listeners |
| `shifts`, `tables` | kasir shift/cash journal dan status meja |
| `products`, `inventory`, `purchasing` | katalog, resep/varian, bahan baku/movement, supplier/PO |
| `promos`, `customers`, `referrals`, `reservations` | CRM dan penawaran/reservasi |
| `attendance`, `reports`, `audit`, `settings`, `notifications` | absensi, agregasi, jejak perubahan, konfigurasi, notifikasi |
| `qris`, `printing`, `liveMusic`, `heldOrders` | pembayaran QRIS berbasis intent/notifikasi, job cetak, payout acara, pesanan tertahan |
| `frontend/src/app` | route Next aktif: `/`, `/login`, `/pos`, admin routes, `/absensi`, `/absensi/login`, dan `[slug]` |
| `frontend/src/components`, `context`, `lib` | UI domain, auth/cart/shift/socket/offline state, API/offline queue |
| `print-agent`, `esp32-print-bridge`, `android-gateway` | klien edge untuk printer, serta WebView/notification listener Android |
| `docs`, `SRS_RUANG_TEMU.md`, Python test files | dokumentasi dan artefak pengujian; isi dokumen tidak selalu cocok dengan konfigurasi aktual |

## 4. Fitur, halaman dan route API

Halaman Next yang ditemukan: `/login`, `/pos`, `/dashboard`, `/dasbor`, `/transaksi`, `/audit`, `/menu`, `/stok`, `/pengadaan`, `/promo`, `/pelanggan`, `/customers`, `/karyawan`, `/staf`, `/shift`, `/sif`, `/matriks`, `/pengaturan`, `/live-music`, `/absensi`, `/absensi/login`, dan dynamic `[slug]`. Aliases/rute bahasa ganda tampak ada; kesetaraan perilakunya belum diaudit. Halaman memanggil komponen `components/admin`, `components/pos`, auth/attendance components.

| API prefix | Fungsi dan deklarasi akses di router |
|---|---|
| `/auth` | login, verify-pin; list/create/edit/toggle user OWNER |
| `/orders` | list, checkout-direct, void OWNER/CASHIER; checkout/void divalidasi Zod |
| `/shifts` | current/handover/open/close/cash movements/upload; journal/history/force-close OWNER |
| `/tables` | GET optional auth; clear/status OWNER/CASHIER |
| `/products` | katalog publik/optional-auth; kategori, produk, recipe, variant OWNER; sold-out OWNER/CASHIER |
| `/inventory` | baca OWNER/CASHIER; bahan, stocktake OWNER; wastage OWNER/CASHIER |
| `/reports` | seluruhnya authenticated; menu matrix OWNER/CASHIER; summary/heatmap OWNER |
| `/promos` | list/validate authenticated OWNER/CASHIER; admin mutations OWNER |
| `/customers` | OWNER/CASHIER; delete OWNER |
| `/reservations` | POST optional-auth; list/cancel OWNER/CASHIER |
| `/print` | agent pull/ack pakai token khusus; pengelolaan OWNER/CASHIER |
| `/audit-logs` | OWNER |
| `/purchasing` | baca OWNER/CASHIER; semua mutasi OWNER |
| `/attendance` | semua memerlukan auth; list OWNER |
| `/settings` | GET optional-auth; update OWNER |
| `/notifications` | OWNER/CASHIER |
| `/qris` | `/notify` semua method tanpa JWT, validasi shared secret; intent/status/cancel/logs/simulate OWNER/CASHIER |
| `/held-orders` | OWNER/CASHIER |
| `/referrals` | OWNER/CASHIER |
| `/live-music` | OWNER |

Router tidak seragam memakai validasi terpusat; bukti Zod terjelas ada di orders dan query date-range. Controller lain melakukan validasi manual beragam. Keberadaan route/UI tidak membuktikan semua alur berhasil di production.

## 5. Role dan keamanan akses

- **CONFIRMED** `requireAuth` memverifikasi JWT HS256 lalu mengambil user aktif dari DB pada setiap request; role aktual berasal dari DB, sehingga role token lama tidak menjadi sumber otorisasi.
- **CONFIRMED** password dibandingkan bcrypt; JWT expiry default 12h dapat diatur. PIN owner diverifikasi melalui endpoint terpisah dengan limiter; implementasi membandingkan `pin_code` DB langsung, bukan bcrypt hash.
- **CONFIRMED** secret JWT kosong: fallback development; production `getJwtSecret()` melempar. Dalam `requireAuth` exception tersebut ditangkap sebagai invalid token dan merespons 401; login meneruskannya ke error handler. Ini berbeda dari klaim fallback aktif di production pada knowledge base sebelumnya.
- **CONFIRMED** UI memakai localStorage token dan role-based redirect/layout. Ini kontrol navigasi UX; API router adalah kontrol otorisasi backend.
- **CONFIRMED** meja mutasi sekarang dibatasi OWNER/CASHIER. Attendance clock-in/out memerlukan auth namun tidak role-specific; user EMPLOYEE dapat melakukannya. `join_room` Socket.IO menerima nama room string selain `print_agents` setelah JWT OWNER/CASHIER; tidak terlihat daftar allowlist room pada handler.
- **CONFIRMED** `/qris/notify` memeriksa `x-qris-secret` atau secret body/query melalui pembandingan constant-time; **POTENTIAL RISK** secret di query dapat masuk access logs upstream, dan route `router.all` menerima semua HTTP method yang mencapai controller. General limiter berlaku, belum ditemukan limiter QRIS khusus.
- **CONFIRMED** print-agent pull/ack endpoint memvalidasi `X-Agent-Token` di controller/service. Socket print agent menggunakan token DB atau env dan constant-time comparison.
- **POTENTIAL RISK** user management mengembalikan `pin_code`? `getUsers` hanya mengirim boolean `has_pin`, tetapi SQL autentikasi PIN menyimpan/mencocokkan nilai langsung. Perlu review kebijakan penyimpanan PIN dan akses DB.
- **UNKNOWN** proteksi TLS, CORS/proxy production, secret rotation, retensi foto/descriptor wajah, liveness face, audit completeness, kebijakan tenant/ownership dan security dynamic testing.

## 6. Database, lineage, workflow dan business logic

`schema.sql` mendefinisikan domain berikut: `users`, `cashier_shifts`, `dining_tables`, `ingredients`, `product_categories`, `products`, `product_variants`, `product_recipes`, `modifier_options`, `customers`, `reservations`, `promos`, `orders`, `held_orders`, `order_items`, `order_payments`, `print_queue`, `stock_movements`, `cash_movements`, `audit_logs`, `suppliers`, `purchase_orders`, `purchase_order_items`, `employee_attendances`, `store_settings`, `referral_transactions`, `live_music_events`. Ensure QRIS menambahkan `qris_payment_intents` dan `qris_notification_logs`; ensure lainnya memperluas schema. Ini definisi source, bukan schema DB runtime.

Relasi yang eksplisit antara lain product variant/recipe ke product, recipe ke ingredient, order item/payment ke order, PO items ke PO/ingredient, dan referral ke order/customer; cek constraint SQL sebelum mengubah. FK/cascade mengikuti schema. Exact state production **UNKNOWN**.

- POS checkout: UI/cart mengirim item/price adjustment/pembayaran ke `POST /orders/checkout-direct`; server membaca ulang produk aktif/force-sold-out, shift, resep dan data terkait; `OrderService` memakai transaksi PostgreSQL, mencatat order/item/payment dan efek domain, lalu menerbitkan event. `clientOfflineId` dicek terhadap order tersimpan di dalam transaksi dan order lama dikembalikan sebagai `idempotentReplay`. Print/realtime adalah side effect terpisah dari commit DB.
- Offline: frontend menyimpan order dan operasi shift pada IndexedDB, mencoba sinkron saat heartbeat kembali sehat, dan kirim checkout dengan client id; service worker mendaftarkan cache. Android UI bundle bisa beroperasi sebagai static frontend, tetapi data backend dan notifikasi/checkout tetap memerlukan konektivitas. Klaim README “full offline” perlu diuji per alur.
- QRIS: backend membentuk dynamic EMV TLV + CRC dari QR statis dan total bernominal unik; intent 10 menit. Notification parser memfilter sumber/nominal, mengunci satu intent PENDING yang cocok, menyimpan log, set PAID lalu emit `qris:paid`. Intent QRIS belum terlihat di service checkout sebagai bukti settlement order otomatis; UI mungkin mengonversi status menjadi pembayaran checkout, perlu trace lebih lanjut.
- Print: order event → queue/listener → HTTP polling/ack atau Socket.IO agent → ESC/POS printer. Queue DB dan perangkat jaringan tidak berada di satu transaksi; status cetak dapat berbeda dari status order. Fallback endpoint menandai job SENT, sehingga arti SENT perlu dibandingkan dengan bukti fisik.
- PO receive, inventory wastage/stocktake, shift dan live music payout memengaruhi stock/cash movement; detail branch dan formula tiap controller belum seluruhnya direview.
- Source of truth dugaan kuat: `orders/order_items/order_payments` untuk sales, ingredient + `stock_movements` untuk stok, `cashier_shifts/cash_movements` untuk rekonsiliasi, `store_settings` untuk kebijakan toko. **INFERRED**, bukan kontrak bisnis formal.

## 7. Error, logging dan dependency

Express error handler mencatat error ke console, menyamarkan pesan 500 di non-development dan menyertakan stack di development. Login limiter 30/menit/IP, PIN limiter 15/5 menit/IP, general 1000/menit/IP. Belum ditemukan logger terstruktur/tracing. API client memiliki error/network handling dan offline snapshot; behavior retry perlu baca per method sebelum perubahan.

| Komponen berubah | Dampak regression utama |
|---|---|
| auth/role/api client | seluruh halaman, API, socket dan offline session |
| order service/schema | checkout, held order, promo/referral/loyalty, stok, shift, report, print, offline sync, audit |
| product/recipe/variant | POS harga, HPP/consumption, modifier, laporan dan print |
| shift/cash movement | gate POS, offline shift ops, pembayaran cash, journal/reconciliation |
| QRIS intent/notification | Android gateway, webhook parser/shared secret, QRIS modal, intent/log schema dan event realtime |
| print protocol/service | checkout/held order, queue, agent HTTP+Socket, ESP32 dan printer |
| store settings | tax/receipt, attendance, referral, printer, QRIS dan halaman settings |
| Next rewrites/static export | API/assets/socket browser dan Android WebView |

## 8. Konfigurasi, build, deployment, testing

Nama env yang ditemukan: `PORT`, `NODE_ENV`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `FRONTEND_URL`, `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_API_URL`, printer variables, `PRINT_AGENT_TOKEN`, `QRIS_NOTIFY_SECRET`. Tidak menyalin nilai env.

- Root scripts: `npm run dev` backend+frontend; `npm start`; `npm run build` backend TypeScript lalu Next; migrate/seed mengubah DB. Jangan jalankan tanpa konteks DB.
- Frontend manifest menjalankan `next dev/start` port 3003. `ecosystem.config.cjs` memberi PM2-style proses backend :5000 dan Next :3003. Root README stale menyebut Vite/3000, Vite build dan test 16 modul yang tidak cocok dengan package scripts.
- `build-apk.ps1` menyebut release APK; script build menjalankan Next static export, Gradle `assembleRelease`, lalu copy hasil ke APK root. Frontend static build script menghapus `out` dan assets target sebelum menyalin: jangan dipakai untuk inspeksi read-only.
- Android README menyebut assembleDebug pada instruksi langkah, bertentangan dengan script root assembleRelease. APK ada di workspace tetapi tidak diperiksa isinya.
- Test artifacts ditemukan: `test_admin_owner_suite.py`, backend `test_audit_suite.py`, `test_cashier_audit_fixes.py`, `test_security_suite.py`, frontend `test_frontend_e2e.py`, `test_frontend_e2e_full.py`. Root `test:full` hanya menjalankan backend security dan audit suite. **Tidak ada test dijalankan**, jadi status pass/fail **UNKNOWN**.
- **NOT IMPLEMENTED / tidak ditemukan** dalam inventory: CI config, container manifest, deployment automation, documented backup/restore.

## 9. Temuan dan status pemahaman

1. **CONFIRMED** root README salah/stale tentang framework/port/build/test dibanding package dan config aktif.
2. **CONFIRMED** startup backend menjalankan DDL ensure-schema; deployment perlu memahami migration effect.
3. **CONFIRMED** QRIS webhook shared secret dapat dikirim sebagai query parameter; minimalkan logging URL dan verifikasi boundary deployment.
4. **CONFIRMED** offline checkout mengandung idempotency guard via `clientOfflineId`; ini belum membuktikan semua operasi offline idempotent.
5. **OBSERVED** codebase frontend campuran Next aktif dan artefak Vite lama; status penghapusan/compatibility belum dipastikan.
6. **OBSERVED** status Git saat mulai: `crop0.png`, `crop1.png`, `header0.png`, `header1.png` terhapus dan `docs/PROJECT_KNOWLEDGE_BASE.md` untracked. Discovery tidak mengubah status ini.
7. **UNKNOWN** database production, config aktual, test outcomes, formula bisnis yang disetujui, perlindungan deployment dan alur QRIS-to-order penuh.

| Area | Status |
|---|---|
| Identitas, teknologi, entrypoint, route mount | DIPAHAMI |
| Semua fitur sampai branch bisnis/controller/query | DIPAHAMI SEBAGIAN — route/module map ada; controller belum seluruhnya ditrace |
| Role deklaratif dan auth middleware | DIPAHAMI SEBAGIAN — route gate dipetakan; business policy dan runtime diuji belum |
| Schema/data lineage | DIPAHAMI SEBAGIAN — file schema dibaca sebagian, DB deploy tidak diakses |
| Checkout/offline/QRIS/print | DIPAHAMI SEBAGIAN — jalur utama ditemukan; semua edge-case dan end-to-end belum |
| Error/config/build/test/deploy | DIPAHAMI SEBAGIAN — source config dibaca; tidak ada runtime/test/deploy verifikasi |
| External production integrations | BELUM DIPAHAMI — akses runtime dan credential sengaja tidak diperiksa |

Discovery ini memberi peta kerja yang dapat dipakai, bukan klaim audit menyeluruh atau sertifikasi keamanan. Untuk perubahan bisnis kritis, telusuri file controller/service terkait sebelum coding dan jalankan verifikasi yang sesuai setelah perubahan.

## Catatan perubahan sesudah discovery (2026-12-20)

Atas permintaan pengguna, fitur hapus kategori ditambahkan: `DELETE /api/v1/products/categories/:id` hanya untuk OWNER; backend menolak dengan 409 jika masih ada produk aktif maupun nonaktif yang memakai nama kategori; UI editor menu menampilkan tombol hapus kategori terkelola, meminta konfirmasi, dan menampilkan pesan hasil. Kategori yang belum disimpan dalam `product_categories` tidak mendapat tombol hapus. Belum menjalankan test/build sesuai instruksi sesi.
