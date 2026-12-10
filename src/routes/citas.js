const express = require('express');
const crypto = require('node:crypto');
const { requiereAuth, requiereRol } = require('../middleware/auth');
const { calcularDisponibilidad, esTurnoValido, ahoraLocal, fechaISO } = require('../utils/turnos');
const { enviarConfirmacionCorreo } = require('../services/notificaciones');

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

module.exports = function citasRoutes(db) {
  const r = express.Router();

  const medicoPorId = id => db.prepare(`
    SELECT m.*, e.nombre AS especialidad FROM medicos m
    JOIN especialidades e ON e.id = m.especialidad_id WHERE m.id = ?`).get(Number(id));
  const horariosDe = id => db.prepare('SELECT * FROM horarios WHERE medico_id = ?').all(id);
  const diasLibresDe = id => db.prepare('SELECT fecha FROM dias_libres WHERE medico_id = ?').all(id).map(x => x.fecha);

  // Catálogo
  r.get('/especialidades', (req, res) => {
    res.json(db.prepare('SELECT * FROM especialidades ORDER BY nombre').all());
  });

  r.get('/medicos', (req, res) => {
    const { especialidad_id } = req.query;
    const sql = `SELECT m.id, m.nombres, m.duracion_min, e.id AS especialidad_id, e.nombre AS especialidad
                 FROM medicos m JOIN especialidades e ON e.id = m.especialidad_id`;
    res.json(especialidad_id
      ? db.prepare(`${sql} WHERE e.id = ? ORDER BY m.nombres`).all(Number(especialidad_id))
      : db.prepare(`${sql} ORDER BY m.nombres`).all());
  });

  // HU-03: turnos libres por médico
  r.get('/disponibilidad', (req, res) => {
    const medico = medicoPorId(req.query.medico_id);
    if (!medico) return res.status(404).json({ error: 'Médico no encontrado.' });
    const desde = FECHA_RE.test(req.query.desde || '') ? req.query.desde : fechaISO(new Date());
    const dias = Math.min(Math.max(Number(req.query.dias) || 7, 1), 30);
    const ocupados = db.prepare(`SELECT fecha_hora FROM citas WHERE medico_id = ? AND estado = 'reservada'`)
      .all(medico.id).map(x => x.fecha_hora);
    res.json({
      medico: { id: medico.id, nombres: medico.nombres, especialidad: medico.especialidad, duracion_min: medico.duracion_min },
      dias: calcularDisponibilidad({ medico, horarios: horariosDe(medico.id), diasLibres: diasLibresDe(medico.id), ocupados, desde, dias }),
    });
  });

  // HU-04: reservar cita
  r.post('/citas', requiereAuth, requiereRol('paciente'), (req, res) => {
    const { medico_id, fecha_hora } = req.body || {};
    const medico = medicoPorId(medico_id);
    if (!medico) return res.status(404).json({ error: 'Médico no encontrado.' });
    if (!esTurnoValido({ medico, horarios: horariosDe(medico.id), diasLibres: diasLibresDe(medico.id), fechaHora: fecha_hora })) {
      return res.status(400).json({ error: 'El turno elegido no pertenece al horario del médico.' });
    }
    if (fecha_hora <= ahoraLocal()) return res.status(400).json({ error: 'No se puede reservar un turno pasado.' });

    // Regla: una sola cita activa por especialidad
    const activa = db.prepare(`
      SELECT c.id FROM citas c JOIN medicos m ON m.id = c.medico_id
      WHERE c.paciente_id = ? AND c.estado = 'reservada' AND m.especialidad_id = ? AND c.fecha_hora > ?`)
      .get(req.usuario.id, medico.especialidad_id, ahoraLocal());
    if (activa) return res.status(409).json({ error: `Ya tiene una cita activa en ${medico.especialidad}. Cancélela o reprográmela.` });

    const codigo = 'MT-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    try {
      const info = db.prepare('INSERT INTO citas (codigo, paciente_id, medico_id, fecha_hora) VALUES (?, ?, ?, ?)')
        .run(codigo, req.usuario.id, medico.id, fecha_hora);
      const cita = { id: Number(info.lastInsertRowid), codigo, fecha_hora, estado: 'reservada', medico: medico.nombres, especialidad: medico.especialidad };
      enviarConfirmacionCorreo(db, cita.id);
      res.status(201).json(cita);
    } catch (e) {
      // El índice único ux_turno_activo impide que dos pacientes reserven el mismo turno.
      if (String(e.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Ese turno acaba de ser reservado por otro paciente. Elija otro horario.' });
      }
      throw e;
    }
  });

  r.get('/citas/mias', requiereAuth, (req, res) => {
    res.json(db.prepare(`
      SELECT c.id, c.codigo, c.fecha_hora, c.estado, m.nombres AS medico, e.nombre AS especialidad, m.id AS medico_id
      FROM citas c JOIN medicos m ON m.id = c.medico_id JOIN especialidades e ON e.id = m.especialidad_id
      WHERE c.paciente_id = ? ORDER BY c.fecha_hora DESC`).all(req.usuario.id));
  });

  const citaPropia = (req, res) => {
    const cita = db.prepare('SELECT * FROM citas WHERE id = ? AND paciente_id = ?').get(Number(req.params.id), req.usuario.id);
    if (!cita) { res.status(404).json({ error: 'Cita no encontrada.' }); return null; }
    if (cita.estado !== 'reservada' || cita.fecha_hora <= ahoraLocal()) {
      res.status(400).json({ error: 'Solo se pueden modificar citas futuras y activas.' }); return null;
    }
    return cita;
  };

  // HU-05: cancelar
  r.patch('/citas/:id/cancelar', requiereAuth, (req, res) => {
    const cita = citaPropia(req, res);
    if (!cita) return;
    db.prepare(`UPDATE citas SET estado = 'cancelada' WHERE id = ?`).run(cita.id);
    res.json({ ok: true, mensaje: 'Cita cancelada. El turno quedó libre para otro paciente.' });
  });

  // HU-05: reprogramar (mismo médico, nuevo turno)
  r.patch('/citas/:id/reprogramar', requiereAuth, (req, res) => {
    const cita = citaPropia(req, res);
    if (!cita) return;
    const { fecha_hora } = req.body || {};
    const medico = medicoPorId(cita.medico_id);
    if (!esTurnoValido({ medico, horarios: horariosDe(medico.id), diasLibres: diasLibresDe(medico.id), fechaHora: fecha_hora }) ||
        fecha_hora <= ahoraLocal()) {
      return res.status(400).json({ error: 'El nuevo turno no es válido.' });
    }
    try {
      db.exec('BEGIN');
      db.prepare(`UPDATE citas SET estado = 'cancelada' WHERE id = ?`).run(cita.id);
      const codigo = 'MT-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      const info = db.prepare('INSERT INTO citas (codigo, paciente_id, medico_id, fecha_hora) VALUES (?, ?, ?, ?)')
        .run(codigo, req.usuario.id, medico.id, fecha_hora);
      db.exec('COMMIT');
      res.json({ id: Number(info.lastInsertRowid), codigo, fecha_hora, estado: 'reservada', medico: medico.nombres });
    } catch (e) {
      db.exec('ROLLBACK');
      if (String(e.message).includes('UNIQUE')) return res.status(409).json({ error: 'Ese turno ya está ocupado.' });
      throw e;
    }
  });

  return r;
};
