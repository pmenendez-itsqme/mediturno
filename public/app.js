// MediTurno – interfaz web (JavaScript sin frameworks)
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fechaLarga = f => new Date(f + 'T00:00').toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });

let sesion = JSON.parse(localStorage.getItem('mediturno') || 'null');

async function api(ruta, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + ruta, {
    method,
    headers: { 'Content-Type': 'application/json', ...(sesion ? { Authorization: 'Bearer ' + sesion.token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && sesion) { salir(); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Ocurrió un error.'), { data, status: res.status });
  return data;
}

function msg(id, texto, ok = false) { const el = $(id); el.textContent = texto; el.className = 'msg ' + (texto ? (ok ? 'ok' : 'bad') : ''); }

// ---------- Navegación ----------
const MENUS = {
  paciente: [['agendar', 'Agendar cita'], ['mis', 'Mis citas']],
  recepcion: [['dia', 'Citas del día'], ['horarios', 'Horarios'], ['reporte', 'Reporte']],
};
MENUS.admin = MENUS.recepcion;

function mostrar(vista) {
  document.querySelectorAll('.vista').forEach(v => v.classList.add('oculto'));
  $('#v-' + vista).classList.remove('oculto');
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('activa', b.dataset.v === vista));
  ({ agendar: cargarEspecialidades, mis: cargarMisCitas, dia: cargarDia, horarios: cargarMedicosH, reporte: cargarReporte }[vista] || (() => {}))();
}

function pintarSesion() {
  const nav = $('#nav'), ses = $('#sesion');
  if (!sesion) { nav.innerHTML = ''; ses.innerHTML = ''; return mostrar('acceso'); }
  nav.innerHTML = MENUS[sesion.usuario.rol].map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('');
  nav.querySelectorAll('button').forEach(b => b.onclick = () => mostrar(b.dataset.v));
  ses.innerHTML = `<span>${esc(sesion.usuario.nombres)}</span><button id="b-salir">Salir</button>`;
  $('#b-salir').onclick = salir;
  mostrar(MENUS[sesion.usuario.rol][0][0]);
}
function entrar(data) { sesion = data; localStorage.setItem('mediturno', JSON.stringify(data)); pintarSesion(); }
function salir() { sesion = null; localStorage.removeItem('mediturno'); pintarSesion(); }

// ---------- Acceso (HU-01, HU-02) ----------
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('activa', x === t));
  $('#f-login').classList.toggle('oculto', t.dataset.tab !== 'login');
  $('#f-registro').classList.toggle('oculto', t.dataset.tab !== 'registro');
});

$('#f-login').onsubmit = async e => {
  e.preventDefault();
  msg('#m-login', '');
  try { entrar(await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) })); }
  catch (err) { msg('#m-login', err.message); }
};

$('#f-registro').onsubmit = async e => {
  e.preventDefault();
  document.querySelectorAll('[data-err]').forEach(x => x.textContent = '');
  msg('#m-registro', '');
  try { entrar(await api('/auth/registro', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) })); }
  catch (err) {
    msg('#m-registro', err.message);
    Object.entries(err.data?.errores || {}).forEach(([k, v]) => { const el = document.querySelector(`[data-err="${k}"]`); if (el) el.textContent = v; });
  }
};

// ---------- Agendar (HU-03, HU-04) ----------
async function cargarEspecialidades() {
  const esp = await api('/especialidades');
  $('#s-esp').innerHTML = '<option value="">Seleccione…</option>' + esp.map(e => `<option value="${e.id}">${esc(e.nombre)}</option>`).join('');
  $('#s-med').innerHTML = '<option value="">—</option>';
  $('#dias').innerHTML = '<p class="vacio">Selecciona un médico para ver sus turnos.</p>';
  $('#info-med').textContent = '';
  msg('#m-agendar', '');
}
$('#s-esp').onchange = async () => {
  const meds = $('#s-esp').value ? await api('/medicos?especialidad_id=' + $('#s-esp').value) : [];
  $('#s-med').innerHTML = '<option value="">Seleccione…</option>' + meds.map(m => `<option value="${m.id}">${esc(m.nombres)}</option>`).join('');
  $('#dias').innerHTML = '<p class="vacio">Selecciona un médico para ver sus turnos.</p>';
};
$('#s-med').onchange = cargarDisponibilidad;

