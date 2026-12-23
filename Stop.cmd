@echo off
chcp 65001 >nul
cd /d "%~dp0"
node.exe launcher.cjs --stop
if errorlevel 1 pause

