$log = "c:\Users\canet\Desktop\proyecto restaurante\reset_log.txt"
"--- Inicio Reset $(Get-Date) ---" | Out-File $log
try {
    Write-Output "1. Matando procesos en 5051..." | Tee-Object -FilePath $log -Append
    Get-NetTCPConnection -LocalPort 5051 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }

    Write-Output "2. Deteniendo servicios..." | Tee-Object -FilePath $log -Append
    Stop-Service -Name WbioSrvc -Force -ErrorAction SilentlyContinue
    Stop-Service -Name DpHost -Force -ErrorAction SilentlyContinue

    Write-Output "3. Iniciando DpHost..." | Tee-Object -FilePath $log -Append
    Start-Service -Name DpHost -ErrorAction Continue
    
    Write-Output "4. Iniciando WbioSrvc..." | Tee-Object -FilePath $log -Append
    Start-Service -Name WbioSrvc -ErrorAction Continue

    $status = Get-Service DpHost, WbioSrvc | Out-String
    $status | Tee-Object -FilePath $log -Append

    Write-Output "5. Iniciando app huellero..." | Tee-Object -FilePath $log -Append
    $ps32 = "$env:WINDIR\SysWOW64\WindowsPowerShell\v1.0\powershell.exe"
    $root = "c:\Users\canet\Desktop\proyecto restaurante"
    $servicio = Join-Path $root "iniciar-huellero-servicio.ps1"
    
    Start-Process -FilePath $ps32 -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$servicio`"" -WorkingDirectory $root -WindowStyle Hidden
    Write-Output "Reset completado." | Tee-Object -FilePath $log -Append
} catch {
    "ERROR: $($_.Exception.Message)" | Tee-Object -FilePath $log -Append
}
