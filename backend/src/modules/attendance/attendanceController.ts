import { Request, Response, NextFunction } from 'express';
import { pool } from '../../config/database';
import { saveValidatedBase64Image } from '../../utils/imageUpload';

const DEFAULT_MIN_FACE_MATCH_PCT = 78;
const DEFAULT_MAX_GPS_ACCURACY_METERS = 100;
const DEFAULT_ALLOWED_IPS = '192.168.0.,192.168.1.,127.0.0.1,::1';

function toFaceSimilarityPct(distance: number): number {
  return Math.max(0, Math.min(100, Math.round((1 - distance * 0.45) * 100)));
}

function normalizeIp(raw: string | undefined | null): string {
  if (!raw) return '';
  let ip = String(raw).trim();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip;
}

export function extractClientIp(req: Request): string {
  const peerIp = normalizeIp(req.socket?.remoteAddress || req.ip || '');
  const isTrustedLocalProxy = peerIp === '127.0.0.1' || peerIp === '::1';

  // Only trust X-Forwarded-For when the direct socket peer is a local reverse proxy
  if (isTrustedLocalProxy) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const first = xff.split(',')[0]?.trim();
      if (first) return normalizeIp(first);
    } else if (Array.isArray(xff) && xff.length > 0 && xff[0]) {
      const first = String(xff[0]).split(',')[0]?.trim();
      if (first) return normalizeIp(first);
    }
  }
  return peerIp;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = (num << 8) + n;
  }
  return num >>> 0;
}

function isIpMatchToken(clientIp: string, token: string): boolean {
  const cleanToken = normalizeIp(token);
  if (!cleanToken) return false;
  if (clientIp === cleanToken) return true;

  // CIDR match e.g. 192.168.0.0/24
  if (cleanToken.includes('/')) {
    const [baseIp, prefixStr] = cleanToken.split('/');
    const prefix = Number(prefixStr);
    const clientInt = ipv4ToInt(clientIp);
    const baseInt = ipv4ToInt(baseIp);
    if (clientInt !== null && baseInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      return (clientInt & mask) === (baseInt & mask);
    }
    return false;
  }

  // Prefix match e.g. 192.168.0.
  if (cleanToken.endsWith('.')) {
    return clientIp.startsWith(cleanToken);
  }

  return false;
}

function isIpAllowedByConfig(clientIp: string, allowedIpsRaw: string): boolean {
  if (!clientIp) return false;
  const tokens = allowedIpsRaw
    .split(/[\n,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.some((tok) => isIpMatchToken(clientIp, tok));
}

function getJakartaNowParts() {
  const now = new Date();
  const workDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(now);
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(timeParts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const minute = Number(timeParts.find((p) => p.type === 'minute')?.value ?? '0');
  return { workDate, hour, minute };
}

function parseTimeToMinutes(hhmm: string | null | undefined, fallbackMinutes: number): number {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm.trim())) return fallbackMinutes;
  const [h, m] = hhmm.trim().split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return fallbackMinutes;
  }
  return h * 60 + m;
}

function calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

function parseDescriptor(raw: any): number[] | null {
  if (!Array.isArray(raw) || raw.length !== 128) return null;
  const arr = raw.map(Number);
  if (arr.some((n) => !Number.isFinite(n))) return null;
  const norm = Math.sqrt(arr.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(norm) || norm < 0.1) return null;
  return arr.map((value) => value / norm);
}

async function saveAttendancePhoto(base64Str: string | undefined, prefix: string): Promise<string | null> {
  if (!base64Str || typeof base64Str !== 'string') return null;
  const saved = await saveValidatedBase64Image({
    dataUrl: base64Str,
    targetSubdir: 'attendances',
    prefix,
    allowGif: false,
  });
  return saved.url;
}

