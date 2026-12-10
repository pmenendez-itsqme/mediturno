// Capa de datos: SQLite integrado en Node.js (node:sqlite), sin dependencias nativas.
const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  cedula        TEXT    NOT NULL UNIQUE,
  nombres       TEXT    NOT NULL,
  correo        TEXT    NOT NULL UNIQUE,
  telefono      TEXT,
  password_hash TEXT    NOT NULL,
  rol           TEXT    NOT NULL DEFAULT 'paciente' CHECK (rol IN ('paciente','recepcion','admin')),
  intentos_fallidos INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta   TEXT,
  creado_en     TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS especialidades (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS medicos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  nombres         TEXT    NOT NULL,
  especialidad_id INTEGER NOT NULL REFERENCES especialidades(id),
  duracion_min    INTEGER NOT NULL CHECK (duracion_min IN (15,20,30))
);

-- HU-08: horarios semanales de cada médico (dia_semana: 0 = domingo ... 6 = sábado)
CREATE TABLE IF NOT EXISTS horarios (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  medico_id   INTEGER NOT NULL REFERENCES medicos(id) ON DELETE CASCADE,
  dia_semana  INTEGER NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),
  hora_inicio TEXT    NOT NULL,
  hora_fin    TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS dias_libres (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  medico_id INTEGER NOT NULL REFERENCES medicos(id) ON DELETE CASCADE,
  fecha     TEXT    NOT NULL,
  UNIQUE (medico_id, fecha)
);

CREATE TABLE IF NOT EXISTS citas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo      TEXT    NOT NULL UNIQUE,
  paciente_id INTEGER NOT NULL REFERENCES usuarios(id),
  medico_id   INTEGER NOT NULL REFERENCES medicos(id),
  fecha_hora  TEXT    NOT NULL,             -- 'YYYY-MM-DDTHH:MM' hora local
  estado      TEXT    NOT NULL DEFAULT 'reservada'
              CHECK (estado IN ('reservada','cancelada','atendida','ausente')),
  creada_en   TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
);

-- HU-04: un turno solo puede tener una reserva activa (evita reservas dobles).
CREATE UNIQUE INDEX IF NOT EXISTS ux_turno_activo
  ON citas (medico_id, fecha_hora) WHERE estado = 'reservada';

-- HU-06 / HU-07: registro de notificaciones enviadas (un solo SMS por cita).
CREATE TABLE IF NOT EXISTS notificaciones (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cita_id    INTEGER NOT NULL REFERENCES citas(id) ON DELETE CASCADE,
  canal      TEXT    NOT NULL CHECK (canal IN ('sms','correo')),
  tipo       TEXT    NOT NULL,
  enviada_en TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (cita_id, canal, tipo)
);
`;

function crearDB(archivo = ':memory:') {
  const db = new DatabaseSync(archivo);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  return db;
}

// Datos iniciales ficticios para la demostración.
function sembrar(db) {
  const hay = db.prepare('SELECT COUNT(*) AS n FROM especialidades').get().n;
  if (hay > 0) return;

  const insEsp = db.prepare('INSERT INTO especialidades (nombre) VALUES (?)');
  const insMed = db.prepare('INSERT INTO medicos (nombres, especialidad_id, duracion_min) VALUES (?, ?, ?)');
  const insHor = db.prepare('INSERT INTO horarios (medico_id, dia_semana, hora_inicio, hora_fin) VALUES (?, ?, ?, ?)');

  const general = insEsp.run('Medicina General').lastInsertRowid;
  const pediatria = insEsp.run('Pediatría').lastInsertRowid;
  const cardio = insEsp.run('Cardiología').lastInsertRowid;

  const medicos = [
    ['Dra. Ana Salazar', general, 20, [1, 2, 3, 4, 5], '08:00', '12:00'],
    ['Dr. Jorge Benítez', general, 20, [1, 3, 5], '14:00', '18:00'],
    ['Dra. Lucía Paz', pediatria, 30, [1, 2, 3, 4, 5], '08:00', '13:00'],
    ['Dr. Marco Salazar', cardio, 30, [2, 4], '09:00', '12:00'],
  ];
  for (const [nombre, esp, dur, dias, ini, fin] of medicos) {
    const id = insMed.run(nombre, esp, dur).lastInsertRowid;
    for (const d of dias) insHor.run(id, d, ini, fin);
  }

  db.prepare(`INSERT INTO usuarios (cedula, nombres, correo, telefono, password_hash, rol)
              VALUES (?, ?, ?, ?, ?, 'recepcion')`)
    .run('1710034065', 'Rosa Anchundia (Recepción)', 'recepcion@mediturno.test', '0990000000',
      bcrypt.hashSync('Recepcion123!', 10));
}

module.exports = { crearDB, sembrar };
