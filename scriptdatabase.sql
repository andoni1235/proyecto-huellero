USE restaurante_db;

-- ------------------------------------------------------------
-- Tabla: estudiantes
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS estudiantes (
    id_estudiante INT          NOT NULL AUTO_INCREMENT,
    documento     VARCHAR(20)  NOT NULL,
    nombre        VARCHAR(50)  NOT NULL,
    apellido      VARCHAR(50)  NOT NULL,
    grado         VARCHAR(10)  NOT NULL,
    estado        ENUM('activo','inactivo') NOT NULL DEFAULT 'activo',
    huella        BLOB,
    PRIMARY KEY (id_estudiante),
    UNIQUE KEY uq_documento (documento)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Tabla: encargados
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS encargados (
    id_encargado INT          NOT NULL AUTO_INCREMENT,
    nombre       VARCHAR(100) NOT NULL,
    cargo        VARCHAR(50)  NOT NULL,
    turno_id     INT          NOT NULL,
    activo       TINYINT(1)   NOT NULL DEFAULT 1,
    PRIMARY KEY (id_encargado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Tabla: accesos
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accesos (
    id_accesos    INT  NOT NULL AUTO_INCREMENT,
    id_estudiante INT  NOT NULL,
    id_encargado  INT  NOT NULL,
    fecha         DATE,
    hora          TIME,
    PRIMARY KEY (id_accesos),
    CONSTRAINT fk_accesos_estudiante
        FOREIGN KEY (id_estudiante) REFERENCES estudiantes (id_estudiante)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_accesos_encargado
        FOREIGN KEY (id_encargado) REFERENCES encargados (id_encargado)
        ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Tabla: asistencias
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS asistencias (
    id_asistencia INT      NOT NULL AUTO_INCREMENT,
    fecha_hora    DATETIME,
    observaciones TEXT,
    id_estudiante INT      NOT NULL,
    id_encargado  INT      NOT NULL,
    id_accesos    INT,
    PRIMARY KEY (id_asistencia),
    CONSTRAINT fk_asistencias_estudiante
        FOREIGN KEY (id_estudiante) REFERENCES estudiantes (id_estudiante)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_asistencias_encargado
        FOREIGN KEY (id_encargado) REFERENCES encargados (id_encargado)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_asistencias_accesos
        FOREIGN KEY (id_accesos) REFERENCES accesos (id_accesos)
        ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ------------------------------------------------------------
-- Tabla: registros_accesos
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registros_accesos (
    id_registro        INT  NOT NULL AUTO_INCREMENT,
    observaciones      TEXT,
    accesos_id_accesos INT  NOT NULL,
    PRIMARY KEY (id_registro),
    CONSTRAINT fk_registros_accesos
        FOREIGN KEY (accesos_id_accesos) REFERENCES accesos (id_accesos)
        ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;restaurante_db