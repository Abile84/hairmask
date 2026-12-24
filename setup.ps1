# Installa l'ambiente Python di HairMask (una volta sola per PC).
# Sceglie PyTorch CUDA se trova una GPU NVIDIA, altrimenti la versione CPU.
param([switch]$ShortcutOnly)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Install-HairMaskShortcut {
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    $path = Join-Path $desktop 'HairMask.lnk'
    $target = Join-Path $PSScriptRoot 'HairMask.bat'
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($path)
    if ((Test-Path -LiteralPath $path) -and $shortcut.TargetPath -ne $target) {
        Write-Warning "An existing HairMask shortcut points elsewhere. Keeping it unchanged."
        return
    }
    $shortcut.TargetPath = $target
    $shortcut.WorkingDirectory = $PSScriptRoot
    $shortcut.IconLocation = (Join-Path $PSScriptRoot 'static\icon.ico') + ',0'
    $shortcut.Save()
    Write-Host "Shortcut created: $path"
}

if ($ShortcutOnly) {
    Install-HairMaskShortcut
    exit 0
}

function Find-Python {
    foreach ($c in @(@("py", "-3.14"), @("py", "-3.15"), @("py", "-3"), (,"python"))) {
        try {
            $v = & $c[0] $c[1..9] -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
            if ($LASTEXITCODE -eq 0 -and $v) { return ,$c }
        } catch {}
    }
    return $null
}

$py = Find-Python
if (-not $py) {
    Write-Host "Python not found. Install Python 3.14 from https://www.python.org/downloads/ and run setup.bat again." -ForegroundColor Red
    exit 1
}
$ver = & $py[0] $py[1..9] -c "import sys; print('%d.%d' % sys.version_info[:2])"
Write-Host "Python $ver"
if ([version]$ver -lt [version]"3.14") {
    Write-Host "Found Python $ver. Install 3.14 or 3.15 from https://www.python.org/downloads/ and run setup.bat again." -ForegroundColor Red
    exit 1
}

$ProgressPreference = 'SilentlyContinue'
$google = 'https://storage.googleapis.com/mediapipe-models'
$small = 'https://huggingface.co/hustvl/vitmatte-small-composition-1k/resolve/6a58ad7646403c1df626fbd746900aec7361ea1d'

. .\setup-tools.ps1

Install-HairMaskModel 'face_landmarker.task' "$google/face_landmarker/face_landmarker/float16/1/face_landmarker.task" '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'
Install-HairMaskModel 'hair_segmenter.tflite' "$google/image_segmenter/hair_segmenter/float32/1/hair_segmenter.tflite" '2628cf3ce5f695f604cbea2841e00befcaa3624bf80caf3664bef2656d59bf84'
Install-HairMaskModel 'selfie_multiclass.tflite' "$google/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite" 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0'
Install-HairMaskModel 'vitmatte-small\config.json' "$small/config.json" 'ae1006f5a83227048b563b2e60709d4203e432b2276949ebef41a8cfeeeaf45f'
Install-HairMaskModel 'vitmatte-small\model.safetensors' "$small/model.safetensors" 'bda9289db1bb6762d978b42d1c62ae3f34daf7497171a347a1d09657efd788cb'

# PyTorch: CUDA 13.0 per driver recenti (necessario per RTX 50xx), CUDA 12.6 per driver meno recenti.
$index = "https://download.pytorch.org/whl/cpu"
$smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
if ($smi) {
    $out = (& nvidia-smi) -join "`n"
    if ($out -match "CUDA (?:UMD )?Version:\s*(\d+)\.(\d+)") {
        $cuda = [int]$Matches[1] * 10 + [int]$Matches[2]
        Write-Host "NVIDIA GPU found. The driver supports CUDA $($Matches[1]).$($Matches[2])"
        if ($cuda -ge 130) { $index = "https://download.pytorch.org/whl/cu130" }
        elseif ($cuda -ge 126) { $index = "https://download.pytorch.org/whl/cu126" }
        else { Write-Host "Installing the CPU version. Update your NVIDIA driver for CUDA 12.6 and run setup again." -ForegroundColor Yellow }
    }
} else {
    Write-Host "No NVIDIA GPU found. Installing the CPU version." -ForegroundColor Yellow
}
if ($index -match '/cu\d+$' -and
    (-not (Test-Path 'models\vitmatte-base\config.json') -or -not (Test-Path 'models\vitmatte-base\model.safetensors'))) {
    Write-Warning 'Using Small. For NVIDIA GPUs run setup-base.ps1 after setup. https://huggingface.co/hustvl/vitmatte-base-composition-1k'
}
Write-Host "PyTorch from $index"

# Keep the environment at its original path so Windows pip launchers remain valid.
# Only the .venv junction is switched after the new environment passes verification.
$id = [guid]::NewGuid()
$stage = Join-Path $PSScriptRoot ".venv-build-$id"
$live = Join-Path $PSScriptRoot '.venv'
$backup = Join-Path $PSScriptRoot ".venv-backup-$id"
& $py[0] $py[1..9] -m venv $stage
if ($LASTEXITCODE -ne 0) { throw 'Environment creation failed' }
$vpy = Join-Path $stage 'Scripts\python.exe'
& $vpy -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw 'pip installation failed' }
# Keep one version across the CPU, cu126 and cu130 indexes. Before changing it, check that
# all three offer it for Python 3.14 and 3.15 and try Precise on CPU and CUDA.
& $vpy -m pip install torch==2.14.1 --index-url $index
if ($LASTEXITCODE -ne 0) { throw 'PyTorch installation failed' }
& $vpy -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Package installation failed' }
Test-HairMaskInstall $vpy

if (Test-Path -LiteralPath $live) {
    Rename-Item -LiteralPath $live -NewName (Split-Path $backup -Leaf)
    Write-Host "Previous environment saved at $backup"
}
try {
    New-Item -ItemType Junction -Path $live -Target $stage | Out-Null
} catch {
    if (Test-Path -LiteralPath $backup) { Rename-Item -LiteralPath $backup -NewName '.venv' }
    throw
}
try { Install-HairMaskShortcut }
catch { Write-Warning "Could not create shortcut: $_" }
Write-Host "Setup complete. Run HairMask.bat" -ForegroundColor Green
