import { Request, Response, NextFunction } from 'express';
import { pool, getClient } from '../../config/database';
import bcrypt from 'bcryptjs';

export async function getEmployeeStock(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ success: false, message: 'PIN akses stok harus 4 hingga 6 digit.' });
      return;
    }

    const userRes = await pool.query(
      `SELECT stock_access_enabled, stock_access_pin_hash FROM users WHERE id = $1 AND role = 'EMPLOYEE' AND is_active = TRUE`,
      [req.user?.id]
    );
    const user = userRes.rows[0];
    if (!user?.stock_access_enabled || !user.stock_access_pin_hash || !(await bcrypt.compare(pin, user.stock_access_pin_hash))) {
      res.status(403).json({ success: false, message: 'PIN akses stok salah atau izin stok belum diaktifkan.' });
      return;
    }

    const [ingredients, products] = await Promise.all([
      pool.query(`
        SELECT id, code, name, usage_unit, stock_actual, safe_stock, station,
               (stock_actual <= safe_stock) AS is_low_stock,
               (stock_actual = 0) AS is_out_of_stock
        FROM ingredients ORDER BY name ASC
      `),
      pool.query(`
        SELECT p.id, p.sku, p.name, p.category, p.print_target, p.is_active,
               p.is_force_sold_out,
               COALESCE((
                 SELECT json_agg(json_build_object(
                   'id', i.id,
                   'name', i.name,
                   'usageUnit', i.usage_unit,
                   'stockActual', i.stock_actual,
                   'requiredQuantity', pr.quantity
                 ) ORDER BY i.name)
                 FROM product_recipes pr
                 JOIN ingredients i ON i.id = pr.ingredient_id
                 WHERE pr.product_id = p.id
                   AND pr.variant_id IS NULL
                   AND pr.is_packaging_only = FALSE
                   AND i.stock_actual < pr.quantity
               ), '[]'::json) AS unavailable_ingredients,
               EXISTS (
                 SELECT 1 FROM product_recipes pr
                 JOIN ingredients i ON i.id = pr.ingredient_id
                 WHERE pr.product_id = p.id
                   AND pr.variant_id IS NULL
                   AND pr.is_packaging_only = FALSE
                   AND i.stock_actual < pr.quantity
               ) AS is_auto_sold_out
        FROM products p ORDER BY p.name ASC
      `),
    ]);

    res.json({ success: true, data: { ingredients: ingredients.rows, products: products.rows } });
  } catch (err) {
    next(err);
  }
}

