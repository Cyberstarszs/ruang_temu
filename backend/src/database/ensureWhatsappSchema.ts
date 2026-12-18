import { pool } from '../config/database';

export interface DefaultWaFeatureSeed {
  featureKey: string;
  title: string;
  description: string;
  category: 'AUTO' | 'BROADCAST' | 'AUTOREPLY';
  isEnabled: boolean;
  messageTemplate: string;
  triggerConfig: Record<string, unknown>;
  sortOrder: number;
}

export const DEFAULT_WA_FEATURES: DefaultWaFeatureSeed[] = [
  {
    featureKey: 'WELCOME_MEMBER',
    title: 'Sambutan Member Baru',
    description: 'Mengirim ucapan selamat datang dan kode referal unik saat member baru didaftarkan di kasir atau admin.',
    category: 'AUTO',
    isEnabled: false,
    messageTemplate:
      'Halo *{{nama}}*! Selamat bergabung sebagai member *{{nama_toko}}* (Tier: *{{tier}}*).\n\nKode referal Anda: *{{kode_referal}}*\nBagikan kode ini ke teman agar sama-sama dapat keuntungan & poin loyalitas setiap berkunjung.\n\nBalas *POIN* untuk cek saldo poin Anda, atau *STOP* jika tidak ingin menerima info.',
    triggerConfig: { delaySeconds: 5 },
    sortOrder: 1,
  },
  {
    featureKey: 'ORDER_LOYALTY',
    title: 'Info Poin Setelah Transaksi',
    description: 'Mengirim update poin yang diperoleh, total poin, dan level tier otomatis setelah order member lunas.',
    category: 'AUTO',
    isEnabled: false,
    messageTemplate:
      'Terima kasih sudah berkunjung ke *{{nama_toko}}*, *{{nama}}*! ☕\n\nStruk: *{{order_number}}* ({{total_belanja}})\nPoin baru: *+{{poin_transaksi}} pts*\nTotal poin Anda: *{{poin}} pts* (senilai {{nilai_poin_rp}}) • Tier *{{tier}}*\n\nSimpan kode referal Anda: *{{kode_referal}}*.\nBalas *PROMO* untuk melihat penawaran aktif kami.',
    triggerConfig: { maxOrderAgeMinutes: 120 },
    sortOrder: 2,
  },
  {
    featureKey: 'WINBACK_PASSIVE',
    title: 'Follow-Up Member Pasif (Win-Back)',
    description: 'Menyapa member yang lama tidak berkunjung sesuai ambang hari pasif dengan info promo atau jadwal kafe.',
    category: 'AUTO',
    isEnabled: true,
    messageTemplate:
      'Halo *{{nama}}*, sudah *{{hari_pasif}} hari* tidak mampir ke Ruang Temu.\n\nSaldo poin Anda masih tersimpan *{{poin}} pts*. Yuk mampir lagi kapan-kapan!\n\nBalas *STOP* jika tidak ingin menerima info promo.',
    triggerConfig: { checkIntervalMinutes: 15 },
    sortOrder: 3,
  },
  {
    featureKey: 'RESERVATION_REMINDER',
    title: 'Pengingat Reservasi Meja',
    description: 'Mengirim pengingat otomatis menjelang jam kedatangan tamu yang sudah melakukan reservasi terkonfirmasi.',
    category: 'AUTO',
    isEnabled: false,
    messageTemplate:
      'Halo *{{nama}}*, ini pengingat reservasi Anda di *{{nama_toko}}*:\n\n📅 Waktu: *{{waktu_reservasi}}*\n🪑 Meja: *{{nomor_meja}}* ({{jumlah_tamu}} tamu)\n\nSampai bertemu nanti! Jika ada perubahan jadwal, silakan kabari kami via chat ini.',
    triggerConfig: { reminderHoursBefore: 3 },
    sortOrder: 4,
  },
  {
    featureKey: 'LIVE_MUSIC_PROMO',
    title: 'Siaran Promo & Live Music',
    description: 'Template cepat untuk menyebarkan informasi promo terbaru dan jadwal Live Music kepada member.',
    category: 'BROADCAST',
    isEnabled: true,
    messageTemplate:
      'Halo *{{nama}}*! Ada kabar seru dari Ruang Temu 🎶\n\nKami punya info promo dan jadwal Live Music terbaru. Balas chat ini atau hubungi tim kami untuk detailnya.\n\nKode referal Anda: *{{kode_referal}}* · Saldo poin: *{{poin}} pts*\n\nBalas *STOP* untuk berhenti menerima info promo.',
    triggerConfig: {},
    sortOrder: 5,
  },
  {
    featureKey: 'MANUAL_FOLLOWUP',
    title: 'Follow-Up / Informasi Umum',
    description: 'Template pesan bebas untuk menyapa member tertentu, mengucapkan terima kasih, atau pengumuman kafe.',
    category: 'BROADCAST',
    isEnabled: true,
    messageTemplate:
      'Halo *{{nama}}*, terima kasih sudah menjadi pelanggan setia Ruang Temu (Tier {{tier}} • {{poin}} pts).\n\nKami tunggu kedatangan Anda kembali. Balas *STOP* jika tidak ingin menerima info promo.',
    triggerConfig: {},
    sortOrder: 6,
  },
  {
    featureKey: 'AUTO_REPLY_INFO',
    title: 'Auto-Reply Cek Info Member',
    description: 'Balas otomatis saat member mengirim kata kunci (POIN, REFERAL, PROMO, JADWAL, MENU). Membaca pesan terlebih dahulu lalu mengetik wajar.',
    category: 'AUTOREPLY',
    isEnabled: true,
    messageTemplate:
      'Halo *{{nama}}* ({{tier}})!\n\nSaldo poin Anda: *{{poin}} pts*\nKode referal: *{{kode_referal}}*\n\nKirim *STOP* untuk berhenti menerima info promo.',
    triggerConfig: {
      keywords: ['POIN', 'POINT', 'SALDO', 'REFERAL', 'REFERRAL', 'PROMO', 'JADWAL', 'LIVE', 'MUSIK', 'MENU', 'INFO', 'HELP'],
      cooldownMinutes: 5,
    },
    sortOrder: 7,
  },
];

