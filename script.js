const CLAVE_ESTUDIANTES = "restaurante_estudiantes";
const CLAVE_REGISTROS = "restaurante_registros";
const CLAVE_CREDENCIALES_HUELLA = "restaurante_credenciales_huella";
const URL_SERVICIO_HUELLERO = "http://localhost:5500/api/huellero";
const URL_API = "http://localhost:5500/api";

let estudiantes = [];
let registros = [];
let encargados = []; // Lista de encargados
let credencialesHuella = {}; // Se mantendrá para mapeo rápido en memoria

let huelleroOcupado = false;
let monitorHuella = null;
let enModoEscaneo = false;
let estaLogueado = localStorage.getItem("restaurante_sesion") === "true";
let appDesbloqueada = false;
const PASSWORD_ADMIN = "admin123";

// Cargar datos desde la base de datos al iniciar
async function inicializarDatos() {
    try {
        const resEst = await fetch(`${URL_API}/estudiantes`);
        estudiantes = await resEst.json();
        
        const resReg = await fetch(`${URL_API}/registros`);
        registros = await resReg.json();

        // Cargar encargados
        try {
            const resEnc = await fetch(`${URL_API}/encargados`);
            encargados = await resEnc.json();
        } catch (e) {
            console.warn("No se pudieron cargar encargados:", e);
            encargados = [];
        }

        // Sincronizar credenciales de huella en memoria
        credencialesHuella = {};
        estudiantes.forEach(est => {
            if (est.huellaId) {
                credencialesHuella[est.huellaId] = est.codigo;
            }
        });

        actualizarTodo();
    } catch (error) {
        console.error("Error cargando datos de la DB:", error);
    }
}

// Llamar al inicio
inicializarDatos();

