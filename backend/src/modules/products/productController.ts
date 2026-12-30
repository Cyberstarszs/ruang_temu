import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database';
import { emitToClients } from '../../services/websocketService';
import { saveValidatedBase64Image } from '../../utils/imageUpload';

type ProductPrintTarget = 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE';

async function resolveCategoryPrintTarget(category: string): Promise<ProductPrintTarget> {
  const normalizedCategory = category.trim();
  const result = await pool.query(
    `SELECT default_print_target
     FROM product_categories
     WHERE LOWER(name) = LOWER($1)
     LIMIT 1`,
    [normalizedCategory]
  );

  const configured = result.rows[0]?.default_print_target;
  if (configured === 'BAR_PRINTER' || configured === 'KITCHEN_PRINTER' || configured === 'NONE') {
    return configured;
  }

  // Safe fallback for installations created before category defaults existed.
  return /^(makanan|camilan)$/i.test(normalizedCategory) ? 'KITCHEN_PRINTER' : 'BAR_PRINTER';
}

export async function getCategories(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await pool.query(`
      SELECT id, name, default_print_target, sort_order, created_at
      FROM product_categories
      ORDER BY sort_order ASC, name ASC
    `);

    res.json({
      success: true,
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function createCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawTarget = req.body?.default_print_target;
    const printTarget: 'BAR_PRINTER' | 'KITCHEN_PRINTER' | 'NONE' =
      rawTarget === 'KITCHEN_PRINTER' || rawTarget === 'NONE' ? rawTarget : 'BAR_PRINTER';

    if (!rawName) {
      res.status(400).json({ success: false, message: 'Nama kategori wajib diisi.' });
      return;
    }

    if (rawName.length > 50) {
      res.status(400).json({ success: false, message: 'Nama kategori maksimal 50 karakter.' });
      return;
    }

    const existing = await pool.query(
      `SELECT id, name, default_print_target, sort_order FROM product_categories WHERE LOWER(name) = LOWER($1) LIMIT 1`,
      [rawName]
    );
    if (existing.rows.length > 0) {
      res.status(409).json({
        success: false,
        message: `Kategori "${existing.rows[0].name}" sudah tersedia.`,
        data: existing.rows[0],
      });
      return;
    }

    const maxOrderRes = await pool.query(
      `SELECT COALESCE(MAX(sort_order), 0)::int AS max_order FROM product_categories WHERE sort_order < 100`
    );
    const nextOrder = (maxOrderRes.rows[0]?.max_order || 0) + 1;

    const inserted = await pool.query(
      `INSERT INTO product_categories (name, default_print_target, sort_order)
       VALUES ($1, $2::target_station_printer, $3)
       RETURNING id, name, default_print_target, sort_order, created_at`,
      [rawName, printTarget, nextOrder]
    );

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'CREATE_PRODUCT_CATEGORY', 'product_categories', $2, $3::jsonb)`,
      [req.user?.id || null, inserted.rows[0].id, JSON.stringify({ after: inserted.rows[0] })]
    );

    res.status(201).json({
      success: true,
      message: `Kategori "${rawName}" berhasil ditambahkan.`,
      data: inserted.rows[0],
    });
    emitToClients('catalog:products_changed', null);
  } catch (err: any) {
    if (err.code === '23505') {
      res.status(409).json({ success: false, message: 'Kategori tersebut sudah tersedia.' });
      return;
    }
    next(err);
  }
}

export async function deleteCategory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const categoryRes = await pool.query(
      `SELECT id, name FROM product_categories WHERE id = $1`,
      [id]
    );
    if (categoryRes.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Kategori tidak ditemukan.' });
      return;
    }

    const category = categoryRes.rows[0];
    const productsRes = await pool.query(
      `SELECT COUNT(*)::int AS total FROM products WHERE LOWER(TRIM(category)) = LOWER($1)`,
      [category.name]
    );
    const productCount = Number(productsRes.rows[0]?.total || 0);
    if (productCount > 0) {
      res.status(409).json({
        success: false,
        message: `Kategori "${category.name}" masih dipakai ${productCount} menu. Pindahkan menu tersebut ke kategori lain terlebih dahulu.`,
      });
      return;
    }

    await pool.query(`DELETE FROM product_categories WHERE id = $1`, [id]);
    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DELETE_PRODUCT_CATEGORY', 'product_categories', $2, $3::jsonb)`,
      [req.user?.id || null, id, JSON.stringify({ before: category })]
    );
    res.json({ success: true, message: `Kategori "${category.name}" berhasil dihapus.` });
    emitToClients('catalog:products_changed', null);
  } catch (err) {
    next(err);
  }
}

