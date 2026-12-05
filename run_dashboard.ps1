param(
    [switch]$Dev,
    [ValidateRange(1, 65535)]
    [int]$Port = 8000
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RepoRoot

$VenvPython = Join-Path $RepoRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    throw "Virtual environment not found at $VenvPython"
}

if ($Dev) {
    Write-Host "Starting FastAPI backend on http://127.0.0.1:$Port and Vite dev server on http://127.0.0.1:5173 ..." -ForegroundColor Cyan
    $backend = Start-Process -FilePath $VenvPython -ArgumentList "-m", "uvicorn", "api.server:app", "--reload", "--port", "$Port" -WindowStyle Hidden -PassThru
    $priorApiPort = $env:DENGUE_API_PORT
    try {
        $env:DENGUE_API_PORT = "$Port"
        Set-Location (Join-Path $RepoRoot "frontend")
        npm run dev
    } finally {
        $env:DENGUE_API_PORT = $priorApiPort
        if ($backend -and -not $backend.HasExited) {
            Stop-Process -Id $backend.Id -Force
        }
    }
} else {
    $DistDir = Join-Path $RepoRoot "frontend\dist"
    if (-not (Test-Path $DistDir)) {
        Write-Host "Building React production bundle..." -ForegroundColor Yellow
        Set-Location (Join-Path $RepoRoot "frontend")
        npm run build
        Set-Location $RepoRoot
    }
    Write-Host "Launching BMC Dengue EOC Dashboard at http://127.0.0.1:$Port" -ForegroundColor Green
    & $VenvPython -m uvicorn api.server:app --host 127.0.0.1 --port $Port
}
