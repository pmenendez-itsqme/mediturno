const fs = require('node:fs');
const path = require('node:path');
const { crearDB, sembrar } = require('./db');
const { crearApp } = require('./app');
const { enviarRecordatorios } = require('./services/notificaciones');

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'mediturno.db');

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = crearDB(DB_FILE);
sembrar(db);

const app = crearApp(db);
app.listen(PORT, () => console.log(`MediTurno escuchando en http://localhost:${PORT}`));

// HU-06: tarea programada de recordatorios por SMS (cada 10 minutos).
setInterval(() => enviarRecordatorios(db), 10 * 60 * 1000).unref();
