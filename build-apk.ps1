# Ruang Temu — Skrip Build Otomatis APK Offline-First Release Android
# Jalankan dari root repo: powershell -ExecutionPolicy Bypass -File build-apk.ps1

$ErrorActionPreference = "Stop"

Write-Host "[1/4] Mengekspor UI Frontend Next.js (Static Export Offline Bundle)..." -ForegroundColor Cyan
Push-Location "$PSScriptRoot\frontend"
npm run build:apk
$npmExit = $LASTEXITCODE
Pop-Location
if ($npmExit -ne 0) {
    throw "Static export build:apk gagal dengan exit code $npmExit"
}

Write-Host "[2/4] Mencari Gradle untuk kompilasi Android..." -ForegroundColor Cyan
$gradleCmd = Get-Command gradle -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $gradleCmd) {
    $distGradle = Get-ChildItem -Recurse -Filter "gradle.bat" "$env:USERPROFILE\.gradle\wrapper\dists" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match "gradle-8\." } |
        Select-Object -First 1 -ExpandProperty FullName
    if (-not $distGradle) {
        $distGradle = Get-ChildItem -Recurse -Filter "gradle.bat" "$env:USERPROFILE\.gradle\wrapper\dists" -ErrorAction SilentlyContinue |
            Select-Object -First 1 -ExpandProperty FullName
    }
    $gradleCmd = $distGradle
}
if (-not $gradleCmd) {
    throw "Gradle tidak ditemukan. Buka folder android-gateway/ dengan Android Studio untuk build APK."
}
Write-Host "Menggunakan Gradle: $gradleCmd"

Write-Host "[3/4] Kompilasi Release APK Android (assembleRelease)..." -ForegroundColor Cyan
Push-Location "$PSScriptRoot\android-gateway"
& $gradleCmd assembleRelease
if ($LASTEXITCODE -ne 0) {
    Pop-Location
    throw "Gradle assembleRelease gagal dengan exit code $LASTEXITCODE"
}
Pop-Location

$apkSource = "$PSScriptRoot\android-gateway\app\build\outputs\apk\release\app-release.apk"
if (-not (Test-Path $apkSource)) {
    throw "Release APK tidak ditemukan di $apkSource"
}
$apkTarget = "$PSScriptRoot\RuangTemu-POS.apk"
Copy-Item $apkSource $apkTarget -Force

Write-Host "[4/4] Memverifikasi tanda tangan digital v1/v2/v3 APK..." -ForegroundColor Cyan
$apksigner = Get-ChildItem -Recurse -Filter "apksigner.bat" "D:\Android\Sdk\build-tools" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName
if ($apksigner) {
    & $apksigner verify --verbose $apkTarget
    if ($LASTEXITCODE -ne 0) {
        throw "Verifikasi tanda tangan APK gagal!"
    }
}

Write-Host ""
Write-Host "BERHASIL! File Release APK siap install tersedia di:" -ForegroundColor Green
Write-Host "  $apkTarget" -ForegroundColor Yellow