async function cargarDisponibilidad() {
  const id = $('#s-med').value;
  if (!id) return;
  const d = await api(`/disponibilidad?medico_id=${id}&desde=${hoyISO()}&dias=14`);
  $('#info-med').textContent = `· consultas de ${d.medico.duracion_min} min`;
  $('#dias').innerHTML = d.dias.length ? d.dias.map(dia => `
    <div class="dia"><h4>${fechaLarga(dia.fecha)}</h4>
      <div class="turnos">${dia.turnos.map(h => `<button class="turno" data-fh="${dia.fecha}T${h}">${h}</button>`).join('')}</div>
    </div>`).join('') : '<p class="vacio">No hay turnos libres en los próximos 14 días.</p>';
  $('#dias').querySelectorAll('.turno').forEach(b => b.onclick = () => confirmarReserva(d.medico, b.dataset.fh));
}

function dialogo(html, acciones) {
  $('#dlg-cuerpo').innerHTML = html;
  const cont = $('#dlg-acciones');
  cont.innerHTML = '';
  acciones.forEach(([texto, clase, fn]) => {
    const b = document.createElement('button');
    b.className = 'btn ' + clase; b.textContent = texto;
    b.onclick = async () => { if (fn) await fn(); else $('#dlg').close(); };
    cont.appendChild(b);
  });
  $('#dlg').showModal();
}

function confirmarReserva(medico, fh) {
  const [f, h] = fh.split('T');
  dialogo(`<h3>Confirmar cita</h3><p><b>${esc(medico.especialidad)}</b> con ${esc(medico.nombres)}<br>${fechaLarga(f)} a las <b>${h}</b></p>`, [
    ['Volver', 'sec'],
    ['Reservar', '', async () => {
      try {
        const c = await api('/citas', { method: 'POST', body: { medico_id: medico.id, fecha_hora: fh } });
        dialogo(`<div class="comprobante"><p>Tu cita quedó reservada</p><div class="codigo">${esc(c.codigo)}</div>
          <p>${esc(c.especialidad)} · ${esc(c.medico)}<br>${fechaLarga(f)} a las ${h}</p>
          <p class="muted">Te enviamos la confirmación por correo y recibirás un SMS 24 horas antes.</p></div>`, [['Listo', '']]);
        cargarDisponibilidad();
      } catch (err) {
        $('#dlg').close();
        msg('#m-agendar', err.message);
        if (err.status === 409) cargarDisponibilidad();
      }
    }],
  ]);
}

// ---------- Mis citas (HU-05) ----------
async function cargarMisCitas() {
  const citas = await api('/citas/mias');
  const ahora = new Date();
  $('#lista-mis').innerHTML = citas.length ? citas.map(c => {
    const [f, h] = c.fecha_hora.split('T');
    const futura = c.estado === 'reservada' && new Date(c.fecha_hora) > ahora;
    return `<div class="cita ${c.estado}">
      <div><b>${esc(c.especialidad)}</b> · ${esc(c.medico)}<br>${fechaLarga(f)} a las ${h} · <span class="muted">${esc(c.codigo)}</span></div>
      <div><span class="estado ${c.estado}">${c.estado}</span>
      ${futura ? `<button class="btn mini peligro" data-cancelar="${c.id}">Cancelar</button>` : ''}</div></div>`;
  }).join('') : '<p class="vacio">Aún no tienes citas. Agenda la primera en “Agendar cita”.</p>';
  $('#lista-mis').querySelectorAll('[data-cancelar]').forEach(b => b.onclick = () =>
    dialogo('<h3>¿Cancelar esta cita?</h3><p>El turno quedará libre para otro paciente.</p>', [
      ['No', 'sec'],
      ['Sí, cancelar', 'peligro', async () => { await api(`/citas/${b.dataset.cancelar}/cancelar`, { method: 'PATCH' }); $('#dlg').close(); cargarMisCitas(); }],
    ]));
}

