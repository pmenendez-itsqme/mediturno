// HU-01: validación de la cédula ecuatoriana (algoritmo de módulo 10).
function validarCedula(cedula) {
  if (typeof cedula !== 'string' || !/^\d{10}$/.test(cedula)) return false; // 10 dígitos
  const provincia = Number(cedula.slice(0, 2));
  if ((provincia < 1 || provincia > 24) && provincia !== 30) return false;  // código de provincia (30 = exterior)
  if (Number(cedula[2]) >= 6) return false;                                  // persona natural
  const coef = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  const suma = coef.reduce((acc, c, i) => {
    const v = Number(cedula[i]) * c;
    return acc + (v > 9 ? v - 9 : v);
  }, 0);
  const verificador = (10 - (suma % 10)) % 10;
  return verificador === Number(cedula[9]);                                  // dígito verificador
}

module.exports = { validarCedula };
