// HU-06 y HU-07: notificaciones.
// El envío real de SMS y correo se hace a través de un proveedor externo. En este proyecto académico
// el "proveedor" es simulado: el mensaje se escribe en la consola y queda registrado en la tabla notificaciones.
const { ahoraLocal } = require('../utils/turnos');

function proveedorSimulado(canal, destino, mensaje) {
  if (process.env.NODE_ENV !== 'test') console.log(`[${canal.toUpperCase()} → ${destino}] ${mensaje}`);
}

function datosCita(db, citaId) {
  return db.prepare(`
    SELECT c.id, c.codigo, c.fecha_hora, u.nombres, u.correo, u.telefono, m.nombres AS medico
    FROM citas c JOIN usuarios u ON u.id = c.paciente_id JOIN medicos m ON m.id = c.medico_id
    WHERE c.id = ?`).get(citaId);
}

function registrar(db, citaId, canal, tipo) {
  // UNIQUE (cita_id, canal, tipo) garantiza un solo mensaje de cada tipo por cita.
  const info = db.prepare('INSERT OR IGNORE INTO notificaciones (cita_id, canal, tipo) VALUES (?, ?, ?)').run(citaId, canal, tipo);
  return info.changes === 1;
}

function enviarConfirmacionCorreo(db, citaId) {
  const c = datosCita(db, citaId);
  if (!c || !registrar(db, citaId, 'correo', 'confirmacion')) return false;
  const [fecha, hora] = c.fecha_hora.split('T');
  proveedorSimulado('correo', c.correo, `Hola ${c.nombres}, su cita ${c.codigo} con ${c.medico} quedó reservada para el ${fecha} a las ${hora}.`);
  return true;
}

// Busca las citas de las próximas 24 horas que aún no tienen recordatorio y envía un SMS a cada una.
function enviarRecordatorios(db, ahora = new Date()) {
  const limite = ahoraLocal(new Date(ahora.getTime() + 24 * 3600 * 1000));
  const pendientes = db.prepare(`
    SELECT c.id FROM citas c
    WHERE c.estado = 'reservada' AND c.fecha_hora > ? AND c.fecha_hora <= ?
      AND NOT EXISTS (SELECT 1 FROM notificaciones n WHERE n.cita_id = c.id AND n.canal = 'sms' AND n.tipo = 'recordatorio')`)
    .all(ahoraLocal(ahora), limite);

  let enviados = 0;
  for (const { id } of pendientes) {
    const c = datosCita(db, id);
    if (!c.telefono || !registrar(db, id, 'sms', 'recordatorio')) continue;
    const [fecha, hora] = c.fecha_hora.split('T');
    proveedorSimulado('sms', c.telefono, `MediTurno: recuerde su cita ${c.codigo} con ${c.medico} el ${fecha} a las ${hora}. Si no puede asistir, cancélela en la app.`);
    enviados++;
  }
  return enviados;
}

module.exports = { enviarConfirmacionCorreo, enviarRecordatorios };
