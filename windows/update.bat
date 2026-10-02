@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo 正在获取新版本……
git pull || goto fail
call npm install || goto fail
call npm run build || goto fail
rem Stop the running server; the loop in start.bat brings it back with the new code.
if exist data\server.pid (
  set /p PID=<data\server.pid
  call taskkill /pid %%PID%% /f >nul 2>&1
)
echo.
echo 更新完成。手机回到一梦时会自动刷新到新版本。
pause
exit /b 0
:fail
echo.
echo 更新失败，请看上面的错误信息。
pause
exit /b 1
