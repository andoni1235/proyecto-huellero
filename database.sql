CREATE DATABASE IF NOT EXISTS restaurante_db;
USE restaurante_db;

CREATE TABLE IF NOT EXISTS estudiantes (
    codigo VARCHAR(20) PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    curso VARCHAR(10) NOT NULL,
    estado VARCHAR(20) DEFAULT 'Activo',
    huellaId VARCHAR(255) NULL
);

CREATE TABLE IF NOT EXISTS registros (
    id INT AUTO_INCREMENT PRIMARY KEY,
    fecha DATE NOT NULL,
    hora TIME NOT NULL,
    codigo VARCHAR(20) NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    curso VARCHAR(10) NOT NULL,
    FOREIGN KEY (codigo) REFERENCES estudiantes(codigo) ON DELETE CASCADE
);

-- Insertar algunos datos de ejemplo si la tabla está vacía
INSERT IGNORE INTO estudiantes (codigo, nombre, curso, estado) VALUES 
('10234', 'Juan Perez', '10A', 'Activo'),
('10567', 'Maria Garcia', '9B', 'Activo'),
('10891', 'Carlos Lopez', '11C', 'Activo');
