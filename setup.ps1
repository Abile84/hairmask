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

# Modelli: il viso (face_landmarker) si scarica se manca, gli altri devono essere gia' nella cartella models.
$face = "models\face_landmarker.task"
if (-not (Test-Path $face)) {
    Write-Host "Downloading the face model"
    New-Item -ItemType Directory -Force models | Out-Null
    Invoke-WebRequest "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task" -OutFile $face
}
$missing = @("hair_segmenter.tflite", "selfie_multiclass.tflite", "vitmatte-small\model.safetensors") |
    Where-Object { -not (Test-Path "models\$_") }
if ($missing) {
    Write-Host "Missing model files: $($missing -join ', '). Copy the models folder from the original PC and run setup.bat again." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path "models\vitmatte-base\model.safetensors")) {
    Write-Host "ViTMatte Base is missing. Using Small with less precise edges." -ForegroundColor Yellow
}

if (Test-Path .venv) {
    Write-Host "Removing the old .venv environment"
    Remove-Item -Recurse -Force .venv
}
& $py[0] $py[1..9] -m venv .venv
$vpy = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
& $vpy -m pip install --upgrade pip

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
Write-Host "PyTorch from $index"
& $vpy -m pip install torch --index-url $index
if ($LASTEXITCODE -ne 0) { throw "PyTorch installation failed" }

& $vpy -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Package installation failed" }

Write-Host ""
& $vpy -c "import segment; c = segment.config(); print('Device:', c['name'], '| ViTMatte', c['model'], '|', c['size'], 'px')"
try { Install-HairMaskShortcut }
catch { Write-Warning "Could not create shortcut: $_" }
Write-Host "Setup complete. Run HairMask.bat" -ForegroundColor Green
