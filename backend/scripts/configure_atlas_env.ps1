<#
.SYNOPSIS
    Locally and privately configures MongoDB Atlas credentials in backend/.env.
    Credentials are entered directly in your local terminal (password masked)
    and URL-encoded via Python urllib.parse.quote_plus before saving.
    Nothing sensitive is printed, logged, or passed on the command line.
#>

$ErrorActionPreference = "Stop"

$BackendDir = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $BackendDir ".env"
$ExampleFile = Join-Path $BackendDir ".env.example"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"
$HelperPy = Join-Path $PSScriptRoot "_update_atlas_env.py"
$AtlasHost = "cluster0.3xcaqne.mongodb.net"

if (-not (Test-Path $HelperPy)) {
    throw "Missing helper script: $HelperPy"
}

if (-not (Test-Path $EnvFile)) {
    if (-not (Test-Path $ExampleFile)) {
        throw "Missing $ExampleFile"
    }
    Copy-Item $ExampleFile $EnvFile
}

# Read Atlas credentials privately in the local terminal (never logged or echoed)
Write-Host ""
Write-Host "NextRide AI - Private MongoDB Atlas Configuration" -ForegroundColor Cyan
Write-Host "Target cluster: $AtlasHost"
Write-Host "Target database: nextride_ai"
Write-Host "Input is local only. Password characters are hidden." -ForegroundColor DarkGray
Write-Host ""

$DbUser = Read-Host "Enter MongoDB Atlas database username"
if ([string]::IsNullOrWhiteSpace($DbUser)) {
    throw "Database username cannot be empty."
}

$DbPassSecure = Read-Host "Enter MongoDB Atlas database password" -AsSecureString
$Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($DbPassSecure)
$DbPassPlain = $null
try {
    $DbPassPlain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
    if ([string]::IsNullOrEmpty($DbPassPlain)) {
        throw "Database password cannot be empty."
    }

    # Pass credentials via temporary in-process environment variables ONLY (never argv / stdout)
    $env:_NR_ATLAS_USER = $DbUser.Trim()
    $env:_NR_ATLAS_PASS = $DbPassPlain
    $env:_NR_ATLAS_HOST = $AtlasHost
    $env:_NR_ENV_FILE = $EnvFile

    if (Test-Path $PythonExe) {
        & $PythonExe $HelperPy
    } else {
        python $HelperPy
    }
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to update backend/.env (exit code $LASTEXITCODE)"
    }
}
finally {
    if ($Bstr -ne [IntPtr]::Zero) {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
    }
    Remove-Item Env:_NR_ATLAS_USER -ErrorAction SilentlyContinue
    Remove-Item Env:_NR_ATLAS_PASS -ErrorAction SilentlyContinue
    Remove-Item Env:_NR_ATLAS_HOST -ErrorAction SilentlyContinue
    Remove-Item Env:_NR_ENV_FILE -ErrorAction SilentlyContinue
    $DbPassPlain = $null
    $DbPassSecure.Dispose()
}

Write-Host ""
Write-Host "Done! Return to chat and reply 'done' so I can restart Flask and verify /api/health." -ForegroundColor Green
