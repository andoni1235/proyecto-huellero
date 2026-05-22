const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5500;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

const dbConfig = {
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'restaurante_db'
};

let pool;

async function connectDB() {
    try {
        pool = await mysql.createPool(dbConfig);
        console.log('✅ Conectado a MySQL (Estructura detectada: id_estudiante, documento, grado)');
        
        // Asegurar que la tabla encargados tenga columna 'huella'
        try {
            await pool.query(`
                ALTER TABLE encargados ADD COLUMN IF NOT EXISTS huella VARCHAR(255) DEFAULT NULL
            `);
        } catch (e) {
            // La columna puede ya existir, ignorar error
        }
    } catch (error) {
        console.error('❌ Error conectando a MySQL:', error.message);
    }
}

// API Endpoints adaptados a tu base de datos real

// Obtener todos los estudiantes (mapeando a los nombres que usa el script.js)
app.get('/api/estudiantes', async (req, res) => {
    try {
        const query = `
            SELECT 
                documento as codigo, 
                CONCAT(nombre, ' ', apellido) as nombre, 
                grado as curso, 
                estado,
                IF(huella IS NOT NULL, documento, NULL) as huellaId
            FROM estudiantes
        `;
        const [rows] = await pool.query(query);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Guardar/Actualizar estudiante
app.post('/api/estudiantes', async (req, res) => {
    const { codigo, nombre, curso, estado, huellaId } = req.body;
    // Dividir nombre y apellido
    const partes = nombre.split(' ');
    const primerNombre = partes[0] || '';
    const apellido = partes.slice(1).join(' ') || '';

    try {
        console.log(`Attempting to register/update student: ${codigo} - ${nombre}`);
        const query = `
            INSERT INTO estudiantes (documento, nombre, apellido, grado, estado, huella)
            VALUES (?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE 
            nombre = VALUES(nombre), apellido = VALUES(apellido), grado = VALUES(grado), estado = VALUES(estado),
            huella = IF(VALUES(huella) IS NOT NULL, VALUES(huella), huella)
        `;
        const valorHuella = huellaId ? codigo : null;
        await pool.query(query, [codigo, primerNombre, apellido, curso, estado.toLowerCase(), valorHuella]);
        console.log(`✅ Student ${codigo} registered successfully`);
        res.json({ success: true });
    } catch (error) {
        console.error(`❌ Error registering student ${codigo}:`, error.message);
        res.status(500).json({ error: error.message });
    }
});

app.delete('/api/estudiantes/:codigo', async (req, res) => {
    try {
        await pool.query('DELETE FROM estudiantes WHERE documento = ?', [req.params.codigo]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/registros', async (req, res) => {
    try {
        // Formateamos la fecha directamente en SQL para evitar líos de zona horaria en JS
        const query = `
            SELECT 
                DATE_FORMAT(fecha, '%Y-%m-%d') as fecha, 
                hora, 
                documento as codigo, 
                nombre_completo as nombre, 
                grado as curso 
            FROM registros 
            ORDER BY id DESC
        `;
        const [rows] = await pool.query(query);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/registros', async (req, res) => {
    const { fecha, hora, codigo, nombre, curso } = req.body;
    try {
        await pool.query(
            'INSERT INTO registros (fecha, hora, documento, nombre_completo, grado) VALUES (?, ?, ?, ?, ?)',
            [fecha, hora, codigo, nombre, curso]
        );
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ======================================
// API ENCARGADOS
// ======================================

// Obtener todos los encargados
app.get('/api/encargados', async (req, res) => {
    try {
        const [rows] = await pool.query(`
            SELECT id_encargado, nombre, cargo, turno_id, activo, huella as huellaId
            FROM encargados
            WHERE activo = 1
        `);
        res.json(rows);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Crear encargado
app.post('/api/encargados', async (req, res) => {
    const { nombre, cargo, turno_id, activo } = req.body;
    try {
        const [result] = await pool.query(
            'INSERT INTO encargados (nombre, cargo, turno_id, activo) VALUES (?, ?, ?, ?)',
            [nombre, cargo, turno_id || 1, activo !== undefined ? activo : 1]
        );
        console.log(`✅ Encargado ${nombre} registrado con ID ${result.insertId}`);
        res.json({ success: true, id: result.insertId });
    } catch (error) {
        console.error('❌ Error registrando encargado:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// Actualizar huella del encargado
app.put('/api/encargados/:id/huella', async (req, res) => {
    const { huellaId } = req.body;
    try {
        await pool.query(
            'UPDATE encargados SET huella = ? WHERE id_encargado = ?',
            [huellaId, req.params.id]
        );
        console.log(`✅ Huella actualizada para encargado ID ${req.params.id}`);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Eliminar encargado
app.delete('/api/encargados/:id', async (req, res) => {
    try {
        await pool.query('UPDATE encargados SET activo = 0 WHERE id_encargado = ?', [req.params.id]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Proxy para el Huellero (Evita problemas de CORS y bloqueos del navegador)
app.use('/api/huellero', async (req, res) => {
    // Extraer la sub-ruta (ej: /registrar)
    const rutaHuellero = req.url === '/' ? '/estado' : req.url;
    const URL_HUELLERO = `http://127.0.0.1:5051${rutaHuellero}`;
    
    try {
        const fetchOptions = {
            method: req.method,
            headers: { 'Content-Type': 'application/json' }
        };
        
        if (['POST', 'PUT'].includes(req.method)) {
            fetchOptions.body = JSON.stringify(req.body);
        }

        const respuesta = await fetch(URL_HUELLERO, fetchOptions);
        const datos = await respuesta.text();
        
        res.status(respuesta.status).send(datos);
    } catch (error) {
        res.status(502).json({ error: 'No se pudo contactar con el servicio del huellero local.' });
    }
});

app.listen(PORT, async () => {
    await connectDB();
    console.log(`🚀 Servidor backend corriendo en http://localhost:${PORT}`);
});
