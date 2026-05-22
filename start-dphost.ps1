try {
    Start-Service -Name DpHost -ErrorAction Stop
    Write-Host "DpHost started successfully." | Out-File "dphost_start.log"
} catch {
    $_.Exception.Message | Out-File "dphost_start.log"
}
