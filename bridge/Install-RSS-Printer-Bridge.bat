@echo off
setlocal
cd /d "%~dp0"
echo RSS Office Printer Bridge setup
echo Rise Specialised Services
echo Rev 11
echo.
set "NODE_EXE="
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE (
  where node >nul 2>nul
  if not errorlevel 1 for /f "delims=" %%I in ('where node') do if not defined NODE_EXE set "NODE_EXE=%%I"
)
if not defined NODE_EXE (
  echo Node.js was not found. Install Node.js LTS, then run Install-RSS-Printer-Bridge.bat again.
  echo.
  echo Press any key to close...
  pause >nul
  exit /b 1
)
if not exist "%~dp0install.js" (
  echo install.js is missing from this folder. Unzip the whole download, then run this file again.
  echo.
  echo Press any key to close...
  pause >nul
  exit /b 1
)
if not exist "%~dp0bridge.js" (
  echo bridge.js is missing from this folder. Unzip the whole download, then run this file again.
  echo.
  echo Press any key to close...
  pause >nul
  exit /b 1
)
if not exist "%~dp0bridge-config.json" (
  echo bridge-config.json is missing from this folder. Download Office Printer Bridge again, then unzip that new file.
  echo.
  echo Press any key to close...
  pause >nul
  exit /b 1
)
"%NODE_EXE%" "%~dp0install.js"
set "ERR=%ERRORLEVEL%"
echo.
if not "%ERR%"=="0" echo Setup did not finish. The error is printed above.
echo Press any key to close...
pause >nul
exit /b %ERR%
