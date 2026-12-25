# Ruang Temu — Project Memory

> Indeks teknis kerja. Source code tetap menjadi sumber kebenaran; verifikasi file terkait sebelum perubahan. Secret, credential, foto wajah, upload runtime, dan data database tidak disimpan di sini.

## Status pemahaman

- Snapshot source terakhir diperiksa: commit `111a584` (`feat: group ingredients and allow employee stock updates`), branch `main`.
- Inspeksi awal: 2026-12-25, berbasis source/config dan dokumentasi discovery; server, database runtime, migration, seed, build, dan test belum dijalankan.
- `docs/PROJECT_DISCOVERY_2026-12-20.md` berisi audit statis lebih rinci dan dapat dipakai sebagai referensi pendukung.
- Working tree bersih saat inspeksi awal.

## Identitas dan arsitektur

Ruang Temu adalah POS pay-first dan backoffice kafe: checkout, shift/kas, menu dan HPP, stok/resep, purchasing, CRM/promo/referral, reservasi, absensi, laporan/audit, QRIS, live music, WhatsApp, dan pencetakan checker/struk.

```text
Browser / Android WebView
  -> Next.js App Router :3003
  -> rewrite /api/v1, /uploads, /socket.io, /health
  -> Express API :5000
  -> PostgreSQL (pg, SQL langsung)

Order service -> PostgreSQL transaction -> in-process EventBus
                                  -> Socket.IO UI
                                  -> print queue / print agent / printer ESC/POS
```

Backend startup (`backend/src/server.ts`) memuat dotenv, membuat HTTP+Express+Socket.IO, memasang subscriber order/print, menguji DB, menjalankan `ensure*Schema.ts`, kemudian listen dan resume WhatsApp. `backend/src/app.ts` memasang Helmet, CORS, limiter global, body limit 10 MB, static `/uploads`, `/health`, dan router `/api/v1`.

## Stack dan entrypoint

- Backend: Node.js, TypeScript, Express 4, PostgreSQL `pg`, Zod, bcryptjs, JWT HS256, Socket.IO 4.
- Frontend aktif: Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, React Context, Lucide, face-api, QRCode, Socket.IO client.
- Edge: `print-agent/agent.mjs` (HTTP pull/ack ke TCP), `esp32-print-bridge/`, `android-gateway/` (WebView dan QRIS bank notification listener).
- Root orchestration: `package.json`; backend `backend/package.json`; frontend `frontend/package.json`.
- Port aktif dari manifest/config: backend 5000, frontend 3003. README lama masih menyebut Vite/port 3000 dan tidak akurat.

## Peta folder

- `backend/src/server.ts`, `app.ts`: bootstrap dan HTTP composition.
- `backend/src/middlewares/`: auth/role, validation, limiter, error handling.
- `backend/src/config/database.ts`: pool/query/client PostgreSQL.
- `backend/src/database/schema.sql`: schema baseline; `ensure*.ts`: additive runtime schema extensions.
- `backend/src/modules/<domain>/`: routes/controllers/services; mayoritas controller memakai SQL langsung.
- `backend/src/core/eventBus.ts`, `services/`: event, WebSocket, print.
- `frontend/src/app/`: route aktif Next; `components/`: UI domain; `context/`: auth/socket/offline/shift/cart; `lib/api.ts`: HTTP facade; `types/index.ts`: shared types.
- `frontend/src/{main.tsx,App.tsx,views,router,api/client.ts}` dan Vite config adalah jalur lama, bukan entrypoint Next aktif.
- `docs/`, `SRS_RUANG_TEMU.md`: konteks/discovery; jangan menganggap semua dokumentasi lama cocok dengan runtime.

## Frontend routes dan state

- Root `/` redirect berbasis sesi/role ke `/login`, `/absensi`, `/pos`, atau dashboard.
- Auth: `/login`; employee attendance: `/absensi`, `/absensi/login`.
- POS: `/pos` via `(pos)/layout.tsx` dan `components/pos/PosScreen.tsx`.
- Admin: `/dashboard`, `/dasbor`, `/transaksi`, `/sif`, `/shift`, `/menu`, `/stok`, `/pengadaan`, `/promo`, `/karyawan`, `/staf`, `/audit`, `/pengaturan`, `/pelanggan`, `/customers`, `/matriks`, `/live-music`, `/bot-whatsapp` via `(admin)/layout.tsx` dan view admin.
- Employee stock: `/stok-karyawan`; dynamic legacy/static route: `/[slug]`.
- Provider order: `AuthProvider -> SocketProvider -> OfflineSyncProvider -> ShiftProvider -> CartProvider` di `frontend/src/app/providers.tsx`.
- Auth token/user tersimpan di `localStorage` (`ruang_temu_token`, `ruang_temu_user`); offline session memakai `ruang_temu_offline_session`.
- `CartContext` menyimpan cart aktif dan cache held order; held order sekarang backend-backed dengan cache/migrasi legacy localStorage.
- `offlineQueue.ts` memakai IndexedDB dengan fallback localStorage untuk checkout, operasi shift, snapshot cache, dan offline auth. Checkout memakai `clientOfflineId` untuk idempotency.
- Socket client/context menangani reconnect dan event order, QRIS, held order, table/status/notifikasi sesuai pemanggil.

