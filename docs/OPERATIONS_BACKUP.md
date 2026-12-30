# Backup dan Restore Database

Backup wajib dilakukan sebelum deployment, migration, seed, atau perubahan schema besar.

## Backup Windows / lokal

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\db\backup-postgres.ps1
```

Script membaca `backend/.env`, membuat file PostgreSQL custom dump, dan menghapus backup yang lebih lama dari 30 hari. Secret tidak ditulis ke output.

## Restore

Restore menimpa data target dan hanya berjalan jika dikonfirmasi secara eksplisit:

```powershell
powershell -ExecutionPolicy Bypass -File .\tools\db\restore-postgres.ps1 -BackupFile .\tools\db\backups\ruang_temu_YYYYMMDD_HHMMSS.dump -ConfirmRestore
```

Lakukan restore terlebih dahulu ke database uji dan validasi aplikasi sebelum memulihkan database production.
