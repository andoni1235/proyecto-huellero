$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$source = Join-Path $root "HuelleroServicio.cs"
$sdkBin = "C:\Program Files\DigitalPersona\One Touch SDK\.NET\Bin"

$referencias = @(
    "System.dll",
    "System.Windows.Forms.dll",
    "System.Drawing.dll",
    (Join-Path $sdkBin "DPFPDevNET.dll"),
    (Join-Path $sdkBin "DPFPEngNET.dll"),
    (Join-Path $sdkBin "DPFPShrNET.dll"),
    (Join-Path $sdkBin "DPFPVerNET.dll")
)

Add-Type -Path $source -ReferencedAssemblies $referencias
[RestauranteHuellero.Program]::Main()