## API map

Semua prefix di bawah ini berada di `/api/v1`. Envelope normal `{ success, data?, message?, meta? }`; error `{ success:false, message, errors? }`.

| Prefix | Tanggung jawab utama |
|---|---|
| `/auth` | login, verify PIN, user CRUD/active toggle |
| `/shifts` | current/open/close, handover, cash movements, receipt, journal/history/force-close |
| `/tables` | list, clear, status |
| `/products` | katalog, kategori, produk, sold-out, upload, recipe, variant |
| `/orders` | list, `checkout-direct`, void |
| `/inventory` | bahan, employee view/update, wastage, stocktake |
| `/reports` | menu matrix, daily summary, hourly heatmap |
| `/promos` | list/validate dan owner CRUD/toggle |
| `/customers` | CRM list/detail/stats/CRUD |
| `/reservations` | create/list/cancel |
| `/print` | agent pull/ack/token/status, queue/retry/fallback/test, drawer/receipt |
| `/audit-logs` | audit listing |
| `/purchasing` | suppliers dan purchase orders/create/receive/pay/cancel |
| `/attendance` | clock-in/out, today, owner list |
| `/settings` | get/update store settings |
| `/notifications` | notification listing |
| `/qris` | intent/status/cancel/logs/simulate; notification boundary memakai shared secret |
| `/held-orders` | held order CRUD dan print checkers |
| `/referrals` | config, validate, report |
| `/live-music` | event CRUD-ish, pay, cancel |
| `/whatsapp` | overview/settings/features, account connection, consent customers, campaigns/logs |

Detail simbol endpoint: `backend/src/modules/*/*Routes.ts`; mount/prefix: `backend/src/app.ts`.

## Roles, auth, dan trust boundaries

- Enum role: `OWNER`, `CASHIER`, `EMPLOYEE`.
- `requireAuth` memverifikasi JWT HS256 lalu membaca user aktif dan role terbaru dari DB setiap request; `requireRoles` adalah gate backend utama. `optionalAuth` dipakai untuk katalog/settings/table/reservation tertentu.
- OWNER: seluruh administrasi, laporan, purchasing, user/audit/settings, void authorization, stocktake.
- CASHIER: POS checkout/void flow, shift/cash, table, menu matrix, inventory wastage dan operational reads.
- EMPLOYEE: absensi dan employee stock flow; root diarahkan ke `/absensi`.
- Password bcrypt; PIN owner diverifikasi endpoint terpisah dengan limiter dan source saat ini menyimpan/mencocokkan nilai DB langsung—sensitif dan perlu diperhatikan untuk perubahan security.
- Backend security: Helmet, CORS allowlist, trust proxy, general limiter; login/PIN limiter khusus; error 500 disamarkan non-development.
- Print agent memakai `X-Agent-Token`; QRIS notification memakai shared secret; keduanya merupakan boundary non-JWT.
- JWT frontend di localStorage tetap merupakan risiko XSS. TLS, reverse proxy, backup, secret rotation, production topology, dan policy biometrik belum diverifikasi.

## Database dan source of truth

Baseline `backend/src/database/schema.sql` mendefinisikan:

`users`, `cashier_shifts`, `dining_tables`, `ingredients`, `product_categories`, `products`, `product_variants`, `product_recipes`, `modifier_options`, `customers`, `reservations`, `promos`, `orders`, `held_orders`, `order_items`, `order_payments`, `print_queue`, `stock_movements`, `cash_movements`, `audit_logs`, `suppliers`, `purchase_orders`, `purchase_order_items`, `employee_attendances`, `store_settings`, `referral_transactions`, `live_music_events`.

Runtime ensure schemas menambah/memperluas fitur attendance, category, variant, stock access, ingredient station, printer, QRIS (`qris_payment_intents`, notification logs), offline sync, shift, held order, referral, live music, WhatsApp. Exact production DB state belum diverifikasi.

Source-of-truth operasional: sales di `orders/order_items/order_payments`; stok di `ingredients` + `stock_movements`; kas di `cashier_shifts/cash_movements`; kebijakan toko/printer/attendance/loyalty di `store_settings`; konfigurasi produk/HPP di product/recipe/variant tables. `ingredients.is_active` menyimpan lifecycle bahan tanpa menghapus histori.

## Workflow kritis

