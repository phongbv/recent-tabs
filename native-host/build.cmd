@echo off
rem Builds recent-tabs-host.exe from the Rust sources (needs Rust: https://rustup.rs).
rem Double-click the built exe to install it; run it with --uninstall to remove it.
rem Releases are built by .github/workflows/release.yml, so end users never need this.
setlocal
cd /d "%~dp0"
cargo build --release --locked || exit /b 1
copy /y "target\release\recent-tabs-host.exe" "recent-tabs-host.exe" >nul
echo Built %~dp0recent-tabs-host.exe
