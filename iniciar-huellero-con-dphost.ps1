$ErrorActionPreference = "Continue"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$servicio = Join-Path $root "iniciar-huellero-servicio.ps1"
$ps32 = "$env:WINDIR\SysWOW64\WindowsPowerShell\v1.0\powershell.exe"

$esAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if(-not $esAdmin){
    Write-Host "Solicitando permisos de administrador..."
    Start-Process -FilePath powershell.exe `
        -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"" `
        -WorkingDirectory $root `
        -Verb RunAs
    exit
}

Write-Host "Iniciando huellero con DpHost activo y WbioSrvc detenido..."

try {
    Get-NetTCPConnection -LocalPort 5051 -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique |
        Where-Object { $_ -and $_ -ne 0 } |
        ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
} catch {
}

try {
    Stop-Service -Name WbioSrvc -Force -ErrorAction SilentlyContinue
} catch {
}

try {
    Start-Service -Name DpHost -ErrorAction SilentlyContinue
} catch {
}

Start-Sleep -Seconds 2

Start-Process -FilePath $ps32 `
    -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$servicio`"" `
    -WorkingDirectory $root `
    -RedirectStandardOutput (Join-Path $root "huellero-servicio.log") `
    -RedirectStandardError (Join-Path $root "huellero-servicio.err") `
    -WindowStyle Hidden

Start-Sleep -Seconds 3

try {
    $estado = Invoke-WebRequest -Uri "http://127.0.0.1:5051/estado" -UseBasicParsing -TimeoutSec 5
    Write-Host "Servicio activo: $($estado.Content)"
} catch {
    Write-Host "El servicio no respondio: $($_.Exception.Message)"
}
