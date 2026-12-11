import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { emitToClients } from '../../services/websocketService';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toNullableUuid(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

function generateHoldCode(): string {
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' })
    .format(new Date())
    .replace(/-/g, '')
    .slice(2);
  const rand = Math.floor(1000 + Math.random() * 9000);
  const suffix = Date.now().toString().slice(-3);
  return `HOLD-${todayStr}-${suffix}${rand}`;
}

function serializeHeldOrderRow(row: any) {
  const customer = row.live_customer_id
    ? {
        id: row.live_customer_id,
        name: row.live_customer_name,
        phone_number: row.live_customer_phone,
        tier: row.live_customer_tier,
        loyalty_points: Number(row.live_customer_points || 0),
        created_at: row.live_customer_created_at,
      }
    : row.customer_snapshot || null;

  return {
    id: row.id,
    holdCode: row.hold_code,
    heldAt: row.held_at instanceof Date ? row.held_at.toISOString() : row.held_at,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
    orderType: row.order_type || 'DINE_IN',
    selectedTable: row.selected_table || null,
    customer,
    customerName: row.customer_name || customer?.name || row.takeaway_name || '',
    takeawayName: row.takeaway_name || '',
    orderNote: row.order_note || '',
    items: Array.isArray(row.items) ? row.items : [],
    subtotal: Number(row.subtotal || 0),
    discountAmount: Number(row.discount_amount || 0),
    promoId: row.promo_id || null,
    promoCode: row.promo_code || '',
    redeemPoints: Number(row.redeem_points || 0),
    claimedDownPayment: Number(row.claimed_down_payment || 0),
    reservationId: row.reservation_id || null,
    grandTotal: Number(row.grand_total || 0),
    heldByUserId: row.held_by_user_id || null,
    heldByName: row.live_held_by_name || row.held_by_name || null,
  };
}

const HELD_ORDER_SELECT = `
  SELECT
    h.*,
    c.id AS live_customer_id,
    c.name AS live_customer_name,
    c.phone_number AS live_customer_phone,
    c.tier AS live_customer_tier,
    c.loyalty_points AS live_customer_points,
    c.created_at AS live_customer_created_at,
    u.name AS live_held_by_name
  FROM held_orders h
  LEFT JOIN customers c ON h.customer_id = c.id
  LEFT JOIN users u ON h.held_by_user_id = u.id
`;

async function sanitizeAndNormalizeHeldPayload(body: any) {
  const {
    orderType = 'DINE_IN',
    selectedTable = null,
    customer = null,
    customerName = '',
    takeawayName = '',
    orderNote = '',
    items,
    subtotal = 0,
    discountAmount = 0,
    promoId = null,
    promoCode = '',
    redeemPoints = 0,
    claimedDownPayment = 0,
    reservationId = null,
    grandTotal = 0,
    heldAt,
    isLegacyMigration = false,
  } = body || {};

  if (!Array.isArray(items) || items.length === 0) {
    throw { statusCode: 400, message: 'Keranjang masih kosong, tidak ada pesanan untuk ditahan.' };
  }

  const resolvedCustomerName = String(
    customerName || customer?.name || takeawayName || ''
  )
    .trim()
    .slice(0, 100);

  if (!resolvedCustomerName && !isLegacyMigration) {
    throw { statusCode: 400, message: 'Nama pelanggan wajib diisi saat menahan pesanan.' };
  }

  const normalizedOrderType = orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINE_IN';
  const rawCustomerId = toNullableUuid(body?.customerId ?? customer?.id);
  const rawPromoId = toNullableUuid(promoId);
  const rawReservationId = toNullableUuid(reservationId);

  // Verify nullable foreign keys exist so stale local snapshots never trigger FK error
  const [custCheck, promoCheck, resvCheck] = await Promise.all([
    rawCustomerId ? pool.query(`SELECT id FROM customers WHERE id = $1`, [rawCustomerId]) : Promise.resolve({ rows: [] }),
    rawPromoId ? pool.query(`SELECT id FROM promos WHERE id = $1`, [rawPromoId]) : Promise.resolve({ rows: [] }),
    rawReservationId ? pool.query(`SELECT id FROM reservations WHERE id = $1`, [rawReservationId]) : Promise.resolve({ rows: [] }),
  ]);

  const verifiedCustomerId = custCheck.rows.length > 0 ? rawCustomerId : null;
  const verifiedPromoId = promoCheck.rows.length > 0 ? rawPromoId : null;
  const verifiedReservationId = resvCheck.rows.length > 0 ? rawReservationId : null;

  // Compact product payload slightly while preserving all fields needed by CartSidebar & HeldOrdersModal
  const sanitizedItems = items.map((item: any) => ({
    product: item.product
      ? {
          id: item.product.id,
          sku: item.product.sku,
          name: item.product.name,
          category: item.product.category,
          price: Number(item.product.price || 0),
          image_url: item.product.image_url || null,
          print_target: item.product.print_target || 'BAR_PRINTER',
          is_active: item.product.is_active !== false,
          is_force_sold_out: Boolean(item.product.is_force_sold_out),
          variants: Array.isArray(item.product.variants) ? item.product.variants : [],
        }
      : item.product,
    quantity: Math.max(1, parseInt(String(item.quantity || 1), 10) || 1),
    customization: item.customization || undefined,
    itemSubtotal: Math.max(0, Number(item.itemSubtotal || 0)),
  }));

  const normalizedTable =
    selectedTable && typeof selectedTable === 'object' && selectedTable.number
      ? {
          ...(toNullableUuid(selectedTable.id) ? { id: toNullableUuid(selectedTable.id) } : {}),
          number: String(selectedTable.number).slice(0, 20),
        }
      : null;

  const customerSnapshot =
    customer && typeof customer === 'object'
      ? {
          id: customer.id || null,
          name: String(customer.name || '').slice(0, 100),
          phone_number: String(customer.phone_number || '').slice(0, 20),
          tier: customer.tier || 'CLASSIC',
          loyalty_points: Number(customer.loyalty_points || 0),
        }
      : null;

  let parsedHeldAt: Date | null = null;
  if (typeof heldAt === 'string' && heldAt.trim()) {
    const dt = new Date(heldAt);
    if (!Number.isNaN(dt.getTime())) {
      parsedHeldAt = dt;
    }
  }

  return {
    orderType: normalizedOrderType,
    selectedTable: normalizedTable,
    customerId: verifiedCustomerId,
    customerName: resolvedCustomerName || '',
    customerSnapshot,
    takeawayName: String(takeawayName || (normalizedOrderType === 'TAKEAWAY' ? resolvedCustomerName : '')).trim().slice(0, 100),
    orderNote: String(orderNote || '').trim(),
    items: sanitizedItems,
    subtotal: Math.max(0, Number(subtotal || 0)),
    discountAmount: Math.max(0, Number(discountAmount || 0)),
    promoId: verifiedPromoId,
    promoCode: String(promoCode || '').trim().slice(0, 50),
    redeemPoints: Math.max(0, Math.floor(Number(redeemPoints || 0))),
    claimedDownPayment: Math.max(0, Number(claimedDownPayment || 0)),
    reservationId: verifiedReservationId,
    grandTotal: Math.max(0, Number(grandTotal || 0)),
    parsedHeldAt,
  };
}

export async function getHeldOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(`
      ${HELD_ORDER_SELECT}
      WHERE h.status = 'HELD'
      ORDER BY h.held_at DESC
    `);

    res.json({
      success: true,
      data: result.rows.map(serializeHeldOrderRow),
    });
  } catch (err) {
    next(err);
  }
}

