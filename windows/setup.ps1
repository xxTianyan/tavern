# 一梦 first-time setup on Windows. Run from the repository folder:
#   powershell -ExecutionPolicy Bypass -File windows\setup.ps1
# Installs packages, builds the app, opens the port in the firewall, and starts Tavern now and at
# every logon (no console window).

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

# The firewall rule needs administrator rights; ask once and rerun elevated.
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Start-Process powershell -Verb RunAs -ArgumentList "-NoExit -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  exit
}

Set-Location $root
Write-Host '一梦：开始安装' -ForegroundColor Cyan

# Node.js 24 or newer.
try { $nodeVersion = (node --version) } catch { $nodeVersion = $null }
if (-not $nodeVersion -or [int]($nodeVersion.TrimStart('v').Split('.')[0]) -lt 24) {
  Write-Host '需要 Node.js 24 或更新版本：https://nodejs.org 下载 LTS 版安装后，重新运行这个脚本。' -ForegroundColor Red
  exit 1
}

Write-Host '安装依赖……'
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install 失败' }
Write-Host '打包前端……'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'npm run build 失败' }

# Settings for this machine: KoboldCpp on the same computer.
New-Item -ItemType Directory -Force -Path "$root\data" | Out-Null
$configPath = "$root\data\config.json"
if (-not (Test-Path $configPath)) {
  Copy-Item "$root\config.example.json" $configPath
  Write-Host '已创建 data\config.json（模型地址 http://127.0.0.1:5001，端口 8000）'
}
$port = (Get-Content $configPath -Raw | ConvertFrom-Json).port
if (-not $port) { $port = 8000 }

# Let phones on the home network reach the port.
$ruleName = 'Yimeng (Tavern)'
Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Any | Out-Null
Write-Host "已在防火墙放行端口 $port"

# Start at logon, without a window.
$taskName = 'Yimeng (Tavern)'
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$root\windows\start-hidden.vbs`"" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit 0
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -User $user -RunLevel Limited -Force | Out-Null
Write-Host '已设置开机登录后自动启动'

# Start now (restart if already running).
if (Test-Path "$root\data\server.pid") {
  $old = Get-Content "$root\data\server.pid"
  Stop-Process -Id $old -Force -ErrorAction SilentlyContinue
}
$running = Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe'" | Where-Object { $_.CommandLine -like '*windows\start.bat*' }
if (-not $running) { Start-ScheduledTask -TaskName $taskName }
Start-Sleep -Seconds 3

$ips = Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object -ExpandProperty IPAddress
Write-Host ''
Write-Host '安装完成。用 iPhone 的 Safari 打开：' -ForegroundColor Green
foreach ($ip in $ips) { Write-Host "  http://${ip}:$port" -ForegroundColor Green }
Write-Host '第一次打开时设置访问密码，然后点"分享 → 添加到主屏幕"。'
Write-Host '记得让 KoboldCpp 也在这台电脑上运行（端口 5001）。'
