# 一梦 first-time setup on Windows. Run from the repository folder:
#   powershell -ExecutionPolicy Bypass -File windows\setup.ps1
# Installs packages, builds the app and opens the port in the firewall. Tavern itself is started by
# hand with windows\start.bat.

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

# Started by hand only: remove the logon task an earlier version of this script created, and stop
# the copy it was running in the background.
$taskName = 'Yimeng (Tavern)'
if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Host '已取消开机自动启动'
}
$hidden = Get-CimInstance Win32_Process -Filter "Name = 'cmd.exe'" | Where-Object { $_.CommandLine -like '*windows\start.bat*' }
if ($hidden) {
  New-Item -ItemType File -Force -Path "$root\data\stop" | Out-Null
  if (Test-Path "$root\data\server.pid") {
    Get-Process -Id (Get-Content "$root\data\server.pid") -ErrorAction SilentlyContinue |
      Where-Object { $_.ProcessName -eq 'node' } | Stop-Process -Force
  }
  $hidden | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Remove-Item "$root\data\stop" -ErrorAction SilentlyContinue
  Write-Host '已停止后台运行的一梦'
}

$ips = Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object -ExpandProperty IPAddress
Write-Host ''
Write-Host '安装完成。' -ForegroundColor Green
Write-Host '使用时：先打开 KoboldCpp（9B 用端口 5001，27B 用 5002，在一梦的设置里登记），再双击 windows\start.bat 启动一梦；关掉那个窗口就停止。'
Write-Host '启动后用 iPhone 的 Safari 打开：'
foreach ($ip in $ips) { Write-Host "  http://${ip}:$port" -ForegroundColor Green }
Write-Host '第一次打开时设置访问密码，然后点"分享 → 添加到主屏幕"。'
