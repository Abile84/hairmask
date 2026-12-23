function Install-HairMaskModel($Name, $Url, $Hash) {
    $path = Join-Path $PSScriptRoot "models\$Name"
    if (Test-Path -LiteralPath $path) {
        if ((Get-FileHash -LiteralPath $path).Hash -eq $Hash) { return }
        Write-Warning "Invalid $Name. Keeping the original as a backup."
    }
    New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
    Write-Host "Downloading $Name"
    curl.exe --fail --location --silent --show-error --retry 2 --output "$path.part" $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed for $Name" }
    if ((Get-FileHash -LiteralPath "$path.part" -Algorithm SHA256).Hash -ne $Hash) {
        throw "SHA256 mismatch for $Name"
    }
    if (Test-Path -LiteralPath $path) {
        [IO.File]::Replace("$path.part", $path, "$path.backup-$([guid]::NewGuid())")
    } else {
        Move-Item -LiteralPath "$path.part" -Destination $path
    }
}

function Test-HairMaskInstall($Python) {
    & $Python -c "import app, segment; segment.preload(); segment._landmarker(); c = segment.config(); print('Device:', c['name'], '| ViTMatte', c['model'], '|', c['size'], 'px')"
    if ($LASTEXITCODE -ne 0) { throw 'HairMask model verification failed' }
}
