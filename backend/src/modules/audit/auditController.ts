import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';

export async function getAuditLogs(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { action, limit, from, to } = req.query;
    const safeLimit = Math.min(200, Math.max(1, parseInt(String(limit || 50), 10) || 50));
    let queryStr = `
      SELECT 
        al.*,
        u.name as actor_name,
        u.role as actor_role
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
    `;
    const params: any[] = [];
    const conditions: string[] = [];

    if (action) {
      conditions.push(`al.action = $${params.length + 1}`);
      params.push(action);
    }

    const fromDate = from ? String(from) : null;
    const toDate = to ? String(to) : fromDate;
    const validDate = (value: string | null) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
    if (!validDate(fromDate) || !validDate(toDate)) {
      res.status(400).json({ success: false, message: 'Format tanggal audit harus YYYY-MM-DD.' });
      return;
    }
    if (fromDate && toDate && fromDate > toDate) {
      res.status(400).json({ success: false, message: 'Tanggal mulai tidak boleh melebihi tanggal akhir.' });
      return;
    }
    if (fromDate) {
      conditions.push(`(al.created_at AT TIME ZONE 'Asia/Jakarta')::date >= $${params.length + 1}::date`);
      params.push(fromDate);
    }
    if (toDate) {
      conditions.push(`(al.created_at AT TIME ZONE 'Asia/Jakarta')::date <= $${params.length + 1}::date`);
      params.push(toDate);
    }

    if (conditions.length > 0) queryStr += ` WHERE ${conditions.join(' AND ')}`;

    queryStr += ` ORDER BY al.created_at DESC LIMIT $${params.length + 1}`;
    params.push(safeLimit);

    const result = await pool.query(queryStr, params);
    res.json({
      success: true,
      data: result.rows,
    });
  } catch (err) {
    next(err);
  }
}
