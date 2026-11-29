@echo off
rem Registers the Recent Tabs Switcher Ctrl+Tab helper for the current user
rem (no admin rights needed) in Chrome, Edge, Brave and Chromium.
rem Run uninstall.cmd to remove it.
setlocal
set NAME=com.recenttabs.switcher
set EXT_ID=mhcmmegbbdnhjlljkppijapjbeemdpal
set DIR=%~dp0
set EXE=%DIR%recent-tabs-host.exe
set MANIFEST=%DIR%%NAME%.json

if not exist "%EXE%" (
  echo recent-tabs-host.exe not found next to this script.
  echo Build it with build.cmd ^(requires Rust^) or download the prebuilt release.
  exit /b 1
)

set EXE_JSON=%EXE:\=\\%
> "%MANIFEST%" echo {
>>"%MANIFEST%" echo   "name": "%NAME%",
>>"%MANIFEST%" echo   "description": "Recent Tabs Switcher - Ctrl+Tab helper",
>>"%MANIFEST%" echo   "path": "%EXE_JSON%",
>>"%MANIFEST%" echo   "type": "stdio",
>>"%MANIFEST%" echo   "allowed_origins": ["chrome-extension://%EXT_ID%/"]
>>"%MANIFEST%" echo }

for %%B in ("Google\Chrome" "Microsoft\Edge" "BraveSoftware\Brave-Browser" "Chromium") do (
  reg add "HKCU\Software\%%~B\NativeMessagingHosts\%NAME%" /ve /t REG_SZ /d "%MANIFEST%" /f >nul
)
echo Installed. Reload the extension (or restart the browser) to activate Ctrl+Tab.
