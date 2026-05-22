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

Write-Host "Reiniciando servicio local del huellero..."
Write-Host ""

Write-Host "1. Cerrando procesos locales en el puerto 5051..."
try {
    Get-NetTCPConnection -LocalPort 5051 -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique |
        Where-Object { $_ -and $_ -ne 0 } |
        ForEach-Object {
            Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
        }
} catch {
    Write-Host "No se pudo consultar el puerto 5051. Continuando..."
}

Write-Host "2. Deteniendo servicio biometrico de DigitalPersona si esta usando el lector..."
try {
    Stop-Service -Name DpHost -Force -ErrorAction Stop
    Write-Host "DpHost detenido."
} catch {
    Write-Host "No se pudo detener DpHost automaticamente: $($_.Exception.Message)"
}

Write-Host "3. Deteniendo servicio biometrico de Windows si esta usando el lector..."
try {
    Stop-Service -Name WbioSrvc -Force -ErrorAction Stop
    Write-Host "WbioSrvc detenido."
} catch {
    Write-Host "No se pudo detener WbioSrvc automaticamente: $($_.Exception.Message)"
}

Write-Host "3.5 Iniciando servicio DpHost requerido por el SDK..."
try {
    Start-Service -Name DpHost -ErrorAction SilentlyContinue
    Write-Host "DpHost iniciado."
} catch {
}

Write-Host "4. Cerrando procesos biometricos activos..."
try {
    Get-Process -ErrorAction SilentlyContinue |
        Where-Object { $_.ProcessName -match "DpHost|DpHostW|DigitalPersona|Bio|Finger" } |
        Stop-Process -Force -ErrorAction SilentlyContinue
    Write-Host "Procesos biometricos cerrados."
} catch {
    Write-Host "No se pudieron cerrar todos los procesos biometricos: $($_.Exception.Message)"
}

Write-Host "5. Iniciando puente local en 32 bits..."
Start-Process -FilePath $ps32 `
    -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$servicio`"" `
    -WorkingDirectory $root `
    -RedirectStandardOutput (Join-Path $root "huellero-servicio.log") `
    -RedirectStandardError (Join-Path $root "huellero-servicio.err") `
    -WindowStyle Hidden

Start-Sleep -Seconds 3

try {
    $estado = Invoke-WebRequest -Uri "http://127.0.0.1:5051/estado" -UseBasicParsing -TimeoutSec 5
    Write-Host ""
    Write-Host "Servicio activo: $($estado.Content)"
} catch {
    Write-Host ""
    Write-Host "El servicio no respondio. Revisa huellero-servicio.err"
}

Write-Host ""
Write-Host "Abre http://localhost:5500/ y recarga con Ctrl+F5."
