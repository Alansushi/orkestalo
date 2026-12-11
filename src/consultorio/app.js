import { renderMeasurementView, measurementViewModel } from '../measurement/dashboard-view.js';
import { initialTab, progressByTab, tabForStep } from './tabs.js';
const $ = id => document.getElementById(id);
const tabNames = ['inicio','datos','agenda','mensajes','operacion'];
let config, session, clinics = [], current, snapshot, presenceSnapshot, generation = 0, pendingEmail, activeTab = null;
const saved = sessionStorage.getItem('consultorio_session');
try { session = saved ? JSON.parse(saved) : null; } catch { session = null; }
const show = (id, value) => { $(id).textContent = value; };
const note = value => show('notice', value);

async function auth(path, body) {
  const response = await fetch(`${config.url}/auth/v1/${path}`, { method: 'POST', headers: { apikey: config.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error('No se pudo iniciar sesión. Revisa tus datos.');
  return response.json();
}
async function authed(path, method, body) {
  const response = await fetch(`${config.url}/auth/v1/${path}`, { method, headers: { apikey: config.key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error('No se pudo verificar el autenticador. Revisa el código e inténtalo de nuevo.');
  return response.json();
}
let adminFactor = '';
async function startAdminMfa() {
  $('admin-mfa').hidden = false;
  const me = await authed('user', 'GET');
  const verified = me.factors?.find(f => f.factor_type === 'totp' && f.status === 'verified');
  $('admin-mfa-setup').hidden = !!verified;
  if (verified) { adminFactor = verified.id; show('admin-mfa-help', 'Abre tu aplicación autenticadora e introduce el código para administrar invitaciones.'); return; }
  for (const stale of me.factors?.filter(f => f.factor_type === 'totp') || []) await authed(`factors/${stale.id}`, 'DELETE').catch(() => {});
  const factor = await authed('factors', 'POST', { factor_type: 'totp', friendly_name: `Administración ${Date.now()}` });
  adminFactor = factor.id; $('admin-mfa-qr').src = factor.totp?.qr_code || ''; show('admin-mfa-secret', factor.totp?.secret || '');
  show('admin-mfa-help', 'Escanea el QR y después introduce el código de tu aplicación autenticadora.');
}
async function api(path, options = {}) {
  const accessToken = session.access_token;
  const response = await fetch(`/api/${path}`, { ...options, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(options.headers || {}) } });
  if (response.status === 401) { if (session?.access_token === accessToken) signOut(); throw new Error('La sesión venció. Vuelve a entrar.'); }
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'No se pudo completar la acción'), { mfa:data.mfa });
  return data;
}
function signOut() { generation++; session = null; current = null; snapshot = null; presenceSnapshot = null; pendingEmail = null; clinics = []; activeTab = null; sessionStorage.removeItem('consultorio_session'); $('dashboard').hidden = true; $('login').hidden = false; $('logout').hidden = true; $('admin-panel').hidden = true; $('admin-mfa').hidden = true; $('admin-mfa-qr').removeAttribute('src'); adminFactor = ''; $('login-form').hidden = false; $('code-form').hidden = true; for (const id of ['login-form','code-form','admin-mfa-form','task-form','manual-form','slot-form','booking-form','email-settings-form','admin-invite-form','service-request-form','brand-upload-form','presence-form','measurement-link-form','pilot-form']) $(id).reset(); for (const id of ['appointments','tasks','messages','slots','clinic-select','site-proposal','template-editors','onboarding-steps','admin-invites','brand-list','presence-detail','request-list','results-detail','presence-activity']) $(id).replaceChildren(); for (const node of document.querySelectorAll('.admin-only')) node.hidden=true; for (const id of ['upcoming-count','pending-count','failed-count']) show(id,'0'); show('pilot-state',''); $('booking-form').hidden = true; $('results-section').open = false; note(''); }
function activateTab(name, focus = false) {
  if (!tabNames.includes(name) || $(`tab-button-${name}`).hidden) return;
  activeTab = name;
  for (const tab of tabNames) {
    const selected = tab === name, button = $(`tab-button-${tab}`);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`tab-${tab}`).hidden = !selected;
  }
  if (focus) $(`tab-button-${name}`).focus();
}
function updateTabStates(steps) {
  const progress = progressByTab(steps);
  for (const tab of ['datos','agenda','mensajes']) {
    const { done, total } = progress[tab], button = $(`tab-button-${tab}`);
    button.dataset.status = total && done === total ? 'done' : 'pending';
    button.querySelector('.tab-state').textContent = total && done === total ? 'Listo' : 'Pendiente';
  }
}
function navigateToTarget(id) {
  let target = $(id);
  if (target?.matches(':disabled')) target = target.closest('.surface');
  const panel = target?.closest('[role="tabpanel"]');
  if (!panel) return;
  activateTab(panel.id.slice(4));
  if (target.tagName === 'DETAILS') target.open = true;
  if (!target.matches('a[href],button,input,select,textarea,[tabindex]')) target.tabIndex = -1;
  target.focus({ preventScroll:true });
  target.scrollIntoView({ block:'center' });
}
function element(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function item(title, detail, action, onClick) {
  const row = element('div', null, 'item'), body = element('div');
  body.append(element('strong', title), element('small', detail)); row.append(body);
  if (action) { const button = element('button', action, 'quiet'); button.addEventListener('click', onClick); row.append(button); }
  return row;
}
const when = value => new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const statusLabel = { confirmed: 'Confirmada', pending: 'Pendiente de confirmación', cancelled: 'Cancelada', attended: 'Atendida', missed: 'No asistió', unregistered: 'Falta registrar en Cal.com' };
function render() {
  const { clinic, appointments, tasks, messages, connected, paymentInvites = [] } = snapshot;
  show('clinic-name', clinic.name); show('cal-state', connected ? 'Cal.com conectado' : 'Conecta Cal.com para consultar horarios y crear citas.');
  $('cal-connect').hidden = connected;
  show('upcoming-count', appointments.filter(a => a.status === 'confirmed' && Date.parse(a.starts_at) > Date.now()).length);
  show('pending-count', tasks.filter(t => !t.done_at).length + appointments.filter(a => ['pending', 'unregistered'].includes(a.status)).length + paymentInvites.filter(i => i.status === 'pending').length);
  show('failed-count', messages.filter(m => ['failed', 'bounced'].includes(m.status)).length + paymentInvites.filter(i => ['failed', 'bounced'].includes(i.email_status)).length);
  const ap = $('appointments'); ap.replaceChildren();
  const visible = appointments.filter(a => Date.parse(a.starts_at) > Date.now() - 7 * 86400000).sort((a,b) => Date.parse(a.starts_at)-Date.parse(b.starts_at)).slice(0,50);
  if (!visible.length) ap.append(element('p','Aún no hay citas. Conecta Cal.com o registra una cita acordada por WhatsApp.','muted'));
  for (const a of visible) {
    const row = item(a.patient_name, `${when(a.starts_at)} · ${a.kind} · ${statusLabel[a.status] || a.status}`, a.status === 'confirmed' && Date.parse(a.starts_at) < Date.now() ? 'Marcar atendida' : null, async () => { try { await api(`consultorio?clinic=${current}`, { method: 'PATCH', body: JSON.stringify({ action: 'attend', id: a.id }) }); await load(); } catch (e) { note(e.message); } });
    if (['unregistered','pending','confirmed'].includes(a.status) && !a.survey_allowed) { const consent = element('button','Autorizó encuesta','quiet'); consent.addEventListener('click', () => run(async () => { await api(`consultorio?clinic=${current}`, { method:'PATCH', body:JSON.stringify({ action:'survey-consent', id:a.id, allowed:true }) }); await load(); })); row.append(consent); }
    ap.append(row);
  }
  for (const invite of paymentInvites.filter(i => i.status === 'pending')) ap.append(item(invite.patient_name, `${when(invite.requested_start)} · Enlace con anticipo pendiente · Correo ${invite.email_status}`));
  const taskList = $('tasks'); taskList.replaceChildren();
  const open = tasks.filter(t => !t.done_at); if (!open.length) taskList.append(element('p','No hay pendientes abiertos.','muted'));
  for (const t of open) taskList.append(item(t.title, when(t.created_at), 'Hecho', async () => { try { await api(`consultorio?clinic=${current}`, { method: 'PATCH', body: JSON.stringify({ action: 'task', id: t.id, done: true }) }); await load(); } catch(e) { note(e.message); } }));
  const ml = $('messages'); ml.replaceChildren();
  if (!messages.length) ml.append(element('p','Aún no se han enviado mensajes.','muted'));
  for (const m of messages.slice(0,20)) ml.append(item({ welcome:'Bienvenida', followup:'Reserva posterior', survey:'Encuesta' }[m.kind] || m.kind, `${m.status}${m.last_error ? ` · ${m.last_error}` : ''} · ${when(m.created_at)}`));
  for (const invite of paymentInvites.slice(0,10)) ml.append(item('Enlace con anticipo', `${invite.email_status} · ${when(invite.created_at)}`));
}
async function load(resetTab = false) { if (!current || !session) return; const version = generation, clinic = current, accessToken = session.access_token; const [result, emails, presence, measurement] = await Promise.all([api(`consultorio?clinic=${clinic}`), api(`consultorio?action=email&clinic=${clinic}`), api(`consultorio?route=presence&clinic=${clinic}`), api(`consultorio?route=presence&clinic=${clinic}&action=measurement`).catch(() => ({status:'medición no disponible'}))]); if (version !== generation || clinic !== current || accessToken !== session?.access_token) return; snapshot = result; presenceSnapshot = presence; render(); renderEmails(emails); renderPresence(presence,measurement); if (resetTab) $('results-section').open = false; activateTab(resetTab || !activeTab ? initialTab(emails.steps) : activeTab); await renderEventTypes(result); }
const emailNames = { welcome:'Bienvenida', followup:'Reserva posterior', invite:'Invitación con anticipo', survey:'Encuesta' };
const stepCopy = {
  identity:['Confirma tus datos','Revisa el nombre que verán tus pacientes y el correo al que responderán. Puedes añadir tu sitio web o escribir todo a mano.','confirm-identity'],
  calendar:['Conecta Cal.com','Autoriza tu cuenta y elige por nombre tu tipo de cita normal. Si falla la conexión, usa «Conectar o reconectar Cal.com».','event-type-select'],
  content:['Revisa la información propuesta','Analiza tu sitio si tienes uno, comprueba las fuentes y guarda los datos que quieras usar.','confirm-content'],
  welcome:['Prueba y aprueba la bienvenida','Edita el mensaje, envíate una prueba y aprueba la versión que recibiste.','template-welcome-subject'],
  followup:['Prueba y aprueba la siguiente cita','Comprueba los datos de la nueva reserva y aprueba la versión final.','template-followup-subject'],
  invite:['Prueba y aprueba la invitación','Prepara este correo aunque no cobres anticipos. El envío con anticipo es opcional.','template-invite-subject'],
  survey:['Prueba y aprueba la encuesta','Verifica que la encuesta solo se envíe con autorización de cada paciente.','template-survey-subject'],
  privacy:['Revisa privacidad y encuestas','Lee el aviso y confirma cómo solicitarás la autorización de encuesta en cada cita.','accept-privacy'],
  activate:['Activa los mensajes','Activa expresamente cada tipo después de completar sus pruebas y aprobaciones.','activate-welcome'],
};
function renderOnboarding(steps, clinic) {
  const list=$('onboarding-steps'); list.replaceChildren();
  const completed=steps.filter(s => s.done).length;
  show('onboarding-progress',`${completed} de ${steps.length} pasos`);
  const next=steps.find(step => !step.done);
  $('onboarding').hidden=!next;
  $('home-summary').hidden=!!next;
  show('next-step',next?`Siguiente paso: ${stepCopy[next.id]?.[0] || next.id}`:'');
  updateTabStates(steps);
  for(const step of steps){ const [title,help,defaultTarget]=stepCopy[step.id] || [step.id,'','onboarding']; let target=defaultTarget; if(step.id==='calendar'&&!snapshot?.connected) target='cal-reconnect'; if(step.id==='activate') target=`activate-${['welcome','followup','survey'].find(kind=>!clinic[`${kind}_enabled`])||'welcome'}`; const li=element('li',null,`step ${step.done?'done':'pending'}`); const badge=element('span',step.done?'Listo':'Pendiente','step-status'); const content=element('div'); content.append(element('strong',title),element('p',help)); const link=element('a',step.done?'Revisar':'Continuar','step-link'); link.href=`#${target}`; link.dataset.tab=tabForStep(step.id); li.append(badge,content,link); list.append(li); }
}
async function renderEventTypes(data) {
  const normal=$('event-type-select'), paid=$('paid-event-select');
  normal.replaceChildren(); paid.replaceChildren();
  const empty=element('option',data.connected?'Elige un tipo de cita':'Conecta Cal.com para ver tus citas'); empty.value=''; normal.append(empty);
  const none=element('option','No usar anticipo'); none.value=''; paid.append(none);
  if(!data.connected){show('cal-help','Conecta Cal.com para continuar.');return;}
  try { const {events}=await api(`consultorio?action=event-types&clinic=${current}`); for(const event of events){const label=`${event.title}${event.price>0?' · con anticipo':''}`; const a=element('option',label); a.value=event.id; normal.append(a); const b=element('option',`${label}${event.paidReady?'':' · falta configurar cobro o campo oculto'}`); b.value=event.id; paid.append(b);} normal.value=String(data.clinic.cal_event_type_id||''); paid.value=String(data.clinic.cal_paid_event_type_id||''); show('cal-help',events.length?'Elige tu cita normal. El anticipo es opcional.':'No hay tipos de cita. Crea uno en Cal.com y vuelve a actualizar.'); }
  catch(error){show('cal-help',`${error.message} Usa «Conectar o reconectar Cal.com» si venció el permiso.`);}
}
function renderEmails(data) {
  const settings = $('email-settings-form');
  settings.elements.sender_name.value = data.clinic.sender_name || data.clinic.doctor_name;
  settings.elements.website_url.value = data.clinic.website_url || '';
  settings.elements.reply_to.value = data.clinic.reply_to;
  settings.elements.brand_color.value = data.clinic.brand_color || '#163f51';
  settings.elements.location.value = data.clinic.location || '';
  renderOnboarding(data.steps || [],data.clinic);
  $('confirm-identity').disabled=!!data.clinic.identity_confirmed_at;
  $('confirm-content').disabled=!!data.clinic.content_reviewed_at;
  $('accept-privacy').disabled=!!data.clinic.privacy_accepted_at;
  show('privacy-state',data.clinic.privacy_accepted_at?'Privacidad revisada.':'Pendiente de revisión.');
  const source = $('site-proposal'); source.replaceChildren();
  if (data.proposal) {
    for (const [key, detail] of Object.entries(data.proposal.proposal)) source.append(item(`${key}: ${detail.value}`, `Fuente: ${detail.source}`));
    const apply = element('button', 'Aplicar datos propuestos', 'quiet'); apply.type='button'; apply.addEventListener('click', () => run(async () => {
      const proposal = data.proposal.proposal;
      const values = Object.fromEntries(Object.entries({ sender_name:proposal.name?.value, reply_to:proposal.email?.value, brand_color:proposal.color?.value, location:proposal.location?.value }).filter(([,value]) => value));
      if (!Object.keys(values).length) throw new Error('No se encontraron datos aplicables.');
      await api(`consultorio?action=email-settings&clinic=${current}`, { method:'PATCH', body:JSON.stringify(values) }); await load(); note('Datos aplicados. Revisa los borradores antes de activar correos.');
    })); source.append(apply);
  }
  const root = $('template-editors'); root.replaceChildren();
  for (const [kind, name] of Object.entries(emailNames)) {
    const history = data.templates.filter(t => t.kind === kind), draft = history.find(t => !t.approved_at), latest = draft || history[0];
    const box = element('section', null, 'email-editor'); box.id=`template-${kind}`; box.append(element('h3', name));
    const form = element('form');
    const subjectLabel = element('label', 'Asunto'); const subject = element('input'); subject.id=`template-${kind}-subject`; subject.name='subject'; subject.maxLength=200; subject.required=true; subject.value=latest?.subject || ''; subjectLabel.append(subject);
    const bodyLabel = element('label', 'Cuerpo'); const body = element('textarea'); body.name='body'; body.maxLength=5000; body.required=true; body.rows=6; body.value=latest?.body || ''; bodyLabel.append(body);
    const save = element('button','Guardar borrador'); form.append(subjectLabel, bodyLabel, save); form.addEventListener('submit', event => { event.preventDefault(); run(async () => { await api(`consultorio?action=email-template&clinic=${current}`, { method:'PATCH', body:JSON.stringify({ kind, subject:subject.value, body:body.value }) }); await load(); note('Borrador guardado.'); }); }); box.append(form);
    const versions = element('p', `Versiones: ${history.map(t => `v${t.version} ${t.approved_at ? 'aprobada' : 'borrador'}`).join(' · ') || 'ninguna'}`, 'muted'); box.append(versions);
    if (latest) {
      const actions = element('div', null, 'email-actions');
      for (const [label, action] of [['Vista previa','email-preview'], ['Enviar prueba','email-test'], ['Aprobar versión','email-approve']]) {
        const button = element('button',label,'quiet'); button.type='button'; if (action === 'email-approve' && latest.approved_at) button.disabled=true;
        button.addEventListener('click', () => run(async () => { const result = await api(`consultorio?action=${action}&clinic=${current}`, { method:'POST', body:JSON.stringify({ id:latest.id }) }); if (action === 'email-preview') { const old=box.querySelector('.email-preview'); if (old) old.remove(); const preview=element('div',null,'email-preview'); preview.append(element('strong',`Asunto: ${result.email.subject}`)); const frame=element('iframe'); frame.title=`Vista previa HTML de ${name}`; frame.setAttribute('sandbox',''); frame.srcdoc=result.email.html; preview.append(frame,element('strong','Versión de texto')); const plain=element('pre',result.email.text); preview.append(plain); box.append(preview); } else { await load(); note(action === 'email-test' ? 'Prueba enviada a tu correo.' : 'Versión aprobada.'); } })); actions.append(button);
      }
      box.append(actions);
    }
    const toggle = element('label', ` Activar ${name}`); const check = element('input'); check.id=`activate-${kind}`; check.type='checkbox'; check.checked=!!data.clinic[`${kind}_enabled`]; check.addEventListener('change', () => run(async () => { try { await api(`consultorio?action=email-settings&clinic=${current}`, { method:'PATCH', body:JSON.stringify({ [`${kind}_enabled`]:check.checked }) }); } finally { await load(); } })); toggle.prepend(check); box.append(toggle); root.append(box);
  }
}
function renderPresence(data,measurement) {
  const admin=data.role==='admin';
  for(const node of document.querySelectorAll('.admin-only')) node.hidden=!admin;
  if(admin) {
    const pilot=data.pilot||{},f=$('pilot-form');
    show('pilot-state',pilot.start_at?`Inició el ${when(pilot.start_at)} · Día 30: ${new Intl.DateTimeFormat('es-MX',{dateStyle:'medium'}).format(new Date(Date.parse(pilot.start_at)+30*86400000))}`:'Pendiente de inicio: se requiere biblioteca aprobada y ficha revisada por la doctora.');
    $('pilot-start').hidden=!!pilot.start_at;
    f.elements.setup_hours.value=(pilot.setup_minutes||0)/60;f.elements.support_hours.value=(pilot.support_minutes||0)/60;
    for(const key of ['discontinued_tasks','usage_notes','proposal_scope','response_notes']) f.elements[key].value=pilot[key]||'';
    f.elements.proposed_price_mxn.value=pilot.proposed_price_mxn??'';f.elements.would_buy.value=pilot.would_buy==null?'':String(pilot.would_buy);
  }
  const brands=$('brand-list'); brands.replaceChildren();
  if(!data.resources.length) brands.append(element('p','Aún no hay materiales cargados.','muted'));
  for(const resource of data.resources) {
    const wrapper=element('div',null,'item'); wrapper.id=`resource-${resource.id}`;
    const info=element('div'); info.append(element('strong',resource.name),element('small',resource.archived_at?`${resource.category} · Archivado`:resource.category));
    const versions=data.versions.filter(v=>v.resource_id===resource.id).sort((a,b)=>b.version-a.version);
    for(const version of versions) {
      const line=element('div',null,'version-row');
      line.append(element('span',`v${version.version} · ${version.status==='approved'?'Aprobada':'Borrador'} · ${version.license} · Usos: ${(version.uses||[]).join(', ')||'sin usos declarados'}${version.restrictions?` · Restricciones: ${version.restrictions}`:''}`));
      if(version.status==='approved' && !version.reference_only && !resource.archived_at) { const button=element('button','Descargar','quiet'); button.type='button'; button.addEventListener('click',()=>run(async()=>{const file=await api(`consultorio?route=presence&clinic=${current}`,{method:'POST',body:JSON.stringify({action:'download',version_id:version.id})});location.assign(file.url);})); line.append(button); }
      if(version.status==='draft' && !admin && !resource.archived_at) { const button=element('button','Aprobar versión'); button.type='button'; button.addEventListener('click',()=>run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'approve',version_id:version.id})});await load();note('Versión aprobada.');})); line.append(button); }
      info.append(line);
    }
    wrapper.append(info);
    if(admin && !resource.archived_at) { const button=element('button','Archivar','quiet'); button.type='button';button.addEventListener('click',()=>run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'archive',resource_id:resource.id})});await load();}));wrapper.append(button); }
    brands.append(wrapper);
  }
  const profile=$('presence-detail');profile.replaceChildren();
  if(data.presence) {
    profile.append(element('p',`Última revisión: ${when(data.presence.reviewed_at)}. ${data.presence.evidence||''}`));
    const links=element('ul');for(const link of data.presence.links||[]){const li=element('li'),anchor=element('a',link.label);anchor.href=link.url;anchor.target='_blank';anchor.rel='noopener noreferrer';li.append(anchor);links.append(li);}profile.append(links);
    const checklist=element('ul');for(const check of data.presence.checklist||[]) checklist.append(element('li',`${check.done?'✓':'○'} ${check.label}`));profile.append(checklist);
    profile.append(element('p',`Próxima acción: ${data.presence.next_action||'Por definir'}`));
    profile.append(element('p',data.presence.reviewed_by_doctor_at?`Revisada por la doctora: ${when(data.presence.reviewed_by_doctor_at)}`:'Pendiente de revisión por la doctora.'));
  } else profile.append(element('p','Orkesta aún no ha documentado la ficha de presencia.','muted'));
  $('presence-review').hidden=admin||!data.presence;
  if(admin && data.presence) {
    const f=$('presence-form');f.elements.links.value=(data.presence.links||[]).map(x=>`${x.label} | ${x.url}`).join('\n');
    f.elements.checklist.value=(data.presence.checklist||[]).map(x=>`${x.done?'✓ ':''}${x.label}`).join('\n');
    f.elements.evidence.value=data.presence.evidence||'';f.elements.next_action.value=data.presence.next_action||'';
  }
  const requests=$('request-list');requests.replaceChildren();
  if(!data.requests.length) requests.append(element('p','Todavía no hay solicitudes.','muted'));
  const steps=['recibida','en revisión','en proceso','completada'];
  for(const request of data.requests) {
    const box=element('article',null,'request-card');box.id=`request-${request.id}`;
    box.append(element('strong',request.title),element('p',`${request.kind} · ${request.status} · Responsable: ${request.owner||'Por asignar'}`),element('p',request.description));
    const history=(data.history||[]).filter(h=>h.request_id===request.id).sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at));
    for(const entry of history) box.append(element('small',`${when(entry.created_at)} · ${entry.status} · ${entry.actor_label||'Orkesta'}`));
    if(admin && request.status!=='completada') {
      const owner=element('input');owner.placeholder='Responsable de Orkesta';owner.value=request.owner||'';owner.maxLength=120;owner.setAttribute('aria-label',`Responsable de ${request.title}`);
      const button=element('button',`Pasar a ${steps[steps.indexOf(request.status)+1]}`);button.type='button';button.addEventListener('click',()=>run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'request-status',request_id:request.id,status:steps[steps.indexOf(request.status)+1],owner:owner.value})});await load();}));box.append(owner,button);
    }
    requests.append(box);
  }
  const result=$('results-detail');result.replaceChildren();
  if(measurement?.status==='verificado') {
    const siteId=measurement.dataset.sites[0]?.id || '';
    const model=measurementViewModel(measurement.dataset,siteId);
    const brief=['Visitas','Intención de contacto','Citas confirmadas'].map(label=>{const metric=model.metrics.find(item=>item.label===label);return `${label}: ${metric.value}`;});
    show('measurement-summary-text',brief.join(' · '));
    renderMeasurementView(result,measurement.dataset,{siteId});
  } else {
    show('measurement-summary-text',measurement?.status==='medición no disponible'?'Medición no disponible. Intenta actualizar más tarde.':'Aún no hay resultados verificados para este consultorio.');
    result.append(element('p',measurement?.status==='medición no disponible'?'Medición no disponible. Intenta actualizar más tarde.':'Sin datos verificados para este consultorio.','muted'));
  }
  const activity=$('presence-activity');activity.replaceChildren();
  if(!data.events.length) activity.append(element('p','Todavía no hay actividad documentada.','muted'));
  const labels={version_uploaded:'Versión cargada',version_approved:'Versión aprobada',resource_archived:'Material archivado',presence_updated:'Ficha de presencia revisada',presence_reviewed:'Ficha confirmada por la doctora',request_created:'Solicitud recibida',request_status:'Solicitud actualizada'};
  for(const entry of data.events) { const link=element('a',`${when(entry.created_at)} · ${labels[entry.type]||entry.type}`);link.href=entry.type.startsWith('request_')?`#request-${entry.resource_id}`:entry.type.startsWith('presence_')?'#presence-section':`#resource-${entry.resource_id}`;activity.append(link); }
}
async function fileBase64(file) { return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('No se pudo leer el archivo'));reader.readAsDataURL(file);}); }
async function enter() {
  const version = generation, accessToken = session?.access_token;
  const data = await api('consultorio?action=clinics');
  if (version !== generation || accessToken !== session?.access_token) return;
  clinics = data.clinics;
  let mfaNeeded = false;
  const admin = await api('consultorio?action=admin-list').catch(error => { mfaNeeded = error.mfa === 'required'; return null; });
  if (!clinics.length && !admin && !mfaNeeded) { signOut(); throw new Error('Tu cuenta aún no está asignada a un consultorio.'); }
  const select = $('clinic-select'); select.replaceChildren();
  for (const clinic of clinics) { const option = element('option', clinic.name); option.value = clinic.id; select.append(option); }
  for (const name of tabNames) $(`tab-button-${name}`).hidden = !clinics.length && name !== 'operacion';
  if (clinics.length) {current=clinics[0].id;await load(true);if(!session)return;}
  else {current=null;show('clinic-name','Administración de consultorios');}
  $('task-section').hidden=!clinics.length;
  $('requests-section').hidden=!clinics.length;
  $('activity-section').hidden=!clinics.length;
  if (!clinics.length) $('pilot-section').hidden=true;
  if (!clinics.length) activateTab('operacion');
  select.hidden=!clinics.length;$('refresh').hidden=!clinics.length;
  $('dashboard').hidden = false; $('login').hidden = true; $('logout').hidden = false; $('login-form').reset();
  $('admin-panel').hidden=!admin;if(admin)renderAdmin(admin.invitations);
  $('admin-mfa').hidden=!mfaNeeded;if(mfaNeeded)await startAdminMfa().catch(error=>note(error.message));
}
function renderAdmin(invitations){ const list=$('admin-invites');list.replaceChildren(); for(const invite of invitations)list.append(item(invite.email,invite.last_sent_at?`Último envío: ${when(invite.last_sent_at)}`:'Acceso existente','Reenviar',()=>run(async()=>{await api('consultorio?action=admin-resend',{method:'POST',body:JSON.stringify({email:invite.email})});const data=await api('consultorio?action=admin-list');renderAdmin(data.invitations);note('Invitación reenviada.');}))); }
function formData(form) { return Object.fromEntries(new FormData(form)); }
async function run(fn) { try { note(''); await fn(); } catch (e) { note(e.message); } }
$('service-request-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'POST',body:JSON.stringify({action:'request',...formData(event.target)})});event.target.reset();await load();note('Solicitud enviada.');});});
$('presence-review').addEventListener('click',()=>run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'presence-review'})});await load();note('Revisión registrada.');}));
$('brand-upload-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const f=event.target,file=f.elements.file.files[0],referenceOnly=f.elements.reference_only.checked;if((!file&&!referenceOnly)||file?.size>2*1024*1024)throw new Error('El archivo debe pesar hasta 2 MB, salvo que sea solo referencia.');const values=formData(f);await api(`consultorio?route=presence&clinic=${current}`,{method:'POST',body:JSON.stringify({action:'upload',resource_id:values.resource_id||undefined,name:values.name,category:values.category,reference_only:referenceOnly,...(referenceOnly?{}:{filename:file.name,mime:file.type,data:await fileBase64(file)}),uses:values.uses.split('\n').map(s=>s.trim()).filter(Boolean),license:values.license,restrictions:values.restrictions})});f.reset();await load();note('Borrador cargado.');});});
$('presence-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const values=formData(event.target),links=values.links.split('\n').map(s=>s.trim()).filter(Boolean).map(s=>{const [label,...url]=s.split('|');return {label:label.trim(),url:url.join('|').trim()};}),checklist=values.checklist.split('\n').map(s=>s.trim()).filter(Boolean).map(s=>({label:s.replace(/^✓\s*/,''),done:s.startsWith('✓')}));await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'presence',links,checklist,evidence:values.evidence,next_action:values.next_action})});await load();note('Revisión guardada.');});});
$('measurement-link-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'measurement-link',site_id:formData(event.target).site_id})});await load();note('Vínculo verificado.');});});
$('pilot-start').addEventListener('click',()=>run(async()=>{await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'pilot-start'})});await load();note('Piloto iniciado.');}));
$('pilot-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const values=formData(event.target);await api(`consultorio?route=presence&clinic=${current}`,{method:'PATCH',body:JSON.stringify({action:'pilot-scorecard',setup_minutes:Math.round(Number(values.setup_hours)*60),support_minutes:Math.round(Number(values.support_hours)*60),discontinued_tasks:values.discontinued_tasks,usage_notes:values.usage_notes,proposal_scope:values.proposal_scope,proposed_price_mxn:values.proposed_price_mxn===''?null:Number(values.proposed_price_mxn),would_buy:values.would_buy===''?null:values.would_buy==='true',response_notes:values.response_notes})});await load();note('Scorecard guardado.');});});
$('login-form').addEventListener('submit', async event => {
  event.preventDefault(); show('login-error','');
  try { const form = formData(event.currentTarget); session = await auth('token?grant_type=password', { email: form.email, password: form.password }); sessionStorage.setItem('consultorio_session', JSON.stringify(session)); await enter(); }
  catch (error) { signOut(); show('login-error', error.message); }
});
$('request-code').addEventListener('click', () => run(async () => {
  const emailInput=$('login-form').elements.email;
  if (!emailInput.reportValidity()) return;
  pendingEmail=emailInput.value.trim().toLowerCase();
  await auth('otp?redirect_to='+encodeURIComponent('https://www.orkestalo.com/consultorio/'), { email:pendingEmail, create_user:false });
  $('login-form').hidden=true; $('code-form').hidden=false;
  show('login-error','Revisa tu correo. Si recibiste un código, introdúcelo aquí; si recibiste un enlace, ábrelo.');
}));
$('code-form').addEventListener('submit', event => { event.preventDefault(); run(async () => {
  session=await auth('verify', { email:pendingEmail, token:formData(event.target).code, type:'email' });
  sessionStorage.setItem('consultorio_session',JSON.stringify(session)); await enter();
  $('code-form').hidden=true; $('login-form').hidden=false; pendingEmail=null; show('login-error','');
}); });
$('admin-mfa-form').addEventListener('submit', event => { event.preventDefault(); run(async () => {
  const challenge = await authed(`factors/${adminFactor}/challenge`, 'POST', {});
  const next = await authed(`factors/${adminFactor}/verify`, 'POST', { challenge_id: challenge.id, code: formData(event.target).code });
  session = { access_token: next.access_token, refresh_token: next.refresh_token };
  sessionStorage.setItem('consultorio_session', JSON.stringify(session)); event.target.reset(); await enter(); note('Verificación en dos pasos activa.');
}); });
$('logout').addEventListener('click', signOut);
$('dashboard').addEventListener('click', event => { const link=event.target.closest('a[href^="#"]'); if (!link) return; const id=decodeURIComponent(link.hash.slice(1)); if ($(id)?.closest('[role="tabpanel"]')) { event.preventDefault(); navigateToTarget(id); } });
for (const name of tabNames) $(`tab-button-${name}`).addEventListener('click',()=>activateTab(name));
document.querySelector('.panel-tabs').addEventListener('keydown', event => { if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key) || event.target.getAttribute('role') !== 'tab') return; event.preventDefault(); const available=tabNames.filter(name=>!$(`tab-button-${name}`).hidden), index=available.indexOf(activeTab); const next=event.key==='Home'?0:event.key==='End'?available.length-1:(index+(event.key==='ArrowRight'?1:-1)+available.length)%available.length; activateTab(available[next],true); });
$('refresh').addEventListener('click', () => run(load));
$('analyze-site').addEventListener('click', () => run(async () => { await api(`consultorio?action=analyze-site&clinic=${current}`, { method:'POST' }); await load(); note('Propuesta creada. Revisa las fuentes y los borradores.'); }));
$('email-settings-form').addEventListener('submit', event => { event.preventDefault(); run(async () => { const values = formData(event.target); await api(`consultorio?action=email-settings&clinic=${current}`, { method:'PATCH', body:JSON.stringify(values) }); await load(); note('Identidad guardada.'); }); });
$('confirm-identity').addEventListener('click',()=>run(async()=>{await api(`consultorio?action=email-settings&clinic=${current}`,{method:'PATCH',body:JSON.stringify({identity_confirmed:true})});await load();note('Nombre y correo confirmados.');}));
$('confirm-content').addEventListener('click',()=>run(async()=>{await api(`consultorio?action=email-settings&clinic=${current}`,{method:'PATCH',body:JSON.stringify({content_reviewed:true})});await load();note('Datos revisados y confirmados.');}));
$('accept-privacy').addEventListener('click',()=>run(async()=>{await api(`consultorio?action=email-settings&clinic=${current}`,{method:'PATCH',body:JSON.stringify({privacy_accepted:true})});await load();note('Revisión de privacidad confirmada.');}));
$('admin-invite-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const values=formData(event.target);const result=await api('consultorio?action=admin-invite',{method:'POST',body:JSON.stringify(values)});const list=await api('consultorio?action=admin-list');renderAdmin(list.invitations);event.target.reset();note(result.invitation.resent?'Invitación reenviada.':'Invitación enviada.');});});
$('cal-reconnect').addEventListener('click',()=>run(async()=>{const data=await api(`consultorio?action=connect&clinic=${current}`,{method:'POST'});location.assign(data.url);}));
$('event-type-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{await api(`consultorio?action=select-event&clinic=${current}`,{method:'POST',body:JSON.stringify({eventTypeId:Number(formData(event.target).eventTypeId),paid:false})});await load();note('Tipo de cita y avisos de Cal.com comprobados.');});});
$('paid-event-form').addEventListener('submit',event=>{event.preventDefault();run(async()=>{const id=formData(event.target).eventTypeId;if(!id){note('No se configuró anticipo.');return;}await api(`consultorio?action=select-event&clinic=${current}`,{method:'POST',body:JSON.stringify({eventTypeId:Number(id),paid:true})});await load();note('Anticipo y avisos de Cal.com comprobados.');});});
$('clinic-select').addEventListener('change', event => { generation++; current = event.target.value; snapshot = null; $('dashboard').hidden = true; run(async () => { await load(true); if (snapshot && current === event.target.value) $('dashboard').hidden = false; }); });
$('task-form').addEventListener('submit', event => { event.preventDefault(); run(async () => { await api(`consultorio?clinic=${current}`, { method:'POST', body: JSON.stringify({ action:'task', title:formData(event.target).title }) }); event.target.reset(); await load(); }); });
$('manual-form').addEventListener('submit', event => { event.preventDefault(); run(async () => { const form = formData(event.target); await api(`consultorio?clinic=${current}`, { method:'POST', body: JSON.stringify({ action:'manual', name:form.name, email:form.email, phone:form.phone, start:new Date(form.start).toISOString(), end:new Date(form.end).toISOString(), surveyAllowed: !!form.surveyAllowed }) }); event.target.reset(); await load(); note('Cita pendiente guardada. Regístrala en Cal.com.'); }); });
$('cal-connect').addEventListener('click', () => run(async () => { const data = await api(`consultorio?action=connect&clinic=${current}`, { method:'POST' }); location.assign(data.url); }));
$('slot-form').addEventListener('submit', event => { event.preventDefault(); run(async () => { const form = formData(event.target); const start = new Date(`${form.start}T00:00:00`).toISOString(), end = new Date(`${form.end}T23:59:59`).toISOString(); const data = await api(`consultorio?action=slots&clinic=${current}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`); const slots = $('slots'); slots.replaceChildren(); const times = Object.values(data.slots || {}).flat().map(x => typeof x === 'string' ? x : x.time || x.start).filter(Boolean); if (!times.length) slots.append(element('p','No hay horarios disponibles en ese periodo.','muted')); for (const time of times) { const button = element('button',when(time)); button.type='button'; button.addEventListener('click', () => { $('booking-form').hidden = false; $('booking-form').elements.start.value = time; $('booking-form').scrollIntoView({ behavior:'smooth', block:'nearest' }); }); slots.append(button); } }); });
$('booking-form').addEventListener('submit', event => { event.preventDefault(); run(async () => { const form = formData(event.target); const data = await api(`consultorio?action=booking&clinic=${current}`, { method:'POST', body:JSON.stringify({ name:form.name, email:form.email, start:form.start, payment:!!form.payment }) }); note(data.invitePending ? (data.emailSent ? 'Enlace de anticipo enviado. La reserva aparecerá al confirmarse el pago.' : 'La invitación quedó pendiente; el correo falló y se reintentará.') : 'Cita creada en Cal.com. Actualiza el panel en unos segundos.'); event.target.reset(); event.target.hidden=true; await load(); }); });
show('today', new Intl.DateTimeFormat('es-MX',{ dateStyle:'full' }).format(new Date()));
(async () => { try { const response = await fetch('/api/consultorio-misc?route=config'); if (!response.ok) throw new Error('Piloto no configurado'); config = await response.json(); if (!config.url || !config.key) throw new Error('Piloto no configurado'); const fragment = new URLSearchParams(location.hash.slice(1)); if (fragment.has('access_token')) { session = { access_token:fragment.get('access_token'), refresh_token:fragment.get('refresh_token') }; sessionStorage.setItem('consultorio_session',JSON.stringify(session)); history.replaceState(null,'',location.pathname+location.search); } if (session?.access_token) await enter(); } catch (error) { signOut(); show('login-error', error.message); } })();