export async function ensureWhatsappSchema(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      ALTER TABLE customers
        ADD COLUMN IF NOT EXISTS wa_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS wa_opt_in_at TIMESTAMPTZ NULL,
        ADD COLUMN IF NOT EXISTS wa_opt_in_source VARCHAR(30) NULL,
        ADD COLUMN IF NOT EXISTS wa_opt_in_recorded_by UUID NULL,
        ADD COLUMN IF NOT EXISTS wa_opt_in_categories TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        ADD COLUMN IF NOT EXISTS wa_opt_out BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS wa_opt_out_at TIMESTAMPTZ NULL,
        ADD COLUMN IF NOT EXISTS wa_last_followup_at TIMESTAMPTZ NULL,
        ADD COLUMN IF NOT EXISTS wa_valid_number BOOLEAN NULL,
        ADD COLUMN IF NOT EXISTS wa_checked_at TIMESTAMPTZ NULL;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS wa_accounts (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        label VARCHAR(100) NOT NULL,
        phone_number VARCHAR(30) NULL,
        role_scope VARCHAR(30) NOT NULL DEFAULT 'ALL' CHECK (role_scope IN ('ALL', 'TRANSACTIONAL', 'FOLLOWUP')),
        auth_mode VARCHAR(20) NOT NULL DEFAULT 'QR' CHECK (auth_mode IN ('QR', 'PAIRING_CODE')),
        pairing_phone VARCHAR(30) NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'DISCONNECTED',
        daily_limit INT NOT NULL DEFAULT 60,
        sent_today INT NOT NULL DEFAULT 0,
        sent_today_date DATE NOT NULL DEFAULT (NOW() AT TIME ZONE 'Asia/Jakarta')::date,
        last_sent_at TIMESTAMPTZ NULL,
        last_connected_at TIMESTAMPTZ NULL,
        last_error TEXT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INT NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS wa_auth_states (
        account_id UUID NOT NULL REFERENCES wa_accounts(id) ON DELETE CASCADE,
        key_id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (account_id, key_id)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS wa_bot_settings (
        id INT PRIMARY KEY DEFAULT 1,
        bot_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        min_delay_seconds INT NOT NULL DEFAULT 12,
        max_delay_seconds INT NOT NULL DEFAULT 25,
        batch_size INT NOT NULL DEFAULT 10,
        batch_cooldown_seconds INT NOT NULL DEFAULT 75,
        typing_min_ms INT NOT NULL DEFAULT 1800,
        typing_max_ms INT NOT NULL DEFAULT 4200,
        read_delay_min_ms INT NOT NULL DEFAULT 1200,
        read_delay_max_ms INT NOT NULL DEFAULT 2800,
        online_only_when_active BOOLEAN NOT NULL DEFAULT TRUE,
        rotate_accounts BOOLEAN NOT NULL DEFAULT TRUE,
        quiet_hours_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        quiet_start_hour VARCHAR(5) NOT NULL DEFAULT '21:00',
        quiet_end_hour VARCHAR(5) NOT NULL DEFAULT '08:30',
        customer_cooldown_hours INT NOT NULL DEFAULT 24,
        passive_days_threshold INT NOT NULL DEFAULT 14,
        reservation_reminder_hours INT NOT NULL DEFAULT 3,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO wa_bot_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS wa_feature_templates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        feature_key VARCHAR(40) UNIQUE NOT NULL,
        title VARCHAR(100) NOT NULL,
        description TEXT NOT NULL,
        category VARCHAR(30) NOT NULL DEFAULT 'AUTO' CHECK (category IN ('AUTO', 'BROADCAST', 'AUTOREPLY')),
        is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
        message_template TEXT NOT NULL,
        trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
        sort_order INT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    for (const f of DEFAULT_WA_FEATURES) {
      await client.query(
        `INSERT INTO wa_feature_templates (
           feature_key, title, description, category, is_enabled, message_template, trigger_config, sort_order
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
         ON CONFLICT (feature_key) DO NOTHING`,
        [
          f.featureKey,
          f.title,
          f.description,
          f.category,
          f.isEnabled,
          f.messageTemplate,
          JSON.stringify(f.triggerConfig),
          f.sortOrder,
        ]
      );
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS wa_message_logs (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        account_id UUID NULL REFERENCES wa_accounts(id) ON DELETE SET NULL,
        account_label_snapshot VARCHAR(100) NULL,
        account_phone_snapshot VARCHAR(30) NULL,
        customer_id UUID NULL REFERENCES customers(id) ON DELETE SET NULL,
        customer_name_snapshot VARCHAR(100) NULL,
        target_phone VARCHAR(30) NOT NULL,
        feature_key VARCHAR(40) NOT NULL,
        direction VARCHAR(20) NOT NULL DEFAULT 'OUTBOUND' CHECK (direction IN ('OUTBOUND', 'INBOUND_REPLY')),
        message_body TEXT NOT NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED')),
        attempts INT NOT NULL DEFAULT 0,
        error_message TEXT NULL,
        skip_reason TEXT NULL,
        wa_message_id VARCHAR(120) NULL,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        scheduled_for TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        sent_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_wa_logs_queue ON wa_message_logs (status, scheduled_for, created_at);
      CREATE INDEX IF NOT EXISTS idx_wa_logs_created ON wa_message_logs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wa_logs_feature ON wa_message_logs (feature_key, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wa_logs_account ON wa_message_logs (account_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_wa_logs_phone_feature ON wa_message_logs (target_phone, feature_key, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_logs_message_id ON wa_message_logs (wa_message_id) WHERE wa_message_id IS NOT NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_logs_dedupe_key ON wa_message_logs ((metadata->>'dedupe_key')) WHERE metadata ? 'dedupe_key';
    `);
    await client.query(`ALTER TABLE wa_message_logs ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0`);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
