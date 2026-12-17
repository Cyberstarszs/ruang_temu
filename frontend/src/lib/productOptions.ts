import type { Product } from '@/types';

export function getProductOptions(product: Product) {
  // Older offline catalogs expose the base recipe's shortage in is_auto_sold_out.
  const baseSoldOut = product.is_base_auto_sold_out ??
    Boolean(product.recipe_count && product.is_auto_sold_out);
  const forceSoldOut = Boolean(product.is_force_sold_out);

  return [
    { id: null, name: 'Standar', price: Number(product.price), soldOut: forceSoldOut || baseSoldOut },
    ...(product.variants ?? []).filter((variant) => variant.is_active !== false).map((variant) => ({
      id: variant.id,
      name: variant.name,
      price: Number(variant.price),
      soldOut: forceSoldOut || Boolean(variant.recipe_count === 0 ? baseSoldOut : variant.is_auto_sold_out),
    })),
  ];
}
