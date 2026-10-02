@echo off
rem Runs Tavern in this window; closing the window stops it. If the server exits on its own
rem (a crash, or update.bat restarting it), it starts again after a few seconds.
chcp 65001 >nul
title 一梦
cd /d "%~dp0.."
if exist data\stop del data\stop
echo 一梦正在运行。关掉这个窗口就停止。
echo.
:loop
node server/main.ts
if exist data\stop goto end
echo.
echo 一梦停止了，3 秒后重新启动……
ping -n 4 127.0.0.1 >nul
goto loop
:end
del data\stop