async function getAttendanceConfig() {
  const res = await pool.query(`
    SELECT store_name, attendance_lat, attendance_lng, attendance_radius_meters,
           attendance_clock_in_time, attendance_clock_out_time, attendance_late_tolerance_minutes,
           attendance_shift1_clock_in_time, attendance_shift1_clock_out_time,
           attendance_shift2_clock_in_time, attendance_shift2_clock_out_time,
           attendance_shift3_clock_in_time, attendance_shift3_clock_out_time,
           attendance_shift4_clock_in_time, attendance_shift4_clock_out_time,
           attendance_shift_window_before_minutes, attendance_shift_window_after_minutes,
           attendance_require_cafe_wifi, attendance_allowed_ips,
           attendance_min_face_match_pct, attendance_max_gps_accuracy_meters
    FROM store_settings
    LIMIT 1
  `);
  const s = res.rows[0] || {};
  return {
    storeName: s.store_name || 'RUANG TEMU',
    lat: s.attendance_lat !== null && s.attendance_lat !== undefined ? Number(s.attendance_lat) : -7.1605,
    lng: s.attendance_lng !== null && s.attendance_lng !== undefined ? Number(s.attendance_lng) : 113.4795,
    radiusMeters: Number(s.attendance_radius_meters) || 100,
    clockInTime: s.attendance_clock_in_time || '09:00',
    clockOutTime: s.attendance_clock_out_time || '17:00',
    lateToleranceMinutes:
      s.attendance_late_tolerance_minutes !== null && s.attendance_late_tolerance_minutes !== undefined
        ? Number(s.attendance_late_tolerance_minutes)
        : 15,
    requireCafeWifi:
      s.attendance_require_cafe_wifi !== null && s.attendance_require_cafe_wifi !== undefined
        ? Boolean(s.attendance_require_cafe_wifi)
        : false,
    allowedIps: s.attendance_allowed_ips || DEFAULT_ALLOWED_IPS,
    minFaceMatchPct:
      s.attendance_min_face_match_pct !== null && s.attendance_min_face_match_pct !== undefined
        ? Math.min(95, Math.max(60, Number(s.attendance_min_face_match_pct)))
        : DEFAULT_MIN_FACE_MATCH_PCT,
    maxGpsAccuracyMeters:
      s.attendance_max_gps_accuracy_meters !== null && s.attendance_max_gps_accuracy_meters !== undefined
        ? Math.min(1000, Math.max(10, Number(s.attendance_max_gps_accuracy_meters)))
        : DEFAULT_MAX_GPS_ACCURACY_METERS,
    shifts: [1, 2, 3, 4].map((n) => ({
      number: n,
      clockIn: s[`attendance_shift${n}_clock_in_time`] || (n === 1 ? '08:00' : n === 2 ? '17:00' : '19:00'),
      clockOut: s[`attendance_shift${n}_clock_out_time`] || (n === 1 ? '16:00' : n === 2 ? '00:00' : n === 3 ? '02:00' : '18:00'),
    })),
    shiftWindowBeforeMinutes:
      s.attendance_shift_window_before_minutes !== null && s.attendance_shift_window_before_minutes !== undefined
        ? Math.max(0, Math.min(720, Number(s.attendance_shift_window_before_minutes)))
        : 60,
    shiftWindowAfterMinutes:
      s.attendance_shift_window_after_minutes !== null && s.attendance_shift_window_after_minutes !== undefined
        ? Math.max(0, Math.min(720, Number(s.attendance_shift_window_after_minutes)))
        : 60,
  };
}

function getShiftSchedule(config: Awaited<ReturnType<typeof getAttendanceConfig>>, shiftNumber: unknown) {
  const n = Number(shiftNumber);
  return config.shifts.find((shift) => shift.number === n) || null;
}

function inAttendanceWindow(nowMinutes: number, targetMinutes: number, before: number, after: number): boolean {
  const delta = ((nowMinutes - targetMinutes + 720) % 1440) - 720;
  return delta >= -before && delta <= after;
}

