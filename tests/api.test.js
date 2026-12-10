const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { nuevaApp, pacienteNuevo, proximoLunes } = require('./helpers');
const { enviarRecordatorios } = require('../src/services/notificaciones');

let app, db;
beforeEach(() => ({ app, db } = nuevaApp()));

async function registrar(datos = pacienteNuevo()) {
  const r = await request(app).post('/api/auth/registro').send(datos);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.token;
}
async function tokenRecepcion() {
  const r = await request(app).post('/api/auth/login').send({ correo: 'recepcion@mediturno.test', password: 'Recepcion123!' });
  return r.body.token;
}
const auth = t => ({ Authorization: 'Bearer ' + t });

describe('HU-01 · registro', () => {
  test('crea la cuenta y devuelve un token', async () => {
    const r = await request(app).post('/api/auth/registro').send(pacienteNuevo());
    assert.equal(r.status, 201);
    assert.ok(r.body.token);
    assert.equal(r.body.usuario.rol, 'paciente');
  });
  test('muestra el error en el campo cédula si es inválida', async () => {
    const r = await request(app).post('/api/auth/registro').send(pacienteNuevo({ cedula: '1710034066' }));
    assert.equal(r.status, 400);
    assert.ok(r.body.errores.cedula);
  });
  test('no permite registrar dos veces la misma cédula o correo', async () => {
    const p = pacienteNuevo();
    await registrar(p);
    const r = await request(app).post('/api/auth/registro').send({ ...p, correo: 'otro@test.ec' });
    assert.equal(r.status, 409);
  });
});

describe('HU-02 · inicio de sesión', () => {
  test('inicia sesión con credenciales correctas', async () => {
    const p = pacienteNuevo();
    await registrar(p);
    const r = await request(app).post('/api/auth/login').send({ correo: p.correo, password: p.password });
    assert.equal(r.status, 200);
    assert.ok(r.body.token);
  });
  test('bloquea la cuenta tras 5 intentos fallidos', async () => {
    const p = pacienteNuevo();
    await registrar(p);
    for (let i = 0; i < 5; i++) {
      const r = await request(app).post('/api/auth/login').send({ correo: p.correo, password: 'incorrecta' });
      assert.equal(r.status, 401);
    }
    const r = await request(app).post('/api/auth/login').send({ correo: p.correo, password: p.password });
    assert.equal(r.status, 423);
  });
});

describe('HU-03 y HU-04 · disponibilidad y reserva', () => {
  const lunes = proximoLunes();

  test('muestra turnos libres de un médico', async () => {
    const r = await request(app).get(`/api/disponibilidad?medico_id=1&desde=${lunes}&dias=1`);
    assert.equal(r.status, 200);
    assert.equal(r.body.dias[0].fecha, lunes);
    assert.equal(r.body.dias[0].turnos[0], '08:00');
    assert.equal(r.body.dias[0].turnos.length, 12); // 08:00 a 12:00 cada 20 min
  });

  test('reserva un turno, entrega un código y lo quita de la disponibilidad', async () => {
    const t = await registrar();
    const r = await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T08:20` });
    assert.equal(r.status, 201);
    assert.match(r.body.codigo, /^MT-[0-9A-F]{6}$/);
    const d = await request(app).get(`/api/disponibilidad?medico_id=1&desde=${lunes}&dias=1`);
    assert.ok(!d.body.dias[0].turnos.includes('08:20'));
  });

  test('si dos pacientes eligen el mismo turno, solo uno lo obtiene', async () => {
    const [t1, t2] = [await registrar(), await registrar()];
    const turno = { medico_id: 1, fecha_hora: `${lunes}T09:00` };
    const [a, b] = await Promise.all([
      request(app).post('/api/citas').set(auth(t1)).send(turno),
      request(app).post('/api/citas').set(auth(t2)).send(turno),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  });

  test('no permite dos citas activas en la misma especialidad', async () => {
    const t = await registrar();
    await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T08:00` });
    const r = await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T10:00` });
    assert.equal(r.status, 409);
  });

  test('rechaza turnos fuera del horario del médico', async () => {
    const t = await registrar();
    const r = await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T08:10` });
    assert.equal(r.status, 400);
  });

  test('pide iniciar sesión para reservar', async () => {
    const r = await request(app).post('/api/citas').send({ medico_id: 1, fecha_hora: `${lunes}T08:00` });
    assert.equal(r.status, 401);
  });
});

