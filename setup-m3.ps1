Write-Warning 'Ultra is restricted to non-commercial research and education. For other uses choose Fast or Precise.'
Write-Host 'Model terms https://huggingface.co/jonathandinu/face-parsing#license'
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$revision = 'a99b26503a09c8cc0de4aad7057d39ac9224979e'
$source = "https://huggingface.co/jonathandinu/face-parsing/resolve/$revision"
$target = Join-Path $PSScriptRoot 'models/face-parsing'
$hashes = [ordered]@{
    'config.json' = '01d82e818569beda6aec804642e34ce187bed43326337d52ce370ff015964d68'
    'preprocessor_config.json' = 'e5a25d8fc054bf780be930e161b47d188bec1b0bf0a44fd5fdfb3f3312c0be0b'
    'model.safetensors' = 'c2bec795a8c243db71bd95be538fd62559003566466c71237e45c99b920f4b62'
}
New-Item -ItemType Directory -Force -Path $target | Out-Null
foreach ($file in $hashes.Keys) {
    $path = Join-Path $target $file
    if ((Test-Path -LiteralPath $path) -and (Get-FileHash -LiteralPath $path).Hash -eq $hashes[$file]) { continue }
    Write-Host "Download $file"
    curl.exe --fail --location --silent --show-error --retry 2 --output "$path.part" "$source/$file"
    if ($LASTEXITCODE -ne 0) { throw "Download failed for $file" }
    if ((Get-FileHash -LiteralPath "$path.part").Hash -ne $hashes[$file]) {
        throw 'Model SHA256 verification failed'
    }
    Move-Item -LiteralPath "$path.part" -Destination $path -Force
}
Write-Host 'SegFormer installed. Restart HairMask.'