async function verifyUserFaceAndGps(
  userId: string,
  req: Request,
  config: Awaited<ReturnType<typeof getAttendanceConfig>>
) {
  const body = req.body || {};
  const clientIp = extractClientIp(req);
  const isNetworkAllowed = isIpAllowedByConfig(clientIp, config.allowedIps);

  // 0. Network / Cafe WiFi Verification (blocks off-site Fake GPS immediately)
  if (config.requireCafeWifi && !isNetworkAllowed) {
    throw {
      statusCode: 403,
      message: `Akses presensi ditolak (${clientIp || 'IP tidak dikenal'}). Anda wajib terhubung ke WiFi resmi kafe untuk melakukan absensi.`,
    };
  }

  // 1. Verify User Registered Face
  const userRes = await pool.query(
    `SELECT id, face_descriptor FROM users WHERE id = $1`,
    [userId]
  );
  const storedRaw = userRes.rows[0]?.face_descriptor;
  let storedDescriptor: number[] | null = null;
  try {
    storedDescriptor = parseDescriptor(typeof storedRaw === 'string' ? JSON.parse(storedRaw) : storedRaw);
  } catch {
    // Treat corrupted biometric data as an enrollment problem, not an API crash.
    storedDescriptor = null;
  }

  if (!storedDescriptor) {
    throw {
      statusCode: 400,
      message: 'Wajah Anda belum didaftarkan. Minta Owner melakukan scan wajah di menu Karyawan terlebih dahulu.',
    };
  }

  const liveDescriptor = parseDescriptor(body?.faceDescriptor);
  if (!liveDescriptor) {
    throw {
      statusCode: 400,
      message: 'Wajah belum terdeteksi kamera. Pastikan wajah berada di bingkai kamera lalu coba lagi.',
    };
  }

  const rawFaceScore = euclideanDistance(liveDescriptor, storedDescriptor);
  const faceScore = Number(rawFaceScore.toFixed(3));
  const faceSimilarityPct = toFaceSimilarityPct(rawFaceScore);
  if (faceSimilarityPct < config.minFaceMatchPct) {
    throw {
      statusCode: 403,
      message: `Akurasi kecocokan wajah (${faceSimilarityPct}%) belum mencapai batas minimal ${config.minFaceMatchPct}%. Pastikan pencahayaan cukup & wajah menghadap kamera.`,
    };
  }

  // 2. Verify GPS Location, Radius & Anti-Fake GPS Heuristics
  const lat = Number(body?.latitude);
  const lng = Number(body?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw {
      statusCode: 400,
      message: 'Koordinat GPS tidak valid. Aktifkan izin lokasi browser lalu segarkan GPS.',
    };
  }

  const rawAccuracy = body?.gpsAccuracy !== undefined && body?.gpsAccuracy !== null ? Number(body.gpsAccuracy) : null;
  const gpsAccuracy = rawAccuracy !== null && Number.isFinite(rawAccuracy) ? Number(rawAccuracy.toFixed(2)) : null;

  if (gpsAccuracy !== null && gpsAccuracy <= 0) {
    throw {
      statusCode: 403,
      message: 'Data akurasi GPS tidak valid (0 m). Nonaktifkan aplikasi Fake GPS atau lokasi palsu lalu coba lagi.',
    };
  }

  if (gpsAccuracy !== null && gpsAccuracy > config.maxGpsAccuracyMeters) {
    throw {
      statusCode: 403,
      message: `Akurasi lokasi GPS terlalu rendah (±${Math.round(gpsAccuracy)} m, batas maksimal ±${config.maxGpsAccuracyMeters} m). Pastikan GPS HP aktif & akurat lalu klik Segarkan GPS.`,
    };
  }

  // Detect impossible teleportation if frontend sends a previous GPS sample
  const prevSample = body?.prevGpsSample;
  if (prevSample && Number.isFinite(Number(prevSample.lat)) && Number.isFinite(Number(prevSample.lng))) {
    const dtMs = Number(body?.gpsTimestamp || Date.now()) - Number(prevSample.timestamp || 0);
    const dtSec = dtMs / 1000;
    if (dtSec >= 0.5 && dtSec <= 60) {
      const jumpDist = calculateDistanceMeters(Number(prevSample.lat), Number(prevSample.lng), lat, lng);
      if (jumpDist > 300 && jumpDist / dtSec > 25) {
        throw {
          statusCode: 403,
          message: `Terdeteksi lonjakan koordinat GPS tidak wajar (${Math.round(jumpDist)}m dalam ${Math.round(dtSec)} detik). Matikan Fake GPS terlebih dahulu.`,
        };
      }
    }
  }

  const anomalyFlags: string[] = [];
  if (gpsAccuracy !== null && gpsAccuracy < 3) {
    anomalyFlags.push(`Akurasi terlalu sempurna (${gpsAccuracy}m, indikasi Mock GPS)`);
  }
  if (
    gpsAccuracy !== null &&
    gpsAccuracy < 4 &&
    (body?.gpsAltitude === null || body?.gpsAltitude === undefined) &&
    (body?.gpsSpeed === null || body?.gpsSpeed === undefined)
  ) {
    anomalyFlags.push('Sensor ketinggian & kecepatan kosong pada presisi tinggi');
  }

  // Detect identical static coordinates pinned across previous records (high precision pin signature)
  const dupCoordRes = await pool.query(
    `SELECT COUNT(*)::int as cnt
     FROM employee_attendances
     WHERE work_date >= CURRENT_DATE - INTERVAL '7 days'
       AND (
         (clock_in_lat = $1 AND clock_in_lng = $2)
         OR (clock_out_lat = $1 AND clock_out_lng = $2)
       )`,
    [Number(lat.toFixed(7)), Number(lng.toFixed(7))]
  );
  if (Number(dupCoordRes.rows[0]?.cnt || 0) >= 2) {
    anomalyFlags.push('Koordinat GPS identik persis berulang (indikasi pin statis Fake GPS)');
  }

  const distanceMeters = Number(calculateDistanceMeters(lat, lng, config.lat, config.lng).toFixed(2));
  const isWithinRadius = distanceMeters <= config.radiusMeters;

  if (!isWithinRadius) {
    throw {
      statusCode: 403,
      message: `Anda berada di luar radius lokasi kafe (${Math.round(distanceMeters)} m dari lokasi, batas ${config.radiusMeters} m).`,
    };
  }

  return {
    lat,
    lng,
    distanceMeters,
    isWithinRadius,
    faceScore,
    clientIp,
    gpsAccuracy,
    isGpsSuspicious: anomalyFlags.length > 0,
    gpsAnomalyNotes: anomalyFlags.length > 0 ? anomalyFlags.join('; ') : null,
  };
}

