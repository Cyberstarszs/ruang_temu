import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

/**
 * Validates a base64 image data URL against allowed MIME types and magic bytes,
 * then writes it safely to the target upload directory.
 */
export async function saveValidatedBase64Image(opts: {
  dataUrl: string;
  targetSubdir: 'products' | 'receipts' | 'faces' | 'attendances';
  prefix: string;
  allowGif?: boolean;
  maxBytes?: number;
}): Promise<{ url: string; filename: string; size: number }> {
  const { dataUrl, targetSubdir, prefix, allowGif = false, maxBytes = 5 * 1024 * 1024 } = opts;

  const matches = dataUrl.trim().match(/^data:([A-Za-z0-9.+\-\/]+);base64,(.+)$/);
  if (!matches || matches.length !== 3) {
    throw { statusCode: 400, message: 'Format data URL gambar tidak valid.' };
  }

  const mimeType = matches[1].toLowerCase();
  const ext = MIME_TO_EXT[mimeType];
  if (!ext || (!allowGif && ext === '.gif')) {
    throw {
      statusCode: 400,
      message: allowGif
        ? 'Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau GIF.'
        : 'Format gambar tidak didukung. Gunakan JPG, PNG, atau WebP.',
    };
  }

  const buffer = Buffer.from(matches[2], 'base64');
  if (buffer.length === 0) {
    throw { statusCode: 400, message: 'Data gambar kosong.' };
  }
  if (buffer.length > maxBytes) {
    throw { statusCode: 400, message: 'Ukuran file gambar melebihi batas 5MB.' };
  }

  const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isGif = allowGif && buffer.length >= 6 && buffer.subarray(0, 4).toString('ascii') === 'GIF8';
  const isWebp =
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (!isJpeg && !isPng && !isGif && !isWebp) {
    throw { statusCode: 400, message: 'Isi file bukan gambar yang valid.' };
  }

  const dir = path.resolve(__dirname, '../..', 'uploads', targetSubdir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `${safePrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const targetPath = path.join(dir, filename);

  await fs.promises.writeFile(targetPath, buffer);
  return {
    url: `/uploads/${targetSubdir}/${filename}`,
    filename,
    size: buffer.length,
  };
}
