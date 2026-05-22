using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using DPFP;
using DPFP.Capture;
using DPFP.Processing;
using DPFP.Verification;

namespace RestauranteHuellero
{
    public static class Program
    {
        private const int Puerto = 5051;
        public static readonly string Raiz = Environment.CurrentDirectory;
        public static readonly string CarpetaHuellas = Path.Combine(Raiz, "huellas");

        public static void Main()
        {
            try
            {
                Directory.CreateDirectory(CarpetaHuellas);

                // Iniciamos el capturador de huellas en un hilo persistente
                CapturadorGlobal.Iniciar();

                var servidor = new TcpListener(IPAddress.Loopback, Puerto);
                servidor.Start();
                Log("Servicio del huellero listo en http://localhost:" + Puerto);
                Console.WriteLine("Servicio del huellero listo en http://localhost:" + Puerto);

                while (true)
                {
                    var cliente = servidor.AcceptTcpClient();
                    ThreadPool.QueueUserWorkItem(_ => Atender(cliente));
                }
            }
            catch (Exception ex)
            {
                Log("ERROR MAIN: " + ex);
                throw;
            }
        }

        internal static void Log(string mensaje)
        {
            try
            {
                File.AppendAllText(Path.Combine(Raiz, "huellero-servicio-debug.log"), DateTime.Now.ToString("s") + " " + mensaje + Environment.NewLine);
            }
            catch
            {
            }
        }

