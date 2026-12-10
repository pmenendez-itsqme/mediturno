process.env.NODE_ENV = 'test';
const { crearDB, sembrar } = require('../src/db');
const { crearApp } = require('../src/app');
const { fechaISO } = require('../src/utils/turnos');

// Construye una cédula válida a partir de 9 dígitos (calcula el dígito verificador).
function cedulaValida(base9) {
  const coef = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  const suma = coef.reduce((a, c, i) => { const v = Number(base9[i]) * c; return a + (v > 9 ? v - 9 : v); }, 0);
  return base9 + ((10 - (suma % 10)) % 10);
}

// Próximo lunes que esté al menos a 7 días de hoy (para tener turnos en el futuro).
function proximoLunes() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
  return fechaISO(d);
}

function nuevaApp() {
  const db = crearDB(':memory:');
  sembrar(db);
  return { db, app: crearApp(db) };
}

let contador = 100000;
function pacienteNuevo(extra = {}) {
  contador++;
  return {
    cedula: cedulaValida('17' + String(contador).padStart(7, '0')),
    nombres: 'Paciente de Prueba',
    correo: `paciente${contador}@test.ec`,
    telefono: '0991234567',
    password: 'ClaveSegura1',
    ...extra,
  };
}

module.exports = { cedulaValida, proximoLunes, nuevaApp, pacienteNuevo };