export async function getProducts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const includeInactive = req.query.includeInactive === 'true' && req.user?.role === 'OWNER';
    const productsRes = await pool.query(`
      SELECT 
        p.*,
        EXISTS (
          SELECT 1
          FROM product_recipes pr
          JOIN ingredients i ON pr.ingredient_id = i.id
          WHERE pr.product_id = p.id
            AND pr.variant_id IS NULL
            AND pr.is_packaging_only = FALSE
            AND i.stock_actual < pr.quantity
        ) AS is_base_auto_sold_out,
        -- Base Recipe Total HPP (variant_id IS NULL)
        COALESCE(
          (
            SELECT SUM(pr.quantity * i.unit_cost)
            FROM product_recipes pr
            JOIN ingredients i ON pr.ingredient_id = i.id
            WHERE pr.product_id = p.id AND pr.variant_id IS NULL
          ),
          0
        ) as recipe_hpp,
        -- Base Recipe Ingredient Count (variant_id IS NULL)
        (
          SELECT COUNT(*)
          FROM product_recipes pr
          WHERE pr.product_id = p.id AND pr.variant_id IS NULL
        )::int as recipe_count,
        -- Base Recipe Ingredients List
        COALESCE(
          (
            SELECT json_agg(json_build_object(
              'ingredient_id', pr.ingredient_id,
              'name', i.name,
              'code', i.code,
              'quantity', pr.quantity,
              'unit', i.usage_unit,
              'unit_cost', i.unit_cost,
              'stock_actual', i.stock_actual,
              'safe_stock', i.safe_stock,
              'item_hpp', (pr.quantity * i.unit_cost),
              'is_packaging_only', pr.is_packaging_only
            ) ORDER BY pr.is_packaging_only ASC, i.name ASC)
            FROM product_recipes pr
            JOIN ingredients i ON pr.ingredient_id = i.id
            WHERE pr.product_id = p.id AND pr.variant_id IS NULL
          ),
          '[]'::json
        ) as recipes,
        -- Product Variants with individual selling prices & recipes
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', pv.id,
                'product_id', pv.product_id,
                'name', pv.name,
                'price', pv.price,
                'sort_order', pv.sort_order,
                'is_active', pv.is_active,
                'recipe_hpp', COALESCE((
                  SELECT ROUND(SUM(pr.quantity * i.unit_cost))::int
                  FROM product_recipes pr
                  JOIN ingredients i ON pr.ingredient_id = i.id
                  WHERE pr.product_id = p.id AND pr.variant_id = pv.id
                ), 0),
                'recipe_count', (
                  SELECT COUNT(*)::int
                  FROM product_recipes pr
                  WHERE pr.product_id = p.id AND pr.variant_id = pv.id
                ),
                'is_auto_sold_out', EXISTS (
                  SELECT 1
                  FROM product_recipes pr
                  JOIN ingredients i ON pr.ingredient_id = i.id
                  WHERE pr.product_id = p.id
                    AND pr.variant_id = pv.id
                    AND pr.is_packaging_only = FALSE
                    AND i.stock_actual < pr.quantity
                ),
                'recipes', COALESCE((
                  SELECT json_agg(json_build_object(
                    'ingredient_id', pr.ingredient_id,
                    'name', i.name,
                    'code', i.code,
                    'quantity', pr.quantity,
                    'unit', i.usage_unit,
                    'unit_cost', i.unit_cost,
                    'stock_actual', i.stock_actual,
                    'safe_stock', i.safe_stock,
                    'item_hpp', (pr.quantity * i.unit_cost),
                    'is_packaging_only', pr.is_packaging_only
                  ) ORDER BY pr.is_packaging_only ASC, i.name ASC)
                  FROM product_recipes pr
                  JOIN ingredients i ON pr.ingredient_id = i.id
                  WHERE pr.product_id = p.id AND pr.variant_id = pv.id
                ), '[]'::json)
              )
              ORDER BY pv.sort_order ASC, pv.created_at ASC, pv.name ASC
            )
            FROM product_variants pv
            WHERE pv.product_id = p.id AND pv.is_active = TRUE
          ),
          '[]'::json
        ) as variants,
        -- Modifiers
        COALESCE(
          (
            SELECT json_agg(json_build_object(
              'id', mo.id,
              'optionName', mo.option_name,
              'priceAdjustment', mo.price_adjustment,
              'actionType', mo.action_type
            ))
            FROM modifier_options mo
            WHERE mo.product_id = p.id
          ),
          '[]'::json
        ) as modifiers
      FROM products p
      WHERE ($1::boolean = TRUE OR p.is_active = TRUE)
      ORDER BY p.is_active DESC, p.category ASC, p.name ASC
    `, [includeInactive]);

    const products = productsRes.rows.map((row) => {
      const baseSoldOut = Boolean(row.is_base_auto_sold_out);
      const variants = Array.isArray(row.variants)
        ? (row.variants as Array<Record<string, unknown>>).map((v) => ({
            ...v,
            price: Number(v.price),
            sort_order: Number(v.sort_order || 0),
            recipe_hpp: Math.round(Number(v.recipe_hpp) || 0),
            recipe_count: Number(v.recipe_count) || 0,
            // Checkout uses the base recipe when a variant has no recipe of its own.
            is_auto_sold_out: Number(v.recipe_count) > 0 ? Boolean(v.is_auto_sold_out) : baseSoldOut,
            recipes: v.recipes || [],
          }))
        : [];
      const soldOut = baseSoldOut && variants.every((variant) => variant.is_auto_sold_out);

      return {
        ...row,
        is_active: Boolean(row.is_active),
        price: Number(row.price),
        recipe_hpp: Math.round(Number(row.recipe_hpp) || 0),
        recipe_count: Number(row.recipe_count) || 0,
        recipes: row.recipes || [],
        variants,
        is_base_auto_sold_out: baseSoldOut,
        is_auto_sold_out: soldOut,
        isSoldOut: Boolean(row.is_force_sold_out || soldOut),
      };
    });

    res.json({
      success: true,
      data: products,
    });
  } catch (err) {
    next(err);
  }
}