export async function updateEmployeeStock(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await getClient();
  try {
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    const ingredientId = String(req.body?.ingredientId || '');
    const requestedCount = Number(req.body?.actualCount);
    const snapshot = Number(req.body?.systemCountSnapshot);

    if (!/^\d{4,6}$/.test(pin)) {
      res.status(400).json({ success: false, message: 'PIN akses stok harus 4 hingga 6 digit.' });
      return;
    }
    if (!ingredientId || !Number.isFinite(requestedCount) || requestedCount < 0 || requestedCount > 999999999.999 || !Number.isFinite(snapshot) || snapshot < 0) {
      res.status(400).json({ success: false, message: 'Jumlah stok harus berupa angka yang valid dan tidak boleh negatif.' });
      return;
    }

    const userRes = await pool.query(
      `SELECT name, stock_access_enabled, stock_access_pin_hash
       FROM users WHERE id = $1 AND role = 'EMPLOYEE' AND is_active = TRUE`,
      [req.user?.id]
    );
    const user = userRes.rows[0];
    if (!user?.stock_access_enabled || !user.stock_access_pin_hash || !(await bcrypt.compare(pin, user.stock_access_pin_hash))) {
      res.status(403).json({ success: false, message: 'PIN salah atau izin update stok belum aktif.' });
      return;
    }

    const actualCount = Number(requestedCount.toFixed(3));
    await client.query('BEGIN');
    const ingredientRes = await client.query(
      'SELECT id, name, usage_unit, stock_actual FROM ingredients WHERE id = $1 FOR UPDATE',
      [ingredientId]
    );
    if (ingredientRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Bahan tidak ditemukan.' });
      return;
    }

    const ingredient = ingredientRes.rows[0];
    const oldCount = Number(ingredient.stock_actual);
    const concurrentDelta = Number((oldCount - snapshot).toFixed(3));
    const adjustedCount = Math.max(0, Number((actualCount + concurrentDelta).toFixed(3)));
    const delta = Number((adjustedCount - oldCount).toFixed(3));
    if (delta !== 0) {
      await client.query(
        'UPDATE ingredients SET stock_actual = $1, updated_at = NOW() WHERE id = $2',
        [adjustedCount, ingredientId]
      );
      await client.query(
        `INSERT INTO stock_movements (ingredient_id, movement_type, quantity_change, resulting_balance, reference_id)
         VALUES ($1, 'STOCKTAKE', $2, $3, $4)`,
        [ingredientId, delta, adjustedCount, `CEK STOK KARYAWAN: ${user.name}`]
      );
      await client.query(
        `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
         VALUES ($1, 'EMPLOYEE_STOCK_UPDATE', 'ingredients', $2, $3)`,
        [req.user?.id, ingredientId, JSON.stringify({ name: ingredient.name, previousStock: oldCount, countedPhysical: actualCount, concurrentDelta, actualCount: adjustedCount, difference: delta, unit: ingredient.usage_unit })]
      );
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      message: delta === 0 ? 'Jumlah stok tidak berubah.' : 'Stok berhasil diperbarui.',
      data: { ingredientId, stock_actual: adjustedCount, difference: delta },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

export async function getInventory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT 
        i.*,
        (i.stock_actual <= i.safe_stock) as is_low_stock,
        (i.stock_actual = 0) as is_out_of_stock
      FROM ingredients i
      ORDER BY i.name ASC
    `);

    res.json({
      success: true,
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function getIngredientMenuUsage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const ingredientId = String(req.params.id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ingredientId)) {
      res.status(400).json({ success: false, message: 'ID bahan baku tidak valid.' });
      return;
    }

    const ingredient = await pool.query(
      `SELECT id, code, name, usage_unit FROM ingredients WHERE id = $1`,
      [ingredientId]
    );
    if (!ingredient.rows[0]) {
      res.status(404).json({ success: false, message: 'Bahan baku tidak ditemukan.' });
      return;
    }

    const usage = await pool.query(
      `SELECT p.id AS product_id, p.name AS product_name, p.sku, p.category,
              p.is_active AS product_is_active,
              v.id AS variant_id, v.name AS variant_name, v.is_active AS variant_is_active,
              pr.quantity, pr.is_packaging_only
       FROM product_recipes pr
       JOIN products p ON p.id = pr.product_id
       LEFT JOIN product_variants v ON v.id = pr.variant_id
       WHERE pr.ingredient_id = $1
       ORDER BY p.name ASC, v.name ASC NULLS FIRST`,
      [ingredientId]
    );

    res.json({
      success: true,
      data: {
        ingredient: ingredient.rows[0],
        usages: usage.rows.map((row) => ({
          ...row,
          quantity: Number(row.quantity || 0),
          variant_name: row.variant_name || null,
          is_packaging_only: Boolean(row.is_packaging_only),
          product_is_active: Boolean(row.product_is_active),
          variant_is_active: row.variant_id ? Boolean(row.variant_is_active) : null,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function recordWastage(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await getClient();
  try {
    const userId = req.user?.id;
    const { ingredientId, quantity, reason } = req.body;

    const qty = Number(quantity);
    if (!ingredientId || isNaN(qty) || qty <= 0 || !reason?.trim()) {
      res.status(400).json({ success: false, message: 'Bahan baku, jumlah valid (> 0), dan alasan kerusakan wajib diisi.' });
      return;
    }

    await client.query('BEGIN');

    // Deduct stock
    const updateRes = await client.query(
      `UPDATE ingredients 
       SET stock_actual = stock_actual - $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING *`,
      [Number(quantity), ingredientId]
    );

    if (updateRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Bahan baku tidak ditemukan.' });
      return;
    }

    const ing = updateRes.rows[0];

    // Record movement
    await client.query(
      `INSERT INTO stock_movements (
        ingredient_id, movement_type, quantity_change, resulting_balance, reference_id
      ) VALUES ($1, 'WASTAGE', $2, $3, $4)`,
      [ingredientId, -Number(quantity), ing.stock_actual, `WASTAGE: ${reason}`]
    );

    // Record audit
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'RECORD_WASTAGE', 'ingredients', $2, $3)`,
      [
        userId,
        ingredientId,
        JSON.stringify({
          ingredient: ing.name,
          quantityLost: Number(quantity),
          unit: ing.usage_unit,
          reason,
          estimatedCostLoss: Number(quantity) * Number(ing.unit_cost),
        }),
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `Pencatatan limbah ${ing.name} sebesar ${quantity} ${ing.usage_unit} berhasil disimpan.`,
      data: ing,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

export async function submitStocktake(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await getClient();
  try {
    const userId = req.user?.id;
    const { items } = req.body; // array of { ingredientId, actualCount, systemCountSnapshot?, notes }

    if (!items || !Array.isArray(items) || items.length === 0) {
      res.status(400).json({ success: false, message: 'Daftar hitungan fisik stok opname tidak boleh kosong.' });
      return;
    }

    // Sort deterministically by ingredientId to prevent lock-order deadlocks
    const sortedItems = [...items].sort((a, b) =>
      String(a.ingredientId || '').localeCompare(String(b.ingredientId || ''))
    );

    await client.query('BEGIN');

    const adjustments: any[] = [];

    for (const item of sortedItems) {
      const countedPhysical = Number(item.actualCount);
      if (isNaN(countedPhysical) || countedPhysical < 0) {
        await client.query('ROLLBACK');
        res.status(400).json({ success: false, message: 'Nilai hitungan fisik stok opname harus berupa angka >= 0.' });
        return;
      }

      const curRes = await client.query(
        `SELECT id, name, usage_unit, stock_actual, unit_cost FROM ingredients WHERE id = $1 FOR UPDATE`,
        [item.ingredientId]
      );

      if (curRes.rows.length > 0) {
        const ing = curRes.rows[0];
        const liveStock = Number(ing.stock_actual);

        // Lindungi mutasi transaksi/PO yang terjadi bersamaan selama form opname dibuka
        const hasSnapshot =
          item.systemCountSnapshot !== undefined &&
          item.systemCountSnapshot !== null &&
          !isNaN(Number(item.systemCountSnapshot));
        const concurrentDelta = hasSnapshot ? Number((liveStock - Number(item.systemCountSnapshot)).toFixed(3)) : 0;
        const adjustedTarget = Math.max(0, Number((countedPhysical + concurrentDelta).toFixed(3)));
        const delta = Number((adjustedTarget - liveStock).toFixed(3));

        if (delta !== 0) {
          await client.query(
            `UPDATE ingredients SET stock_actual = $1, updated_at = NOW() WHERE id = $2`,
            [adjustedTarget, ing.id]
          );

          await client.query(
            `INSERT INTO stock_movements (
              ingredient_id, movement_type, quantity_change, resulting_balance, reference_id
            ) VALUES ($1, 'STOCKTAKE', $2, $3, $4)`,
            [ing.id, delta, adjustedTarget, `OPNAME: ${item.notes || 'Penyesuaian Fisik'}`]
          );

          adjustments.push({
            name: ing.name,
            previousStock: liveStock,
            countedPhysical,
            concurrentDelta,
            physicalStock: adjustedTarget,
            difference: delta,
            unit: ing.usage_unit,
          });
        }
      }
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'STOCKTAKE_SUBMIT', 'ingredients', 'BATCH', $2)`,
      [userId, JSON.stringify(adjustments)]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: 'Hasil stok opname berhasil disimpan dan saldo inventori telah disesuaikan.',
      data: adjustments,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

export async function createIngredient(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { code, name, usage_unit, purchase_unit, conversion_rate, stock_actual, safe_stock, unit_cost } = req.body;
    const station = req.body.station || 'UNASSIGNED';
    if (!code || !name || !usage_unit || !purchase_unit) {
      res.status(400).json({ success: false, message: 'Kode, nama bahan, satuan pakai, dan satuan beli wajib diisi.' });
      return;
    }

    if (!['gram', 'ml', 'pcs'].includes(String(usage_unit))) {
      res.status(400).json({ success: false, message: 'Satuan pakai harus gram, ml, atau pcs.' });
      return;
    }
    if (!['BAR', 'KITCHEN', 'SHARED', 'UNASSIGNED'].includes(String(station))) {
      res.status(400).json({ success: false, message: 'Kelompok bahan harus Bar, Dapur, Bersama, atau Belum diatur.' });
      return;
    }

    const convNum = conversion_rate !== undefined && conversion_rate !== '' ? Number(conversion_rate) : 1000;
    const stockNum = stock_actual !== undefined && stock_actual !== '' ? Number(stock_actual) : 0;
    const safeNum = safe_stock !== undefined && safe_stock !== '' ? Number(safe_stock) : 0;
    const costNum = unit_cost !== undefined && unit_cost !== '' ? Number(unit_cost) : 0;

    if (
      !Number.isFinite(convNum) || convNum <= 0 ||
      !Number.isFinite(stockNum) || stockNum < 0 ||
      !Number.isFinite(safeNum) || safeNum < 0 ||
      !Number.isFinite(costNum) || costNum < 0
    ) {
      res.status(400).json({ success: false, message: 'Nilai rasio konversi harus > 0 serta stok, batas aman, dan harga pokok tidak boleh negatif.' });
      return;
    }

    const result = await pool.query(`
      INSERT INTO ingredients (code, name, usage_unit, purchase_unit, conversion_rate, stock_actual, safe_stock, unit_cost, station)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [
      code.trim().toUpperCase(),
      name.trim(),
      usage_unit,
      purchase_unit.trim(),
      convNum,
      stockNum,
      safeNum,
      costNum,
      station,
    ]);

    res.status(201).json({
      success: true,
      message: `Bahan baku ${name} berhasil ditambahkan.`,
      data: result.rows[0],
    });
  } catch (err: any) {
    if (err.code === '23505') {
      res.status(409).json({ success: false, message: 'Kode bahan baku sudah terdaftar.' });
      return;
    }
    next(err);
  }
}

export async function updateIngredient(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await getClient();
  try {
    const userId = req.user?.id;
    const { id } = req.params;
    const { code, name, usage_unit, purchase_unit, conversion_rate, safe_stock, unit_cost, stock_actual } = req.body;
    const station = req.body.station;

    const convNum = conversion_rate !== undefined ? Number(conversion_rate) : null;
    const safeNum = safe_stock !== undefined ? Number(safe_stock) : null;
    const costNum = unit_cost !== undefined ? Number(unit_cost) : null;
    const stockNum = stock_actual !== undefined ? Number(stock_actual) : null;

    if (
      (convNum !== null && (isNaN(convNum) || convNum <= 0)) ||
      (safeNum !== null && (isNaN(safeNum) || safeNum < 0)) ||
      (costNum !== null && (isNaN(costNum) || costNum < 0)) ||
      (stockNum !== null && (isNaN(stockNum) || stockNum < 0)) ||
      (station !== undefined && !['BAR', 'KITCHEN', 'SHARED', 'UNASSIGNED'].includes(String(station)))
    ) {
      res.status(400).json({ success: false, message: 'Nilai rasio konversi harus > 0 serta stok dan harga pokok tidak boleh negatif.' });
      return;
    }

    await client.query('BEGIN');

    const prevRes = await client.query(`SELECT * FROM ingredients WHERE id = $1 FOR UPDATE`, [id]);
    if (prevRes.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Bahan baku tidak ditemukan.' });
      return;
    }
    const prev = prevRes.rows[0];
    const oldStock = Number(prev.stock_actual || 0);
    const oldCost = Number(prev.unit_cost || 0);

    const result = await client.query(`
      UPDATE ingredients
      SET code = COALESCE($1, code),
          name = COALESCE($2, name),
          usage_unit = COALESCE($3, usage_unit),
          purchase_unit = COALESCE($4, purchase_unit),
          conversion_rate = COALESCE($5, conversion_rate),
          safe_stock = COALESCE($6, safe_stock),
          unit_cost = COALESCE($7, unit_cost),
          stock_actual = COALESCE($8, stock_actual),
          station = COALESCE($9, station),
          updated_at = NOW()
      WHERE id = $10
      RETURNING *
    `, [
      code?.trim()?.toUpperCase(),
      name?.trim(),
      usage_unit,
      purchase_unit?.trim(),
      convNum,
      safeNum,
      costNum,
      stockNum,
      station ?? null,
      id,
    ]);

    const updated = result.rows[0];
    const newStock = Number(updated.stock_actual || 0);
    const newCost = Number(updated.unit_cost || 0);
    const stockDelta = Number((newStock - oldStock).toFixed(3));

    if (stockDelta !== 0) {
      await client.query(
        `INSERT INTO stock_movements (ingredient_id, movement_type, quantity_change, resulting_balance, reference_id)
         VALUES ($1, 'MANUAL_ADJUSTMENT', $2, $3, $4)`,
        [id, stockDelta, newStock, `EDIT_MASTER: ${updated.code}`]
      );
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'UPDATE_INGREDIENT', 'ingredients', $2, $3)`,
      [
        userId || null,
        id,
        JSON.stringify({
          code: updated.code,
          name: updated.name,
          oldStock,
          newStock,
          stockDelta,
          oldUnitCost: oldCost,
          newUnitCost: newCost,
          oldSafeStock: Number(prev.safe_stock || 0),
          newSafeStock: Number(updated.safe_stock || 0),
        }),
      ]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      message: `Bahan baku ${updated.name} berhasil diperbarui.`,
      data: updated,
    });
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      res.status(409).json({ success: false, message: 'Kode bahan baku sudah digunakan oleh bahan lain.' });
      return;
    }
    next(err);
  } finally {
    client.release();
  }
}

export async function toggleIngredientActive(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await getClient();
  try {
    const userId = req.user?.id;
    const { id } = req.params;
    await client.query('BEGIN');

    const result = await client.query(
      `UPDATE ingredients
       SET is_active = NOT is_active, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, message: 'Bahan baku tidak ditemukan.' });
      return;
    }

    const ingredient = result.rows[0];
    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, $2, 'ingredients', $3, $4)`,
      [
        userId || null,
        ingredient.is_active ? 'ACTIVATE_INGREDIENT' : 'DEACTIVATE_INGREDIENT',
        id,
        JSON.stringify({ code: ingredient.code, name: ingredient.name, isActive: ingredient.is_active }),
      ]
    );

    await client.query('COMMIT');
    res.json({
      success: true,
      message: ingredient.is_active
        ? `Bahan baku "${ingredient.name}" diaktifkan kembali.`
        : `Bahan baku "${ingredient.name}" dinonaktifkan. Riwayat dan resep lama tetap tersimpan.`,
      data: ingredient,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

export async function deleteIngredient(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;

    const checkRes = await pool.query(`SELECT id, name FROM ingredients WHERE id = $1`, [id]);
    if (checkRes.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Bahan baku tidak ditemukan.' });
      return;
    }
    const ingName = checkRes.rows[0].name;

    // Cek apakah bahan digunakan di resep menu aktif
    const recipeUsage = await pool.query(
      `SELECT p.name FROM product_recipes pr JOIN products p ON pr.product_id = p.id WHERE pr.ingredient_id = $1 LIMIT 5`,
      [id]
    );
    if (recipeUsage.rows.length > 0) {
      const names = recipeUsage.rows.map((r: any) => r.name).join(', ');
      res.status(400).json({
        success: false,
        message: `Bahan "${ingName}" tidak dapat dihapus karena masih digunakan pada resep menu: ${names}. Hapus bahan dari resep menu terkait terlebih dahulu.`,
      });
      return;
    }

    // Cek riwayat mutasi stok atau purchase orders
    const movementCheck = await pool.query(`SELECT COUNT(*) FROM stock_movements WHERE ingredient_id = $1`, [id]);
    const poCheck = await pool.query(`SELECT COUNT(*) FROM purchase_order_items WHERE ingredient_id = $1`, [id]);
    const hasMovements = parseInt(movementCheck.rows[0].count) > 0;
    const hasPOs = parseInt(poCheck.rows[0].count) > 0;

    if (hasMovements || hasPOs) {
      res.status(400).json({
        success: false,
        message: `Bahan "${ingName}" memiliki riwayat mutasi stok / pesanan pembelian untuk pembukuan. Tidak dapat dihapus permanen demi audit trail. Anda dapat menonaktifkan atau mengatur stoknya menjadi 0.`,
      });
      return;
    }

    await pool.query(`DELETE FROM ingredients WHERE id = $1`, [id]);

    res.json({
      success: true,
      message: `Bahan baku "${ingName}" berhasil dihapus.`,
    });
  } catch (err) {
    next(err);
  }
}
