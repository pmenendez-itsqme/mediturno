const express = require('express');
const { requiereAuth, requiereRol } = require('../middleware/auth');
const { seCruzan, fechaISO } = require('../utils/turnos');
const { enviarRecordatorios } = require('../services/notificaciones');

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

module.exports = function adminRoutes(db) {
  const r = express.Router();
  r.use(requiereAuth, requiereRol('recepcion', 'admin'));

  // HU-09: panel de citas del día
  r.get('/citas', (req, res) => {
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(req.query.fecha || '') ? req.query.fecha : fechaISO(new Date());
    res.json(db.prepare(`
      SELECT c.id, c.codigo, c.fecha_hora, c.estado, u.nombres AS paciente, u.cedula, u.telefono,
             m.nombres AS medico, e.nombre AS especialidad
      FROM citas c JOIN usuarios u ON u.id = c.paciente_id
      JOIN medicos m ON m.id = c.medico_id JOIN especialidades e ON e.id = m.especialidad_id
      WHERE substr(c.fecha_hora, 1, 10) = ? AND c.estado != 'cancelada'
      ORDER BY c.fecha_hora, m.nombres`).all(fecha));
  });

  r.patch('/citas/:id/estado', (req, res) => {
    const { estado } = req.body || {};
    if (!['atendida', 'ausente'].includes(estado)) return res.status(400).json({ error: 'Estado no válido.' });
    const info = db.prepare(`UPDATE citas SET estado = ? WHERE id = ? AND estado IN ('reservada','atendida','ausente')`)
      .run(estado, Number(req.params.id));
    if (!info.changes) return res.status(404).json({ error: 'Cita no encontrada.' });
    res.json({ ok: true });
  });

  // HU-08: horarios de los médicos
  r.get('/medicos/:id/horarios', (req, res) => {
    const id = Number(req.params.id);
    res.json({
      horarios: db.prepare('SELECT * FROM horarios WHERE medico_id = ? ORDER BY dia_semana, hora_inicio').all(id),
      dias_libres: db.prepare('SELECT * FROM dias_libres WHERE medico_id = ? ORDER BY fecha').all(id),
    });
  });

  r.post('/medicos/:id/horarios', (req, res) => {
    const medico_id = Number(req.params.id);
    const { dia_semana, hora_inicio, hora_fin } = req.body || {};
    const dia = Number(dia_semana);
    if (!db.prepare('SELECT id FROM medicos WHERE id = ?').get(medico_id)) return res.status(404).json({ error: 'Médico no encontrado.' });
    if (!Number.isInteger(dia) || dia < 0 || dia > 6 || !HORA_RE.test(hora_inicio || '') || !HORA_RE.test(hora_fin || '') || hora_inicio >= hora_fin) {
      return res.status(400).json({ error: 'Datos del horario no válidos.' });
    }
    const nuevo = { dia_semana: dia, hora_inicio, hora_fin };
    const existentes = db.prepare('SELECT * FROM horarios WHERE medico_id = ?').all(medico_id);
    if (existentes.some(h => seCruzan(h, nuevo))) {
      return res.status(409).json({ error: 'El horario se cruza con otro bloque del mismo médico.' });
    }
    const info = db.prepare('INSERT INTO horarios (medico_id, dia_semana, hora_inicio, hora_fin) VALUES (?, ?, ?, ?)')
      .run(medico_id, dia, hora_inicio, hora_fin);
    res.status(201).json({ id: Number(info.lastInsertRowid), medico_id, ...nuevo });
  });

  r.delete('/horarios/:id', (req, res) => {
    const info = db.prepare('DELETE FROM horarios WHERE id = ?').run(Number(req.params.id));
    if (!info.changes) return res.status(404).json({ error: 'Horario no encontrado.' });
    res.json({ ok: true });
  });

  r.post('/medicos/:id/dias-libres', (req, res) => {
    const { fecha } = req.body || {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return res.status(400).json({ error: 'Fecha no válida.' });
    db.prepare('INSERT OR IGNORE INTO dias_libres (medico_id, fecha) VALUES (?, ?)').run(Number(req.params.id), fecha);
    res.status(201).json({ ok: true });
  });

  // HU-10: reporte mensual de ausentismo
  r.get('/reportes/ausentismo', (req, res) => {
    const mes = /^\d{4}-\d{2}$/.test(req.query.mes || '') ? req.query.mes : fechaISO(new Date()).slice(0, 7);
    const filas = db.prepare(`
      SELECT m.nombres AS medico, e.nombre AS especialidad,
             SUM(c.estado = 'atendida') AS atendidas,
             SUM(c.estado = 'ausente')  AS ausentes
      FROM citas c JOIN medicos m ON m.id = c.medico_id JOIN especialidades e ON e.id = m.especialidad_id
      WHERE substr(c.fecha_hora, 1, 7) = ? AND c.estado IN ('atendida','ausente')
      GROUP BY m.id ORDER BY m.nombres`).all(mes);
    const tot = filas.reduce((a, f) => ({ atendidas: a.atendidas + f.atendidas, ausentes: a.ausentes + f.ausentes }), { atendidas: 0, ausentes: 0 });
    const pct = (aus, at) => (aus + at ? Math.round((aus / (aus + at)) * 1000) / 10 : 0);
    res.json({
      mes,
      por_medico: filas.map(f => ({ ...f, porcentaje_ausentismo: pct(f.ausentes, f.atendidas) })),
      total: { ...tot, porcentaje_ausentismo: pct(tot.ausentes, tot.atendidas) },
    });
  });

  // HU-06: ejecutar manualmente la tarea de recordatorios (también corre sola cada 10 minutos)
  r.post('/recordatorios/ejecutar', (req, res) => {
    res.json({ enviados: enviarRecordatorios(db) });
  });

  return r;
};