async function guardarEstudianteDB(estudiante) {
    try {
        await fetch(`${URL_API}/estudiantes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(estudiante)
        });
    } catch (error) {
        console.error("Error guardando estudiante en DB:", error);
    }
}

function fechaHoy() {
    return new Date().toISOString().split('T')[0];
}

function obtenerDiasHabilesMes() {
    const hoy = new Date();
    const año = hoy.getFullYear();
    const mes = hoy.getMonth();
    const dias = [];
    const fecha = new Date(año, mes, 1);
    
    while (fecha.getMonth() === mes) {
        const diaSemana = fecha.getDay();
        // 0 = Domingo, 6 = Sábado. Solo lunes a viernes (1-5)
        if (diaSemana >= 1 && diaSemana <= 5) {
            dias.push(new Date(fecha).toISOString().split('T')[0]);
        }
        fecha.setDate(fecha.getDate() + 1);
    }
    return dias;
}

async function guardarRegistroDB(registro) {
    try {
        await fetch(`${URL_API}/registros`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(registro)
        });
    } catch (error) {
        console.error("Error guardando registro en DB:", error);
    }
}

// Mantenemos la función guardar solo para compatibilidad temporal o si se requiere algo en localStorage
function guardar() {
    // No hace nada ahora que usamos DB, pero la dejamos para no romper llamadas existentes mientras refactorizamos
}

function iniciales(nombre){
    return nombre
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map(parte => parte[0].toUpperCase())
        .join("");
}

function mostrarMensaje(elemento, texto, tipo){
    if(!elemento){
        console.warn("mostrarMensaje: elemento no encontrado", texto, tipo);
        return;
    }
    elemento.textContent = texto;
    elemento.className = "mensaje " + tipo;
}

function detalleError(error){
    if(!error){
        return "";
    }

    if(error.name === "TypeError" && /fetch|network|conectar/i.test(error.message || "")){
        return "No se pudo conectar con el servicio local del huellero en " + URL_SERVICIO_HUELLERO + ". Inicia el programa del huellero y recarga la pagina.";
    }

    const mensajes = {
        NotAllowedError:"La operacion fue cancelada, expiro el tiempo o el sistema no autorizo el lector.",
        NotSupportedError:"El navegador o el lector no soporta este tipo de autenticacion.",
        SecurityError:"La pagina debe abrirse desde localhost o HTTPS para usar el huellero.",
        InvalidStateError:"Este lector ya tiene una credencial registrada para este estudiante.",
        NotReadableError:"El navegador no pudo leer el dispositivo biometrico.",
        ConstraintError:"El lector no cumple los requisitos solicitados por la pagina.",
        AbortError:"La lectura fue interrumpida antes de terminar."
    };

    return mensajes[error.name] || error.message || "Error desconocido del navegador.";
}

function mensajeCapturaHuella(error){
    const errorTexto = detalleError(error);

    if(errorTexto.includes("No se pudo conectar")){
        return "No se pudo registrar la huella. " + errorTexto;
    }

    if(errorTexto.includes("Tiempo agotado")){
        return "No se pudo registrar la huella. Tiempo agotado esperando la huella. Vuelve a intentar colocando el dedo y asegurando que el lector esta activo.";
    }

    if(/Acceso denegado|E_ACCESSDENIED/i.test(errorTexto)){
        return "No se pudo registrar la huella. Windows o DigitalPersona tiene ocupado el lector. Cierra otros programas biometricos, desconecta y conecta el lector, y vuelve a iniciar el puente como administrador. " + errorTexto;
    }

    return "No se pudo registrar la huella. El servicio local respondio, pero el SDK o el lector fallaron. " + errorTexto;
}

async function llamarServicioHuellero(ruta, opciones = {}){
    const respuesta = await fetch(URL_SERVICIO_HUELLERO + ruta, {
        headers:{
            "Content-Type":"application/json",
            ...(opciones.headers || {})
        },
        ...opciones
    });

    const contenido = await respuesta.text();
    let datos;

    try{
        datos = contenido ? JSON.parse(contenido) : {};
    }catch{
        datos = null;
    }

    if(!respuesta.ok){
        const mensaje = datos && datos.error ? datos.error : contenido || "El servicio del huellero respondio con error.";
        throw new Error(mensaje);
    }

    if(datos && datos.error){
        throw new Error(datos.error);
    }

    return datos;
}

async function servicioHuelleroDisponible(){
    try{
        await llamarServicioHuellero("/estado");
        return true;
    }catch(error){
        return false;
    }
}

function actualizarEstadoLector(){
    const punto = document.getElementById("puntoLector");
    const texto = document.getElementById("textoLector");
    const detalle = document.getElementById("detalleLector");

    if(!punto || !texto || !detalle){
        return;
    }

    servicioHuelleroDisponible().then(disponible => {
        if(disponible){
            punto.className = "punto conectado";
            texto.textContent = "Huellero digital conectado";
            detalle.textContent = "Servicio local activo en " + URL_SERVICIO_HUELLERO;
            return;
        }

        punto.className = "punto alerta";
        texto.textContent = "Huellero sin conectar";
        detalle.textContent = "Inicia el programa local del lector en " + URL_SERVICIO_HUELLERO;
    });
}

function limpiarControl(){
    const mensajeControl = document.getElementById("mensajeControl");
    if(mensajeControl){
        mensajeControl.className = "mensaje";
        mensajeControl.textContent = "";
    }

    const tarjeta = document.getElementById("tarjetaEstudiante");
    if(tarjeta){
        tarjeta.className = "panel tarjeta-estatus";
    }

    const huellaMini = document.getElementById("huellaMini");
    if(huellaMini){
        huellaMini.className = "huella-mini";
    }

    const codigoBuscar = document.getElementById("codigoBuscar");
    if(codigoBuscar){
        codigoBuscar.value = "";
    }
}

function mostrarEstudiante(estudiante){
    const avatar = document.getElementById("avatarEstudiante");
    if(avatar){
        avatar.textContent = iniciales(estudiante.nombre);
    }

    const nombre = document.getElementById("nombreEstudiante");
    if(nombre){
        nombre.textContent = estudiante.nombre;
    }

    const codigo = document.getElementById("codigoEstudiante");
    if(codigo){
        codigo.textContent = estudiante.codigo;
    }

    const curso = document.getElementById("cursoEstudiante");
    if(curso){
        curso.textContent = estudiante.curso;
    }

    const estado = document.getElementById("estadoEstudiante");
    if(estado){
        estado.textContent = estudiante.estado;
    }

    const tarjeta = document.getElementById("tarjetaEstudiante");
    if(tarjeta){
        tarjeta.className = "panel tarjeta-estatus visible";
    }

    const huellaMini = document.getElementById("huellaMini");
    if(huellaMini){
        huellaMini.className = "huella-mini activa";
    }
}

function yaRecibioHoy(codigo){
    return registros.some(registro => registro.codigo === codigo && registro.fecha === fechaHoy());
}

async function validarEntrega(estudiante){
    const mensaje = document.getElementById("mensajeControl");

    if(!estudiante){
        mostrarMensaje(mensaje, "No se encontro ningun estudiante con ese codigo.", "rojo");
        return;
    }

    mostrarEstudiante(estudiante);

    // Normalizar estado a minúsculas para comparar
    const estadoNormalizado = (estudiante.estado || "").toLowerCase();
    if(estadoNormalizado !== "activo"){
        mostrarMensaje(mensaje, "Acceso denegado: el estudiante esta inactivo.", "rojo");
        return;
    }

    const registroPrevio = registros.find(r => r.codigo === estudiante.codigo && r.fecha === fechaHoy());
    if(registroPrevio){
        mostrarMensaje(mensaje, `¡Atención! ${estudiante.nombre} ya recibió su almuerzo hoy a las ${registroPrevio.hora}.`, "amarillo");
        return;
    }

    const ahora = new Date();
    const nuevoRegistro = {
        fecha: fechaHoy(),
        hora: ahora.toLocaleTimeString("es-CO", { hour:"2-digit", minute:"2-digit" }),
        codigo: estudiante.codigo,
        nombre: estudiante.nombre,
        curso: estudiante.curso
    };

    registros.unshift(nuevoRegistro);
    await guardarRegistroDB(nuevoRegistro);
    actualizarTodo();
    mostrarMensaje(mensaje, "Acceso permitido. Almuerzo registrado para " + estudiante.nombre + ".", "verde");
}

async function registrarHuella(codigo){
    const estudiante = estudiantes.find(item => item.codigo === codigo);
    const mensaje = document.getElementById("mensajeEstudiante");

    detenerMonitorHuella();
    enModoEscaneo = false;

    if(huelleroOcupado){
        mostrarMensaje(mensaje, "El huellero ya esta procesando una huella. Espera a que termine.", "amarillo");
        return;
    }

    if(!estudiante){
        mostrarMensaje(mensaje, "No se encontro el estudiante seleccionado.", "rojo");
        return;
    }

    huelleroOcupado = true;
    mostrarMensaje(mensaje, "Solicitando huella para " + estudiante.nombre + "...", "amarillo");

    try{
        const resultado = await llamarServicioHuellero("/registrar", {
            method:"POST",
            body:JSON.stringify({
                codigo:estudiante.codigo,
                nombre:estudiante.nombre,
                curso:estudiante.curso
            })
        });

        const idHuella = resultado.huellaId || resultado.id || estudiante.codigo;
        estudiante.huellaId = idHuella;
        credencialesHuella[idHuella] = estudiante.codigo;
        await guardarEstudianteDB(estudiante);
        actualizarTodo();
        actualizarEstadoLector();
        mostrarMensaje(mensaje, "Huella registrada para " + estudiante.nombre + ".", "verde");
    }catch(error){
        mostrarMensaje(mensaje, mensajeCapturaHuella(error), "rojo");
    }finally{
        huelleroOcupado = false;
    }
}

function resetLector(){
    const dibujo = document.getElementById("dibujoHuella");
    const textoEscaneo = document.getElementById("textoEscaneo");

    if(dibujo){
        dibujo.classList.remove("leyendo");
    }

    if(textoEscaneo){
        textoEscaneo.textContent = "Coloca el dedo en el lector para iniciar la lectura";
    }

    huelleroOcupado = false;
}

async function leerHuella(esAutomatico = false){
    const mensaje = document.getElementById("mensajeControl");
    const textoEscaneo = document.getElementById("textoEscaneo");
    const huellasRegistradas = estudiantes.filter(estudiante => estudiante.huellaId);

    if(huelleroOcupado){
        if(!esAutomatico){
            mostrarMensaje(mensaje, "El huellero ya esta procesando una huella. Espera a que termine.", "amarillo");
        }
        return;
    }

    if(huellasRegistradas.length === 0){
        if(!esAutomatico){
            mostrarMensaje(mensaje, "Primero registra la huella de al menos un estudiante.", "rojo");
        }
        return;
    }

    huelleroOcupado = true;
    const dibujo = document.getElementById("dibujoHuella");
    
    if(!esAutomatico){
        if(dibujo){
            dibujo.classList.add("leyendo");
        }
        if(textoEscaneo){
            textoEscaneo.textContent = "Escaneando huella...";
        }
        mostrarMensaje(mensaje, "Leyendo huella...", "amarillo");
    }

    try{
        const resultado = await llamarServicioHuellero("/leer", {
            method:"POST",
            body:JSON.stringify({
                huellas:huellasRegistradas.map(estudiante => estudiante.huellaId),
                timeoutSegundos:30
            })
        });

        const idHuella = resultado.huellaId || resultado.id;
        const codigo = resultado.codigo || credencialesHuella[idHuella];
        const estudiante = estudiantes.find(item => item.codigo === codigo);

        if(!esAutomatico){
            if(textoEscaneo){
                textoEscaneo.textContent = "Huella reconocida";
            }
        }
        actualizarEstadoLector();
        validarEntrega(estudiante);
    }catch(error){
        if(!esAutomatico){
            resetLector();
            mostrarMensaje(mensaje, "Huella no reconocida o lector sin conectar. " + detalleError(error), "rojo");
        }
    }finally{
        if(!esAutomatico){
            resetLector();
        }
        huelleroOcupado = false;
    }
}

function iniciarMonitorHuella(){
    if(monitorHuella || !enModoEscaneo){
        return;
    }

    const huellasRegistradas = estudiantes.filter(estudiante => estudiante.huellaId);
    if(huellasRegistradas.length === 0){
        return;
    }

    const dibujo = document.getElementById("dibujoHuella");
    if(dibujo){
        dibujo.classList.add("leyendo");
    }

    const textoEscaneo = document.getElementById("textoEscaneo");
    if(textoEscaneo){
        textoEscaneo.textContent = "Coloca el dedo en el lector...";
    }

    const intentarLectura = async () => {
        if(!enModoEscaneo || huelleroOcupado){
            return;
        }

        huelleroOcupado = true;

        try{
            const resultado = await llamarServicioHuellero("/leer", {
                method:"POST",
                body:JSON.stringify({
                    huellas:huellasRegistradas.map(estudiante => estudiante.huellaId),
                    timeoutSegundos:3
                })
            });

            const idHuella = resultado.huellaId || resultado.id;
            const codigo = resultado.codigo || credencialesHuella[idHuella];
            const estudiante = estudiantes.find(item => item.codigo === codigo);

            detenerMonitorHuella();
            
            if(dibujo){
                dibujo.classList.remove("leyendo");
            }
            if(textoEscaneo){
                textoEscaneo.textContent = "Huella reconocida";
            }

            validarEntrega(estudiante);
        }catch(error){
        }finally{
            huelleroOcupado = false;
        }
    };

    monitorHuella = setInterval(intentarLectura, 3500);
    intentarLectura();
}

function detenerMonitorHuella(){
    if(monitorHuella){
        clearInterval(monitorHuella);
        monitorHuella = null;
    }

    const dibujo = document.getElementById("dibujoHuella");
    if(dibujo){
        dibujo.classList.remove("leyendo");
    }

    huelleroOcupado = false;
}

async function quitarHuella(codigo){
    const estudiante = estudiantes.find(item => item.codigo === codigo);
    const mensaje = document.getElementById("mensajeEstudiante");

    if(!estudiante || !estudiante.huellaId){
        return;
    }

    delete credencialesHuella[estudiante.huellaId];
    estudiante.huellaId = null;
    await guardarEstudianteDB(estudiante);
    actualizarTodo();
    mostrarMensaje(mensaje, "Huella eliminada para " + estudiante.nombre + ".", "verde");
}

async function eliminarEstudiante(codigo){
    if(!confirm("¿Estás seguro de que deseas eliminar a este estudiante?")){
        return;
    }
    const estudiante = estudiantes.find(e => e.codigo === codigo);
    if(estudiante && estudiante.huellaId){
        delete credencialesHuella[estudiante.huellaId];
    }
    
    try {
        await fetch(`${URL_API}/estudiantes/${codigo}`, { method: 'DELETE' });
        estudiantes = estudiantes.filter(e => e.codigo !== codigo);
        actualizarTodo();
        const mensaje = document.getElementById("mensajeEstudiante");
        if(mensaje) mostrarMensaje(mensaje, "Estudiante eliminado correctamente.", "verde");
    } catch (error) {
        console.error("Error eliminando estudiante:", error);
    }
}

function buscarPorCodigo(evento){
    evento.preventDefault();
    const codigo = document.getElementById("codigoBuscar").value.trim();
    const estudiante = estudiantes.find(item => item.codigo === codigo);
    validarEntrega(estudiante);
}

async function registrarEstudiante(evento){
    evento.preventDefault();
    const nombre = document.getElementById("nuevoNombre").value.trim();
    const codigo = document.getElementById("nuevoCodigo").value.trim();
    const curso = document.getElementById("nuevoCurso").value.trim().toUpperCase();
    const estado = document.getElementById("nuevoEstado").value;
    const mensaje = document.getElementById("mensajeEstudiante");

    if(estudiantes.some(estudiante => estudiante.codigo === codigo)){
        mostrarMensaje(mensaje, "Ese codigo ya esta registrado.", "rojo");
        return;
    }

    const nuevo = { codigo, nombre, curso, estado };
    estudiantes.push(nuevo);
    await guardarEstudianteDB(nuevo);
    
    evento.target.reset();
    actualizarTodo();
    mostrarMensaje(mensaje, "Estudiante guardado correctamente. Ahora puedes registrar su huella en la lista.", "verde");
}

// ======================================
// ENCARGADOS
// ======================================

async function guardarEncargadoDB(encargado) {
    try {
        await fetch(`${URL_API}/encargados`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(encargado)
        });
    } catch (error) {
        console.error("Error guardando encargado en DB:", error);
    }
}

async function registrarEncargado(evento) {
    evento.preventDefault();
    const nombre = document.getElementById("nombreEncargado").value.trim();
    const cargo = document.getElementById("cargoEncargado").value.trim();
    const mensaje = document.getElementById("mensajeEstudiante");

    if (!nombre || !cargo) {
        mostrarMensaje(mensaje, "Completa todos los campos del encargado.", "rojo");
        return;
    }

    const nuevo = { nombre, cargo, turno_id: 1, activo: 1 };

    try {
        const res = await fetch(`${URL_API}/encargados`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(nuevo)
        });
        const data = await res.json();
        nuevo.id_encargado = data.id;
        encargados.push(nuevo);
        
        document.getElementById("nombreEncargado").value = "";
        document.getElementById("cargoEncargado").value = "";
        actualizarTodo();
        mostrarMensaje(mensaje, "Encargado guardado correctamente. Ahora puedes registrar su huella.", "verde");
    } catch (error) {
        mostrarMensaje(mensaje, "Error guardando encargado: " + error.message, "rojo");
    }
}

async function registrarHuellaEncargado(idEncargado) {
    const encargado = encargados.find(e => e.id_encargado == idEncargado);
    const mensaje = document.getElementById("mensajeEstudiante");

    detenerMonitorHuella();
    enModoEscaneo = false;

    if (huelleroOcupado) {
        mostrarMensaje(mensaje, "El huellero ya esta procesando una huella. Espera a que termine.", "amarillo");
        return;
    }

    if (!encargado) {
        mostrarMensaje(mensaje, "No se encontro el encargado seleccionado.", "rojo");
        return;
    }

    huelleroOcupado = true;
    mostrarMensaje(mensaje, "Solicitando huella para encargado " + encargado.nombre + "...", "amarillo");

    try {
        const resultado = await llamarServicioHuellero("/registrar", {
            method: "POST",
            body: JSON.stringify({
                codigo: "ENC_" + encargado.id_encargado,
                nombre: encargado.nombre,
                curso: encargado.cargo
            })
        });

        const idHuella = resultado.huellaId || resultado.id || ("ENC_" + encargado.id_encargado);
        encargado.huellaId = idHuella;

        // Guardar huella en el servidor
        await fetch(`${URL_API}/encargados/${encargado.id_encargado}/huella`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ huellaId: idHuella })
        });

        actualizarTodo();
        mostrarMensaje(mensaje, "Huella registrada para encargado " + encargado.nombre + ".", "verde");
    } catch (error) {
        mostrarMensaje(mensaje, mensajeCapturaHuella(error), "rojo");
    } finally {
        huelleroOcupado = false;
    }
}

async function eliminarEncargado(idEncargado) {
    if (!confirm("¿Estás seguro de que deseas eliminar a este encargado?")) {
        return;
    }
    try {
        await fetch(`${URL_API}/encargados/${idEncargado}`, { method: 'DELETE' });
        encargados = encargados.filter(e => e.id_encargado != idEncargado);
        actualizarTodo();
        const mensaje = document.getElementById("mensajeEstudiante");
        if (mensaje) mostrarMensaje(mensaje, "Encargado eliminado correctamente.", "verde");
    } catch (error) {
        console.error("Error eliminando encargado:", error);
    }
}

function renderEncargados() {
    const tabla = document.getElementById("tablaEncargados");
    if (!tabla) return;

    if (encargados.length === 0) {
        tabla.innerHTML = `<tr><td colspan="5">No hay encargados registrados.</td></tr>`;
        return;
    }

    tabla.innerHTML = encargados.map(enc => `
        <tr>
            <td>${enc.id_encargado}</td>
            <td>${enc.nombre}</td>
            <td>${enc.cargo}</td>
            <td>
                <span class="estado-huella ${enc.huellaId ? 'registrada' : 'pendiente'}">
                    ${enc.huellaId ? 'Registrada' : 'Pendiente'}
                </span>
            </td>
            <td>
                <button class="mini" data-accion="registrar-huella-encargado" data-id="${enc.id_encargado}">
                    ${enc.huellaId ? 'Cambiar' : 'Registrar'}
                </button>
                <button class="mini peligro" data-accion="eliminar-encargado" data-id="${enc.id_encargado}">Eliminar</button>
            </td>
        </tr>
    `).join("");
}

// ======================================
// PANTALLA DE BLOQUEO
// ======================================

async function verificarHuellaEncargado() {
    const mensaje = document.getElementById("mensajeBloqueo");
    const btn = document.getElementById("btnDesbloquear");
    const icono = document.getElementById("bloqueoIcono");

    // Verificar que hay encargados con huella
    const encargadosConHuella = encargados.filter(e => e.huellaId);

    if (encargadosConHuella.length === 0) {
        mostrarMensaje(mensaje, "No hay encargados con huella registrada. Contacta al administrador para registrar una huella de encargado.", "rojo");
        return;
    }

    if (huelleroOcupado) {
        mostrarMensaje(mensaje, "El huellero esta procesando. Espera un momento.", "amarillo");
        return;
    }

    huelleroOcupado = true;
    btn.classList.add("verificando");
    btn.innerHTML = '<span class="btn-desbloquear-icono">🔄</span> Esperando huella...';
    icono.textContent = "👆";
    mostrarMensaje(mensaje, "Coloca el dedo del encargado en el lector...", "amarillo");

    try {
        const resultado = await llamarServicioHuellero("/leer", {
            method: "POST",
            body: JSON.stringify({
                huellas: encargadosConHuella.map(e => e.huellaId),
                timeoutSegundos: 30
            })
        });

        const idHuella = resultado.huellaId || resultado.id;
        const encargado = encargadosConHuella.find(e => e.huellaId === idHuella);

        if (encargado) {
            icono.textContent = "🔓";
            mostrarMensaje(mensaje, `¡Bienvenido, ${encargado.nombre}! Acceso concedido.`, "verde");
            
            setTimeout(() => {
                desbloquearApp();
            }, 800);
        } else {
            icono.textContent = "❌";
            mostrarMensaje(mensaje, "Huella no reconocida como encargado. Intenta de nuevo.", "rojo");
            btn.classList.remove("verificando");
            btn.innerHTML = '<span class="btn-desbloquear-icono">👆</span> Verificar huella del encargado';
        }
    } catch (error) {
        icono.textContent = "❌";
        mostrarMensaje(mensaje, "Error verificando huella: " + detalleError(error), "rojo");
        btn.classList.remove("verificando");
        btn.innerHTML = '<span class="btn-desbloquear-icono">👆</span> Verificar huella del encargado';
    } finally {
        huelleroOcupado = false;
    }
}

function desbloquearApp() {
    appDesbloqueada = true;
    const pantalla = document.getElementById("pantallaBloqueo");
    const app = document.getElementById("appPrincipal");

    pantalla.classList.add("desbloqueando");

    setTimeout(() => {
        pantalla.style.display = "none";
        app.style.display = "";
        actualizarUIModo();
        actualizarTodo();
    }, 600);
}

function manejarLogin(evento){
    evento.preventDefault();
    const pass = document.getElementById("passAdmin").value;
    const mensaje = document.getElementById("mensajeLogin");

    if(pass === PASSWORD_ADMIN){
        estaLogueado = true;
        localStorage.setItem("restaurante_sesion", true);
        document.getElementById("passAdmin").value = "";
        actualizarUIModo();
        cambiarVista("asistencia"); // Ir a asistencia por defecto al loguear
    } else {
        mostrarMensaje(mensaje, "Contraseña incorrecta.", "rojo");
    }
}

function cerrarSesion(){
    estaLogueado = false;
    localStorage.removeItem("restaurante_sesion");
    actualizarUIModo();
    cambiarVista("control");
}

function actualizarUIModo(){
    const btnModo = document.getElementById("btnModoAdmin");
    const nav = document.querySelector(".bottom-nav");
    
    if(estaLogueado){
        if(btnModo) btnModo.textContent = "Salir Admin";
        if(nav) nav.style.display = "flex";
    } else {
        if(btnModo) btnModo.textContent = "Acceso Admin";
        if(nav) nav.style.display = "none";
    }
}

function renderEstudiantes(){
    const tabla = document.getElementById("tablaEstudiantes");
    tabla.innerHTML = estudiantes
        .map(estudiante => `
            <tr>
                <td>${estudiante.codigo}</td>
                <td>${estudiante.nombre}</td>
                <td>${estudiante.curso}</td>
                <td>${estudiante.estado}</td>
                <td>
                    <span class="estado-huella ${estudiante.huellaId ? "registrada" : "pendiente"}">
                        ${estudiante.huellaId ? "Registrada" : "Pendiente"}
                    </span>
                </td>
                <td>
                    <button class="mini" data-accion="registrar-huella" data-codigo="${estudiante.codigo}">
                        ${estudiante.huellaId ? "Cambiar" : "Registrar"}
                    </button>
                    ${estudiante.huellaId ? `<button class="mini secundario" data-accion="quitar-huella" data-codigo="${estudiante.codigo}">Huella</button>` : ""}
                    <button class="mini peligro" data-accion="eliminar-estudiante" data-codigo="${estudiante.codigo}">Eliminar</button>
                </td>
            </tr>
        `)
        .join("");
}

function renderRegistros(){
    const tabla = document.getElementById("tablaRegistros");
    const lista = document.getElementById("registroList");

    if(lista){
        if(registros.length === 0){
            lista.innerHTML = `<div class="lista-vacia">Aun no hay ingresos registrados.</div>`;
        } else {
            lista.innerHTML = registros
                .map(registro => `
                    <div class="registro-item"><strong>${registro.hora}</strong> - ${registro.nombre} (${registro.curso})</div>
                `)
                .join("");
        }
    }

    if(tabla){
        if(registros.length === 0){
            tabla.innerHTML = `<tr><td colspan="5">Aun no hay entregas registradas.</td></tr>`;
            return;
        }

        tabla.innerHTML = registros
            .map(registro => `
                <tr>
                    <td>${registro.fecha}</td>
                    <td>${registro.hora}</td>
                    <td>${registro.codigo}</td>
                    <td>${registro.nombre}</td>
                    <td>${registro.curso}</td>
                </tr>
            `)
            .join("");
    }
}

function renderAsistencia() {
    const tablaHead = document.querySelector("#vista-asistencia thead tr");
    const tablaBody = document.getElementById("tablaAsistencia");
    const rangoText = document.getElementById("rangoSemana");
    if (!tablaBody || !tablaHead) return;

    const dias = obtenerDiasHabilesMes();
    const nombresMeses = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
    const nombresDiasCortos = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
    
    if (rangoText) {
        const hoy = new Date();
        rangoText.textContent = `Reporte de ${nombresMeses[hoy.getMonth()]} ${hoy.getFullYear()}`;
    }

    // Renderizar cabecera
    tablaHead.innerHTML = `<th>Estudiante</th>` + dias.map(dia => {
        const f = new Date(dia + "T00:00:00");
        return `<th>${nombresDiasCortos[f.getDay()]}<br>${f.getDate()}</th>`;
    }).join("");

    // Renderizar cuerpo
    tablaBody.innerHTML = estudiantes
        .map(estudiante => {
            const celdas = dias.map(dia => {
                const asistio = registros.some(r => r.codigo === estudiante.codigo && r.fecha === dia);
                return `<td class="celda-asistencia ${asistio ? 'presente' : ''}">
                    ${asistio ? '<span class="marca-asistencia">✔</span>' : '<span class="marca-vacia"></span>'}
                </td>`;
            }).join("");

            return `
                <tr>
                    <td class="estudiante-info">
                        <strong>${estudiante.nombre}</strong>
                        <span>${estudiante.curso}</span>
                    </td>
                    ${celdas}
                </tr>
            `;
        })
        .join("");
}

function actualizarResumen(){
    const entregasHoy = registros.filter(registro => registro.fecha === fechaHoy()).length;
    
    const total = document.getElementById("totalEstudiantes");
    if(total){
        total.textContent = estudiantes.length;
    }
    
    const entregas = document.getElementById("totalEntregas");
    if(entregas){
        entregas.textContent = entregasHoy;
    }
    
    const pendientes = document.getElementById("totalPendientes");
    if(pendientes){
        pendientes.textContent = Math.max(estudiantes.length - entregasHoy, 0);
    }
}

function actualizarTodo(){
    renderEstudiantes();
    renderRegistros();
    renderAsistencia();
    renderEncargados();
    actualizarResumen();
}

function cambiarVista(vista){
    const vistasProtegidas = ["asistencia", "reportes", "estudiantes"];
    
    if(vistasProtegidas.includes(vista) && !estaLogueado){
        vista = "login";
    }

    document.querySelectorAll(".menu button").forEach(boton => {
        boton.classList.toggle("activo", boton.dataset.vista === vista);
    });

    document.querySelectorAll(".seccion").forEach(seccion => {
        seccion.classList.remove("activa");
    });

    const vistaElement = document.getElementById("vista-" + vista);
    if(vistaElement){
        vistaElement.classList.add("activa");
    }

    // Ajustar el ancho de la app según la vista
    const appContainer = document.querySelector(".app");
    if(appContainer){
        if(vista === "asistencia" || vista === "estudiantes" || vista === "reportes"){
            appContainer.classList.add("vista-ancha");
        } else {
            appContainer.classList.remove("vista-ancha");
        }
    }

    const titulos = {
        control:"Control de comedor",
        estudiantes:"Registro de estudiantes",
        reportes:"Historial de entregas",
        asistencia:"Asistencia Semanal"
    };
    const tituloVista = document.getElementById("tituloVista");
    if(tituloVista){
        tituloVista.textContent = titulos[vista];
    }

    // Activar o desactivar monitoreo de huella segun la vista
    if(vista === "control"){
        enModoEscaneo = true;
        // iniciarMonitorHuella(); // Desactivado para usar el boton manual
    } else {
        enModoEscaneo = false;
        detenerMonitorHuella();
    }
}

const fechaActual = document.getElementById("fechaActual");
if(fechaActual){
    fechaActual.textContent = new Date().toLocaleDateString("es-CO", {
        weekday:"long",
        year:"numeric",
        month:"long",
        day:"numeric"
    });
}

document.querySelectorAll(".menu button").forEach(boton => {
    boton.addEventListener("click", () => cambiarVista(boton.dataset.vista));
});

const btnModo = document.getElementById("btnModoAdmin");
if(btnModo){
    btnModo.addEventListener("click", () => {
        if(estaLogueado){
            cerrarSesion();
        } else {
            cambiarVista("login");
        }
    });
}

const formLogin = document.getElementById("formLogin");
if(formLogin){
    formLogin.addEventListener("submit", manejarLogin);
}

const areaHuella = document.getElementById("dibujoHuella");
if(areaHuella){
    areaHuella.addEventListener("click", () => leerHuella(false));
}

const botonEscanear = document.getElementById("btnEscanear");
if(botonEscanear){
    botonEscanear.addEventListener("click", () => leerHuella(false));
}

const botonLimpiar = document.getElementById("btnLimpiar");
if(botonLimpiar){
    botonLimpiar.addEventListener("click", limpiarControl);
}

const formBuscar = document.getElementById("formBuscar");
if(formBuscar){
    formBuscar.addEventListener("submit", buscarPorCodigo);
}
document.getElementById("formEstudiante").addEventListener("submit", (evento) => {
    evento.preventDefault();
    const rolSeleccionado = document.querySelector('input[name="rolRegistro"]:checked').value;
    if (rolSeleccionado === "encargado") {
        registrarEncargado(evento);
    } else {
        registrarEstudiante(evento);
    }
});

// Selector de rol toggle
document.querySelectorAll('.rol-opcion').forEach(opcion => {
    opcion.addEventListener('click', () => {
        document.querySelectorAll('.rol-opcion').forEach(o => o.classList.remove('activa'));
        opcion.classList.add('activa');
        
        const rol = opcion.dataset.rol;
        const camposEst = document.getElementById('camposEstudiante');
        const camposEnc = document.getElementById('camposEncargado');
        const btnGuardar = document.getElementById('btnGuardarPersona');

        if (rol === 'encargado') {
            camposEst.style.display = 'none';
            camposEnc.style.display = '';
            btnGuardar.textContent = 'Guardar encargado';
            // Desactivar required de campos de estudiante
            document.getElementById('nuevoNombre').removeAttribute('required');
            document.getElementById('nuevoCodigo').removeAttribute('required');
            document.getElementById('nuevoCurso').removeAttribute('required');
            // Activar required de campos de encargado
            document.getElementById('nombreEncargado').setAttribute('required', '');
            document.getElementById('cargoEncargado').setAttribute('required', '');
        } else {
            camposEst.style.display = '';
            camposEnc.style.display = 'none';
            btnGuardar.textContent = 'Guardar estudiante';
            // Activar required de campos de estudiante
            document.getElementById('nuevoNombre').setAttribute('required', '');
            document.getElementById('nuevoCodigo').setAttribute('required', '');
            document.getElementById('nuevoCurso').setAttribute('required', '');
            // Desactivar required de campos de encargado
            document.getElementById('nombreEncargado').removeAttribute('required');
            document.getElementById('cargoEncargado').removeAttribute('required');
        }
    });
});

// Acciones en tabla de encargados
const tablaEncargados = document.getElementById("tablaEncargados");
if (tablaEncargados) {
    tablaEncargados.addEventListener("click", evento => {
        const boton = evento.target.closest("button[data-accion]");
        if (!boton) return;

        if (boton.dataset.accion === "registrar-huella-encargado") {
            registrarHuellaEncargado(boton.dataset.id);
            return;
        }
        if (boton.dataset.accion === "eliminar-encargado") {
            eliminarEncargado(boton.dataset.id);
        }
    });
}

document.getElementById("tablaEstudiantes").addEventListener("click", evento => {
    const boton = evento.target.closest("button[data-accion]");

    if(!boton){
        return;
    }

    if(boton.dataset.accion === "registrar-huella"){
        registrarHuella(boton.dataset.codigo);
        return;
    }

    if(boton.dataset.accion === "quitar-huella"){
        quitarHuella(boton.dataset.codigo);
        return;
    }

    if(boton.dataset.accion === "eliminar-estudiante"){
        eliminarEstudiante(boton.dataset.codigo);
    }
});
document.getElementById("btnActualizarReporte").addEventListener("click", actualizarTodo);
document.getElementById("btnBorrarRegistros").addEventListener("click", () => {
    if(confirm("¿Estás seguro de que deseas borrar todo el historial de registros?")){
        registros = [];
        actualizarTodo();
        limpiarControl();
        // Nota: Podrías añadir un endpoint DELETE /api/registros si deseas borrarlos físicamente de la DB
    }
});

// Botón de desbloqueo
const btnDesbloquear = document.getElementById("btnDesbloquear");
if (btnDesbloquear) {
    btnDesbloquear.addEventListener("click", verificarHuellaEncargado);
}

actualizarEstadoLector();
actualizarTodo();
actualizarUIModo();

// Iniciar monitoreo en la vista de control por defecto
enModoEscaneo = true;
// iniciarMonitorHuella(); // Desactivado para usar el boton manual

