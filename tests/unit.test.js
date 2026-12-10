const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { validarCedula } = require('../src/utils/validarCedula');
const { generarTurnos, calcularDisponibilidad, esTurnoValido, seCruzan } = require('../src/utils/turnos');
const { cedulaValida } = require('./helpers');

describe('HU-01 · validarCedula', () => {
  test('acepta una cédula con dígito verificador correcto', () => {
    assert.equal(validarCedula('1710034065'), true);
    assert.equal(validarCedula(cedulaValida('091234567')), true);
  });
  test('rechaza un dígito verificador incorrecto', () => {
    assert.equal(validarCedula('1710034066'), false);
  });
  test('rechaza longitud, caracteres, provincia y tercer dígito inválidos', () => {
    assert.equal(validarCedula('171003406'), false);
    assert.equal(validarCedula('17100340AB'), false);
    assert.equal(validarCedula(cedulaValida('251234567')), false); // provincia 25 no existe
    assert.equal(validarCedula(cedulaValida('176234567')), false); // tercer dígito >= 6
    assert.equal(validarCedula(undefined), false);
  });
});

describe('HU-03 · cálculo de turnos', () => {
  const medico = { duracion_min: 20 };
  const horarios = [{ dia_semana: 1, hora_inicio: '08:00', hora_fin: '09:00' }];

  test('genera turnos según la duración de la consulta', () => {
    assert.deepEqual(generarTurnos('08:00', '09:00', 20), ['08:00', '08:20', '08:40']);
    assert.deepEqual(generarTurnos('08:00', '09:00', 30), ['08:00', '08:30']);
    assert.deepEqual(generarTurnos('08:00', '08:50', 20), ['08:00', '08:20']); // no pasa de la hora de fin
  });

  test('excluye turnos ocupados, días libres y días sin horario', () => {
    // 2030-01-07 es lunes
    const ahora = new Date(2030, 0, 1, 10, 0);
    const r = calcularDisponibilidad({
      medico, horarios, diasLibres: ['2030-01-14'], ocupados: ['2030-01-07T08:20'], desde: '2030-01-06', dias: 9, ahora,
    });
    assert.deepEqual(r, [{ fecha: '2030-01-07', turnos: ['08:00', '08:40'] }]);
  });

  test('no ofrece turnos que ya pasaron', () => {
    const ahora = new Date(2030, 0, 7, 8, 30);
    const r = calcularDisponibilidad({ medico, horarios, diasLibres: [], ocupados: [], desde: '2030-01-07', dias: 1, ahora });
    assert.deepEqual(r, [{ fecha: '2030-01-07', turnos: ['08:40'] }]);
  });

  test('valida que un turno pertenezca al horario', () => {
    assert.equal(esTurnoValido({ medico, horarios, diasLibres: [], fechaHora: '2030-01-07T08:40' }), true);
    assert.equal(esTurnoValido({ medico, horarios, diasLibres: [], fechaHora: '2030-01-07T08:10' }), false);
    assert.equal(esTurnoValido({ medico, horarios, diasLibres: [], fechaHora: '2030-01-08T08:00' }), false);
    assert.equal(esTurnoValido({ medico, horarios, diasLibres: ['2030-01-07'], fechaHora: '2030-01-07T08:00' }), false);
  });
});

describe('HU-08 · cruce de horarios', () => {
  test('detecta bloques que se cruzan el mismo día', () => {
    const a = { dia_semana: 1, hora_inicio: '08:00', hora_fin: '12:00' };
    assert.equal(seCruzan(a, { dia_semana: 1, hora_inicio: '11:00', hora_fin: '13:00' }), true);
    assert.equal(seCruzan(a, { dia_semana: 1, hora_inicio: '12:00', hora_fin: '14:00' }), false); // contiguos
    assert.equal(seCruzan(a, { dia_semana: 2, hora_inicio: '09:00', hora_fin: '10:00' }), false);
  });
});