export async function toggleSoldOut(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { isForceSoldOut } = req.body;
    const previous = await pool.query(`SELECT name, is_force_sold_out FROM products WHERE id = $1`, [id]);

    const updated = await pool.query(
      `UPDATE products 
       SET is_force_sold_out = $1, updated_at = NOW() 
       WHERE id = $2 
       RETURNING *`,
      [Boolean(isForceSoldOut), id]
    );

    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
      return;
    }

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'TOGGLE_PRODUCT_SOLD_OUT', 'products', $2, $3::jsonb)`,
      [req.user?.id || null, id, JSON.stringify({ before: { name: previous.rows[0]?.name, isForceSoldOut: previous.rows[0]?.is_force_sold_out }, after: { name: updated.rows[0].name, isForceSoldOut: updated.rows[0].is_force_sold_out } })]
    );

    res.json({
      success: true,
      message: `Status ketersediaan ${updated.rows[0].name} berhasil diperbarui.`,
      data: updated.rows[0],
    });
    emitToClients('catalog:products_changed', null);
  } catch (err) {
    next(err);
  }
}

export async function createProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { sku, name, category, price, print_target, is_favorite, image_url } = req.body;
    const cleanCategory = typeof category === 'string' ? category.trim() : '';
    if (!sku || !name || !cleanCategory || price === undefined) {
      res.status(400).json({ success: false, message: 'SKU, nama, kategori, dan harga produk wajib diisi.' });
      return;
    }

    const station: ProductPrintTarget = print_target || await resolveCategoryPrintTarget(cleanCategory);
    if (!['BAR_PRINTER', 'KITCHEN_PRINTER', 'NONE'].includes(station)) {
      res.status(400).json({ success: false, message: 'Target station printer harus BAR_PRINTER, KITCHEN_PRINTER, atau NONE.' });
      return;
    }

    const numericPrice = Number(price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      res.status(400).json({ success: false, message: 'Harga produk harus berupa angka >= 0.' });
      return;
    }

    await pool.query(
      `INSERT INTO product_categories (name, default_print_target, sort_order)
       VALUES ($1, $2::target_station_printer, 100)
       ON CONFLICT (name) DO NOTHING`,
      [cleanCategory.slice(0, 50), station]
    );

    const result = await pool.query(`
      INSERT INTO products (sku, name, category, price, print_target, is_favorite, image_url)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [
      sku.trim().toUpperCase(),
      name.trim(),
      cleanCategory.slice(0, 50),
      numericPrice,
      station,
      Boolean(is_favorite),
      image_url || null,
    ]);

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'CREATE_PRODUCT', 'products', $2, $3::jsonb)`,
      [req.user?.id || null, result.rows[0].id, JSON.stringify({ after: { sku: result.rows[0].sku, name: result.rows[0].name, category: result.rows[0].category, price: result.rows[0].price, printTarget: result.rows[0].print_target } })]
    );

    res.status(201).json({
      success: true,
      message: `Produk ${name} berhasil ditambahkan.`,
      data: result.rows[0],
    });
    emitToClients('catalog:products_changed', null);
  } catch (err: any) {
    if (err.code === '23505') {
      res.status(409).json({ success: false, message: 'SKU produk sudah digunakan.' });
      return;
    }
    next(err);
  }
}

export async function updateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const { sku, name, category, price, print_target, is_favorite, is_force_sold_out, image_url } = req.body;
    const cleanCategory = typeof category === 'string' ? category.trim().slice(0, 50) : category;

    const existingProduct = await pool.query(
      `SELECT id, sku, name, category, price, print_target, is_favorite, is_force_sold_out, image_url FROM products WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (existingProduct.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
      return;
    }

    if (price !== undefined) {
      const numericPrice = Number(price);
      if (!Number.isFinite(numericPrice) || numericPrice < 0) {
        res.status(400).json({ success: false, message: 'Harga produk harus berupa angka >= 0.' });
        return;
      }
    }

    if (print_target !== undefined && !['BAR_PRINTER', 'KITCHEN_PRINTER', 'NONE'].includes(print_target)) {
      res.status(400).json({ success: false, message: 'Target station printer harus BAR_PRINTER, KITCHEN_PRINTER, atau NONE.' });
      return;
    }

    if (cleanCategory) {
    const station: ProductPrintTarget = print_target || await resolveCategoryPrintTarget(cleanCategory);
      await pool.query(
        `INSERT INTO product_categories (name, default_print_target, sort_order)
         VALUES ($1, $2::target_station_printer, 100)
         ON CONFLICT (name) DO NOTHING`,
        [cleanCategory, station]
      );
    }

    const targetForUpdate = print_target !== undefined
      ? print_target
      : cleanCategory && String(existingProduct.rows[0].category || '').toLowerCase() !== cleanCategory.toLowerCase()
        ? await resolveCategoryPrintTarget(cleanCategory)
        : undefined;

    const result = await pool.query(`
      UPDATE products
      SET sku = COALESCE($1, sku),
          name = COALESCE($2, name),
          category = COALESCE($3, category),
          price = COALESCE($4, price),
          print_target = COALESCE($5, print_target),
          is_favorite = COALESCE($6, is_favorite),
          is_force_sold_out = COALESCE($7, is_force_sold_out),
          image_url = COALESCE($8, image_url),
          updated_at = NOW()
      WHERE id = $9
      RETURNING *
    `, [
      sku?.trim()?.toUpperCase(),
      name?.trim(),
      cleanCategory,
      price !== undefined ? Number(price) : null,
      targetForUpdate,
      is_favorite !== undefined ? Boolean(is_favorite) : null,
      is_force_sold_out !== undefined ? Boolean(is_force_sold_out) : null,
      image_url,
      id,
    ]);

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
      return;
    }

    const auditFields = ['sku', 'name', 'category', 'price', 'print_target', 'is_favorite', 'is_force_sold_out', 'image_url'];
    const before = Object.fromEntries(auditFields.map((field) => [field, existingProduct.rows[0][field]]));
    const after = Object.fromEntries(auditFields.map((field) => [field, result.rows[0][field]]));
    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'UPDATE_PRODUCT', 'products', $2, $3::jsonb)`,
      [req.user?.id || null, id, JSON.stringify({ before, after })]
    );

    emitToClients('catalog:products_changed', null);
    res.json({
      success: true,
      message: `Produk ${result.rows[0].name} berhasil diperbarui.`,
      data: result.rows[0],
    });
  } catch (err: any) {
    if (err.code === '23505') {
      res.status(409).json({ success: false, message: 'SKU produk sudah digunakan oleh produk lain.' });
      return;
    }
    next(err);
  }
}

export async function deleteProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const previous = await pool.query(`SELECT name, sku, is_active FROM products WHERE id = $1`, [id]);
    const result = await pool.query(`
      UPDATE products SET is_active = FALSE, updated_at = NOW()
      WHERE id = $1 RETURNING *
    `, [id]);

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
      return;
    }

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DEACTIVATE_PRODUCT', 'products', $2, $3::jsonb)`,
      [req.user?.id || null, id, JSON.stringify({ before: { name: previous.rows[0]?.name, sku: previous.rows[0]?.sku, isActive: previous.rows[0]?.is_active }, after: { name: result.rows[0].name, sku: result.rows[0].sku, isActive: result.rows[0].is_active } })]
    );

    res.json({
      success: true,
      message: `Produk ${result.rows[0].name} berhasil dinonaktifkan.`,
      data: result.rows[0],
    });
    emitToClients('catalog:products_changed', null);
  } catch (err) {
    next(err);
  }
}

