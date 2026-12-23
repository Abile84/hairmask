$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
. .\setup-tools.ps1
$python = '.\.venv\Scripts\python.exe'
if (-not (Test-Path $python)) { throw 'Run setup.bat first.' }
$target = 'models\vitmatte-base'
if (Test-Path $target) { throw 'Move the existing models\vitmatte-base folder aside before installing.' }
$url = 'https://huggingface.co/hustvl/vitmatte-base-composition-1k/resolve/bf486d01a7d9e3dbcc8400f7942835caf0eaf76e'
Install-HairMaskModel 'base-source\config.json' "$url/config.json" '67d70e8cbd850adfde5714af6e1b4078cd266b8867a362cdf6023f1f9e045634'
Install-HairMaskModel 'base-source\pytorch_model.bin' "$url/pytorch_model.bin" 'b2521bcc4b719fb24611c39605b6642162fd7502e69b3cc846506ca921757b41'
$stage = "models\base-converted-$([guid]::NewGuid())"
$env:HF_DEACTIVATE_ASYNC_LOAD = '1'
& $python -c "import sys; from transformers import VitMatteForImageMatting as Model; model=Model.from_pretrained('models/base-source', local_files_only=True, weights_only=True); model.save_pretrained(sys.argv[1]); Model.from_pretrained(sys.argv[1], local_files_only=True, use_safetensors=True)" $stage
if ($LASTEXITCODE -ne 0) { throw 'ViTMatte Base conversion failed.' }
Move-Item -LiteralPath $stage -Destination $target
Write-Host 'ViTMatte Base installed. Restart HairMask.'
