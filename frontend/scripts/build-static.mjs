import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');
const outDir = path.join(frontendDir, 'out');
const androidAssetsWebDir = path.resolve(frontendDir, '..', 'android-gateway', 'app', 'src', 'main', 'assets', 'web');

console.log('[APK Static Export] Membersihkan hasil export sebelumnya...');
fs.rmSync(outDir, { recursive: true, force: true });

console.log('[APK Static Export] Menjalankan Next.js static export build...');
execSync('npx next build', {
  cwd: frontendDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    NEXT_STATIC_EXPORT: '1',
  },
});

if (!fs.existsSync(outDir)) {
  throw new Error(`Output export tidak ditemukan di ${outDir}`);
}

console.log(`[APK Static Export] Menyalin bundle static ke ${androidAssetsWebDir}...`);
fs.rmSync(androidAssetsWebDir, { recursive: true, force: true });
fs.mkdirSync(androidAssetsWebDir, { recursive: true });
fs.cpSync(outDir, androidAssetsWebDir, { recursive: true });

console.log('[APK Static Export] Selesai! Bundle UI siap dibuild ke APK.');
