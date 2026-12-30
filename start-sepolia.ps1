$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path "$root\backend\.env")) {
  Write-Host "Chua tim thay backend\.env! Hay lam theo huong dan trong docs\SEPOLIA_DEPLOY_GUIDE.md truoc." -ForegroundColor Red
  exit 1
}

Write-Host "=== [1/2] Khoi dong Backend Relayer (Ket noi Sepolia Testnet - port 4000) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; npm run dev"
Start-Sleep -Seconds 2

Write-Host "=== [2/2] Khoi dong Web DApp Frontend (port 5173) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\frontend'; npm run dev"

Write-Host "`nVeriGrade ZK (Sepolia Mode) da san sang! Mo trinh duyet tai: http://localhost:5173" -ForegroundColor Green
