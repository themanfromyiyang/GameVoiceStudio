@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
 echo Please install Node.js 24 or later from nodejs.org.
 pause
 exit /b 1
)
node.exe launcher.cjs
if errorlevel 1 pause