export async function reactivateProduct(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const previous = await pool.query(`SELECT name, sku, is_active FROM products WHERE id = $1`, [id]);
    const result = await pool.query(`
      UPDATE products SET is_active = TRUE, updated_at = NOW()
      WHERE id = $1 RETURNING *
    `, [id]);

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
      return;
    }

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'REACTIVATE_PRODUCT', 'products', $2, $3::jsonb)`,
      [req.user?.id || null, id, JSON.stringify({ before: { name: previous.rows[0]?.name, sku: previous.rows[0]?.sku, isActive: previous.rows[0]?.is_active }, after: { name: result.rows[0].name, sku: result.rows[0].sku, isActive: result.rows[0].is_active } })]
    );

    res.json({
      success: true,
      message: `Produk ${result.rows[0].name} berhasil diaktifkan kembali.`,
      data: result.rows[0],
    });
    emitToClients('catalog:products_changed', null);
  } catch (err) {
    next(err);
  }
}

export async function getProductRecipes(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const rawVariantId = typeof req.query.variantId === 'string' ? req.query.variantId.trim() : '';
    const variantId = rawVariantId && rawVariantId !== 'null' && rawVariantId !== 'undefined' ? rawVariantId : null;
    const uuid = z.uuid();
    if (!uuid.safeParse(id).success || (variantId && !uuid.safeParse(variantId).success)) {
      res.status(400).json({ success: false, message: 'ID produk atau varian tidak valid.' });
      return;
    }

    const target = variantId
      ? await pool.query(
          `SELECT 1 FROM product_variants v JOIN products p ON p.id = v.product_id
           WHERE p.id = $1 AND p.is_active AND v.id = $2 AND v.is_active`,
          [id, variantId]
        )
      : await pool.query(`SELECT 1 FROM products WHERE id = $1 AND is_active`, [id]);
    if (!target.rowCount) {
      res.status(404).json({ success: false, message: 'Produk atau varian tidak ditemukan.' });
      return;
    }

    const result = variantId
      ? await pool.query(
          `SELECT 
            pr.*,
            i.name as ingredient_name,
            i.code as ingredient_code,
            i.usage_unit,
            i.unit_cost,
            (pr.quantity * i.unit_cost) as item_hpp
          FROM product_recipes pr
          JOIN ingredients i ON pr.ingredient_id = i.id
          WHERE pr.product_id = $1 AND pr.variant_id = $2
          ORDER BY pr.is_packaging_only ASC, i.name ASC`,
          [id, variantId]
        )
      : await pool.query(
          `SELECT 
            pr.*,
            i.name as ingredient_name,
            i.code as ingredient_code,
            i.usage_unit,
            i.unit_cost,
            (pr.quantity * i.unit_cost) as item_hpp
          FROM product_recipes pr
          JOIN ingredients i ON pr.ingredient_id = i.id
          WHERE pr.product_id = $1 AND pr.variant_id IS NULL
          ORDER BY pr.is_packaging_only ASC, i.name ASC`,
          [id]
        );

    const normalizedRecipes = result.rows.map((r) => ({
      ...r,
      quantity: Number(r.quantity || 0),
      unit_cost: Number(r.unit_cost || 0),
      item_hpp: Number(r.item_hpp || 0),
    }));

    const totalHpp = normalizedRecipes.reduce((sum, r) => sum + r.item_hpp, 0);

    res.json({
      success: true,
      data: {
        recipes: normalizedRecipes,
        totalHpp,
        variantId,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateProductRecipes(req: Request, res: Response, next: NextFunction): Promise<void> {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { recipes, variantId } = req.body; // Array of { ingredient_id, quantity, is_packaging_only }, optional variantId
    const resolvedVariantId = typeof variantId === 'string' && variantId.trim() ? variantId.trim() : null;

    if (!Array.isArray(recipes)) {
      res.status(400).json({ success: false, message: 'Daftar resep (recipes) harus berupa array.' });
      return;
    }

    await client.query('BEGIN');

    const previousRecipes = await client.query(
      `SELECT ingredient_id, quantity, is_packaging_only
       FROM product_recipes WHERE product_id = $1 AND variant_id IS NOT DISTINCT FROM $2
       ORDER BY ingredient_id`,
      [id, resolvedVariantId]
    );

    if (resolvedVariantId) {
      const varCheck = await client.query(
        `SELECT id FROM product_variants WHERE id = $1 AND product_id = $2 AND is_active = TRUE`,
        [resolvedVariantId, id]
      );
      if (varCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ success: false, message: 'Varian produk tidak ditemukan.' });
        return;
      }
      await client.query(`DELETE FROM product_recipes WHERE product_id = $1 AND variant_id = $2`, [id, resolvedVariantId]);
    } else {
      await client.query(`DELETE FROM product_recipes WHERE product_id = $1 AND variant_id IS NULL`, [id]);
    }

    // Insert new recipes
    for (const r of recipes) {
      if (r.ingredient_id && Number(r.quantity) > 0) {
        await client.query(`
          INSERT INTO product_recipes (product_id, variant_id, ingredient_id, quantity, is_packaging_only)
          VALUES ($1, $2, $3, $4, $5)
        `, [id, resolvedVariantId, r.ingredient_id, Number(r.quantity), Boolean(r.is_packaging_only)]);
      }
    }

    await client.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'UPDATE_RECIPE', 'product_recipes', $2, $3::jsonb)`,
      [req.user?.id || null, id, JSON.stringify({ variantId: resolvedVariantId, before: previousRecipes.rows, after: recipes.filter((r: any) => r.ingredient_id && Number(r.quantity) > 0).map((r: any) => ({ ingredient_id: r.ingredient_id, quantity: Number(r.quantity), is_packaging_only: Boolean(r.is_packaging_only) })) })]
    );

    await client.query('COMMIT');
    emitToClients('catalog:products_changed', null);

    res.json({
      success: true,
      message: resolvedVariantId ? 'Resep varian produk berhasil diperbarui.' : 'Resep produk berhasil diperbarui.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

export async function createProductVariant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id } = req.params;
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const parsedPrice = Number(req.body?.price);

    if (!rawName) {
      res.status(400).json({ success: false, message: 'Nama varian wajib diisi.' });
      return;
    }

    if (rawName.length > 60) {
      res.status(400).json({ success: false, message: 'Nama varian maksimal 60 karakter.' });
      return;
    }

    if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
      res.status(400).json({ success: false, message: 'Harga jual varian tidak valid.' });
      return;
    }

    const prodCheck = await pool.query(`SELECT id FROM products WHERE id = $1 AND is_active = TRUE`, [id]);
    if (prodCheck.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Produk tidak ditemukan.' });
      return;
    }

    const dupCheck = await pool.query(
      `SELECT id FROM product_variants WHERE product_id = $1 AND is_active = TRUE AND LOWER(name) = LOWER($2) LIMIT 1`,
      [id, rawName]
    );
    if (dupCheck.rows.length > 0) {
      res.status(409).json({ success: false, message: `Varian "${rawName}" sudah ada pada menu ini.` });
      return;
    }

    const orderRes = await pool.query(
      `SELECT COALESCE(MAX(sort_order), 0)::int AS max_order FROM product_variants WHERE product_id = $1 AND is_active = TRUE`,
      [id]
    );
    const nextOrder = (orderRes.rows[0]?.max_order || 0) + 1;

    const inserted = await pool.query(
      `INSERT INTO product_variants (product_id, name, price, sort_order)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [id, rawName, parsedPrice, nextOrder]
    );

    const row = inserted.rows[0];
    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'CREATE_PRODUCT_VARIANT', 'product_variants', $2, $3::jsonb)`,
      [req.user?.id || null, row.id, JSON.stringify({ productId: id, after: { name: row.name, price: row.price, sortOrder: row.sort_order } })]
    );
    emitToClients('catalog:products_changed', null);
    res.status(201).json({
      success: true,
      message: `Varian "${rawName}" berhasil ditambahkan.`,
      data: {
        ...row,
        price: Number(row.price),
        recipe_hpp: 0,
        recipe_count: 0,
        is_auto_sold_out: false,
        recipes: [],
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateProductVariant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id, variantId } = req.params;
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const parsedPrice = Number(req.body?.price);

    if (!rawName) {
      res.status(400).json({ success: false, message: 'Nama varian wajib diisi.' });
      return;
    }

    if (rawName.length > 60) {
      res.status(400).json({ success: false, message: 'Nama varian maksimal 60 karakter.' });
      return;
    }

    if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
      res.status(400).json({ success: false, message: 'Harga jual varian tidak valid.' });
      return;
    }

    const dupCheck = await pool.query(
      `SELECT id FROM product_variants WHERE product_id = $1 AND id <> $2 AND is_active = TRUE AND LOWER(name) = LOWER($3) LIMIT 1`,
      [id, variantId, rawName]
    );
    if (dupCheck.rows.length > 0) {
      res.status(409).json({ success: false, message: `Varian "${rawName}" sudah ada pada menu ini.` });
      return;
    }

    const previous = await pool.query(
      `SELECT name, price, sort_order FROM product_variants WHERE id = $1 AND product_id = $2 AND is_active = TRUE`,
      [variantId, id]
    );

    const updated = await pool.query(
      `UPDATE product_variants
       SET name = $1, price = $2, updated_at = NOW()
       WHERE id = $3 AND product_id = $4 AND is_active = TRUE
       RETURNING *`,
      [rawName, parsedPrice, variantId, id]
    );

    if (updated.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Varian produk tidak ditemukan.' });
      return;
    }

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'UPDATE_PRODUCT_VARIANT', 'product_variants', $2, $3::jsonb)`,
      [req.user?.id || null, variantId, JSON.stringify({ productId: id, before: previous.rows[0], after: { name: updated.rows[0].name, price: updated.rows[0].price, sortOrder: updated.rows[0].sort_order } })]
    );

    const row = updated.rows[0];
    emitToClients('catalog:products_changed', null);
    res.json({
      success: true,
      message: `Varian "${rawName}" berhasil diperbarui.`,
      data: {
        ...row,
        price: Number(row.price),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteProductVariant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { id, variantId } = req.params;
    const previous = await pool.query(
      `SELECT name, price, sort_order FROM product_variants WHERE id = $1 AND product_id = $2`,
      [variantId, id]
    );
    const deleted = await pool.query(
      `DELETE FROM product_variants WHERE id = $1 AND product_id = $2 RETURNING *`,
      [variantId, id]
    );

    if (deleted.rows.length === 0) {
      res.status(404).json({ success: false, message: 'Varian produk tidak ditemukan.' });
      return;
    }

    await pool.query(
      `INSERT INTO audit_logs (user_id, action, target_table, target_id, details)
       VALUES ($1, 'DELETE_PRODUCT_VARIANT', 'product_variants', $2, $3::jsonb)`,
      [req.user?.id || null, variantId, JSON.stringify({ productId: id, before: previous.rows[0] })]
    );

    emitToClients('catalog:products_changed', null);
    res.json({
      success: true,
      message: `Varian "${deleted.rows[0].name}" berhasil dihapus.`,
      data: deleted.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

export async function uploadProductImage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { image } = req.body;
    if (!image || typeof image !== 'string') {
      res.status(400).json({ success: false, message: 'Data gambar (base64) wajib dikirimkan.' });
      return;
    }

    const saved = await saveValidatedBase64Image({
      dataUrl: image,
      targetSubdir: 'products',
      prefix: 'prod',
      allowGif: true,
    });

    res.json({
      success: true,
      message: 'Gambar produk berhasil diunggah.',
      data: saved,
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}
