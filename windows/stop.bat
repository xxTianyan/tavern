@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo.> data\stop
if exist data\server.pid (
  set /p PID=<data\server.pid
  call taskkill /f /fi "IMAGENAME eq node.exe" /pid %%PID%% >nul 2>&1
)
echo 一梦已停止。重新启动：双击 windows\start.bat。
pause
