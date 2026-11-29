# Smoke test for the built Windows helper. Run by the release workflow before publishing,
# and runnable locally:  powershell -File tools\smoke-test-helper.ps1
#
# It installs the helper for the current user, talks to it the way a browser does, then
# uninstalls it. WARNING: this removes an existing installation of the helper on this PC.

param([string]$Exe = 'native-host/target/release/recent-tabs-host.exe')

$ErrorActionPreference = 'Stop'
$Exe = (Resolve-Path $Exe).Path
$ExtensionId = 'mhcmmegbbdnhjlljkppijapjbeemdpal'
$HostName = 'com.recenttabs.switcher'
$InstallDir = Join-Path $env:LOCALAPPDATA 'RecentTabsSwitcher'
$Installed = Join-Path $InstallDir 'recent-tabs-host.exe'
$Browsers = 'Google\Chrome', 'Microsoft\Edge', 'BraveSoftware\Brave-Browser', 'Chromium'
$UninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\RecentTabsSwitcher'

function Step($text) { Write-Host "`n== $text" }
function Ok($text) { Write-Host "   ok: $text" }
function Run($args_) { $p = Start-Process $Installed -ArgumentList $args_ -Wait -PassThru; $p.ExitCode }

Step 'Exe metadata'
$info = (Get-Item $Exe).VersionInfo
if ($info.ProductName -ne 'Recent Tabs Switcher') { throw "Version resource missing or wrong (ProductName='$($info.ProductName)')" }
Ok "$($info.FileDescription) $($info.FileVersion)"
$bytes = [IO.File]::ReadAllBytes($Exe)
$text = [Text.Encoding]::ASCII.GetString($bytes)
foreach ($dll in 'VCRUNTIME', 'MSVCP', 'libgcc', 'libwinpthread') {
  if ($text -match $dll) { throw "The exe depends on $dll, which users may not have installed" }
}
Ok 'no runtime DLL dependencies beyond Windows itself'

Step 'Install'
if (Test-Path $InstallDir) {
  Start-Process $Exe -ArgumentList '--quiet' -Wait | Out-Null
  & $Installed --uninstall --quiet
  for ($i = 0; $i -lt 40 -and (Test-Path $InstallDir); $i++) { Start-Sleep -Milliseconds 250 }
}
$code = (Start-Process $Exe -ArgumentList '--quiet' -Wait -PassThru).ExitCode
if ($code -ne 0) { throw "Installer exited with code $code" }
foreach ($f in 'recent-tabs-host.exe', "$HostName.json") {
  if (-not (Test-Path (Join-Path $InstallDir $f))) { throw "Missing $f after install" }
}
$manifest = Get-Content (Join-Path $InstallDir "$HostName.json") -Raw | ConvertFrom-Json
if ($manifest.allowed_origins -notcontains "chrome-extension://$ExtensionId/") { throw 'Manifest does not allow the extension ID' }
if ($manifest.path -ne $Installed) { throw "Manifest path is '$($manifest.path)', expected '$Installed'" }
foreach ($b in $Browsers) {
  $v = (Get-Item "HKCU:\Software\$b\NativeMessagingHosts\$HostName").GetValue('')
  if ($v -ne (Join-Path $InstallDir "$HostName.json")) { throw "$b registration points to '$v'" }
}
if (-not (Get-Item $UninstallKey).GetValue('UninstallString')) { throw 'No entry in Installed apps' }
Ok 'files, native messaging manifest, 4 browser registrations, Installed apps entry'

Step 'Native messaging round trip'
$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = $Installed
$psi.Arguments = "chrome-extension://$ExtensionId/"
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$proc = [Diagnostics.Process]::Start($psi)

function Read-Exactly($stream, $count) {
  $buf = New-Object byte[] $count
  $got = 0
  while ($got -lt $count) {
    $task = $stream.ReadAsync($buf, $got, $count - $got)
    if (-not $task.Wait(8000)) { $proc.Kill(); throw 'Timed out waiting for the helper' }
    if ($task.Result -le 0) { throw 'Helper closed the connection' }
    $got += $task.Result
  }
  , $buf
}
function Read-Message {
  $len = [BitConverter]::ToInt32((Read-Exactly $proc.StandardOutput.BaseStream 4), 0)
  [Text.Encoding]::UTF8.GetString((Read-Exactly $proc.StandardOutput.BaseStream $len))
}
function Send-Message($json) {
  $body = [Text.Encoding]::UTF8.GetBytes($json)
  $in = $proc.StandardInput.BaseStream
  $in.Write([BitConverter]::GetBytes([int]$body.Length), 0, 4)
  $in.Write($body, 0, $body.Length)
  $in.Flush()
}

$first = Read-Message
if ($first -match '"t":"hello"') {
  Ok "hello: $first"
  Send-Message '{"t":"ping"}'
  $reply = Read-Message
  if ($reply -notmatch '"t":"pong"') { throw "Expected pong, got $reply" }
  Ok "pong: $reply"
} elseif ($first -match '"t":"error"') {
  # Some CI sessions have no desktop to hook keyboard input on; the rest was still checked.
  Write-Warning "Helper could not install its keyboard hook here: $first"
} else {
  throw "Unexpected first message: $first"
}
$proc.StandardInput.Close()
if (-not $proc.WaitForExit(5000)) { $proc.Kill(); throw 'Helper did not exit when the browser disconnected' }
Ok 'exits when the browser disconnects'

Step 'Uninstall'
$code = Run @('--uninstall', '--quiet')
if ($code -ne 0) { throw "Uninstaller exited with code $code" }
foreach ($b in $Browsers) {
  if (Test-Path "HKCU:\Software\$b\NativeMessagingHosts\$HostName") { throw "$b registration still present" }
}
if (Test-Path $UninstallKey) { throw 'Installed apps entry still present' }
for ($i = 0; $i -lt 60 -and (Test-Path $InstallDir); $i++) { Start-Sleep -Milliseconds 250 }
if (Test-Path $InstallDir) { throw 'Install folder was not removed' }
Ok 'registry entries and install folder removed'

Write-Host "`nAll checks passed."
