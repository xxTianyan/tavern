@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo.> data\stop
if exist data\server.pid (
  set /p PID=<data\server.pid
  call taskkill /pid %%PID%% /f >nul 2>&1
)
echo 一梦已停止。重新启动：运行 windows\start.bat，或者注销后重新登录。
pause
