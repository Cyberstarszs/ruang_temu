import type { Product } from '@/types';

export function getProductOptions(product: Product, ignoreStock = false) {
  // Older offline catalogs expose the base recipe's shortage in is_auto_sold_out.
  const baseSoldOut = product.is_base_auto_sold_out ??
    Boolean(product.recipe_count && product.is_auto_sold_out);
  const forceSoldOut = Boolean(product.is_force_sold_out);

  return [
    { id: null, name: 'Standar', price: Number(product.price), soldOut: forceSoldOut || (!ignoreStock && baseSoldOut) },
    ...(product.variants ?? []).filter((variant) => variant.is_active !== false).map((variant) => ({
      id: variant.id,
      name: variant.name,
      price: Number(variant.price),
      soldOut: forceSoldOut || (!ignoreStock && Boolean(variant.recipe_count === 0 ? baseSoldOut : variant.is_auto_sold_out)),
    })),
  ];
}

export function getSoldOutReason(product: Product): string {
  if (product.is_force_sold_out) return 'Menu dinonaktifkan manual oleh Owner/Admin.';
  const shortages = (product.recipes || []).filter((recipe) =>
    !recipe.is_packaging_only && recipe.stock_actual !== undefined && Number(recipe.stock_actual) < Number(recipe.quantity)
  );
  if (shortages.length === 0) return 'Stok bahan terlihat cukup. Periksa resep atau status varian menu.';
  return shortages.map((recipe) =>
    `${recipe.name}: tersedia ${Number(recipe.stock_actual).toLocaleString('id-ID')} ${recipe.unit}, butuh ${Number(recipe.quantity).toLocaleString('id-ID')} ${recipe.unit}`
  ).join(' | ');
}

export function hasLowStockIngredient(product: Product): boolean {
  const recipes = [
    ...(product.recipes || []),
    ...((product.variants || []).flatMap((variant) => variant.recipes || [])),
  ];
  return recipes.some((recipe) =>
    !recipe.is_packaging_only &&
    recipe.stock_actual !== undefined &&
    recipe.safe_stock !== undefined &&
    Number(recipe.stock_actual) <= Number(recipe.safe_stock)
  );
}