1. Login -> JWT/localStorage -> API client Bearer; backend mengecek user aktif.
2. POS + cart/shift -> `POST /orders/checkout-direct`; `OrderService.directCheckout` memulai transaksi, idempotency check offline, validasi shift/catalog/recipe/promo/referral/loyalty/payment, menulis order/items/payments dan efek stok/meja/held order/audit, lalu commit.
3. Setelah commit, event `order:paid`/`order:voided` dipakai Socket.IO dan print listener; print queue/device adalah side effect terpisah dari transaksi DB.
4. Void memerlukan PIN Owner, reason, audit, optional restock, dan memicu tiket void printer.
5. Offline sync mengirim ulang checkout/shift ops saat health kembali; checkout dapat reroute ke shift aktif kasir yang sama jika shift asal sudah tutup.
6. QRIS membuat intent bernominal unik, menerima notifikasi terautentikasi, mengunci intent pending yang cocok, menyimpan log, set paid, dan emit realtime. Jalur otomatis QRIS-to-order harus ditrace sebelum mengubahnya.
7. Attendance mengirim lokasi dan descriptor wajah dari browser; backend memvalidasi policy/settings sebelum menulis `employee_attendances`.
8. Bahan baku dapat dinonaktifkan/diaktifkan kembali melalui `PATCH /inventory/:id/toggle-active` (OWNER). Nonaktif tidak menghapus histori, resep lama, atau audit; UI inventaris memisahkan tab aktif/nonaktif dan dropdown input resep hanya menampilkan bahan aktif.

## Integrasi dan konfigurasi

- Backend env names: `PORT`, `NODE_ENV`, `DB_*`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `FRONTEND_URL`, printer settings, `PRINT_AGENT_TOKEN`, `QRIS_NOTIFY_SECRET`, `WA_AUTH_ENCRYPTION_KEY` (lihat `.env.example`, jangan menyalin nilai).
- Frontend env: `BACKEND_INTERNAL_URL`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`.
- `frontend/next.config.mjs` rewrites API/upload/socket/health ke backend, kecuali `NEXT_STATIC_EXPORT=1`; static export dipakai jalur APK.
- `ecosystem.config.cjs`: PM2-style backend :5000 dan Next :3003.
- Printer flow: event -> `printService`/`print_queue` -> HTTP pull/ack atau Socket.IO -> print-agent/Android/ESP32 -> ESC/POS TCP/Bluetooth.
- WhatsApp memakai Baileys dan resume account saat backend bootstrap.

## Testing, build, dan operasi

- Dev: `npm run dev`; satu paket: `npm run dev --prefix backend` / `--prefix frontend`.
- Build: `npm run build`; backend `tsc`, frontend `next build`.
- DB: `npm run migrate`; `npm run seed` destruktif (`TRUNCATE ... CASCADE`), hanya database uji yang disengaja.
- Full configured test: `npm run test:full` menjalankan security suite lalu audit suite; test lain dijalankan langsung dari Python.
- Test artifacts: `backend/test_security_suite.py`, `test_audit_suite.py`, `test_cashier_audit_fixes.py`, root `test_admin_owner_suite.py`, frontend `test_frontend_e2e.py`, `test_frontend_e2e_full.py`.
- Tidak ada test/build/runtime verification pada inspeksi ini; hasil aktual masih UNKNOWN. Frontend test lama masih mengarah ke port 3000.

## Known issues / limitations / risks

- README, beberapa script/test, dan port references masih mencerminkan Vite/3000; package/config aktif memakai Next/3003.
- Frontend memiliki jalur Next aktif sekaligus artefak Vite lama; jangan memodifikasi jalur lama kecuali diminta.
- Backend menjalankan DDL `ensure*Schema()` saat startup; deployment perlu memperlakukan startup sebagai operasi yang memodifikasi DB.
- Token localStorage, PIN plaintext-like, QRIS secret yang dapat diterima dari query, dan unknown production TLS/secret/retention adalah area security review.
- Print status tidak atomik dengan order commit; `SENT` tidak selalu membuktikan kertas keluar.
- Offline coverage/idempotency selain checkout belum dianggap terbukti penuh.
- Formula bisnis detail dan kondisi database production perlu diverifikasi pada file controller/service/schema yang relevan sebelum perubahan kritis.

## Impact map perubahan

- `auth`, role, `api.ts`: seluruh halaman, socket, offline session.
- `orderService`, order schema/validation: checkout, held order, promo/referral/loyalty, stok, shift, report, print, offline.
- product/recipe/variant: POS price/HPP, modifiers, consumption, reports, checker print.
- shift/cash: POS gate, payment cash, offline shift, reconciliation.
- QRIS: Android gateway/webhook, intent/log tables, QR modal, realtime event.
- print service/protocol: queue, checker/receipt, agent, ESP32/printer.
- store settings: tax, receipt, attendance, printer, QRIS, referral, loyalty.
- ingredient lifecycle: inventory UI, recipe ingredient picker, new stock input, dan audit log terhubung ke `ingredients.is_active` serta `toggleIngredientActive`.

## Maintenance rule

Untuk sesi berikutnya: baca bagian memory relevan, cek `git status --short`, cari simbol/route dengan `rg`, lalu verifikasi source aktual sebelum edit. Setelah perubahan yang mengubah route/API/schema/business flow/role/config/architecture, perbarui bagian terkait di file ini secara incremental.
