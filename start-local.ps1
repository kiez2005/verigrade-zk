$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "=== [1/4] Khoi dong Hardhat Local Blockchain (port 8545) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\contracts'; npx hardhat node"

Write-Host "Cho Hardhat node san sang..." -ForegroundColor Yellow
Start-Sleep -Seconds 4

Write-Host "=== [2/4] Deploy Smart Contracts & Seed du lieu demo ===" -ForegroundColor Cyan
Set-Location "$root\contracts"
npm run deploy:local

Write-Host "=== [3/4] Khoi dong Backend Relayer & Privacy DB (port 4000) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; npm run dev"
Start-Sleep -Seconds 2

Write-Host "=== [4/4] Khoi dong Web DApp Frontend (port 5173) ===" -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\frontend'; npm run dev"

Write-Host "`nHe thong VeriGrade ZK da san sang! Mo trinh duyet tai: http://localhost:5173" -ForegroundColor Green
