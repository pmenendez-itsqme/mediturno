// HU-03: cálculo de turnos libres según horarios, duración de consulta, días libres y citas ya reservadas.

const pad = n => String(n).padStart(2, '0');

function aMinutos(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
function aHora(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}
function fechaISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseFecha(yyyyMmDd) {
  const [y, m, d] = yyyyMmDd.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function ahoraLocal(now = new Date()) {
  return `${fechaISO(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

// Genera los inicios de turno de un bloque horario: [08:00, 08:20, ...] sin pasar de hora_fin.
function generarTurnos(horaInicio, horaFin, duracionMin) {
  const out = [];
  for (let t = aMinutos(horaInicio); t + duracionMin <= aMinutos(horaFin); t += duracionMin) out.push(aHora(t));
  return out;
}

/**
 * Devuelve [{ fecha, turnos: ['HH:MM', ...] }] para un médico entre `desde` y `desde + dias - 1`.
 * Excluye días libres, turnos reservados y turnos que ya pasaron.
 */
function calcularDisponibilidad({ medico, horarios, diasLibres, ocupados, desde, dias = 7, ahora = new Date() }) {
  const libres = new Set(diasLibres);
  const tomados = new Set(ocupados);
  const limite = ahoraLocal(ahora);
  const resultado = [];
  const base = parseFecha(desde);

  for (let i = 0; i < dias; i++) {
    const dia = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const fecha = fechaISO(dia);
    if (libres.has(fecha)) continue;
    const bloques = horarios.filter(h => h.dia_semana === dia.getDay());
    const turnos = bloques
      .flatMap(b => generarTurnos(b.hora_inicio, b.hora_fin, medico.duracion_min))
      .filter(h => {
        const fh = `${fecha}T${h}`;
        return fh > limite && !tomados.has(fh);
      })
      .sort();
    if (turnos.length) resultado.push({ fecha, turnos });
  }
  return resultado;
}

// ¿La fecha/hora pedida coincide con un turno válido del médico?
function esTurnoValido({ medico, horarios, diasLibres, fechaHora }) {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(fechaHora || '');
  if (!m) return false;
  const [, fecha, hora] = m;
  if (diasLibres.includes(fecha)) return false;
  const dow = parseFecha(fecha).getDay();
  return horarios
    .filter(h => h.dia_semana === dow)
    .some(b => generarTurnos(b.hora_inicio, b.hora_fin, medico.duracion_min).includes(hora));
}

// Dos bloques del mismo día se cruzan si uno empieza antes de que termine el otro.
function seCruzan(a, b) {
  return a.dia_semana === b.dia_semana &&
    aMinutos(a.hora_inicio) < aMinutos(b.hora_fin) &&
    aMinutos(b.hora_inicio) < aMinutos(a.hora_fin);
}

module.exports = { generarTurnos, calcularDisponibilidad, esTurnoValido, seCruzan, ahoraLocal, fechaISO, aMinutos };
