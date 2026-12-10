const path = require('node:path');
const express = require('express');
const authRoutes = require('./routes/auth');
const citasRoutes = require('./routes/citas');
const adminRoutes = require('./routes/admin');

function crearApp(db) {
  const app = express();
  app.use(express.json({ limit: '20kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.get('/api/salud', (req, res) => res.json({ ok: true, servicio: 'mediturno' }));
  app.use('/api/auth', authRoutes(db));
  app.use('/api/admin', adminRoutes(db));
  app.use('/api', citasRoutes(db));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON no válido.' });
    console.error(err);
    res.status(500).json({ error: 'Error interno del servidor.' });
  });
  return app;
}

module.exports = { crearApp };