        private static void Atender(TcpClient cliente)
        {
            NetworkStream stream = null;
            try
            {
                stream = cliente.GetStream();
                var peticion = LeerPeticion(stream);

                if (peticion.Method == "OPTIONS")
                {
                    Responder(stream, 204, "");
                    return;
                }

                if (peticion.Method == "GET" && peticion.Path == "/estado")
                {
                    Responder(stream, 200, "{\"conectado\":true}");
                    return;
                }

                if (peticion.Method == "POST" && peticion.Path == "/registrar")
                {
                    var codigo = ExtraerJson(peticion.Body, "codigo");
                    var timeoutSegundos = ExtraerEntero(peticion.Body, "timeoutSegundos", 20);
                    if (string.IsNullOrWhiteSpace(codigo))
                    {
                        Responder(stream, 400, "{\"error\":\"Falta codigo\"}");
                        return;
                    }

                    var template = CapturadorGlobal.Registrar(timeoutSegundos);
                    
                    var archivo = RutaHuella(codigo);
                    bool guardado = false;
                    for (int i = 0; i < 5; i++)
                    {
                        try
                        {
                            using (var fs = new FileStream(archivo, FileMode.Create, FileAccess.Write, FileShare.ReadWrite))
                            {
                                template.Serialize(fs);
                            }
                            guardado = true;
                            break;
                        }
                        catch (IOException)
                        {
                            Thread.Sleep(500);
                        }
                    }

                    if (!guardado)
                    {
                        throw new IOException("No se pudo guardar la huella porque el archivo esta bloqueado.");
                    }

                    Responder(stream, 200, "{\"huellaId\":\"" + Json(codigo) + "\",\"codigo\":\"" + Json(codigo) + "\"}");
                    return;
                }

                if (peticion.Method == "POST" && peticion.Path == "/leer")
                {
                    var codigos = ExtraerArreglo(peticion.Body, "huellas");
                    var timeoutSegundos = ExtraerEntero(peticion.Body, "timeoutSegundos", 30);
                    if (codigos.Count == 0)
                    {
                        foreach (var archivo in Directory.GetFiles(CarpetaHuellas, "*.fpt"))
                        {
                            codigos.Add(Path.GetFileNameWithoutExtension(archivo));
                        }
                    }

                    var muestra = CapturadorGlobal.Leer(timeoutSegundos);
                    var verificador = new Verification();

                    foreach (var codigo in codigos)
                    {
                        var archivo = RutaHuella(codigo);
                        if (!File.Exists(archivo)) continue;

                        try
                        {
                            using (var fs = new FileStream(archivo, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                            {
                                var template = new Template(fs);
                                var resultado = new Verification.Result();
                                verificador.Verify(muestra, template, ref resultado);

                                if (resultado.Verified)
                                {
                                    Responder(stream, 200, "{\"huellaId\":\"" + Json(codigo) + "\",\"codigo\":\"" + Json(codigo) + "\"}");
                                    return;
                                }
                            }
                        }
                        catch
                        {
                            // Ignorar errores temporales de lectura
                        }
                    }

                    Responder(stream, 404, "{\"error\":\"Huella no reconocida\"}");
                    return;
                }

                Responder(stream, 404, "{\"error\":\"Ruta no encontrada\"}");
            }
            catch (Exception ex)
            {
                Log("ERROR REQUEST: " + ex);
                try
                {
                    if (stream != null)
                    {
                        Responder(stream, 500, "{\"error\":\"" + Json(MensajeError(ex)) + "\"}");
                    }
                }
                catch { }
            }
            finally
            {
                try
                {
                    if (stream != null) stream.Close();
                    cliente.Close();
                }
                catch { }
            }
        }

        private static string RutaHuella(string codigo)
        {
            var limpio = Regex.Replace(codigo ?? "", "[^a-zA-Z0-9_-]", "");
            return Path.Combine(CarpetaHuellas, limpio + ".fpt");
        }

        private static PeticionHttp LeerPeticion(NetworkStream stream)
        {
            var buffer = new byte[1024 * 1024];
            var leidos = stream.Read(buffer, 0, buffer.Length);
            var texto = Encoding.UTF8.GetString(buffer, 0, leidos);
            var separador = texto.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            var encabezados = separador >= 0 ? texto.Substring(0, separador) : texto;
            var body = separador >= 0 ? texto.Substring(separador + 4) : "";
            var lineas = encabezados.Split(new[] { "\r\n" }, StringSplitOptions.None);
            var primera = lineas[0].Split(' ');
            var contentLength = 0;

            foreach (var linea in lineas)
            {
                if (linea.StartsWith("Content-Length:", StringComparison.OrdinalIgnoreCase))
                {
                    int.TryParse(linea.Substring("Content-Length:".Length).Trim(), out contentLength);
                }
            }

            var bodyBytesActuales = Encoding.UTF8.GetByteCount(body);
            while (bodyBytesActuales < contentLength)
            {
                leidos = stream.Read(buffer, 0, buffer.Length);
                if (leidos <= 0) break;

                var bloque = Encoding.UTF8.GetString(buffer, 0, leidos);
                body += bloque;
                bodyBytesActuales += Encoding.UTF8.GetByteCount(bloque);
            }

            return new PeticionHttp
            {
                Method = primera.Length > 0 ? primera[0] : "",
                Path = primera.Length > 1 ? primera[1] : "/",
                Body = body
            };
        }

        private static void Responder(NetworkStream stream, int codigo, string json)
        {
            var estado = codigo == 200 ? "OK" : codigo == 204 ? "No Content" : codigo == 400 ? "Bad Request" : codigo == 404 ? "Not Found" : "Internal Server Error";
            var bytes = Encoding.UTF8.GetBytes(json ?? "");
            var header =
                "HTTP/1.1 " + codigo + " " + estado + "\r\n" +
                "Content-Type: application/json; charset=utf-8\r\n" +
                "Access-Control-Allow-Origin: *\r\n" +
                "Access-Control-Allow-Headers: Content-Type\r\n" +
                "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n" +
                "Content-Length: " + bytes.Length + "\r\n" +
                "Connection: close\r\n\r\n";

            var headerBytes = Encoding.ASCII.GetBytes(header);
            stream.Write(headerBytes, 0, headerBytes.Length);
            if (bytes.Length > 0)
            {
                stream.Write(bytes, 0, bytes.Length);
            }
        }

        private static string ExtraerJson(string json, string campo)
        {
            var match = Regex.Match(json ?? "", "\"" + Regex.Escape(campo) + "\"\\s*:\\s*\"([^\"]*)\"");
            return match.Success ? Regex.Unescape(match.Groups[1].Value) : "";
        }

        private static List<string> ExtraerArreglo(string json, string campo)
        {
            var valores = new List<string>();
            var match = Regex.Match(json ?? "", "\"" + Regex.Escape(campo) + "\"\\s*:\\s*\\[(.*?)\\]", RegexOptions.Singleline);
            if (!match.Success) return valores;

            foreach (Match item in Regex.Matches(match.Groups[1].Value, "\"([^\"]*)\""))
            {
                valores.Add(Regex.Unescape(item.Groups[1].Value));
            }
            return valores;
        }

        private static int ExtraerEntero(string json, string campo, int valorInicial)
        {
            var match = Regex.Match(json ?? "", "\"" + Regex.Escape(campo) + "\"\\s*:\\s*(\\d+)");
            if (!match.Success) return valorInicial;

            int valor;
            return int.TryParse(match.Groups[1].Value, out valor) ? valor : valorInicial;
        }

        private static string Json(string valor)
        {
            return (valor ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        private static string MensajeError(Exception ex)
        {
            var partes = new List<string>();
            var actual = ex;

            while (actual != null)
            {
                if (!string.IsNullOrWhiteSpace(actual.Message) && !partes.Contains(actual.Message))
                {
                    partes.Add(actual.Message);
                }
                actual = actual.InnerException;
            }

            return string.Join(" - ", partes.ToArray());
        }
    }

    internal sealed class PeticionHttp
    {
        public string Method;
        public string Path;
        public string Body;
    }

    public enum ModoOperacion { Inactivo, Registro, Lectura }

    public static class CapturadorGlobal
    {
        private static DPFP.Capture.Capture _capturador;
        private static Form _ventana;
        private static readonly object _lock = new object();

        // Estado compartido con las peticiones
        public static ModoOperacion ModoActual = ModoOperacion.Inactivo;
        public static ManualResetEventSlim EventoListo = new ManualResetEventSlim(false);
        public static Exception ErrorActual = null;
        public static Template PlantillaRegistro = null;
        public static FeatureSet MuestraLectura = null;
        public static Enrollment Enrolador = null;

        public static void Iniciar()
        {
            var hilo = new Thread(LoopPrincipal);
            hilo.SetApartmentState(ApartmentState.STA);
            hilo.IsBackground = true;
            hilo.Name = "HiloDigitalPersona";
            hilo.Start();

            // Pequeña espera para que inicie la ventana y el capturador
            Thread.Sleep(1000);
        }

        private static void LoopPrincipal()
        {
            try
            {
                _ventana = new Form();
                _ventana.ShowInTaskbar = false;
                _ventana.WindowState = FormWindowState.Minimized;
                
                var handle = _ventana.Handle; // Fuerza la creacion de la ventana nativa
                Program.Log("HILO LECTOR: Ventana oculta inicializada. Handle: " + handle);

                _capturador = new DPFP.Capture.Capture(DPFP.Capture.Priority.Low);
                var handler = new LectorHandler();
                _capturador.EventHandler = handler;
                
                // Prioridad baja es obligatoria para servicios en segundo plano
                _capturador.StartCapture();
                Program.Log("HILO LECTOR: Capturador de huellas activado correctamente con prioridad Low.");

                // Iniciar el message pump nativo de Windows (Obligatorio para que dispare los eventos)
                Application.Run();
            }
            catch (Exception ex)
            {
                Program.Log("ERROR FATAL EN HILO LECTOR: " + ex);
            }
            finally
            {
                if (_capturador != null)
                {
                    try { _capturador.StopCapture(); } catch { }
                    try { _capturador.Dispose(); } catch { }
                }
            }
        }

        public static Template Registrar(int timeoutSegundos)
        {
            lock (_lock)
            {
                ModoActual = ModoOperacion.Registro;
                Enrolador = new Enrollment();
                PlantillaRegistro = null;
                ErrorActual = null;
                EventoListo.Reset();
                Program.Log("PETICION: Modo cambiado a REGISTRO. Esperando lecturas...");
            }

            if (!EventoListo.Wait(TimeSpan.FromSeconds(timeoutSegundos)))
            {
                lock (_lock) { ModoActual = ModoOperacion.Inactivo; }
                throw new TimeoutException("Tiempo agotado esperando la huella.");
            }

            lock (_lock)
            {
                ModoActual = ModoOperacion.Inactivo;
                if (ErrorActual != null) throw ErrorActual;
                return PlantillaRegistro;
            }
        }

        public static FeatureSet Leer(int timeoutSegundos)
        {
            lock (_lock)
            {
                ModoActual = ModoOperacion.Lectura;
                MuestraLectura = null;
                ErrorActual = null;
                EventoListo.Reset();
                Program.Log("PETICION: Modo cambiado a LECTURA. Esperando huella...");
            }

            if (!EventoListo.Wait(TimeSpan.FromSeconds(timeoutSegundos)))
            {
                lock (_lock) { ModoActual = ModoOperacion.Inactivo; }
                throw new TimeoutException("Tiempo agotado esperando la huella.");
            }

            lock (_lock)
            {
                ModoActual = ModoOperacion.Inactivo;
                if (ErrorActual != null) throw ErrorActual;
                return MuestraLectura;
            }
        }
    }

    internal class LectorHandler : DPFP.Capture.EventHandler
    {
        private readonly object _sync = new object();

        public void OnComplete(object capture, string readerSerialNumber, Sample sample)
        {
            Program.Log("LECTOR: ¡Huella capturada con éxito!");
            
            lock (_sync)
            {
                if (CapturadorGlobal.ModoActual == ModoOperacion.Inactivo)
                {
                    Program.Log("LECTOR: Ignorando huella porque no hay peticion activa.");
                    return;
                }

                try
                {
                    if (CapturadorGlobal.ModoActual == ModoOperacion.Registro)
                    {
                        var features = Extraer(sample, DataPurpose.Enrollment);
                        if (features == null)
                        {
                            Program.Log("REGISTRO: Muestra de baja calidad, se ignora.");
                            return;
                        }

                        if (CapturadorGlobal.Enrolador.TemplateStatus != Enrollment.Status.Ready && CapturadorGlobal.Enrolador.TemplateStatus != Enrollment.Status.Failed)
                        {
                            CapturadorGlobal.Enrolador.AddFeatures(features);
                            Program.Log("REGISTRO: Muestra agregada. Faltan: " + CapturadorGlobal.Enrolador.FeaturesNeeded);
                        }

                        if (CapturadorGlobal.Enrolador.TemplateStatus == Enrollment.Status.Ready)
                        {
                            Program.Log("REGISTRO: Plantilla completada.");
                            CapturadorGlobal.PlantillaRegistro = CapturadorGlobal.Enrolador.Template;
                            CapturadorGlobal.EventoListo.Set();
                        }
                        else if (CapturadorGlobal.Enrolador.TemplateStatus == Enrollment.Status.Failed)
                        {
                            Program.Log("REGISTRO: Falló la creacion de la plantilla.");
                            CapturadorGlobal.ErrorActual = new InvalidOperationException("La captura falló. Intenta registrar la huella otra vez.");
                            CapturadorGlobal.EventoListo.Set();
                        }
                    }
                    else if (CapturadorGlobal.ModoActual == ModoOperacion.Lectura)
                    {
                        var features = Extraer(sample, DataPurpose.Verification);
                        if (features != null)
                        {
                            Program.Log("LECTURA: Muestra de verificación lista.");
                            CapturadorGlobal.MuestraLectura = features;
                            CapturadorGlobal.EventoListo.Set();
                        }
                        else
                        {
                            Program.Log("LECTURA: Muestra de baja calidad.");
                        }
                    }
                }
                catch (Exception ex)
                {
                    Program.Log("ERROR LECTOR OnComplete: " + ex);
                    CapturadorGlobal.ErrorActual = ex;
                    CapturadorGlobal.EventoListo.Set();
                }
            }
        }

        public void OnFingerGone(object capture, string readerSerialNumber)
        {
            // Program.Log("LECTOR: Dedo retirado.");
        }

        public void OnFingerTouch(object capture, string readerSerialNumber)
        {
            Program.Log("LECTOR: ¡Dedo detectado en el sensor!");
        }

        public void OnReaderConnect(object capture, string readerSerialNumber)
        {
            Program.Log("LECTOR: Dispositivo conectado físicamente. Serial: " + readerSerialNumber);
        }

        public void OnReaderDisconnect(object capture, string readerSerialNumber)
        {
            Program.Log("LECTOR: Dispositivo desconectado físicamente.");
        }

        public void OnSampleQuality(object capture, string readerSerialNumber, CaptureFeedback captureFeedback)
        {
            Program.Log("LECTOR: Calidad de la muestra: " + captureFeedback);
        }

        private static FeatureSet Extraer(Sample sample, DataPurpose purpose)
        {
            var extractor = new FeatureExtraction();
            var feedback = CaptureFeedback.None;
            var features = new FeatureSet();
            try
            {
                extractor.CreateFeatureSet(sample, purpose, ref feedback, ref features);
            }
            catch (Exception ex)
            {
                Program.Log("ERROR EXTRACCION: " + ex.Message);
                return null;
            }

            if (feedback != CaptureFeedback.Good)
            {
                Program.Log("LECTOR: Muestra rechazada por calidad: " + feedback);
            }
            return feedback == CaptureFeedback.Good ? features : null;
        }
    }
}
