Write-Host "Diagnostico DigitalPersona 4500"
Write-Host ""

Write-Host "Buscando SDK DPUruNet.dll..."
$sdk = Get-ChildItem "C:\Program Files", "C:\Program Files (x86)" -Recurse -Filter DPUruNet.dll -ErrorAction SilentlyContinue |
    Select-Object -First 10 FullName

if($sdk){
    $sdk | Format-Table -AutoSize
}else{
    Write-Host "No se encontro DPUruNet.dll. Instala el SDK HID DigitalPersona/U.are.U para Windows."
}

Write-Host ""
Write-Host "Buscando dispositivo conectado..."
try{
    $dispositivos = Get-PnpDevice -PresentOnly -ErrorAction Stop |
        Where-Object { $_.FriendlyName -match "Digital|Persona|U.are|Fingerprint|Biometric|4500" } |
        Select-Object FriendlyName, Status, Class

    if($dispositivos){
        $dispositivos | Format-Table -AutoSize
    }else{
        Write-Host "No se encontro el lector. Conectalo por USB o revisa el driver."
    }
}catch{
    Write-Host "No se pudo consultar dispositivos. Ejecuta PowerShell como administrador para esta parte."
}

Write-Host ""
Write-Host "Nota:"
Write-Host "- Si el driver dice WBF o Windows Hello, Windows puede pedir PIN/clave."
Write-Host "- Para usar huella real en esta app necesitas el driver Non-WBF/Legacy y el SDK."
