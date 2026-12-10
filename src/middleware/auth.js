const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET || 'mediturno-dev-secret-cambiar-en-produccion';

function firmarToken(usuario) {
  return jwt.sign({ id: usuario.id, rol: usuario.rol, nombres: usuario.nombres }, SECRET, { expiresIn: '8h' });
}

function requiereAuth(req, res, next) {
  const [tipo, token] = (req.headers.authorization || '').split(' ');
  if (tipo !== 'Bearer' || !token) return res.status(401).json({ error: 'Debe iniciar sesión.' });
  try {
    req.usuario = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'La sesión expiró. Inicie sesión de nuevo.' });
  }
}

// HU-11: roles y permisos.
const requiereRol = (...roles) => (req, res, next) =>
  roles.includes(req.usuario?.rol) ? next() : res.status(403).json({ error: 'No tiene permiso para esta acción.' });

module.exports = { firmarToken, requiereAuth, requiereRol };
