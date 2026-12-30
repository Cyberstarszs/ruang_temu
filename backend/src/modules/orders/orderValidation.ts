import { z } from 'zod';

const normalizedPaymentMethod = z
  .enum(['CASH', 'QRIS', 'DEBIT', 'DEBIT_CARD', 'TRANSFER', 'BANK_TRANSFER'])
  .transform((m): 'CASH' | 'QRIS' | 'DEBIT_CARD' | 'BANK_TRANSFER' => {
    if (m === 'DEBIT') return 'DEBIT_CARD';
    if (m === 'TRANSFER') return 'BANK_TRANSFER';
    return m;
  });

export const directCheckoutSchema = z.object({
  clientOfflineId: z.string().max(100).optional(),
  suppressPrint: z.boolean().optional(),
  suppressCashierPrint: z.boolean().optional(),
  ignoreStock: z.boolean().optional(),
  stockOverrideToken: z.string().max(2000).optional(),
  shiftId: z.string().uuid({ message: 'Shift ID wajib berupa UUID yang valid' }).optional(),
  tableId: z.string().uuid().nullable().optional(),
  tableNumberFallback: z.string().nullable().optional(),
  orderType: z.enum(['DINE_IN', 'TAKEAWAY']).default('DINE_IN'),
  customerId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
  items: z.array(
    z.object({
      productId: z.string().uuid({ message: 'Product ID wajib berupa UUID yang valid' }),
      variantId: z.string().uuid().nullable().optional(),
      variantName: z.string().optional(),
      quantity: z.number().int().positive({ message: 'Kuantitas harus bilangan positif' }),
      notes: z.string().optional(),
      modifiers: z.array(z.string()).optional(),
      unitPriceAdjustment: z.number().nonnegative({ message: 'Penyesuaian harga tidak boleh negatif' }).optional(),
    })
  ).min(1, { message: 'Keranjang belanja tidak boleh kosong' }),
  payments: z.array(
    z.object({
      method: normalizedPaymentMethod,
      amount: z.number().nonnegative(),
      cashReceived: z.number().nonnegative().optional(),
      cashChange: z.number().nonnegative().optional(),
      referenceNumber: z.string().optional(),
    })
  ).optional(),
  paymentMethod: normalizedPaymentMethod.optional(),
  cashReceived: z.number().nonnegative().optional(),
  cashChange: z.number().nonnegative().optional(),
  referenceNumber: z.string().optional(),
  discountAmount: z.number().nonnegative().default(0),
  discountAuthorizerPin: z.string().optional(),
  managerPin: z.string().optional(),
  claimedDownPayment: z.number().nonnegative().default(0),
  promoId: z.string().uuid().nullable().optional(),
  promoCode: z.string().nullable().optional(),
  referralCode: z.string().nullable().optional(),
  redeemPoints: z.number().int().nonnegative().default(0).optional(),
  heldOrderId: z.string().uuid().nullable().optional(),
  notes: z.string().optional(),
});

export const voidOrderSchema = z.object({
  managerPin: z.string().min(4, { message: 'PIN Owner wajib diisi' }),
  reason: z.string().min(3, { message: 'Alasan pembatalan wajib diisi minimal 3 karakter' }),
  restock: z.boolean().default(false),
});

export const changePaymentMethodSchema = z.object({
  paymentMethod: normalizedPaymentMethod,
  reason: z.string().trim().min(3, { message: 'Alasan perubahan metode pembayaran wajib diisi minimal 3 karakter' }).max(500),
});
