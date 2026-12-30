@echo off
setlocal
cd /d "%~dp0"
echo Removing RSS Office Printer Bridge...
echo.
set "NODE_EXE="
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE (
  where node >nul 2>nul
  if not errorlevel 1 for /f "delims=" %%I in ('where node') do if not defined NODE_EXE set "NODE_EXE=%%I"
)
if not defined NODE_EXE (
  echo Node.js was not found. Install Node.js LTS, then run Uninstall-RSS-Printer-Bridge.bat again.
  echo.
  echo Press any key to close...
  pause >nul
  exit /b 1
)
if not exist "%~dp0uninstall.js" (
  echo uninstall.js is missing from this folder. Unzip the whole download, then run this file again.
  echo.
  echo Press any key to close...
  pause >nul
  exit /b 1
)
"%NODE_EXE%" "%~dp0uninstall.js"
set "ERR=%ERRORLEVEL%"
echo.
if not "%ERR%"=="0" echo Uninstall did not finish. The error is printed above.
echo Press any key to close...
pause >nul
exit /b %ERR%
