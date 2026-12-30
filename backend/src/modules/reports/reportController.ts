import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';

function getTodayJakartaDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
}

export async function getProfitLoss(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { date, from, to } = req.query;
    const fromDate = from ? String(from) : (date ? String(date) : getTodayJakartaDate());
    const toDate = to ? String(to) : fromDate;
    const [salesRes, ledgerExpenseRes, expenseRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total_transactions,
                COALESCE(SUM(GREATEST(0, subtotal - discount_amount)), 0) AS net_sales,
                COALESCE(SUM(total_hpp), 0) AS total_cogs,
                COALESCE(SUM(total_amount), 0) AS total_collected
         FROM orders
         WHERE status = 'PAID'
           AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') BETWEEN $1 AND $2`,
        [fromDate, toDate]
      ),
      pool.query(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) IN ('OPERASIONAL', 'OPERASIONAL TOKO', 'KEMBALIAN KASIR', 'LAIN-LAIN', 'LAIN_LAIN')), 0) AS operational_expenses,
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) IN ('RESTOK DAPUR', 'RESTOK BAR', 'RESTOK_DAPUR', 'RESTOK_BAR', 'PEMBELIAN PO', 'PEMBELIAN_PO', 'BAHAN BAKU DARURAT')), 0) AS inventory_purchases,
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) = 'PAYROLL'), 0) AS payroll_expenses,
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) IN ('DIVIDEN', 'PENGELUARAN_OWNER', 'SETORAN_OWNER')), 0) AS owner_withdrawals,
           COALESCE(SUM(amount), 0) AS total_cash_out
         FROM cash_ledger_entries cle
         JOIN cash_accounts ca ON ca.id = cle.account_id
         WHERE cle.direction = 'OUT'
           AND ca.account_type = 'HOUSE'
           AND DATE(cle.created_at AT TIME ZONE 'Asia/Jakarta') BETWEEN $1 AND $2`,
        [fromDate, toDate]
      ),
      pool.query(
        `SELECT
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) IN ('OPERASIONAL', 'OPERASIONAL TOKO', 'KEMBALIAN KASIR', 'LAIN-LAIN', 'LAIN_LAIN')), 0) AS operational_expenses,
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) IN ('RESTOK DAPUR', 'RESTOK BAR', 'RESTOK_DAPUR', 'RESTOK_BAR', 'PEMBELIAN PO', 'PEMBELIAN_PO', 'BAHAN BAKU DARURAT')), 0) AS inventory_purchases,
           COALESCE(SUM(amount) FILTER (WHERE UPPER(category) IN ('SETORAN_OWNER', 'DIVIDEN', 'PENGELUARAN_OWNER')), 0) AS owner_withdrawals,
           COALESCE(SUM(amount), 0) AS total_cash_out
         FROM cash_movements
         WHERE type = 'CASH_OUT'
           AND DATE(created_at AT TIME ZONE 'Asia/Jakarta') BETWEEN $1 AND $2`,
        [fromDate, toDate]
      ),
    ]);
    const sales = salesRes.rows[0] || {};
    const expenses = expenseRes.rows[0] || {};
    const ledgerExpenses = ledgerExpenseRes.rows[0] || {};
    const netSales = Number(sales.net_sales || 0);
    const totalCogs = Number(sales.total_cogs || 0);
    const grossProfit = netSales - totalCogs;
    const payrollExpenses = Number(ledgerExpenses.payroll_expenses || 0);
    const operationalExpenses = Number(expenses.operational_expenses || 0) + Number(ledgerExpenses.operational_expenses || 0) + payrollExpenses;
    res.json({
      success: true,
      data: {
        fromDate,
        toDate,
        totalTransactions: Number(sales.total_transactions || 0),
        netSales,
        totalCollected: Number(sales.total_collected || 0),
        totalCogs,
        grossProfit,
        grossMarginPercentage: netSales > 0 ? Number(((grossProfit / netSales) * 100).toFixed(1)) : 0,
        operationalExpenses,
        netProfit: grossProfit - operationalExpenses,
        inventoryPurchases: Number(expenses.inventory_purchases || 0) + Number(ledgerExpenses.inventory_purchases || 0),
        payrollExpenses,
        ownerWithdrawals: Number(expenses.owner_withdrawals || 0) + Number(ledgerExpenses.owner_withdrawals || 0),
        totalCashOut: Number(expenses.total_cash_out || 0) + Number(ledgerExpenses.total_cash_out || 0),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getDailySummary(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { date, from, to } = req.query; // Supports single 'date' or range 'from' & 'to' (defaults to today in Asia/Jakarta)
    const fromDate = from ? String(from) : (date ? String(date) : getTodayJakartaDate());
    const toDate = to ? String(to) : fromDate;

    const summaryRes = await pool.query(
      `SELECT 
         COUNT(*) as total_transactions,
         COALESCE(SUM(subtotal), 0) as gross_sales,
         COALESCE(SUM(discount_amount), 0) as total_discounts,
         COALESCE(SUM(GREATEST(0, subtotal - discount_amount)), 0) as net_sales,
         COALESCE(SUM(total_hpp), 0) as total_cogs,
         COALESCE(SUM(tax_amount), 0) as total_tax,
         COALESCE(SUM(service_charge_amount), 0) as total_service_charge,
         COALESCE(SUM(rounding_amount), 0) as total_rounding,
         COALESCE(SUM(claimed_down_payment), 0) as total_dp_claimed,
         COALESCE(SUM(total_amount), 0) as total_collected
       FROM orders 
       WHERE status = 'PAID' 
         AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') >= $1 
         AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') <= $2`,
      [fromDate, toDate]
    );

    const topProductsRes = await pool.query(
      `SELECT 
         oi.product_name_snapshot as name,
         SUM(oi.quantity) as total_qty,
         SUM(oi.subtotal) as total_revenue
       FROM order_items oi
       JOIN orders o ON oi.order_id = o.id
       WHERE o.status = 'PAID' 
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') >= $1 
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') <= $2
       GROUP BY oi.product_name_snapshot
       ORDER BY total_qty DESC
       LIMIT 5`,
      [fromDate, toDate]
    );

    const dailyTrendRes = await pool.query(
      `SELECT
         TO_CHAR(DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta'), 'YYYY-MM-DD') as date,
         COUNT(*)::int as count,
         COALESCE(SUM(GREATEST(0, subtotal - discount_amount)), 0) as revenue
       FROM orders
       WHERE status = 'PAID'
         AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') >= $1
         AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') <= $2
       GROUP BY DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta')
       ORDER BY DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') ASC`,
      [fromDate, toDate]
    );

    const paymentBreakdownRes = await pool.query(
      `SELECT
         COALESCE(UPPER(op.payment_method::text), 'CASH') as method,
         COALESCE(SUM(COALESCE(op.amount_paid, o.total_amount)), 0) as amount,
         COUNT(DISTINCT o.id)::int as tx_count
       FROM orders o
       LEFT JOIN order_payments op ON op.order_id = o.id
       WHERE o.status = 'PAID'
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') >= $1
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') <= $2
       GROUP BY 1`,
      [fromDate, toDate]
    );

    const paymentChannelCountRes = await pool.query(
      `SELECT
         COUNT(DISTINCT o.id) FILTER (WHERE op.payment_method IS NULL OR UPPER(op.payment_method::text) = 'CASH')::int as cash_orders,
         COUNT(DISTINCT o.id) FILTER (WHERE op.payment_method IS NOT NULL AND UPPER(op.payment_method::text) != 'CASH')::int as non_cash_orders
       FROM orders o
       LEFT JOIN order_payments op ON op.order_id = o.id
       WHERE o.status = 'PAID'
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') >= $1
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') <= $2`,
      [fromDate, toDate]
    );

    const orderTypeBreakdownRes = await pool.query(
      `SELECT
         o.order_type,
         COUNT(*)::int as count
       FROM orders o
       WHERE o.status = 'PAID'
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') >= $1
         AND DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') <= $2
       GROUP BY o.order_type`,
      [fromDate, toDate]
    );

    const byMethod: Record<string, { amount: number; count: number }> = {
      CASH: { amount: 0, count: 0 },
      QRIS: { amount: 0, count: 0 },
      BANK_TRANSFER: { amount: 0, count: 0 },
      DEBIT_CARD: { amount: 0, count: 0 },
      OTHER_NON_CASH: { amount: 0, count: 0 },
    };

    let cashAmount = 0;
    let nonCashAmount = 0;
    for (const row of paymentBreakdownRes.rows) {
      const rawMethod = String(row.method || 'CASH').toUpperCase();
      const amount = Number(row.amount || 0);
      const count = Number(row.tx_count || 0);

      if (rawMethod === 'CASH') {
        cashAmount += amount;
        byMethod.CASH.amount += amount;
        byMethod.CASH.count += count;
      } else {
        nonCashAmount += amount;
        const normalized =
          rawMethod === 'TRANSFER'
            ? 'BANK_TRANSFER'
            : rawMethod === 'DEBIT'
            ? 'DEBIT_CARD'
            : rawMethod;
        if (byMethod[normalized]) {
          byMethod[normalized].amount += amount;
          byMethod[normalized].count += count;
        } else {
          byMethod.OTHER_NON_CASH.amount += amount;
          byMethod.OTHER_NON_CASH.count += count;
        }
      }
    }

    const cashCount = Number(paymentChannelCountRes.rows[0]?.cash_orders || byMethod.CASH.count || 0);
    const nonCashCount = Number(paymentChannelCountRes.rows[0]?.non_cash_orders || 0);

    let dineInCount = 0;
    let takeawayCount = 0;
    for (const row of orderTypeBreakdownRes.rows) {
      if (row.order_type === 'DINE_IN') {
        dineInCount += Number(row.count || 0);
      } else {
        takeawayCount += Number(row.count || 0);
      }
    }

    const s = summaryRes.rows[0];
    const totalTransactions = Number(s.total_transactions);
    const grossSales = Number(s.gross_sales || 0);
    const totalDiscounts = Number(s.total_discounts || 0);
    const netSales = Number(s.net_sales || 0);
    const totalCogs = Number(s.total_cogs || 0);
    const totalTax = Number(s.total_tax || 0);
    const totalServiceCharge = Number(s.total_service_charge || 0);
    const totalRounding = Number(s.total_rounding || 0);
    const totalDownPaymentClaimed = Number(s.total_dp_claimed || 0);
    const totalCollected = Number(s.total_collected || 0);
    const grossProfit = netSales - totalCogs;
    const avgBasket = totalTransactions > 0 ? Math.round(netSales / totalTransactions) : 0;

    res.json({
      success: true,
      data: {
        date: fromDate === toDate ? fromDate : `${fromDate} s.d. ${toDate}`,
        fromDate,
        toDate,
        totalTransactions,
        grossSales,
        netSales,
        totalCogs,
        totalDiscounts,
        totalTax,
        totalServiceCharge,
        totalRounding,
        totalDownPaymentClaimed,
        totalCollected,
        grossProfit,
        grossMarginPercentage: netSales > 0 ? ((grossProfit / netSales) * 100).toFixed(1) : '0',
        averageBasketSize: avgBasket,
        topProducts: topProductsRes.rows,
        dailyTrend: dailyTrendRes.rows.map((r) => ({
          date: r.date,
          count: Number(r.count || 0),
          revenue: Number(r.revenue || 0),
        })),
        paymentBreakdown: {
          cashAmount,
          cashCount,
          nonCashAmount,
          nonCashCount,
          byMethod,
          nonCashChannels: [
            { method: 'QRIS', label: 'QRIS', ...byMethod.QRIS },
            { method: 'BANK_TRANSFER', label: 'Transfer Bank', ...byMethod.BANK_TRANSFER },
            { method: 'DEBIT_CARD', label: 'Kartu Debit / EDC', ...byMethod.DEBIT_CARD },
            ...(byMethod.OTHER_NON_CASH.amount > 0 || byMethod.OTHER_NON_CASH.count > 0
              ? [{ method: 'OTHER_NON_CASH', label: 'Non-Tunai Lainnya', ...byMethod.OTHER_NON_CASH }]
              : []),
          ],
        },
        orderTypeBreakdown: {
          dineInCount,
          takeawayCount,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getHourlyHeatmap(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { date, from, to } = req.query;
    const fromDate = from ? String(from) : (date ? String(date) : getTodayJakartaDate());
    const toDate = to ? String(to) : fromDate;

    const result = await pool.query(
      `SELECT 
         EXTRACT(HOUR FROM COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') as hour,
         COUNT(*) as transaction_count,
         COALESCE(SUM(GREATEST(0, subtotal - discount_amount)), 0) as sales_volume
       FROM orders
       WHERE status = 'PAID' 
         AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') >= $1 
         AND DATE(COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta') <= $2
       GROUP BY EXTRACT(HOUR FROM COALESCE(paid_at, created_at) AT TIME ZONE 'Asia/Jakarta')
       ORDER BY hour ASC`,
      [fromDate, toDate]
    );

    res.json({
      success: true,
      data: result.rows.map((r) => ({
        hour: Number(r.hour),
        transactionCount: Number(r.transaction_count),
        salesVolume: Number(r.sales_volume),
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function getMenuMatrix(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { from, to, date } = req.query;
    const fromDate = from ? String(from) : (date ? String(date) : null);
    const toDate = to ? String(to) : fromDate;

    const productsRes = await pool.query(
      `SELECT 
        p.id,
        p.sku,
        p.name,
        p.category,
        p.price,
        EXISTS (SELECT 1 FROM product_recipes pr WHERE pr.product_id = p.id) as has_recipe,
        COALESCE(
          (
            SELECT SUM(pr.quantity * i.unit_cost)
            FROM product_recipes pr
            JOIN ingredients i ON pr.ingredient_id = i.id
            WHERE pr.product_id = p.id AND pr.variant_id IS NULL
          ),
          (
            SELECT AVG(var_hpp) FROM (
              SELECT SUM(pr2.quantity * i2.unit_cost) as var_hpp
              FROM product_recipes pr2
              JOIN ingredients i2 ON pr2.ingredient_id = i2.id
              JOIN product_variants pv2 ON pr2.variant_id = pv2.id
              WHERE pr2.product_id = p.id AND pv2.is_active = TRUE
              GROUP BY pr2.variant_id
            ) sub
          ),
          p.price * 0.35
        ) as cost,
        COALESCE(
          (
            SELECT SUM(oi.quantity)
            FROM order_items oi
            JOIN orders o ON oi.order_id = o.id
            WHERE oi.product_id = p.id AND o.status = 'PAID'
              AND ($1::text IS NULL OR DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') >= $1::date)
              AND ($2::text IS NULL OR DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') <= $2::date)
          ),
          0
        ) as total_quantity_sold,
        COALESCE(
          (
            SELECT SUM(oi.subtotal)
            FROM order_items oi
            JOIN orders o ON oi.order_id = o.id
            WHERE oi.product_id = p.id AND o.status = 'PAID'
              AND ($1::text IS NULL OR DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') >= $1::date)
              AND ($2::text IS NULL OR DATE(COALESCE(o.paid_at, o.created_at) AT TIME ZONE 'Asia/Jakarta') <= $2::date)
          ),
          0
        ) as total_revenue
      FROM products p
      WHERE p.is_active = TRUE
      ORDER BY total_quantity_sold DESC, p.name ASC`,
      [fromDate, toDate]
    );

    const rawList = productsRes.rows.map((row) => {
      const price = Number(row.price);
      const cost = Number(row.cost);
      const qty = Number(row.total_quantity_sold);
      const rev = Number(row.total_revenue);
      const hasRecipe = Boolean(row.has_recipe);
      const margin = price > 0 ? Math.max(0, ((price - cost) / price) * 100) : 0;
      return {
        id: row.id,
        sku: row.sku,
        name: row.name,
        category: row.category,
        price,
        cost: Math.round(cost),
        hasRecipe,
        isEstimatedCost: !hasRecipe,
        margin: Math.round(margin * 10) / 10,
        quantity: qty,
        revenue: rev,
      };
    });

    const totalQty = rawList.reduce((sum, item) => sum + item.quantity, 0);
    const avgQty = rawList.length > 0 ? totalQty / rawList.length : 1;
    const avgMargin = rawList.length > 0 ? rawList.reduce((sum, item) => sum + item.margin, 0) / rawList.length : 50;
    const maxQty = Math.max(1, ...rawList.map((i) => i.quantity));
    const unrecipiedCount = rawList.filter((i) => !i.hasRecipe).length;

    const categorized = rawList.map((item) => {
      let quadrant: 'BINTANG' | 'POTENSIAL' | 'PEKERJA_KERAS' | 'EVALUASI';
      if (item.quantity >= avgQty && item.margin >= avgMargin) {
        quadrant = 'BINTANG';
      } else if (item.quantity < avgQty && item.margin >= avgMargin) {
        quadrant = 'POTENSIAL';
      } else if (item.quantity >= avgQty && item.margin < avgMargin) {
        quadrant = 'PEKERJA_KERAS';
      } else {
        quadrant = 'EVALUASI';
      }
      return {
        ...item,
        quadrant,
        popularityPercentage: Math.round((item.quantity / maxQty) * 100),
      };
    });

    res.json({
      success: true,
      data: {
        products: categorized,
        benchmarks: {
          averageMargin: Math.round(avgMargin * 10) / 10,
          averageQuantity: Math.round(avgQty * 10) / 10,
          maxQuantity: maxQty,
          totalProducts: categorized.length,
          unrecipiedCount,
        },
        dateRange: {
          from: fromDate,
          to: toDate,
        },
      },
    });
  } catch (err) {
    next(err);
  }
}