// 1. CLOCK IN (Absen Masuk - Camera Face Verification + GPS + Schedule Tolerance)
export async function clockIn(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Autentikasi diperlukan.' });
      return;
    }

    const { notes, photoBase64, shiftNumber } = req.body || {};
    const { workDate, hour, minute } = getJakartaNowParts();

    const existing = await pool.query(
      `SELECT *
       FROM employee_attendances
       WHERE user_id = $1
         AND (work_date = $2::date OR (clock_out IS NULL AND clock_in >= NOW() - INTERVAL '20 hours'))
       ORDER BY (clock_out IS NULL) DESC, clock_in DESC
       LIMIT 1`,
      [userId, workDate]
    );

    if (existing.rows.length > 0) {
      res.status(400).json({
        success: false,
        message: 'Anda sudah melakukan absen masuk hari ini.',
        data: existing.rows[0],
      });
      return;
    }

    const config = await getAttendanceConfig();
    const selectedShift = getShiftSchedule(config, shiftNumber);
    if (!selectedShift) {
      res.status(400).json({ success: false, message: 'Pilih salah satu dari 4 shift sebelum absen masuk.' });
      return;
    }
    const scheduleInMinutes = parseTimeToMinutes(selectedShift.clockIn, 8 * 60);
    if (!inAttendanceWindow(hour * 60 + minute, scheduleInMinutes, config.shiftWindowBeforeMinutes, config.shiftWindowAfterMinutes)) {
      res.status(400).json({ success: false, message: `Absen masuk Shift ${selectedShift.number} hanya dapat dilakukan ${config.shiftWindowBeforeMinutes} menit sebelum sampai ${config.shiftWindowAfterMinutes} menit sesudah jam ${selectedShift.clockIn}.` });
      return;
    }
    const verified = await verifyUserFaceAndGps(userId, req, config);
    const photoUrl = await saveAttendancePhoto(photoBase64, `in_${userId}`);
    if (!photoUrl) {
      res.status(400).json({ success: false, message: 'Foto wajah kamera wajib diambil saat absen masuk.' });
      return;
    }

    const nowMinutes = hour * 60 + minute;
    const deadlineMinutes = scheduleInMinutes + config.lateToleranceMinutes;

    const isLate = nowMinutes > deadlineMinutes;
    const status = isLate ? 'LATE' : 'PRESENT';
    const lateMinutes = isLate ? Math.max(1, nowMinutes - scheduleInMinutes) : 0;

    const result = await pool.query(
      `INSERT INTO employee_attendances (
        user_id, work_date, clock_in, status, late_minutes, notes, shift_number, scheduled_clock_in_time, scheduled_clock_out_time,
        clock_in_photo, clock_in_lat, clock_in_lng,
        clock_in_distance_meters, clock_in_within_radius, face_match_score,
        clock_in_ip, clock_in_gps_accuracy, is_gps_suspicious, gps_anomaly_notes
      )
      VALUES ($1, $2::date, CURRENT_TIMESTAMP, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
      RETURNING *`,
      [
        userId,
        workDate,
        status,
        lateMinutes,
        notes?.trim() || null,
        selectedShift.number,
        selectedShift.clockIn,
        selectedShift.clockOut,
        photoUrl,
        verified.lat,
        verified.lng,
        verified.distanceMeters,
        verified.isWithinRadius,
        verified.faceScore,
        verified.clientIp || null,
        verified.gpsAccuracy,
        verified.isGpsSuspicious,
        verified.gpsAnomalyNotes,
      ]
    );

    res.status(201).json({
      success: true,
      message: isLate
        ? `Absen masuk tercatat (Terlambat ${lateMinutes} menit).`
        : 'Absen masuk berhasil dicatat (Tepat Waktu).',
      data: result.rows[0],
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    if (err?.code === '23505') {
      res.status(400).json({
        success: false,
        message: 'Anda sudah melakukan absen masuk hari ini.',
      });
      return;
    }
    next(err);
  }
}

