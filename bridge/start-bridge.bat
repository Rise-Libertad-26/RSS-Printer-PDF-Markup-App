@echo off
setlocal
cd /d "%~dp0"
echo RSS Office Printer Bridge
echo Rise Specialised Services
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed on this PC.
  echo Ask Matt to install Node.js LTS from https://nodejs.org then run this file again.
  echo Press any key to close...
  pause >nul
  exit /b 1
)

if not exist bridge-config.json if not exist config.json (
  echo First-time setup
  echo.
  set /p APPURL=Paste the RSS Print ^& Markup web address: 
  set /p SECRET=Paste the bridge secret: 
  set /p PCNAME=Name for this PC ^(example: Matt's PC^): 
  > config.json echo {
  >> config.json echo   "appUrl": "%APPURL%",
  >> config.json echo   "bridgeSecret": "%SECRET%",
  >> config.json echo   "computerName": "%PCNAME%",
  >> config.json echo   "printerIp": "192.168.0.215"
  >> config.json echo }
  echo Saved config.json
  echo.
)

echo Starting the bridge. Leave this window open while the office is working.
echo.
node bridge.js >> bridge.log 2>&1
echo.
echo The bridge stopped. Read bridge.log in this folder.
echo Press any key to close...
pause >nul
