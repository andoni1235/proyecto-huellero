const mysql = require('mysql2/promise');
require('dotenv').config();

async function test() {
    console.log('--- DIAGNÓSTICO DE BASE DE DATOS ---');
    console.log('Cargando configuración de .env...');
    console.log(`Host: ${process.env.DB_HOST}`);
    console.log(`Usuario: ${process.env.DB_USER}`);
    console.log(`Base de datos: ${process.env.DB_NAME}`);
    
    try {
        const conn = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME
        });

        console.log('✅ Conexión establecida con éxito.');

        const [tables] = await conn.query('SHOW TABLES');
        const listaTablas = tables.map(t => Object.values(t)[0]);
        console.log('Tablas detectadas:', listaTablas.length > 0 ? listaTablas.join(', ') : 'Ninguna');

        const requeridas = ['estudiantes', 'registros'];
        const faltantes = requeridas.filter(t => !listaTablas.includes(t));

        if (faltantes.length === 0) {
            console.log('✅ Todas las tablas requeridas existen.');
            const [count] = await conn.query('SELECT COUNT(*) as total FROM estudiantes');
            console.log(`Estudiantes registrados: ${count[0].total}`);
        } else {
            console.log('❌ Faltan tablas:', faltantes.join(', '));
            console.log('Sugerencia: Ejecuta el contenido de "database.sql" en tu consola de MySQL.');
        }

        await conn.end();
    } catch (error) {
        console.error('❌ Error capturado:', error.message);
        if (error.code === 'ER_BAD_DB_ERROR') {
            console.log('La base de datos "' + process.env.DB_NAME + '" no existe. Debes crearla primero.');
        } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
            console.log('Usuario o contraseña incorrectos en el archivo .env.');
        } else if (error.code === 'ECONNREFUSED') {
            console.log('No se pudo conectar al servidor MySQL. ¿Está encendido (XAMPP/WAMP/Servicio MySQL)?');
        }
    }
    console.log('-----------------------------------');
}

test();
