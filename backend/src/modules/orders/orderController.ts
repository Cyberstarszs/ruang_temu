import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { orderService } from './orderService';

const pageNumber = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative());
const orderListQuery = z.object({
  status: z.enum(['PENDING_PAYMENT_AT_CASHIER', 'PAID', 'CANCELLED', 'EXPIRED']).optional(),
  limit: pageNumber.optional(),
  offset: pageNumber.optional(),
});

// 1. DIRECT CHECKOUT AT POS (PAY-FIRST)
export async function checkoutDirect(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await orderService.directCheckout(req.body, req.user);
    res.status(201).json({
      success: true,
      message: 'Transaksi kasir berhasil diselesaikan.',
      data: result,
    });
  } catch (err: any) {
    if (err.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

// 2. VOID ORDER
export async function voidOrder(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await orderService.voidOrder(req.params.id as string, req.body);
    res.json({
      success: true,
      message: 'Pesanan berhasil dibatalkan (VOID). Tiket pembatalan terkirim ke printer produksi.',
      data: result,
    });
  } catch (err: any) {
    if (err.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

export async function changePaymentMethod(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await orderService.changePaymentMethod(req.params.id as string, req.body, req.user);
    res.json({ success: true, message: 'Metode pembayaran transaksi berhasil diubah.', data: result });
  } catch (err: any) {
    if (err.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

// 5. GET ORDERS
export async function getOrders(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { date, from, to } = req.query;
    const filters = orderListQuery.safeParse(req.query);
    if (!filters.success) {
      res.status(400).json({ success: false, message: 'Status, limit, atau offset transaksi tidak valid.' });
      return;
    }
    const result = await orderService.getOrdersWithMeta({
      date: date as string,
      from: from as string,
      to: to as string,
      ...filters.data,
    });
    res.json({
      success: true,
      data: result.rows,
      meta: result.meta,
    });
  } catch (err) {
    next(err);
  }
}