export async function createHeldOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = await sanitizeAndNormalizeHeldPayload(req.body);
    const holdCode = generateHoldCode();

    const inserted = await pool.query(
      `INSERT INTO held_orders (
        hold_code, order_type, selected_table, customer_id, customer_name, customer_snapshot,
        takeaway_name, order_note, items, subtotal, discount_amount,
        promo_id, promo_code, redeem_points, claimed_down_payment,
        reservation_id, grand_total, status, held_by_user_id, held_by_name,
        held_at, updated_at
      ) VALUES (
        $1, $2::order_type, $3::jsonb, $4, $5, $6::jsonb,
        $7, $8, $9::jsonb, $10, $11,
        $12, $13, $14, $15,
        $16, $17, 'HELD', $18, $19,
        COALESCE($20::timestamptz, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
      )
      RETURNING id`,
      [
        holdCode,
        payload.orderType,
        payload.selectedTable ? JSON.stringify(payload.selectedTable) : null,
        payload.customerId,
        payload.customerName || null,
        payload.customerSnapshot ? JSON.stringify(payload.customerSnapshot) : null,
        payload.takeawayName || null,
        payload.orderNote || null,
        JSON.stringify(payload.items),
        payload.subtotal,
        payload.discountAmount,
        payload.promoId,
        payload.promoCode || null,
        payload.redeemPoints,
        payload.claimedDownPayment,
        payload.reservationId,
        payload.grandTotal,
        req.user?.id || null,
        req.user?.name || 'Kasir',
        payload.parsedHeldAt ? payload.parsedHeldAt.toISOString() : null,
      ]
    );

    const hydrated = await pool.query(`${HELD_ORDER_SELECT} WHERE h.id = $1`, [inserted.rows[0].id]);
    const serialized = serializeHeldOrderRow(hydrated.rows[0]);

    emitToClients('held_orders:changed', { action: 'created', id: serialized.id });

    res.status(201).json({
      success: true,
      message: `Pesanan berhasil ditahan (${serialized.holdCode}).`,
      data: serialized,
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

export async function updateHeldOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = toNullableUuid(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'ID pesanan ditahan tidak valid.' });
      return;
    }

    const existing = await pool.query(`SELECT id, status FROM held_orders WHERE id = $1`, [id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Pesanan ditahan tidak ditemukan.' });
      return;
    }
    if (existing.rows[0].status !== 'HELD') {
      res.status(409).json({ success: false, message: 'Pesanan ditahan ini sudah dibayar atau dihapus.' });
      return;
    }

    const payload = await sanitizeAndNormalizeHeldPayload(req.body);

    await pool.query(
      `UPDATE held_orders
       SET order_type = $1::order_type,
           selected_table = $2::jsonb,
           customer_id = $3,
           customer_name = $4,
           customer_snapshot = $5::jsonb,
           takeaway_name = $6,
           order_note = $7,
           items = $8::jsonb,
           subtotal = $9,
           discount_amount = $10,
           promo_id = $11,
           promo_code = $12,
           redeem_points = $13,
           claimed_down_payment = $14,
           reservation_id = $15,
           grand_total = $16,
           held_by_user_id = COALESCE($17, held_by_user_id),
           held_by_name = COALESCE($18, held_by_name),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $19 AND status = 'HELD'`,
      [
        payload.orderType,
        payload.selectedTable ? JSON.stringify(payload.selectedTable) : null,
        payload.customerId,
        payload.customerName || null,
        payload.customerSnapshot ? JSON.stringify(payload.customerSnapshot) : null,
        payload.takeawayName || null,
        payload.orderNote || null,
        JSON.stringify(payload.items),
        payload.subtotal,
        payload.discountAmount,
        payload.promoId,
        payload.promoCode || null,
        payload.redeemPoints,
        payload.claimedDownPayment,
        payload.reservationId,
        payload.grandTotal,
        req.user?.id || null,
        req.user?.name || null,
        id,
      ]
    );

    const hydrated = await pool.query(`${HELD_ORDER_SELECT} WHERE h.id = $1`, [id]);
    const serialized = serializeHeldOrderRow(hydrated.rows[0]);

    emitToClients('held_orders:changed', { action: 'updated', id: serialized.id });

    res.json({
      success: true,
      message: `Pesanan ditahan (${serialized.holdCode}) berhasil diperbarui.`,
      data: serialized,
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

export async function deleteHeldOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const id = toNullableUuid(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'ID pesanan ditahan tidak valid.' });
      return;
    }

    await client.query('BEGIN');

    const updated = await client.query(
      `UPDATE held_orders
       SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status = 'HELD'
       RETURNING *`,
      [id]
    );

    if (updated.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Pesanan ditahan tidak ditemukan atau sudah diproses.' });
      return;
    }

    const row = updated.rows[0];

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DELETE_HELD_ORDER', 'held_orders', $2, $3)`,
      [
        req.user?.id || null,
        id,
        JSON.stringify({
          holdCode: row.hold_code,
          grandTotal: Number(row.grand_total || 0),
          takeawayName: row.takeaway_name || null,
          selectedTable: row.selected_table || null,
          customerName: row.customer_name || row.customer_snapshot?.name || null,
          itemCount: Array.isArray(row.items) ? row.items.length : 0,
        }),
      ]
    );

    await client.query('COMMIT');

    emitToClients('held_orders:changed', { action: 'deleted', id });

    res.json({
      success: true,
      message: `Pesanan ditahan (${row.hold_code}) berhasil dihapus.`,
      data: { id },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}
