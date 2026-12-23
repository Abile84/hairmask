# Test with a disposable models directory and no real downloads.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$fixture = Join-Path ([IO.Path]::GetTempPath()) "hairmask-test-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $fixture | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'setup-tools.ps1') -Destination $fixture
. (Join-Path $fixture 'setup-tools.ps1')
function curl.exe {
    $out = $args[[array]::IndexOf($args, '--output') + 1]
    [IO.File]::WriteAllText($out, 'partial')
    $global:LASTEXITCODE = 0
}
function Invoke-FailedPython { $global:LASTEXITCODE = 1 }
$failed = $false
try { Test-HairMaskInstall 'Invoke-FailedPython' }
catch { $failed = $_.Exception.Message -like '*verification failed*' }
if (-not $failed) { throw 'Setup accepted a failed load' }
$path = Join-Path $fixture 'models\test.bin'
$failed = $false
try { Install-HairMaskModel 'test.bin' 'offline' 'incorrect' }
catch { $failed = $_.Exception.Message -like '*SHA256 mismatch*' }
if (-not $failed -or (Test-Path $path)) { throw 'Setup accepted bad content' }
$hash = (Get-FileHash "$path.part").Hash
Install-HairMaskModel 'test.bin' 'offline' $hash
if (-not (Test-Path $path) -or (Test-Path "$path.part")) { throw 'Model promotion failed' }
Write-Host 'Setup tests passed'
