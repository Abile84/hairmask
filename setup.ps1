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
        Write-Warning "Esiste gia' un collegamento HairMask per un altro percorso. Lo lascio invariato."
        return
    }
    $shortcut.TargetPath = $target
    $shortcut.WorkingDirectory = $PSScriptRoot
    $shortcut.IconLocation = (Join-Path $PSScriptRoot 'static\icon.ico') + ',0'
    $shortcut.Save()
    Write-Host "Collegamento creato: $path"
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
    Write-Host "Python non trovato: installa Python 3.14 da https://www.python.org/downloads/ e rilancia setup.bat." -ForegroundColor Red
    exit 1
}
$ver = & $py[0] $py[1..9] -c "import sys; print('%d.%d' % sys.version_info[:2])"
Write-Host "Python $ver"
if ([version]$ver -lt [version]"3.14") {
    Write-Host "Serve Python 3.14 o 3.15 (trovato $ver): installalo da https://www.python.org/downloads/ e rilancia setup.bat." -ForegroundColor Red
    exit 1
}

# Modelli: il viso (face_landmarker) si scarica se manca, gli altri devono essere gia' nella cartella models.
$face = "models\face_landmarker.task"
if (-not (Test-Path $face)) {
    Write-Host "Scarico il modello del viso"
    New-Item -ItemType Directory -Force models | Out-Null
    Invoke-WebRequest "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task" -OutFile $face
}
$missing = @("hair_segmenter.tflite", "selfie_multiclass.tflite", "vitmatte-small\model.safetensors") |
    Where-Object { -not (Test-Path "models\$_") }
if ($missing) {
    Write-Host "Mancano nella cartella models: $($missing -join ', '). Copia la cartella models dal PC originale e rilancia setup.bat." -ForegroundColor Red
    exit 1
}
if (-not (Test-Path "models\vitmatte-base\model.safetensors")) {
    Write-Host "Manca models\vitmatte-base: uso ViTMatte small (bordi meno precisi)." -ForegroundColor Yellow
}

if (Test-Path .venv) {
    Write-Host "Rimuovo il vecchio ambiente .venv"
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
        Write-Host "GPU NVIDIA trovata, il driver supporta CUDA $($Matches[1]).$($Matches[2])"
        if ($cuda -ge 130) { $index = "https://download.pytorch.org/whl/cu130" }
        elseif ($cuda -ge 126) { $index = "https://download.pytorch.org/whl/cu126" }
        else { Write-Host "Driver troppo vecchio per CUDA 12.6: aggiorna il driver NVIDIA e rilancia. Per ora installo la versione CPU." -ForegroundColor Yellow }
    }
} else {
    Write-Host "Nessuna GPU NVIDIA trovata: installo la versione CPU." -ForegroundColor Yellow
}
Write-Host "PyTorch da $index"
& $vpy -m pip install torch --index-url $index
if ($LASTEXITCODE -ne 0) { throw "Installazione di PyTorch non riuscita" }

& $vpy -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Installazione dei pacchetti non riuscita" }

Write-Host ""
& $vpy -c "import segment; c = segment.config(); print('Dispositivo:', c['name'], '| ViTMatte', c['model'], '|', c['size'], 'px')"
try { Install-HairMaskShortcut }
catch { Write-Warning "Collegamento non creato: $_" }
Write-Host "Installazione completata. Avvia HairMask.bat" -ForegroundColor Green
