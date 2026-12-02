@echo off
setlocal EnableDelayedExpansion
title Membuka Akses Firewall RUANG TEMU POS

net session >nul 2>&1
if %errorLevel% neq 0 (
    echo [INFO] Membutuhkan hak akses Administrator...
    echo Silakan klik Yes pada jendela konfirmasi User Account Control (UAC).
    powershell -Command "Start-Process cmd -ArgumentList '/c \"\"%~f0\"\"' -Verb RunAs"
    exit /b
)

echo ====================================================================
echo  MEMBUKA AKSES PORT WINDOWS FIREWALL UNTUK RUANG TEMU POS
echo ====================================================================
echo.

netsh advfirewall firewall delete rule name="Ruang Temu POS Frontend (Port 3000)" >nul 2>&1
netsh advfirewall firewall delete rule name="Ruang Temu Backend API (Port 5000)" >nul 2>&1

echo [1/2] Membuka Port 3000 (Frontend POS)...
netsh advfirewall firewall add rule name="Ruang Temu POS Frontend (Port 3000)" dir=in action=allow protocol=TCP localport=3000 profile=any

echo [2/2] Membuka Port 5000 (Backend API)...
netsh advfirewall firewall add rule name="Ruang Temu Backend API (Port 5000)" dir=in action=allow protocol=TCP localport=5000 profile=any

echo.
echo ====================================================================
echo  FIREWALL BERHASIL DIIZINKAN
echo ====================================================================
echo.
echo Alamat akses untuk Tablet / HP:
echo  1. Melalui Wi-Fi Cafe / Rumah:
echo     http://192.168.0.192:3000
echo.
echo  2. Melalui VirtualBox / Emulator:
echo     http://192.168.56.1:3000
echo.
echo  3. Melalui Windows Mobile Hotspot:
echo     http://192.168.137.1:3000
echo.
echo ====================================================================
echo Selesai. Tekan tombol apa saja untuk keluar.
pause >nul