// 2. CLOCK OUT (Absen Pulang - Camera Face Verification + GPS)
export async function clockOut(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ success: false, message: 'Autentikasi diperlukan.' });
      return;
    }

    const { photoBase64, notes } = req.body || {};
    const { workDate } = getJakartaNowParts();

    const existing = await pool.query(
      `SELECT *
       FROM employee_attendances
       WHERE user_id = $1
         AND (work_date = $2::date OR (clock_out IS NULL AND clock_in >= NOW() - INTERVAL '20 hours'))
       ORDER BY (clock_out IS NULL) DESC, clock_in DESC
       LIMIT 1`,
      [userId, workDate]
    );

    if (existing.rows.length === 0) {
      res.status(400).json({
        success: false,
        message: 'Anda belum melakukan absen masuk hari ini.',
      });
      return;
    }

    if (existing.rows[0].clock_out) {
      res.status(400).json({
        success: false,
        message: 'Anda sudah melakukan absen pulang hari ini.',
        data: existing.rows[0],
      });
      return;
    }

    const config = await getAttendanceConfig();
    const selectedShift = getShiftSchedule(config, existing.rows[0].shift_number);
    if (!selectedShift) {
      res.status(400).json({ success: false, message: 'Jadwal shift pada absensi masuk tidak ditemukan.' });
      return;
    }
    const { hour, minute } = getJakartaNowParts();
    const endMinutes = parseTimeToMinutes(selectedShift.clockOut, 17 * 60);
    const startMinutes = parseTimeToMinutes(selectedShift.clockIn, 8 * 60);
    const relativeNow = hour * 60 + minute < startMinutes ? hour * 60 + minute + 1440 : hour * 60 + minute;
    const relativeEnd = endMinutes <= startMinutes ? endMinutes + 1440 : endMinutes;
    if (relativeNow < relativeEnd - config.shiftWindowBeforeMinutes || relativeNow > relativeEnd + config.shiftWindowAfterMinutes) {
      res.status(400).json({ success: false, message: `Absen pulang Shift ${selectedShift.number} hanya dapat dilakukan sekitar jam ${selectedShift.clockOut} (±${Math.max(config.shiftWindowBeforeMinutes, config.shiftWindowAfterMinutes)} menit).` });
      return;
    }
    const verified = await verifyUserFaceAndGps(userId, req, config);
    const photoUrl = await saveAttendancePhoto(photoBase64, `out_${userId}`);
    if (!photoUrl) {
      res.status(400).json({ success: false, message: 'Foto wajah kamera wajib diambil saat absen pulang.' });
      return;
    }

    const clockInTime = new Date(existing.rows[0].clock_in).getTime();
    const nowTime = Date.now();
    const totalHours = Math.max(0, Number(((nowTime - clockInTime) / (1000 * 60 * 60)).toFixed(2)));

    const mergedNotes = notes?.trim()
      ? [existing.rows[0].notes, `Pulang: ${notes.trim()}`].filter(Boolean).join(' | ')
      : existing.rows[0].notes;

    const mergedSuspicious = Boolean(existing.rows[0].is_gps_suspicious) || verified.isGpsSuspicious;
    const mergedAnomalyNotes = verified.gpsAnomalyNotes
      ? [existing.rows[0].gps_anomaly_notes, `Pulang: ${verified.gpsAnomalyNotes}`].filter(Boolean).join(' | ')
      : existing.rows[0].gps_anomaly_notes;

    const result = await pool.query(
      `UPDATE employee_attendances
       SET clock_out = CURRENT_TIMESTAMP,
           total_hours = $1,
           clock_out_photo = $2,
           clock_out_lat = $3,
           clock_out_lng = $4,
           clock_out_distance_meters = $5,
           clock_out_within_radius = $6,
           clock_out_face_match_score = $7,
           notes = $8,
           clock_out_ip = $9,
           clock_out_gps_accuracy = $10,
           is_gps_suspicious = $11,
           gps_anomaly_notes = $12
       WHERE id = $13
       RETURNING *`,
      [
        totalHours,
        photoUrl,
        verified.lat,
        verified.lng,
        verified.distanceMeters,
        verified.isWithinRadius,
        verified.faceScore,
        mergedNotes,
        verified.clientIp || null,
        verified.gpsAccuracy,
        mergedSuspicious,
        mergedAnomalyNotes,
        existing.rows[0].id,
      ]
    );

    res.json({
      success: true,
      message: `Absen pulang berhasil dicatat. Total jam kerja hari ini: ${totalHours} jam.`,
      data: result.rows[0],
    });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
}

