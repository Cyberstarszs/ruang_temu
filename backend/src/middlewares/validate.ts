import { Request, Response, NextFunction } from 'express';
import { z, ZodSchema, ZodError } from 'zod';

export const calendarDate = z.iso.date().refine((date) => !date.startsWith('0000-'));
const dateRangeQuery = z.object({
  date: calendarDate.optional(),
  from: calendarDate.optional(),
  to: calendarDate.optional(),
}).refine(({ from, to }) => !from || !to || from <= to);

export function validateDateRangeQuery(req: Request, res: Response, next: NextFunction): void {
  if (!dateRangeQuery.safeParse(req.query).success) {
    res.status(400).json({ success: false, message: 'Tanggal atau rentang tanggal tidak valid. Gunakan YYYY-MM-DD.' });
    return;
  }
  next();
}

export function validateBody(schema: ZodSchema) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      req.body = await schema.parseAsync(req.body);
      next();
    } catch (err: any) {
      if (err instanceof ZodError) {
        const issues = (err as any).issues || (err as any).errors || [];
        res.status(400).json({
          success: false,
          message: issues[0]?.message || 'Data input tidak valid.',
          errors: issues.map((e: any) => ({
            field: Array.isArray(e.path) ? e.path.join('.') : String(e.path || ''),
            message: e.message,
          })),
        });
        return;
      }
      next(err);
    }
  };
}
