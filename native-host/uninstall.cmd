@echo off
setlocal
set NAME=com.recenttabs.switcher
for %%B in ("Google\Chrome" "Microsoft\Edge" "BraveSoftware\Brave-Browser" "Chromium") do (
  reg delete "HKCU\Software\%%~B\NativeMessagingHosts\%NAME%" /f >nul 2>&1
)
taskkill /im recent-tabs-host.exe /f >nul 2>&1
del "%~dp0%NAME%.json" >nul 2>&1
echo Uninstalled.