// 3. GET TODAY STATUS, USER FACE PROFILE, SCHEDULE & PERSONAL HISTORY
export async function getTodayStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.id;
    const { workDate } = getJakartaNowParts();

    const [todayRes, userRes, historyRes, config] = await Promise.all([
      pool.query(
        `SELECT *
         FROM employee_attendances
         WHERE user_id = $1
           AND (work_date = $2::date OR (clock_out IS NULL AND clock_in >= NOW() - INTERVAL '20 hours'))
         ORDER BY (clock_out IS NULL) DESC, clock_in DESC
         LIMIT 1`,
        [userId, workDate]
      ),
      pool.query(
        `SELECT id, name, username, role, face_descriptor, face_photo_url FROM users WHERE id = $1`,
        [userId]
      ),
      pool.query(
        `SELECT * FROM employee_attendances WHERE user_id = $1 ORDER BY work_date DESC LIMIT 14`,
        [userId]
      ),
      getAttendanceConfig(),
    ]);

    const userRow = userRes.rows[0];
    const parsedDescriptor = userRow?.face_descriptor
      ? parseDescriptor(
          typeof userRow.face_descriptor === 'string'
            ? JSON.parse(userRow.face_descriptor)
            : userRow.face_descriptor
        )
      : null;

    const clientIp = extractClientIp(req);
    const isNetworkAllowed = !config.requireCafeWifi || isIpAllowedByConfig(clientIp, config.allowedIps);

    res.json({
      success: true,
      data: todayRes.rows[0] || null,
      meta: {
        workDate,
        config: {
          storeName: config.storeName,
          lat: config.lat,
          lng: config.lng,
          radiusMeters: config.radiusMeters,
          clockInTime: config.clockInTime,
          clockOutTime: config.clockOutTime,
          lateToleranceMinutes: config.lateToleranceMinutes,
          shifts: config.shifts,
          shiftWindowBeforeMinutes: config.shiftWindowBeforeMinutes,
          shiftWindowAfterMinutes: config.shiftWindowAfterMinutes,
          requireCafeWifi: config.requireCafeWifi,
          minFaceMatchPct: config.minFaceMatchPct,
          maxGpsAccuracyMeters: config.maxGpsAccuracyMeters,
        },
        networkCheck: {
          clientIp,
          isAllowed: isNetworkAllowed,
          requireCafeWifi: config.requireCafeWifi,
        },
        hasFace: Boolean(parsedDescriptor),
        facePhotoUrl: userRow?.face_photo_url || null,
        faceDescriptor: parsedDescriptor,
        myRecent: historyRes.rows,
      },
    });
  } catch (err) {
    next(err);
  }
}