describe('HU-05 · cancelar y reprogramar', () => {
  const lunes = proximoLunes();
  test('al cancelar, el turno vuelve a estar libre', async () => {
    const t = await registrar();
    const c = await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T11:00` });
    const r = await request(app).patch(`/api/citas/${c.body.id}/cancelar`).set(auth(t));
    assert.equal(r.status, 200);
    const d = await request(app).get(`/api/disponibilidad?medico_id=1&desde=${lunes}&dias=1`);
    assert.ok(d.body.dias[0].turnos.includes('11:00'));
  });
  test('reprograma a otro turno del mismo médico', async () => {
    const t = await registrar();
    const c = await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T11:20` });
    const r = await request(app).patch(`/api/citas/${c.body.id}/reprogramar`).set(auth(t)).send({ fecha_hora: `${lunes}T11:40` });
    assert.equal(r.status, 200);
    const mias = await request(app).get('/api/citas/mias').set(auth(t));
    assert.deepEqual(mias.body.map(x => x.estado).sort(), ['cancelada', 'reservada']);
  });
});

describe('HU-11 · roles y permisos', () => {
  test('un paciente no puede entrar al panel de recepción', async () => {
    const t = await registrar();
    const r = await request(app).get('/api/admin/citas').set(auth(t));
    assert.equal(r.status, 403);
  });
});

describe('HU-08, HU-09 y HU-10 · recepción', () => {
  test('no permite horarios que se cruzan', async () => {
    const t = await tokenRecepcion();
    const r = await request(app).post('/api/admin/medicos/1/horarios').set(auth(t))
      .send({ dia_semana: 1, hora_inicio: '11:00', hora_fin: '13:00' });
    assert.equal(r.status, 409);
    const ok = await request(app).post('/api/admin/medicos/1/horarios').set(auth(t))
      .send({ dia_semana: 6, hora_inicio: '08:00', hora_fin: '10:00' });
    assert.equal(ok.status, 201);
  });

  test('un día libre elimina la disponibilidad de ese día', async () => {
    const t = await tokenRecepcion();
    const lunes = proximoLunes();
    await request(app).post('/api/admin/medicos/1/dias-libres').set(auth(t)).send({ fecha: lunes });
    const d = await request(app).get(`/api/disponibilidad?medico_id=1&desde=${lunes}&dias=1`);
    assert.deepEqual(d.body.dias, []);
  });

  test('lista las citas del día y calcula el ausentismo', async () => {
    const lunes = proximoLunes();
    const t1 = await registrar(), t2 = await registrar();
    const a = await request(app).post('/api/citas').set(auth(t1)).send({ medico_id: 1, fecha_hora: `${lunes}T08:00` });
    const b = await request(app).post('/api/citas').set(auth(t2)).send({ medico_id: 1, fecha_hora: `${lunes}T08:20` });
    const tr = await tokenRecepcion();
    const dia = await request(app).get(`/api/admin/citas?fecha=${lunes}`).set(auth(tr));
    assert.equal(dia.body.length, 2);
    await request(app).patch(`/api/admin/citas/${a.body.id}/estado`).set(auth(tr)).send({ estado: 'atendida' });
    await request(app).patch(`/api/admin/citas/${b.body.id}/estado`).set(auth(tr)).send({ estado: 'ausente' });
    const rep = await request(app).get(`/api/admin/reportes/ausentismo?mes=${lunes.slice(0, 7)}`).set(auth(tr));
    assert.equal(rep.body.total.atendidas, 1);
    assert.equal(rep.body.total.ausentes, 1);
    assert.equal(rep.body.total.porcentaje_ausentismo, 50);
  });
});

describe('HU-06 · recordatorios SMS', () => {
  test('envía un solo recordatorio por cita en las 24 h previas', async () => {
    const lunes = proximoLunes();
    const t = await registrar();
    await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${lunes}T10:00` });
    const [y, m, d] = lunes.split('-').map(Number);
    const unDiaAntes = new Date(y, m - 1, d - 1, 12, 0); // domingo 12:00 → la cita es en 22 h
    assert.equal(enviarRecordatorios(db, unDiaAntes), 1);
    assert.equal(enviarRecordatorios(db, unDiaAntes), 0); // no se repite
    const n = db.prepare(`SELECT COUNT(*) AS n FROM notificaciones WHERE canal = 'sms'`).get().n;
    assert.equal(n, 1);
  });
  test('envía la confirmación por correo al reservar', async () => {
    const t = await registrar();
    await request(app).post('/api/citas').set(auth(t)).send({ medico_id: 1, fecha_hora: `${proximoLunes()}T08:40` });
    const n = db.prepare(`SELECT COUNT(*) AS n FROM notificaciones WHERE canal = 'correo'`).get().n;
    assert.equal(n, 1);
  });
});
