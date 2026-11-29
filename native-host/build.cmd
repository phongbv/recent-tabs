@echo off
rem Builds recent-tabs-host.exe from the Rust sources (needs Rust: https://rustup.rs).
rem End users don't need this: ship the prebuilt recent-tabs-host.exe with install.cmd.
setlocal
cd /d "%~dp0"
cargo build --release || exit /b 1
copy /y "target\release\recent-tabs-host.exe" "recent-tabs-host.exe" >nul
echo Built %~dp0recent-tabs-host.exe