// 4. GET ATTENDANCE REPORT (Owner / Manager with Employee, Date Range, Status, Role Filters)
export async function getAttendanceList(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { startDate, endDate, userId, status, role, shiftNumber } = req.query;
    const { workDate } = getJakartaNowParts();

    const conditions: string[] = [];
    const params: any[] = [];

    if (startDate && endDate) {
      conditions.push(`ea.work_date BETWEEN $${params.length + 1}::date AND $${params.length + 2}::date`);
      params.push(String(startDate), String(endDate));
    } else if (startDate) {
      conditions.push(`ea.work_date >= $${params.length + 1}::date`);
      params.push(String(startDate));
    } else if (endDate) {
      conditions.push(`ea.work_date <= $${params.length + 1}::date`);
      params.push(String(endDate));
    } else {
      conditions.push(`ea.work_date = $${params.length + 1}::date`);
      params.push(workDate);
    }

    if (userId && userId !== 'ALL') {
      conditions.push(`ea.user_id = $${params.length + 1}::uuid`);
      params.push(String(userId));
    }

    if (status && status !== 'ALL') {
      conditions.push(`ea.status = $${params.length + 1}`);
      params.push(String(status));
    }
    if (shiftNumber && shiftNumber !== 'ALL' && ['1', '2', '3'].includes(String(shiftNumber))) {
      conditions.push(`ea.shift_number = $${params.length + 1}`);
      params.push(Number(shiftNumber));
    }

    if (role && role !== 'ALL') {
      conditions.push(`u.role = $${params.length + 1}`);
      params.push(String(role));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT ea.*,
              u.name as employee_name,
              u.username as employee_username,
              u.role as employee_role,
              u.face_photo_url as registered_face_url
       FROM employee_attendances ea
       JOIN users u ON ea.user_id = u.id
       ${whereClause}
       ORDER BY ea.work_date DESC, ea.clock_in DESC`,
      params
    );

    const rows = result.rows.map((r) => ({
      ...r,
      total_hours: r.total_hours !== null && r.total_hours !== undefined ? Number(r.total_hours) : null,
      clock_in_distance_meters:
        r.clock_in_distance_meters !== null && r.clock_in_distance_meters !== undefined
          ? Number(r.clock_in_distance_meters)
          : null,
      clock_out_distance_meters:
        r.clock_out_distance_meters !== null && r.clock_out_distance_meters !== undefined
          ? Number(r.clock_out_distance_meters)
          : null,
      late_minutes: Number(r.late_minutes || 0),
    }));

    const presentCount = rows.filter((r) => r.status === 'PRESENT').length;
    const lateCount = rows.filter((r) => r.status === 'LATE').length;
    const completedRows = rows.filter((r) => r.clock_out && r.total_hours !== null);
    const avgHours =
      completedRows.length > 0
        ? Number(
            (
              completedRows.reduce((s, r) => s + Number(r.total_hours || 0), 0) / completedRows.length
            ).toFixed(2)
          )
        : 0;

    res.json({
      success: true,
      data: rows,
      meta: {
        total: rows.length,
        presentCount,
        lateCount,
        completedCount: completedRows.length,
        avgHours,
      },
    });
  } catch (err) {
    next(err);
  }
}
