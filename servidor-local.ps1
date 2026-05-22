$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$puertoInicial = 5500
$puertoFinal = 5510
$puerto = $null
$servidor = $null
$tipos = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".gif"  = "image/gif"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
    ".webp" = "image/webp"
    ".woff" = "font/woff"
    ".woff2"= "font/woff2"
    ".ttf"  = "font/ttf"
    ".eot"  = "application/vnd.ms-fontobject"
    ".mp4"  = "video/mp4"
    ".webm" = "video/webm"
    ".pdf"  = "application/pdf"
}

function Enviar-Respuesta($cliente, $estado, $tipo, $bytes, $encabezadosExtra = ""){
    $stream = $null
    try {
        $stream = $cliente.GetStream()
        $encabezado = "HTTP/1.1 $estado`r`nContent-Type: $tipo`r`nContent-Length: $($bytes.Length)`r`nConnection: close`r`n$encabezadosExtra`r`n"
        $encabezadoBytes = [System.Text.Encoding]::ASCII.GetBytes($encabezado)
        $stream.Write($encabezadoBytes, 0, $encabezadoBytes.Length)
        $stream.Write($bytes, 0, $bytes.Length)
    } catch [System.IO.IOException] {
        # El cliente cerró la conexión antes de recibir la respuesta.
    } catch {
        # Ignorar otros errores de transporte temporales.
    } finally {
        if ($stream -ne $null) {
            try { $stream.Close() } catch {}
        }
        try { $cliente.Close() } catch {}
    }
}

try{
    for($intento = $puertoInicial; $intento -le $puertoFinal; $intento += 1){
        try{
            $servidor = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $intento)
            $servidor.Start()
            $puerto = $intento
            break
        }catch{
            if($servidor -ne $null){
                $servidor.Stop()
            }
            $servidor = $null
        }
    }

    if($servidor -eq $null){
        Write-Host "No se encontro un puerto libre entre $puertoInicial y $puertoFinal."
        Write-Host "Cierra otros servidores del proyecto o cambia el rango de puertos en este archivo."
        exit 1
    }

    Write-Host "Servidor listo en http://localhost:$puerto/"
    Write-Host "Presiona Ctrl+C para detener el servidor."

    while($true){
        $cliente = $servidor.AcceptTcpClient()
        $cliente.ReceiveTimeout = 5000
        $stream = $null

        try{
            $stream = $cliente.GetStream()

            # Leer la petición con un búfer más grande y manejo de lecturas parciales
            $buffer = New-Object byte[] 8192
            $leidos = 0

            if($stream.CanRead){
                try{
                    $leidos = $stream.Read($buffer, 0, $buffer.Length)
                }catch{
                    $leidos = 0
                }
            }

            if($leidos -eq 0){
                try { $stream.Close() } catch {}
                try { $cliente.Close() } catch {}
                continue
            }

            $peticion = [System.Text.Encoding]::ASCII.GetString($buffer, 0, $leidos)
            $primeraLinea = ($peticion -split "`r`n")[0]
            $partes = $primeraLinea -split " "
            $metodo = "GET"
            $ruta = "/"

            if($partes.Length -ge 2){
                $metodo = $partes[0]
                $ruta = [System.Uri]::UnescapeDataString($partes[1])
            }

            # Separar la ruta de los query strings
            $rutaSinQuery = ($ruta -split "\?")[0]

            if($rutaSinQuery -eq "/"){
                $rutaSinQuery = "/index.html"
            }

            # Cabeceras CORS para permitir peticiones desde el navegador
            $cors = "Access-Control-Allow-Origin: *`r`nAccess-Control-Allow-Methods: GET, POST, OPTIONS`r`nAccess-Control-Allow-Headers: Content-Type`r`n"

            # Responder a preflight OPTIONS
            if($metodo -eq "OPTIONS"){
                Enviar-Respuesta $cliente "204 No Content" "text/plain" ([byte[]]@()) $cors
                continue
            }

            $rutaRelativa = $rutaSinQuery.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $archivo = Join-Path $root $rutaRelativa

            if((Test-Path -LiteralPath $archivo -PathType Leaf) -and ((Resolve-Path -LiteralPath $archivo).Path.StartsWith($root))){
                $extension = [System.IO.Path]::GetExtension($archivo).ToLowerInvariant()
                $tipo = "application/octet-stream"

                if($tipos.ContainsKey($extension)){
                    $tipo = $tipos[$extension]
                }

                $cacheHeader = "Cache-Control: no-cache`r`n"
                Enviar-Respuesta $cliente "200 OK" $tipo ([System.IO.File]::ReadAllBytes($archivo)) ($cors + $cacheHeader)
            }else{
                # Silenciar favicon.ico en los logs
                if($rutaSinQuery -ne "/favicon.ico"){
                    Write-Host "404: $rutaSinQuery"
                }
                Enviar-Respuesta $cliente "404 Not Found" "text/plain; charset=utf-8" ([System.Text.Encoding]::UTF8.GetBytes("No encontrado")) $cors
            }
        }catch{
            # Error procesando la petición individual, continuar con la siguiente
            try { if($stream -ne $null){ $stream.Close() } } catch {}
            try { $cliente.Close() } catch {}
        }
    }
}finally{
    if($servidor -ne $null){
        $servidor.Stop()
    }
}