// ---------- Recepción: citas del día (HU-09, HU-06) ----------
$('#f-dia').onchange = cargarDia;
async function cargarDia() {
  if (!$('#f-dia').value) $('#f-dia').value = hoyISO();
  const citas = await api('/admin/citas?fecha=' + $('#f-dia').value);
  $('#t-dia').innerHTML = citas.length ? citas.map(c => `<tr>
    <td>${c.fecha_hora.slice(11)}</td><td>${esc(c.codigo)}</td><td>${esc(c.paciente)}<br><span class="muted">${esc(c.cedula)}</span></td>
    <td>${esc(c.medico)}<br><span class="muted">${esc(c.especialidad)}</span></td><td><span class="estado ${c.estado}">${c.estado}</span></td>
    <td><button class="btn mini sec" data-id="${c.id}" data-e="atendida">Atendida</button> <button class="btn mini peligro" data-id="${c.id}" data-e="ausente">Ausente</button></td></tr>`).join('')
    : '<tr><td colspan="6" class="vacio">No hay citas para esta fecha.</td></tr>';
  $('#t-dia').querySelectorAll('button').forEach(b => b.onclick = async () => {
    await api(`/admin/citas/${b.dataset.id}/estado`, { method: 'PATCH', body: { estado: b.dataset.e } });
    cargarDia();
  });
}
$('#b-recordatorios').onclick = async () => {
  const r = await api('/admin/recordatorios/ejecutar', { method: 'POST' });
  msg('#m-dia', r.enviados ? `Se enviaron ${r.enviados} recordatorio(s) por SMS.` : 'No hay recordatorios pendientes en las próximas 24 horas.', true);
};

// ---------- Recepción: horarios (HU-08) ----------
async function cargarMedicosH() {
  const meds = await api('/medicos');
  const actual = $('#s-med-h').value;
  $('#s-med-h').innerHTML = meds.map(m => `<option value="${m.id}">${esc(m.nombres)} · ${esc(m.especialidad)}</option>`).join('');
  if (actual) $('#s-med-h').value = actual;
  cargarHorarios();
}
$('#s-med-h').onchange = cargarHorarios;
async function cargarHorarios() {
  const id = $('#s-med-h').value;
  if (!id) return;
  const { horarios, dias_libres } = await api(`/admin/medicos/${id}/horarios`);
  $('#t-horarios').innerHTML = horarios.length ? horarios.map(h => `<tr><td>${DIAS[h.dia_semana]}</td><td>${h.hora_inicio}</td><td>${h.hora_fin}</td>
    <td><button class="btn mini peligro" data-del="${h.id}">Quitar</button></td></tr>`).join('') : '<tr><td colspan="4" class="vacio">Sin horarios.</td></tr>';
  $('#libres').textContent = dias_libres.length ? 'Días libres: ' + dias_libres.map(d => d.fecha).join(', ') : '';
  $('#t-horarios').querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    await api(`/admin/horarios/${b.dataset.del}`, { method: 'DELETE' }); cargarHorarios();
  });
}
$('#f-horario').onsubmit = async e => {
  e.preventDefault();
  try {
    await api(`/admin/medicos/${$('#s-med-h').value}/horarios`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    msg('#m-horarios', 'Horario agregado.', true); cargarHorarios();
  } catch (err) { msg('#m-horarios', err.message); }
};
$('#f-libre').onsubmit = async e => {
  e.preventDefault();
  try {
    await api(`/admin/medicos/${$('#s-med-h').value}/dias-libres`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    msg('#m-horarios', 'Día libre registrado.', true); cargarHorarios();
  } catch (err) { msg('#m-horarios', err.message); }
};

// ---------- Recepción: reporte (HU-10) ----------
$('#f-mes').onchange = cargarReporte;
async function cargarReporte() {
  if (!$('#f-mes').value) $('#f-mes').value = hoyISO().slice(0, 7);
  const r = await api('/admin/reportes/ausentismo?mes=' + $('#f-mes').value);
  $('#t-reporte').innerHTML = r.por_medico.map(f => `<tr><td>${esc(f.medico)}</td><td>${esc(f.especialidad)}</td><td>${f.atendidas}</td><td>${f.ausentes}</td><td>${f.porcentaje_ausentismo} %</td></tr>`).join('')
    + `<tr><td><b>Total</b></td><td></td><td><b>${r.total.atendidas}</b></td><td><b>${r.total.ausentes}</b></td><td><b>${r.total.porcentaje_ausentismo} %</b></td></tr>`;
}

pintarSesion();
