import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { emitToClients } from '../../services/websocketService';
import { getActivePrinterConfig, queueAndSendPrintJob } from '../../services/printService';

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
        referral_code: row.live_customer_referral_code || null,
        referred_by_customer_id: row.live_customer_referred_by || null,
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
    referralCode: row.referral_code || '',
    referrerCustomerId: row.referrer_customer_id || null,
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
    c.referral_code AS live_customer_referral_code,
    c.referred_by_customer_id AS live_customer_referred_by,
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
    referralCode = '',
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
    rawCustomerId
      ? pool.query(`SELECT id, name, phone_number, tier, loyalty_points FROM customers WHERE id = $1`, [rawCustomerId])
      : Promise.resolve({ rows: [] }),
    rawPromoId ? pool.query(`SELECT id FROM promos WHERE id = $1`, [rawPromoId]) : Promise.resolve({ rows: [] }),
    rawReservationId ? pool.query(`SELECT id FROM reservations WHERE id = $1`, [rawReservationId]) : Promise.resolve({ rows: [] }),
  ]);

  const verifiedCustomerId = custCheck.rows.length > 0 ? rawCustomerId : null;
  const verifiedPromoId = promoCheck.rows.length > 0 ? rawPromoId : null;
  const verifiedReservationId = resvCheck.rows.length > 0 ? rawReservationId : null;

  if (!verifiedCustomerId) {
    throw {
      statusCode: 400,
      message: 'Pesanan tahan hanya dapat dibuat untuk member CRM. Pilih member terlebih dahulu.',
    };
  }

  // Compact product payload slightly while preserving all fields needed by CartSidebar & HeldOrdersModal
  const sanitizedItems = items.map((item: any) => {
    const qty = Math.max(1, parseInt(String(item.quantity || 1), 10) || 1);
    const rawPrinted = Number(item.printedQuantity || 0);
    const printedQuantity = Number.isFinite(rawPrinted)
      ? Math.min(qty, Math.max(0, Math.floor(rawPrinted)))
      : 0;
    return {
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
      quantity: qty,
      printedQuantity,
      customization: item.customization || undefined,
      itemSubtotal: Math.max(0, Number(item.itemSubtotal || 0)),
    };
  });

  const normalizedTable =
    selectedTable && typeof selectedTable === 'object' && selectedTable.number
      ? {
          ...(toNullableUuid(selectedTable.id) ? { id: toNullableUuid(selectedTable.id) } : {}),
          number: String(selectedTable.number).slice(0, 20),
        }
      : null;

  const verifiedCustomer = custCheck.rows[0];
  const customerSnapshot = {
    id: verifiedCustomer.id,
    name: String(verifiedCustomer.name || '').slice(0, 100),
    phone_number: String(verifiedCustomer.phone_number || '').slice(0, 20),
    tier: verifiedCustomer.tier || 'CLASSIC',
    loyalty_points: Number(verifiedCustomer.loyalty_points || 0),
  };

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
    customerName: String(verifiedCustomer.name || resolvedCustomerName || '').slice(0, 100),
    customerSnapshot,
    takeawayName: String(takeawayName || (normalizedOrderType === 'TAKEAWAY' ? resolvedCustomerName : '')).trim().slice(0, 100),
    orderNote: String(orderNote || '').trim(),
    items: sanitizedItems,
    subtotal: Math.max(0, Number(subtotal || 0)),
    discountAmount: Math.max(0, Number(discountAmount || 0)),
    promoId: verifiedPromoId,
    promoCode: String(promoCode || '').trim().slice(0, 50),
    referralCode: String(referralCode || '').trim().toUpperCase().slice(0, 30),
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
        promo_id, promo_code, referral_code, redeem_points, claimed_down_payment,
        reservation_id, grand_total, status, held_by_user_id, held_by_name,
        held_at, updated_at
      ) VALUES (
        $1, $2::order_type, $3::jsonb, $4, $5, $6::jsonb,
        $7, $8, $9::jsonb, $10, $11,
        $12, $13, $14, $15, $16,
        $17, $18, 'HELD', $19, $20,
        COALESCE($21::timestamptz, CURRENT_TIMESTAMP), CURRENT_TIMESTAMP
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
        payload.referralCode || null,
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
           referral_code = $13,
           redeem_points = $14,
           claimed_down_payment = $15,
           reservation_id = $16,
           grand_total = $17,
           held_by_user_id = COALESCE($18, held_by_user_id),
           held_by_name = COALESCE($19, held_by_name),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $20 AND status = 'HELD'`,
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
        payload.referralCode || null,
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

    const managerPin = String(req.body?.managerPin || '').trim();
    if (!managerPin) {
      res.status(400).json({ success: false, message: 'PIN Otorisasi Owner wajib diisi untuk menghapus pesanan ditahan.' });
      return;
    }

    const mgrRes = await pool.query(
      `SELECT id, name FROM users WHERE role = 'OWNER' AND pin_code = $1 AND is_active = TRUE`,
      [managerPin]
    );
    if (mgrRes.rows.length === 0) {
      res.status(403).json({
        success: false,
        message: 'PIN Owner tidak valid untuk otorisasi penghapusan pesanan ditahan.',
      });
      return;
    }
    const authorizer = mgrRes.rows[0];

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
          approvedByOwnerId: authorizer.id,
          approvedByOwnerName: authorizer.name,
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

export async function printHeldOrderCheckers(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const id = toNullableUuid(req.params.id);
    if (!id) {
      res.status(400).json({ success: false, message: 'ID pesanan ditahan tidak valid.' });
      return;
    }

    const cfg = await getActivePrinterConfig();

    await client.query('BEGIN');

    const heldRes = await client.query(
      `SELECT * FROM held_orders WHERE id = $1 AND status = 'HELD' FOR UPDATE`,
      [id]
    );
    if (heldRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Pesanan ditahan tidak ditemukan atau sudah diproses.' });
      return;
    }

    const row = heldRes.rows[0];
    const rawItems: any[] = Array.isArray(row.items) ? row.items : [];
    const productIds = Array.from(
      new Set(rawItems.map((i) => toNullableUuid(i?.product?.id)).filter(Boolean) as string[])
    );

    const liveProductMap = new Map<string, { name: string; print_target: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE' }>();
    if (productIds.length > 0) {
      const prodRes = await client.query(
        `SELECT id, name, print_target FROM products WHERE id = ANY($1::uuid[])`,
        [productIds]
      );
      for (const p of prodRes.rows) {
        liveProductMap.set(p.id, {
          name: p.name,
          print_target: p.print_target || 'BAR_PRINTER',
        });
      }
    }

    const isAddition = rawItems.some((item) => Number(item?.printedQuantity || 0) > 0);

    const barJobItems: Array<{ name: string; quantity: number; notes?: string; modifiers?: string[] }> = [];
    const kitchenJobItems: Array<{ name: string; quantity: number; notes?: string; modifiers?: string[] }> = [];
    const printableTicketItems: Array<{
      productName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
      printTarget: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE';
      notes?: string | null;
    }> = [];

    const updatedItems = rawItems.map((item) => {
      const qty = Math.max(1, parseInt(String(item?.quantity || 1), 10) || 1);
      const rawPrinted = Number(item?.printedQuantity || 0);
      const alreadyPrinted = Number.isFinite(rawPrinted)
        ? Math.min(qty, Math.max(0, Math.floor(rawPrinted)))
        : 0;
      const delta = Math.max(0, qty - alreadyPrinted);

      const liveProd = item?.product?.id ? liveProductMap.get(item.product.id) : undefined;
      const printTarget = (liveProd?.print_target || item?.product?.print_target || 'BAR_PRINTER') as
        | 'BAR_PRINTER'
        | 'KITCHEN_PRINTER'
        | 'NONE';
      const baseName = liveProd?.name || item?.product?.name || 'Produk';
      const variantName = item?.customization?.variantName ? String(item.customization.variantName) : '';
      const selectedOptions = Array.isArray(item?.customization?.selectedOptions)
        ? item.customization.selectedOptions.map((o: any) => String(o))
        : [];
      const modifiers: string[] = [];
      if (variantName && !selectedOptions.includes(variantName)) {
        modifiers.push(variantName);
      }
      for (const opt of selectedOptions) {
        modifiers.push(opt);
      }
      const itemNotes = item?.customization?.notes ? String(item.customization.notes).trim() : '';

      let willMarkPrinted = false;
      if (delta > 0) {
        if (printTarget === 'NONE') {
          willMarkPrinted = true;
        } else if (printTarget === 'BAR_PRINTER' && (cfg.mode === 'CASHIER_ONLY' || cfg.autoPrintBar)) {
          barJobItems.push({
            name: baseName,
            quantity: delta,
            notes: itemNotes || undefined,
            modifiers: modifiers.length > 0 ? modifiers : undefined,
          });
          printableTicketItems.push({
            productName: variantName ? `${baseName} (${variantName})` : baseName,
            quantity: delta,
            unitPrice: 0,
            subtotal: 0,
            printTarget,
            notes: [itemNotes, modifiers.length > 0 ? modifiers.join(', ') : ''].filter(Boolean).join(' · ') || null,
          });
          willMarkPrinted = true;
        } else if (printTarget === 'KITCHEN_PRINTER' && (cfg.mode === 'CASHIER_ONLY' || cfg.autoPrintKitchen)) {
          kitchenJobItems.push({
            name: baseName,
            quantity: delta,
            notes: itemNotes || undefined,
            modifiers: modifiers.length > 0 ? modifiers : undefined,
          });
          printableTicketItems.push({
            productName: variantName ? `${baseName} (${variantName})` : baseName,
            quantity: delta,
            unitPrice: 0,
            subtotal: 0,
            printTarget,
            notes: [itemNotes, modifiers.length > 0 ? modifiers.join(', ') : ''].filter(Boolean).join(' · ') || null,
          });
          willMarkPrinted = true;
        }
      }

      return {
        ...item,
        product: item?.product
          ? {
              ...item.product,
              print_target: printTarget,
            }
          : item?.product,
        quantity: qty,
        printedQuantity: willMarkPrinted ? qty : alreadyPrinted,
      };
    });

    const barTotalQty = barJobItems.reduce((sum, i) => sum + i.quantity, 0);
    const kitchenTotalQty = kitchenJobItems.reduce((sum, i) => sum + i.quantity, 0);

    if (barJobItems.length === 0 && kitchenJobItems.length === 0) {
      await client.query('ROLLBACK');
      const hydratedIdle = await pool.query(`${HELD_ORDER_SELECT} WHERE h.id = $1`, [id]);
      res.json({
        success: true,
        alreadyPrinted: true,
        message: 'Semua item Bar & Dapur pada pesanan ditahan ini sudah dicetak sebelumnya.',
        data: {
          heldOrder: hydratedIdle.rows.length > 0 ? serializeHeldOrderRow(hydratedIdle.rows[0]) : null,
          mode: cfg.mode,
          barCount: 0,
          kitchenCount: 0,
          isAddition,
          printableTicket: null,
        },
      });
      return;
    }

    await client.query(
      `UPDATE held_orders
       SET items = $1::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [JSON.stringify(updatedItems), id]
    );

    await client.query('COMMIT');

    const hydrated = await pool.query(`${HELD_ORDER_SELECT} WHERE h.id = $1`, [id]);
    const serialized = serializeHeldOrderRow(hydrated.rows[0]);

    const displayTableNumber =
      row.order_type === 'DINE_IN'
        ? row.selected_table?.number
          ? `Meja ${row.selected_table.number}`
          : 'Dine-In'
        : `Takeaway${serialized.takeawayName ? ` (${serialized.takeawayName})` : ''}`;
    const displayCustomerName =
      serialized.customerName || serialized.customer?.name || serialized.takeawayName || null;
    const ticketLabel = isAddition ? 'TAMBAHAN PESANAN (DITAHAN)' : 'PESANAN DITAHAN';

    if (cfg.mode !== 'CASHIER_ONLY') {
      if (barJobItems.length > 0 && cfg.autoPrintBar) {
        queueAndSendPrintJob(
          null,
          'CHECKER_BAR',
          cfg.barPrinterIp,
          cfg.barPrinterPort,
          {
            orderId: null,
            heldOrderId: row.id,
            orderNumber: row.hold_code,
            tableNumber: displayTableNumber,
            orderType: row.order_type === 'DINE_IN' ? 'DINE-IN' : 'TAKEAWAY',
            customerName: displayCustomerName,
            ticketLabel,
            items: barJobItems,
            docType: 'CHECKER_BAR',
            specialNotes: row.order_note || undefined,
          },
          cfg
        ).catch((err) => console.error('[Held Print Bar Error]', err.message));
      }

      if (kitchenJobItems.length > 0 && cfg.autoPrintKitchen) {
        queueAndSendPrintJob(
          null,
          'CHECKER_KITCHEN',
          cfg.kitchenPrinterIp,
          cfg.kitchenPrinterPort,
          {
            orderId: null,
            heldOrderId: row.id,
            orderNumber: row.hold_code,
            tableNumber: displayTableNumber,
            orderType: row.order_type === 'DINE_IN' ? 'DINE-IN' : 'TAKEAWAY',
            customerName: displayCustomerName,
            ticketLabel,
            items: kitchenJobItems,
            docType: 'CHECKER_KITCHEN',
            specialNotes: row.order_note || undefined,
          },
          cfg
        ).catch((err) => console.error('[Held Print Kitchen Error]', err.message));
      }
    }

    emitToClients('held_orders:changed', { action: 'printed', id: row.id });

    const parts: string[] = [];
    if (barTotalQty > 0) parts.push(`Bar (${barTotalQty} item)`);
    if (kitchenTotalQty > 0) parts.push(`Dapur (${kitchenTotalQty} item)`);
    const summaryText =
      cfg.mode === 'CASHIER_ONLY'
        ? `Tiket ${isAddition ? 'tambahan ' : ''}siap dicetak ke ${parts.join(' & ')}.`
        : `Tiket ${isAddition ? 'tambahan ' : ''}dikirim ke ${parts.join(' & ')}.`;

    res.json({
      success: true,
      alreadyPrinted: false,
      message: summaryText,
      data: {
        heldOrder: serialized,
        mode: cfg.mode,
        barCount: barTotalQty,
        kitchenCount: kitchenTotalQty,
        isAddition,
        printableTicket: {
          orderNumber: row.hold_code,
          orderType: row.order_type,
          tableNumber: row.selected_table?.number || null,
          cashierName: req.user?.name || row.held_by_name || 'Kasir',
          customerName: displayCustomerName || undefined,
          createdAt: new Date().toISOString(),
          ticketSubtitle: ticketLabel,
          items: printableTicketItems,
          subtotal: 0,
          discountAmount: 0,
          claimedDownPayment: 0,
          totalAmount: 0,
          paymentMethod: 'DITAHAN',
          isOffline: false,
          notes: row.order_note || null,
        },
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}
