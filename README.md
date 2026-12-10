# MediTurno 🩺

[![CI](https://github.com/pmenendez-itsqme/mediturno/actions/workflows/ci.yml/badge.svg)](https://github.com/pmenendez-itsqme/mediturno/actions/workflows/ci.yml)

Sistema web de **turnos médicos en línea** con recordatorios por SMS, desarrollado como proyecto final de la asignatura **Metodología de Desarrollo de Software** (Instituto Tecnológico Superior Quito Metropolitano). El proyecto recorre todo el ciclo de vida del software (SDLC) con la metodología **Scrum**.

> **Problema:** en la Clínica San Rafael (caso ficticio) los pacientes hacen filas de hasta 2 horas para conseguir una cita y el 18 % no asiste sin avisar.
> **Visión:** *“Que cualquier paciente pueda conseguir, cambiar y recordar su cita médica desde el celular en menos de 3 minutos, sin hacer fila.”*

---

## Funcionalidades

| Rol | Puede |
|---|---|
| **Paciente** | Registrarse con su cédula (validada), iniciar sesión, ver turnos libres por especialidad y médico, reservar, ver y cancelar sus citas. |
| **Recepción** | Ver las citas del día, marcarlas como atendidas o ausentes, gestionar horarios y días libres de los médicos, ver el reporte de ausentismo y enviar recordatorios. |
| **Sistema** | Envía la confirmación por correo al reservar y un recordatorio SMS 24 h antes de cada cita (un solo SMS por cita). |

> Los SMS y correos se **simulan**: se muestran en la consola del servidor y se registran en la base de datos. En producción se conectaría un proveedor real.

## Cómo ejecutarlo

Requisitos: **Node.js 22.13 o superior** (se usa la base de datos SQLite que trae Node, sin instalar nada más).

```bash
git clone https://github.com/pmenendez-itsqme/mediturno.git
cd mediturno
npm install
npm start          # abre http://localhost:3000
npm test           # ejecuta las 27 pruebas automatizadas
```

**Cuenta de recepción de demostración:** `recepcion@mediturno.test` / `Recepcion123!`
Para probar como paciente, cree una cuenta en “Crear cuenta”. Cédula válida de ejemplo: `1712345675`.

## Arquitectura

```
Navegador (HTML + CSS + JavaScript)  ──HTTPS/JSON──►  API REST (Node.js + Express, JWT)  ──SQL──►  SQLite
                                                              │
                                                              └──► Notificaciones (SMS / correo simulados)
```

```
mediturno/
├── public/                 Interfaz web (index.html, app.js, styles.css)
├── src/
│   ├── app.js              Configuración de Express y rutas
│   ├── server.js           Arranque del servidor y tarea de recordatorios (cada 10 min)
│   ├── db.js               Esquema de la base de datos y datos iniciales
│   ├── middleware/auth.js  JWT y roles (HU-02, HU-11)
│   ├── routes/             auth.js · citas.js · admin.js
│   ├── services/           notificaciones.js (HU-06, HU-07)
│   └── utils/              validarCedula.js (HU-01) · turnos.js (HU-03)
├── tests/                  Pruebas unitarias y de la API (node:test + supertest)
└── .github/workflows/      Integración continua con GitHub Actions
```

**Decisiones de diseño destacadas**

- **Sin reservas dobles (HU-04):** un índice único parcial en SQLite (`medico_id, fecha_hora WHERE estado = 'reservada'`) garantiza que, si dos pacientes eligen el mismo turno a la vez, solo uno lo obtiene.
- **Un solo SMS por cita:** la tabla `notificaciones` tiene una restricción `UNIQUE (cita_id, canal, tipo)`.
- **Contraseñas** cifradas con bcrypt y bloqueo de la cuenta durante 15 minutos tras 5 intentos fallidos.

## Gestión Scrum

### Equipo (roles simulados)

| Rol | Integrante |
|---|---|
| Product Owner | Daniela Ríos |
| Scrum Master | Andrés Vera |
| Developers | Kevin Morales (Back-End) · Valeria Cedeño (Front-End) · Luis Paredes (Full-Stack/DevOps) · Camila Torres (QA) |

### Product Backlog

| ID | Historia de usuario | Pts | Sprint | Dónde está en el código |
|---|---|---|---|---|
| HU-01 | Como paciente, quiero registrarme con mi cédula y correo | 5 | 1 | `routes/auth.js`, `utils/validarCedula.js` |
| HU-02 | Como paciente, quiero iniciar sesión de forma segura | 3 | 2* | `routes/auth.js`, `middleware/auth.js` |
| HU-08 | Como recepción, quiero registrar los horarios de cada médico | 5 | 1 | `routes/admin.js` |
| HU-03 | Como paciente, quiero ver los turnos libres por especialidad y médico | 8 | 1 | `utils/turnos.js`, `routes/citas.js` |
| HU-04 | Como paciente, quiero reservar un turno libre | 8 | 1 | `routes/citas.js`, `db.js` |
| HU-06 | Como paciente, quiero un SMS 24 h antes de mi cita | 8 | 2 | `services/notificaciones.js` |
| HU-05 | Como paciente, quiero cancelar o reprogramar mi cita | 5 | 2 | `routes/citas.js` |
| HU-09 | Como recepción, quiero ver las citas del día | 5 | 2 | `routes/admin.js` |
| HU-11 | Como administrador, quiero roles y permisos | 5 | 2 | `middleware/auth.js` |
| HU-07 | Como paciente, quiero la confirmación de mi cita por correo | 3 | 2 | `services/notificaciones.js` |
| HU-10 | Como director médico, quiero un reporte mensual de ausentismo | 13 | 3 | `routes/admin.js` |

\* HU-02 no cumplió la Definición de Terminado en el Sprint 1 y se terminó en el Sprint 2.

### Sprints

| Sprint | Sprint Goal | Comprometido | Terminado |
|---|---|---|---|
| 1 | Un paciente puede registrarse, ver los turnos libres y reservar su cita en línea. | 29 pts | 26 pts |
| 2 | Reducir el ausentismo con recordatorios SMS y permitir reprogramar citas. | 29 pts | 29 pts |
| 3 | Reporte de ausentismo y versión estable lista para producción. | 13 pts | 13 pts |

### Definición de Terminado (DoD)

- [ ] Código revisado y aprobado en un pull request.
- [ ] Pruebas automatizadas escritas y en verde en GitHub Actions.
- [ ] Todos los criterios de aceptación probados.
- [ ] Aceptada por el Product Owner.

### Flujo de trabajo con Git

- `main`: versiones estables (Releases).
- `develop`: integración del sprint.
- `feature/HU-xx-descripcion`: una rama por historia; se integra mediante pull request.
- Mensajes de commit convencionales que citan la historia, por ejemplo `feat(HU-04): reservar turno con bloqueo de reservas dobles`.

## Sostenibilidad

- La gestión del proyecto es 100 % digital (Jira, Trello, Git y GitHub): no se imprimen actas ni tableros.
- GitHub Actions solo se ejecuta cuando cambia el código (no con cambios de documentación) y usa caché de dependencias.
- El producto reemplaza turnos impresos y evita traslados de los pacientes a la clínica solo para pedir una cita.

## Licencia

MIT. Proyecto académico con datos ficticios.
