# Servicio local del huellero DigitalPersona 4500

El navegador no puede leer una huella digital directamente ni obligar a Windows a usar solo huella.
Por eso el sistema espera un programa local del lector fisico en:

```text
http://localhost:5051
```

Ese programa debe venir del SDK del huellero o debe ser creado usando ese SDK.

## Para DigitalPersona 4500

El DigitalPersona 4500 puede instalarse con dos tipos de driver:

- Driver WBF o Windows Hello: sirve para iniciar sesion en Windows, pero el navegador puede pedir PIN o clave del PC. No sirve para este sistema.
- Driver Non-WBF, Legacy o SDK: sirve para que una aplicacion propia lea la huella desde el SDK. Este es el que necesitas.

Tambien necesitas el SDK de HID DigitalPersona/U.are.U para Windows. En una instalacion tipica del SDK aparece una libreria como `DPUruNet.dll`.

Si el lector solo aparece como Windows Hello, cambia el driver desde el Administrador de dispositivos por el driver Non-WBF/Legacy del DigitalPersona 4500.

## Rutas esperadas

### Estado

```http
GET /estado
```

Respuesta:

```json
{
  "conectado": true
}
```

### Registrar huella

```http
POST /registrar
Content-Type: application/json
```

Entrada:

```json
{
  "codigo": "10234",
  "nombre": "Juan Perez",
  "curso": "10A"
}
```

Respuesta:

```json
{
  "huellaId": "id-generado-por-el-sdk"
}
```

### Leer huella

```http
POST /leer
Content-Type: application/json
```

Entrada:

```json
{
  "huellas": ["id-generado-por-el-sdk"]
}
```

Respuesta valida con `codigo`:

```json
{
  "codigo": "10234"
}
```

O respuesta valida con `huellaId`:

```json
{
  "huellaId": "id-generado-por-el-sdk"
}
```

## CORS

El servicio debe permitir llamadas desde la pagina:

```http
Access-Control-Allow-Origin: *
Access-Control-Allow-Headers: Content-Type
Access-Control-Allow-Methods: GET, POST, OPTIONS
```
