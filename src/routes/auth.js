const express = require('express');
const bcrypt = require('bcryptjs');
const { validarCedula } = require('../utils/validarCedula');
const { firmarToken, requiereAuth } = require('../middleware/auth');

const MAX_INTENTOS = 5;
const BLOQUEO_MIN = 15;
const CORREO_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

module.exports = function authRoutes(db) {
  const r = express.Router();

  // HU-01: registro de paciente
  r.post('/registro', (req, res) => {
    const { cedula, nombres, correo, telefono, password } = req.body || {};
    const errores = {};
    if (!validarCedula(String(cedula || ''))) errores.cedula = 'La cédula no es válida.';
    if (!nombres || String(nombres).trim().length < 3) errores.nombres = 'Ingrese sus nombres completos.';
    if (!CORREO_RE.test(String(correo || ''))) errores.correo = 'El correo no es válido.';
    if (telefono && !/^09\d{8}$/.test(telefono)) errores.telefono = 'El celular debe tener 10 dígitos y empezar con 09.';
    if (!password || String(password).length < 8) errores.password = 'La contraseña debe tener al menos 8 caracteres.';
    if (Object.keys(errores).length) return res.status(400).json({ error: 'Revise los datos ingresados.', errores });

    const existe = db.prepare('SELECT id FROM usuarios WHERE cedula = ? OR correo = ?').get(cedula, correo.toLowerCase());
    if (existe) return res.status(409).json({ error: 'Ya existe una cuenta con esa cédula o correo. Inicie sesión.' });

    const info = db.prepare(`INSERT INTO usuarios (cedula, nombres, correo, telefono, password_hash)
                             VALUES (?, ?, ?, ?, ?)`)
      .run(cedula, nombres.trim(), correo.toLowerCase(), telefono || null, bcrypt.hashSync(password, 10));
    const usuario = { id: Number(info.lastInsertRowid), rol: 'paciente', nombres: nombres.trim() };
    res.status(201).json({ token: firmarToken(usuario), usuario });
  });

  // HU-02: inicio de sesión con bloqueo tras 5 intentos fallidos
  r.post('/login', (req, res) => {
    const { correo, password } = req.body || {};
    const u = db.prepare('SELECT * FROM usuarios WHERE correo = ?').get(String(correo || '').toLowerCase());
    const ahora = new Date();
    if (u && u.bloqueado_hasta && new Date(u.bloqueado_hasta) > ahora) {
      return res.status(423).json({ error: `Cuenta bloqueada por intentos fallidos. Intente después de ${BLOQUEO_MIN} minutos.` });
    }
    if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
      if (u) {
        const intentos = u.intentos_fallidos + 1;
        const bloqueo = intentos >= MAX_INTENTOS ? new Date(ahora.getTime() + BLOQUEO_MIN * 60000).toISOString() : null;
        db.prepare('UPDATE usuarios SET intentos_fallidos = ?, bloqueado_hasta = ? WHERE id = ?')
          .run(bloqueo ? 0 : intentos, bloqueo, u.id);
      }
      return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
    }
    db.prepare('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = ?').run(u.id);
    const usuario = { id: u.id, rol: u.rol, nombres: u.nombres };
    res.json({ token: firmarToken(usuario), usuario });
  });

  r.get('/yo', requiereAuth, (req, res) => res.json({ usuario: req.usuario }));

  return r;
};
